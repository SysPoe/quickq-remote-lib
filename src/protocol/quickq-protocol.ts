import * as net from 'net';
import * as tls from 'tls';
import * as crypto from 'crypto';
import { QDataStream } from './qdatastream';
import { MessageType, ConnectionState, QuickQConnectionOptions, ObjectType, ErrorCode, ProtocolError, ERROR_MESSAGES, TRANSIENT_ERRORS, FATAL_ERRORS, TranslationFile, TranslationCache, FileTransferInfo, FileTransferStatus, FileTransferProgress } from '../types';
import { DynamicReplicaFactory } from '../models/dynamic-replica';

const PROTOCOL_MAGIC = 0x51514F53;

interface ProtocolOptions {
  version: number;
  heartbeatInterval: number;
  useSSL: boolean;
}

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (reason?: any) => void;
  timeout: NodeJS.Timeout;
}

interface PropertyCache {
  [key: number]: Map<string, any>;
}

interface SignalSubscriptionRegistry {
  [objectId: number]: Map<string, Set<(...args: any[]) => void>>;
}

interface PropertySubscriptionRegistry {
  [objectId: number]: Map<string, Set<(value: any) => void>>;
}

export class QuickQProtocol {
  private socket: net.Socket | tls.TLSSocket | null = null;
  private messageHandlers: Map<string, ((data: any) => void)[]> = new Map();
  private pendingRequests: Map<number, PendingRequest> = new Map();
  private messageIdCounter: number = 0;
  private connectionState: ConnectionState = ConnectionState.Disconnected;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private options: ProtocolOptions;
  private connectionOptions: QuickQConnectionOptions;
  private partialData: Buffer = Buffer.alloc(0);
  private authenticationSalt: Buffer = Buffer.alloc(0);
  private serverUuid: Buffer | null = null;
  private consoleUuid: string | null = null;
  private propertyCache: PropertyCache = {};
  private remoteObjectCache: Map<number, any> = new Map();
  private signalSubscriptions: SignalSubscriptionRegistry = {};
  private propertySubscriptions: PropertySubscriptionRegistry = {};
  private legacyTranslationMode: boolean = false;
  private activeFileTransfers: Map<number, FileTransferInfo> = new Map();
  private fileTransferProgressCallbacks: Map<number, (progress: FileTransferProgress) => void> = new Map();

  constructor(options: QuickQConnectionOptions) {
    this.connectionOptions = {
      port: 9999,
      timeout: 30000,
      heartbeatInterval: 30000,
      useSSL: false,
      autoReconnect: false,
      ...options
    };
    this.options = {
      version: 1,
      heartbeatInterval: this.connectionOptions.heartbeatInterval || 30000,
      useSSL: this.connectionOptions.useSSL || false
    };
  }

  async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const rawSocket = new net.Socket();

      if (this.options.useSSL) {
        this.socket = new tls.TLSSocket(rawSocket, {
          rejectUnauthorized: false
        });
      } else {
        this.socket = rawSocket;
      }

      this.socket.on('connect', () => {
        DynamicReplicaFactory.initialize(this);
        this.connectionState = ConnectionState.Authenticating;
        this.startHeartbeat();
        this.emit('connected');
        resolve();
      });

      this.socket.on('data', (data: Buffer) => {
        this.handleData(data);
      });

      this.socket.on('error', (error: Error) => {
        this.connectionState = ConnectionState.Error;
        this.stopHeartbeat();
        this.emit('error', error);
        reject(error);
      });

      this.socket.on('close', () => {
        this.connectionState = ConnectionState.Disconnected;
        this.stopHeartbeat();
        this.emit('disconnected');
      });

      this.socket.on('secureConnect', () => {
        if (this.options.useSSL) {
          console.log('SSL/TLS connection established');
        }
      });

      this.socket.setTimeout(this.connectionOptions.timeout || 30000);
      this.socket.connect(this.connectionOptions.port!, this.connectionOptions.host);
    });
  }

  disconnect(): void {
    if (this.socket) {
      this.stopHeartbeat();

      for (const [id, req] of this.pendingRequests) {
        clearTimeout(req.timeout);
        req.reject(new Error('Connection closed'));
      }
      this.pendingRequests.clear();

      this.socket.end();
      this.socket = null;
      this.connectionState = ConnectionState.Disconnected;
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      this.sendPing();
    }, this.options.heartbeatInterval);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private sendPing(): void {
    const message = this.createMessage(MessageType.Ping, Buffer.alloc(0));
    this.sendMessage(message);
  }

  sendRequest(type: MessageType, data: Buffer = Buffer.alloc(0)): Promise<any> {
    return new Promise((resolve, reject) => {
      const messageId = this.messageIdCounter++;
      const message = this.createMessage(type, data, messageId);

      const timeout = setTimeout(() => {
        this.pendingRequests.delete(messageId);
        reject(new Error('Request timeout'));
      }, this.connectionOptions.timeout || 30000);

      this.pendingRequests.set(messageId, { resolve, reject, timeout });
      this.sendMessage(message);
    });
  }

  sendPropertySet(objectId: number, propertyName: string, value: any): void {
    const stream = new QDataStream();
    stream.writeUInt32(objectId);
    stream.writeString(propertyName);
    this.writeValue(stream, value);

    const message = this.createMessage(MessageType.PropertySet, stream.getBuffer());
    this.sendMessage(message);

    if (this.propertyCache[objectId]) {
      this.propertyCache[objectId].set(propertyName, value);
    }
  }

  async sendMethodCall(objectId: number, methodName: string, parameters: any[] = []): Promise<any> {
    const stream = new QDataStream();
    stream.writeUInt32(objectId);
    stream.writeString(methodName);
    stream.writeUInt32(parameters.length);
    for (const param of parameters) {
      this.writeValue(stream, param);
    }

    return this.sendRequest(MessageType.MethodCall, stream.getBuffer());
  }

  async acquireObject(objectName: string, objectType: ObjectType): Promise<number> {
    const stream = new QDataStream();
    stream.writeString(objectName);
    stream.writeUInt32(objectType);

    const objectId = await this.sendRequest(MessageType.ObjectRequest, stream.getBuffer());

    if (!this.propertyCache[objectId]) {
      this.propertyCache[objectId] = new Map();
    }

    return objectId;
  }

  releaseObject(objectId: number): void {
    const stream = new QDataStream();
    stream.writeUInt32(objectId);

    delete this.propertyCache[objectId];
    this.remoteObjectCache.delete(objectId);

    const signalSubscriptions = this.signalSubscriptions[objectId];
    if (signalSubscriptions) {
      for (const signalName of signalSubscriptions.keys()) {
        this.sendSignalUnsubscribe(objectId, signalName);
      }
      delete this.signalSubscriptions[objectId];
    }

    const propertySubs = this.propertySubscriptions[objectId];
    if (propertySubs) {
      for (const propertyName of propertySubs.keys()) {
        this.sendPropertyUnsubscribe(objectId, propertyName);
      }
      delete this.propertySubscriptions[objectId];
    }
  }

  getProperty(objectId: number, propertyName: string): any {
    if (this.propertyCache[objectId]) {
      return this.propertyCache[objectId].get(propertyName);
    }
    return null;
  }

  sendSignalSubscribe(objectId: number, signalName: string): void {
    const stream = new QDataStream();
    stream.writeUInt32(objectId);
    stream.writeString(signalName);

    const message = this.createMessage(MessageType.SignalSubscribe, stream.getBuffer());
    this.sendMessage(message);
  }

  sendSignalUnsubscribe(objectId: number, signalName: string): void {
    const stream = new QDataStream();
    stream.writeUInt32(objectId);
    stream.writeString(signalName);

    const message = this.createMessage(MessageType.SignalUnsubscribe, stream.getBuffer());
    this.sendMessage(message);
  }

  subscribeSignal(objectId: number, signalName: string, callback: (...args: any[]) => void): void {
    if (!this.signalSubscriptions[objectId]) {
      this.signalSubscriptions[objectId] = new Map();
    }

    const objectSignals = this.signalSubscriptions[objectId];
    if (!objectSignals.has(signalName)) {
      objectSignals.set(signalName, new Set());
      this.sendSignalSubscribe(objectId, signalName);
    }

    objectSignals.get(signalName)!.add(callback);
  }

  unsubscribeSignal(objectId: number, signalName: string, callback: (...args: any[]) => void): void {
    const objectSignals = this.signalSubscriptions[objectId];
    if (!objectSignals) {
      return;
    }

    const signalCallbacks = objectSignals.get(signalName);
    if (!signalCallbacks) {
      return;
    }

    signalCallbacks.delete(callback);

    if (signalCallbacks.size === 0) {
      objectSignals.delete(signalName);
      this.sendSignalUnsubscribe(objectId, signalName);
    }

    if (objectSignals.size === 0) {
      delete this.signalSubscriptions[objectId];
    }
  }

  sendPropertySubscribe(objectId: number, propertyName: string): void {
    const stream = new QDataStream();
    stream.writeUInt32(objectId);
    stream.writeString(propertyName);

    const message = this.createMessage(MessageType.PropertySubscribe, stream.getBuffer());
    this.sendMessage(message);
  }

  sendPropertyUnsubscribe(objectId: number, propertyName: string): void {
    const stream = new QDataStream();
    stream.writeUInt32(objectId);
    stream.writeString(propertyName);

    const message = this.createMessage(MessageType.PropertyUnsubscribe, stream.getBuffer());
    this.sendMessage(message);
  }

  subscribeProperty(objectId: number, propertyName: string, callback: (value: any) => void): void {
    if (!this.propertySubscriptions[objectId]) {
      this.propertySubscriptions[objectId] = new Map();
    }

    const objectProperties = this.propertySubscriptions[objectId];
    if (!objectProperties.has(propertyName)) {
      objectProperties.set(propertyName, new Set());
      this.sendPropertySubscribe(objectId, propertyName);
    }

    objectProperties.get(propertyName)!.add(callback);
  }

  unsubscribeProperty(objectId: number, propertyName: string, callback: (value: any) => void): void {
    const objectProperties = this.propertySubscriptions[objectId];
    if (!objectProperties) {
      return;
    }

    const propertyCallbacks = objectProperties.get(propertyName);
    if (!propertyCallbacks) {
      return;
    }

    propertyCallbacks.delete(callback);

    if (propertyCallbacks.size === 0) {
      objectProperties.delete(propertyName);
      this.sendPropertyUnsubscribe(objectId, propertyName);
    }

    if (objectProperties.size === 0) {
      delete this.propertySubscriptions[objectId];
    }
  }

  on(event: string, handler: (data: any) => void): void {
    if (!this.messageHandlers.has(event)) {
      this.messageHandlers.set(event, []);
    }
    (this.messageHandlers.get(event) as any[]).push(handler);
  }

  off(event: string, handler?: (data: any) => void): void {
    const handlers = this.messageHandlers.get(event) as any[] | undefined;
    if (handlers) {
      if (handler) {
        const index = handlers.indexOf(handler);
        if (index >= 0) {
          handlers.splice(index, 1);
        }
      } else {
        handlers.length = 0;
      }
    }
  }

  emit(event: string, data?: any): void {
    const handlers = this.messageHandlers.get(event);
    if (handlers) {
      for (const handler of handlers) {
        handler(data);
      }
    }
  }

  getConnectionState(): ConnectionState {
    return this.connectionState;
  }

  getConsoleUuid(): string | null {
    return this.consoleUuid;
  }

  getServerUuid(): Buffer | null {
    return this.serverUuid;
  }

  private createMessage(type: MessageType, data: Buffer, messageId?: number): Buffer {
    const stream = new QDataStream();
    stream.writeUInt32(PROTOCOL_MAGIC);
    stream.writeUInt32(this.options.version);
    stream.writeUInt32(type);
    stream.writeUInt32(messageId !== undefined ? messageId : 0);
    stream.writeUInt32(data.length);
    stream.writeByteArray(data);
    return stream.getBuffer();
  }

  private sendMessage(message: Buffer): void {
    if (this.socket && this.connectionState !== ConnectionState.Disconnected) {
      this.socket.write(message);
    }
  }

  private handleData(data: Buffer): void {
    this.partialData = Buffer.concat([this.partialData, data]);

    while (this.partialData.length >= 20) {
      const stream = new QDataStream(this.partialData);
      const magic = stream.readUInt32();

      if (magic !== PROTOCOL_MAGIC) {
        console.error('Invalid magic bytes');
        this.partialData = Buffer.alloc(0);
        break;
      }

      const version = stream.readUInt32();
      const type = stream.readUInt32() as MessageType;
      const messageId = stream.readUInt32();
      const dataLength = stream.readUInt32();

      if (messageId === null || dataLength === null || this.partialData.length < 20 + dataLength) {
        break;
      }

      const messageData = this.partialData.subarray(20, 20 + dataLength);
      this.partialData = this.partialData.subarray(20 + dataLength);

      this.handleMessage(type, messageData, messageId);
    }
  }

  private handleMessage(type: MessageType, data: Buffer, messageId: number): void {
    const pending = this.pendingRequests.get(messageId);
    if (pending) {
      clearTimeout(pending.timeout);
      this.pendingRequests.delete(messageId);

      if (type === MessageType.Error) {
        const protocolError = this.handleError(data, messageId);
        pending.reject(protocolError);
      } else {
        const stream = new QDataStream(data);
        const result = this.readValue(stream);
        pending.resolve(result);
      }
    }

    switch (type) {
      case MessageType.Ping:
        this.handlePing();
        break;
      case MessageType.Pong:
        break;
      case MessageType.AuthenticationChallenge:
        this.handleAuthenticationChallenge(data);
        break;
      case MessageType.PropertyUpdate:
        this.handlePropertyUpdate(data);
        break;
      case MessageType.SignalEmit:
        this.handleSignalEmit(data);
        break;
      case MessageType.SignalSubscribe:
        this.handleSignalSubscribe(data);
        break;
      case MessageType.SignalUnsubscribe:
        this.handleSignalUnsubscribe(data);
        break;
      case MessageType.PropertySubscribe:
        this.handlePropertySubscribe(data);
        break;
      case MessageType.PropertyUnsubscribe:
        this.handlePropertyUnsubscribe(data);
        break;
      case MessageType.TranslationFileResponse:
        this.handleTranslationFileResponse(data, pending);
        break;
      case MessageType.ModelDataChanged:
        this.handleModelDataChanged(data);
        break;
      case MessageType.ModelRowsInserted:
        this.handleModelRowsInserted(data);
        break;
      case MessageType.ModelRowsRemoved:
        this.handleModelRowsRemoved(data);
        break;
      case MessageType.DynamicObjectResponse:
        this.handleDynamicObjectResponse(data, pending);
        break;
      case MessageType.QMLMessage:
        this.handleQMLMessage(data);
        break;
      case MessageType.Error:
        this.handleError(data, messageId);
        break;
      case MessageType.TranslationFileNotFound:
        this.handleTranslationFileNotFound(data);
        break;
      case MessageType.FileTransferStart:
        this.handleFileTransferStart(data);
        break;
      case MessageType.FileTransferChunk:
        this.handleFileTransferChunk(data);
        break;
      case MessageType.FileTransferComplete:
        this.handleFileTransferComplete(data);
        break;
      case MessageType.FileTransferCancel:
        this.handleFileTransferCancel(data);
        break;
      case MessageType.FileTransferError:
        this.handleFileTransferError(data);
        break;
      case MessageType.FileChunkRequest:
        this.handleFileChunkRequest(data);
        break;
      case MessageType.FileReceived:
        this.handleFileReceived(data);
        break;
    }
  }

  private handlePing(): void {
    const message = this.createMessage(MessageType.Pong, Buffer.alloc(0));
    this.sendMessage(message);
  }

  private handleAuthenticationChallenge(data: Buffer): void {
    const stream = new QDataStream(data);
    this.authenticationSalt = stream.readByteArray() || Buffer.alloc(0);
    this.serverUuid = stream.readUuid();

    if (this.connectionOptions.password) {
      let clientUuid: Buffer | null = null;
      if (this.connectionOptions.uuid) {
        clientUuid = Buffer.from(this.connectionOptions.uuid, 'utf8').slice(0, 16);
      }

      const response = this.calculateAuthResponse(this.authenticationSalt, this.connectionOptions.password, clientUuid, this.serverUuid);
      const responseStream = new QDataStream();
      responseStream.writeByteArray(response);
      if (clientUuid) {
        responseStream.writeUuid(clientUuid);
      }

      const message = this.createMessage(MessageType.AuthenticationResponse, responseStream.getBuffer());
      this.sendMessage(message);

      this.connectionState = ConnectionState.Connected;
      this.emit('authenticated');
    } else {
      this.connectionState = ConnectionState.Connected;
      this.emit('authenticated');
    }
  }

  private calculateAuthResponse(salt: Buffer, password: string, clientUuid?: Buffer | null, serverUuid?: Buffer | null): Buffer {
    const hash = crypto.createHash('sha256');
    hash.update(salt);
    if (clientUuid && clientUuid.length > 0) {
      hash.update(clientUuid);
    }
    if (serverUuid && serverUuid.length > 0) {
      hash.update(serverUuid);
    }
    hash.update(password);
    return hash.digest();
  }

  private handlePropertyUpdate(data: Buffer): void {
    const stream = new QDataStream(data);
    const objectId = stream.readUInt32()!;
    const propertyName = stream.readString();
    const value = this.readValue(stream);

    if (this.propertyCache[objectId]) {
      this.propertyCache[objectId].set(propertyName!, value);
    }

    if (propertyName !== null) {
      const objectProperties = this.propertySubscriptions[objectId];
      if (objectProperties && objectProperties.has(propertyName)) {
        const callbacks = objectProperties.get(propertyName)!;
        for (const callback of callbacks) {
          callback(value);
        }
      }
    }

    this.emit('propertyUpdate', { objectId, propertyName, value });
  }

  private handleSignalEmit(data: Buffer): void {
    const stream = new QDataStream(data);
    const objectId = stream.readUInt32()!;
    const signalName = stream.readString();
    const paramCount = stream.readUInt32()!;
    const parameters: any[] = [];

    for (let i = 0; i < paramCount; i++) {
      parameters.push(this.readValue(stream));
    }

    if (signalName !== null) {
      const objectSignals = this.signalSubscriptions[objectId];
      if (objectSignals && objectSignals.has(signalName)) {
        const callbacks = objectSignals.get(signalName)!;
        for (const callback of callbacks) {
          callback(...parameters);
        }
      }
    }

    this.emit('signalEmit', { objectId, signalName, parameters });
  }

  private handleSignalSubscribe(data: Buffer): void {
    const stream = new QDataStream(data);
    const success = stream.readUInt8() !== 0;
    const objectId = stream.readUInt32();
    const signalName = stream.readString();

    if (success) {
      this.emit('signalSubscribed', { objectId, signalName });
    } else {
      const errorCode = stream.readUInt32();
      const errorMessage = stream.readString();
      const protocolError = this.createProtocolError(errorCode ?? ErrorCode.SubscriptionFailed, errorMessage || 'Subscription failed');
      this.emit('protocolError', protocolError);
    }
  }

  private handleSignalUnsubscribe(data: Buffer): void {
    const stream = new QDataStream(data);
    const success = stream.readUInt8() !== 0;
    const objectId = stream.readUInt32();
    const signalName = stream.readString();

    if (success) {
      this.emit('signalUnsubscribed', { objectId, signalName });
    } else {
      const errorCode = stream.readUInt32();
      const errorMessage = stream.readString();
      const protocolError = this.createProtocolError(errorCode ?? ErrorCode.UnsubscriptionFailed, errorMessage || 'Unsubscription failed');
      this.emit('protocolError', protocolError);
    }
  }

  private handlePropertySubscribe(data: Buffer): void {
    const stream = new QDataStream(data);
    const success = stream.readUInt8() !== 0;
    const objectId = stream.readUInt32();
    const propertyName = stream.readString();

    if (success) {
      this.emit('propertySubscribed', { objectId, propertyName });
    } else {
      const errorCode = stream.readUInt32();
      const errorMessage = stream.readString();
      const protocolError = this.createProtocolError(errorCode ?? ErrorCode.SubscriptionFailed, errorMessage || 'Property subscription failed');
      this.emit('propertyError', protocolError);
    }
  }

  private handlePropertyUnsubscribe(data: Buffer): void {
    const stream = new QDataStream(data);
    const success = stream.readUInt8() !== 0;
    const objectId = stream.readUInt32();
    const propertyName = stream.readString();

    if (success) {
      this.emit('propertyUnsubscribed', { objectId, propertyName });
    } else {
      const errorCode = stream.readUInt32();
      const errorMessage = stream.readString();
      const protocolError = this.createProtocolError(errorCode ?? ErrorCode.UnsubscriptionFailed, errorMessage || 'Property unsubscription failed');
      this.emit('propertyError', protocolError);
    }
  }

  private handleError(data: Buffer, messageId?: number): ProtocolError {
    const stream = new QDataStream(data);
    const errorCode = stream.readUInt32();
    const errorMessage = stream.readString();
    const optionalDetails = this.readValue(stream);

    const protocolError = this.createProtocolError(errorCode ?? ErrorCode.InternalError, errorMessage || '', optionalDetails);

    this.emit('protocolError', protocolError);
    this.updateConnectionStateForError(protocolError);

    return protocolError;
  }

  private createProtocolError(errorCode: number, errorMessage: string, details?: any): ProtocolError {
    const code = errorCode as ErrorCode;
    const message = errorMessage || ERROR_MESSAGES[code] || 'Unknown error';

    return {
      code,
      message,
      details,
      timestamp: Date.now(),
      isTransient: TRANSIENT_ERRORS.has(code),
      isFatal: FATAL_ERRORS.has(code),
      canRetry: this.isErrorRetryable(code)
    };
  }

  private isErrorRetryable(errorCode: ErrorCode): boolean {
    return errorCode === ErrorCode.ConnectionLost ||
           errorCode === ErrorCode.Timeout ||
           errorCode === ErrorCode.InternalError ||
           errorCode === ErrorCode.FileTransferError;
  }

  private updateConnectionStateForError(error: ProtocolError): void {
    if (error.isFatal) {
      this.connectionState = ConnectionState.Error;
      this.disconnect();
    } else if (error.isTransient && this.connectionState === ConnectionState.Connected) {
      this.connectionState = ConnectionState.Error;
    }
  }

  private writeValue(stream: QDataStream, value: any): void {
    if (value === null || value === undefined) {
      stream.writeUInt8(0);
    } else if (typeof value === 'boolean') {
      stream.writeUInt8(1);
      stream.writeUInt8(value ? 1 : 0);
    } else if (typeof value === 'number') {
      if (Number.isInteger(value) && value >= -2147483648 && value <= 2147483647) {
        stream.writeUInt8(2);
        stream.writeInt32(value);
      } else {
        stream.writeUInt8(3);
        stream.writeDouble(value);
      }
    } else if (typeof value === 'string') {
      stream.writeUInt8(4);
      stream.writeString(value);
    } else if (Buffer.isBuffer(value)) {
      stream.writeUInt8(5);
      stream.writeByteArray(value);
    } else if (Array.isArray(value)) {
      stream.writeUInt8(6);
      stream.writeUInt32(value.length);
      for (const item of value) {
        this.writeValue(stream, item);
      }
    } else if (typeof value === 'object') {
      stream.writeUInt8(7);
      const keys = Object.keys(value);
      stream.writeUInt32(keys.length);
      for (const key of keys) {
        stream.writeString(key);
        this.writeValue(stream, value[key]);
      }
    } else {
      stream.writeUInt8(0);
    }
  }

  private readValue(stream: QDataStream): any {
    const type = stream.readUInt8();

    switch (type) {
      case 0:
        return null;
      case 1:
        return stream.readUInt8() !== 0;
      case 2:
        return stream.readInt32();
      case 3:
        return stream.readDouble();
      case 4:
        return stream.readString();
      case 5:
        return stream.readByteArray();
      case 6:
        const length = stream.readUInt32()!;
        const arr: any[] = [];
        for (let i = 0; i < length; i++) {
          arr.push(this.readValue(stream));
        }
        return arr;
      case 7:
        const objLength = stream.readUInt32()!;
        const obj: any = {};
        for (let i = 0; i < objLength; i++) {
          const key = stream.readString();
          obj[key!] = this.readValue(stream);
        }
        return obj;
      default:
        return null;
    }
  }

  private translationCache: { [locale: string]: { data: Buffer; version: number; timestamp: number } } = {};

  async fetchTranslationFile(locale: string, force: boolean = false): Promise<Buffer> {
    const cached = this.translationCache[locale];
    if (!force && cached && (Date.now() - cached.timestamp) < 3600000) {
      return cached.data;
    }

    const stream = new QDataStream();
    stream.writeString(locale);
    stream.writeUInt8(force ? 1 : 0);

    const data = await this.sendRequest(MessageType.TranslationFileRequest, stream.getBuffer());
    return data as Buffer;
  }

  private handleTranslationFileResponse(data: Buffer, pending?: PendingRequest): void {
    const stream = new QDataStream(data);
    const locale = stream.readString()!;
    const version = stream.readUInt32()!;
    const translationData = stream.readByteArray()!;

    this.translationCache[locale] = {
      data: translationData,
      version,
      timestamp: Date.now()
    };

    this.emit('translationFileReceived', { locale, version, data: translationData });

    if (pending) {
      pending.resolve(translationData);
    }
  }

  private handleModelDataChanged(data: Buffer): void {
    const stream = new QDataStream(data);
    const objectId = stream.readUInt32()!;
    const topLeftRow = stream.readInt32()!;
    const topLeftCol = stream.readInt32()!;
    const bottomRightRow = stream.readInt32()!;
    const bottomRightCol = stream.readInt32()!;
    const rolesLength = stream.readUInt32()!;
    const roles: string[] = [];

    for (let i = 0; i < rolesLength; i++) {
      roles.push(stream.readString()!);
    }

    const change = {
      objectId,
      topLeft: { row: topLeftRow, column: topLeftCol },
      bottomRight: { row: bottomRightRow, column: bottomRightCol },
      roles
    };

    this.emit('modelDataChanged', change);
  }

  private handleModelRowsInserted(data: Buffer): void {
    const stream = new QDataStream(data);
    const objectId = stream.readUInt32()!;
    const parentRow = stream.readInt32()!;
    const parentCol = stream.readInt32()!;
    const start = stream.readInt32()!;
    const end = stream.readInt32()!;

    const insertion = {
      objectId,
      parent: { row: parentRow, column: parentCol },
      start,
      end
    };

    this.emit('modelRowsInserted', insertion);
  }

  private handleModelRowsRemoved(data: Buffer): void {
    const stream = new QDataStream(data);
    const objectId = stream.readUInt32()!;
    const parentRow = stream.readInt32()!;
    const parentCol = stream.readInt32()!;
    const start = stream.readInt32()!;
    const end = stream.readInt32()!;

    const removal = {
      objectId,
      parent: { row: parentRow, column: parentCol },
      start,
      end
    };

    this.emit('modelRowsRemoved', removal);
  }

  async acquireDynamicObject(objectName: string): Promise<any> {
    const stream = new QDataStream();
    stream.writeString(objectName);

    const data = await this.sendRequest(MessageType.DynamicObjectRequest, stream.getBuffer());
    return data;
  }

  private handleDynamicObjectResponse(data: Buffer, pending?: PendingRequest): void {
    const stream = new QDataStream(data);
    const objectName = stream.readString()!;
    const className = stream.readString()!;
    const propertyCount = stream.readUInt32()!;
    const methodCount = stream.readUInt32()!;
    const signalCount = stream.readUInt32()!;

    const properties: any[] = [];
    for (let i = 0; i < propertyCount; i++) {
      properties.push({
        name: stream.readString(),
        typeName: stream.readString(),
        readable: stream.readUInt8() !== 0,
        writable: stream.readUInt8() !== 0,
        notifySignal: stream.readString()
      });
    }

    const methods: any[] = [];
    for (let i = 0; i < methodCount; i++) {
      const methodName = stream.readString()!;
      const returnType = stream.readString()!;
      const paramCount = stream.readUInt32()!;
      const parameters: any[] = [];

      for (let j = 0; j < paramCount; j++) {
        parameters.push({
          name: stream.readString(),
          typeName: stream.readString()
        });
      }

      methods.push({ name: methodName, parameters, returnType });
    }

    const signals: any[] = [];
    for (let i = 0; i < signalCount; i++) {
      const signalName = stream.readString()!;
      const paramCount = stream.readUInt32()!;
      const parameters: any[] = [];

      for (let j = 0; j < paramCount; j++) {
        parameters.push({
          name: stream.readString(),
          typeName: stream.readString()
        });
      }

      signals.push({ name: signalName, parameters });
    }

    const dynamicObjectInfo = {
      name: objectName,
      className,
      properties,
      methods,
      signals
    };

    this.emit('dynamicObjectReceived', dynamicObjectInfo);

    if (pending) {
      pending.resolve(dynamicObjectInfo);
    }
  }

  private handleQMLMessage(data: Buffer): void {
    const stream = new QDataStream(data);
    const messageType = stream.readString()!;
    const payload = this.readValue(stream);

    this.emit('qmlMessage', { type: messageType, payload });
  }

  clearTranslationCache(): void {
    this.translationCache = {};
  }

  getTranslationCache(): { [locale: string]: { data: Buffer; version: number; timestamp: number } } {
    return { ...this.translationCache };
  }

  async reauthenticate(): Promise<void> {
    if (!this.connectionOptions.password) {
      throw new Error('No password available for reauthentication');
    }

    this.connectionState = ConnectionState.Authenticating;

    let clientUuid: Buffer | null = null;
    if (this.connectionOptions.uuid) {
      clientUuid = Buffer.from(this.connectionOptions.uuid, 'utf8').slice(0, 16);
    }

    const response = this.calculateAuthResponse(
      this.authenticationSalt,
      this.connectionOptions.password,
      clientUuid,
      this.serverUuid
    );

    const responseStream = new QDataStream();
    responseStream.writeByteArray(response);
    if (clientUuid) {
      responseStream.writeUuid(clientUuid);
    }

    const message = this.createMessage(MessageType.AuthenticationResponse, responseStream.getBuffer());
    this.sendMessage(message);

    this.connectionState = ConnectionState.Connected;
    this.emit('authenticated');
  }

  triggerNeedPassword(): void {
    this.emit('needPassword');
  }

  triggerWrongPassword(): void {
    this.emit('wrongPassword');
  }

  triggerConsoleAPIVersion(version: number): void {
    this.emit('consoleAPIVersion', { version });
  }

  triggerPasswordChallenge(challenge: any): void {
    this.emit('passwordChallenge', challenge);
  }

  setLegacyTranslationMode(enabled: boolean): void {
    this.legacyTranslationMode = enabled;
    this.emit('legacyTranslationModeChanged', enabled);
  }

  isLegacyTranslationMode(): boolean {
    return this.legacyTranslationMode;
  }

  private handleTranslationFileNotFound(data: Buffer): void {
    const stream = new QDataStream(data);
    const locale = stream.readString();
    const version = stream.readUInt32();

    this.emit('translationFileNotFound', { locale, version });
  }

  async fetchTranslationFileLegacy(locale: string, force: boolean = false): Promise<Buffer | null> {
    const stream = new QDataStream();
    stream.writeString(locale);
    stream.writeUInt8(force ? 1 : 0);

    try {
      const data = await this.sendRequest(MessageType.TranslationFileRequest, stream.getBuffer());
      return data as Buffer;
    } catch (error: any) {
      if (error.code === ErrorCode.ObjectNotFound) {
        this.emit('translationFileNotFound', { locale });
        return null;
      }
      throw error;
    }
  }

  receiveStartFileUpload(fileId: number, fileSize: number, filename: string, priority: number = 0): void {
    const transferInfo: FileTransferInfo = {
      transferId: fileId,
      filename,
      totalSize: fileSize,
      transferred: 0,
      status: FileTransferStatus.InProgress
    };

    this.activeFileTransfers.set(fileId, transferInfo);
    this.emit('fileTransferStarted', transferInfo);

    const stream = new QDataStream();
    stream.writeUInt32(fileId);
    stream.writeUInt8(1);
    this.sendMessage(this.createMessage(MessageType.FileTransferStart, stream.getBuffer()));
  }

  receiveFileChunk(fileId: number, chunk: Buffer): void {
    const transferInfo = this.activeFileTransfers.get(fileId);
    if (!transferInfo || transferInfo.status !== FileTransferStatus.InProgress) {
      return;
    }

    transferInfo.transferred += chunk.length;

    const progress: FileTransferProgress = {
      transferId: fileId,
      filename: transferInfo.filename,
      transferred: transferInfo.transferred,
      total: transferInfo.totalSize,
      percentage: (transferInfo.transferred / transferInfo.totalSize) * 100
    };

    this.emit('fileTransferProgress', progress);

    if (transferInfo.transferred >= transferInfo.totalSize) {
      this.finishReceiveFile(fileId);
    }
  }

  finishReceiveFile(fileId: number): void {
    const transferInfo = this.activeFileTransfers.get(fileId);
    if (!transferInfo) {
      return;
    }

    transferInfo.status = FileTransferStatus.Completed;
    this.sendFileReceived(fileId);
    this.emit('fileTransferCompleted', transferInfo);
  }

  receiveCancelFileTransfer(fileId: number): void {
    const transferInfo = this.activeFileTransfers.get(fileId);
    if (!transferInfo) {
      return;
    }

    transferInfo.status = FileTransferStatus.Cancelled;
    this.activeFileTransfers.delete(fileId);
    this.emit('fileTransferCancelled', { transferId: fileId });
  }

  receivePing(pingId: number): void {
    const pongStream = new QDataStream();
    pongStream.writeUInt32(pingId);
    this.sendMessage(this.createMessage(MessageType.Pong, pongStream.getBuffer()));
  }

  startFileUpload(filename: string, data: Buffer, priority: number = 0, onProgress?: (progress: FileTransferProgress) => void): number {
    const transferId = Math.floor(Math.random() * 100000);

    if (onProgress) {
      this.fileTransferProgressCallbacks.set(transferId, onProgress);
    }

    const transferInfo: FileTransferInfo = {
      transferId,
      filename,
      totalSize: data.length,
      transferred: 0,
      status: FileTransferStatus.InProgress
    };

    this.activeFileTransfers.set(transferId, transferInfo);

    const stream = new QDataStream();
    stream.writeUInt32(transferId);
    stream.writeUInt32(data.length);
    stream.writeString(filename);
    stream.writeUInt32(priority);

    this.sendMessage(this.createMessage(MessageType.FileTransferStart, stream.getBuffer()));

    this.sendFileChunks(transferId, data);

    return transferId;
  }

  private sendFileChunks(transferId: number, data: Buffer): void {
    const CHUNK_SIZE = 1048576;
    let offset = 0;

    const sendNextChunk = () => {
      if (offset >= data.length) {
        this.finishReceiveFile(transferId);
        return;
      }

      const chunkSize = Math.min(CHUNK_SIZE, data.length - offset);
      const chunk = data.subarray(offset, offset + chunkSize);

      const stream = new QDataStream();
      stream.writeUInt32(transferId);
      stream.writeByteArray(chunk);

      this.sendMessage(this.createMessage(MessageType.FileTransferChunk, stream.getBuffer()));

      const transferInfo = this.activeFileTransfers.get(transferId);
      if (transferInfo) {
        transferInfo.transferred += chunkSize;

        const progress: FileTransferProgress = {
          transferId,
          filename: transferInfo.filename,
          transferred: transferInfo.transferred,
          total: transferInfo.totalSize,
          percentage: (transferInfo.transferred / transferInfo.totalSize) * 100
        };

        this.emit('fileTransferProgress', progress);

        const progressCallback = this.fileTransferProgressCallbacks.get(transferId);
        if (progressCallback) {
          progressCallback(progress);
        }
      }

      offset += chunkSize;
      setTimeout(sendNextChunk, 10);
    };

    sendNextChunk();
  }

  requestFileChunk(transferId: number, offset: number, chunkSize: number): void {
    const stream = new QDataStream();
    stream.writeUInt32(transferId);
    stream.writeUInt32(offset);
    stream.writeUInt32(chunkSize);

    this.sendMessage(this.createMessage(MessageType.FileChunkRequest, stream.getBuffer()));
  }

  sendFileReceived(transferId: number): void {
    const stream = new QDataStream();
    stream.writeUInt32(transferId);

    this.sendMessage(this.createMessage(MessageType.FileReceived, stream.getBuffer()));

    this.fileTransferProgressCallbacks.delete(transferId);
  }

  sendFileTransferFailed(transferId: number, errorMessage: string): void {
    const stream = new QDataStream();
    stream.writeUInt32(transferId);
    stream.writeString(errorMessage);

    this.sendMessage(this.createMessage(MessageType.FileTransferError, stream.getBuffer()));

    const transferInfo = this.activeFileTransfers.get(transferId);
    if (transferInfo) {
      transferInfo.status = FileTransferStatus.Failed;
      this.activeFileTransfers.delete(transferId);
    }

    this.fileTransferProgressCallbacks.delete(transferId);
    this.emit('fileTransferFailed', { transferId, error: errorMessage });
  }

  private handleFileTransferStart(data: Buffer): void {
    const stream = new QDataStream(data);
    const transferId = stream.readUInt32();
    const fileSize = stream.readUInt32();
    const filename = stream.readString();
    const priority = stream.readUInt32();

    if (transferId !== null && fileSize !== null && filename !== null && priority !== null) {
      this.receiveStartFileUpload(transferId, fileSize, filename, priority);
    }
  }

  private handleFileTransferChunk(data: Buffer): void {
    const stream = new QDataStream(data);
    const transferId = stream.readUInt32();
    const chunk = stream.readByteArray();

    if (transferId !== null && chunk) {
      this.receiveFileChunk(transferId, chunk);
    }
  }

  private handleFileTransferComplete(data: Buffer): void {
    const stream = new QDataStream(data);
    const transferId = stream.readUInt32();

    if (transferId !== null) {
      this.finishReceiveFile(transferId);
    }
  }

  private handleFileTransferCancel(data: Buffer): void {
    const stream = new QDataStream(data);
    const transferId = stream.readUInt32();

    if (transferId !== null) {
      this.receiveCancelFileTransfer(transferId);
    }
  }

  private handleFileTransferError(data: Buffer): void {
    const stream = new QDataStream(data);
    const transferId = stream.readUInt32();
    const errorMessage = stream.readString();

    if (transferId !== null) {
      const transferInfo = this.activeFileTransfers.get(transferId);
      if (transferInfo) {
        transferInfo.status = FileTransferStatus.Failed;
        this.activeFileTransfers.delete(transferId);
      }

      this.fileTransferProgressCallbacks.delete(transferId);
      this.emit('fileTransferFailed', { transferId, error: errorMessage });
    }
  }

  private handleFileChunkRequest(data: Buffer): void {
    const stream = new QDataStream(data);
    const transferId = stream.readUInt32();
    const offset = stream.readUInt32();
    const chunkSize = stream.readUInt32();

    this.emit('fileChunkRequested', { transferId, offset, chunkSize });
  }

  private handleFileReceived(data: Buffer): void {
    const stream = new QDataStream(data);
    const transferId = stream.readUInt32();

    if (transferId !== null) {
      const transferInfo = this.activeFileTransfers.get(transferId);
      if (transferInfo) {
        transferInfo.status = FileTransferStatus.Completed;
        this.activeFileTransfers.delete(transferId);
      }

      this.fileTransferProgressCallbacks.delete(transferId);
      this.emit('fileReceived', { transferId });
    }
  }

  getActiveFileTransfer(transferId: number): FileTransferInfo | undefined {
    return this.activeFileTransfers.get(transferId);
  }

  getAllActiveFileTransfers(): FileTransferInfo[] {
    return Array.from(this.activeFileTransfers.values());
  }

  cancelFileTransfer(transferId: number): void {
    const stream = new QDataStream();
    stream.writeUInt32(transferId);
    this.sendMessage(this.createMessage(MessageType.FileTransferCancel, stream.getBuffer()));

    this.receiveCancelFileTransfer(transferId);
  }
}