import { QuickQProtocol } from '../protocol/quickq-protocol';
import { MessageType, ObjectType, Variant } from '../types';
import { DynamicReplica, DynamicReplicaFactory } from './dynamic-replica';
import { ReplicaModel, TreeReplicaModel } from './replica-model';

export enum ProxyState {
  Disconnected = 0,
  Connecting = 1,
  Connected = 2,
  Error = 3,
  Reconnecting = 4
}

export class ConcreteReplicaModel extends ReplicaModel {
  constructor(objectId: number, protocol: QuickQProtocol) {
    super(objectId, protocol);
  }
}

export class ConcreteTreeReplicaModel extends TreeReplicaModel {
  constructor(objectId: number, protocol: QuickQProtocol) {
    super(objectId, protocol);
  }
}

export class RemoteObjectProxy {
  protected protocol: QuickQProtocol | null = null;
  protected objectName: string;
  protected _objectId: number | null = null;
  protected _connected: boolean = false;
  protected _objectType: ObjectType = ObjectType.Playback;
  protected _modelType: number = 0;
  protected _state: ProxyState = ProxyState.Disconnected;
  protected dynamicReplica: DynamicReplica | null = null;
  protected modelReplica: ReplicaModel | null = null;
  protected dynamicPtr: number = 0;
  protected modelPtr: number = 0;
  protected retryAttempts: number = 0;
  protected maxRetryAttempts: number = 3;
  protected retryDelay: number = 1000;
  protected connectedCallbacks: Set<(connected: boolean) => void> = new Set();
  protected objectTypeCallbacks: Set<(type: ObjectType) => void> = new Set();
  protected modelTypeCallbacks: Set<(type: number) => void> = new Set();
  protected stateCallbacks: Set<(oldState: number, newState: number) => void> = new Set();

  constructor(objectName: string) {
    this.objectName = objectName;
  }

  connectRemoting(): void {
    if (!this.protocol) {
      throw new Error('Protocol not set. Call setProtocol first.');
    }

    const oldState = this._state;
    this._state = ProxyState.Connecting;
    this.stateCallbacks.forEach(cb => cb(oldState, this._state));

    try {
      this.protocol.on('connected', this.handleProtocolConnected.bind(this));
      this.protocol.on('disconnected', this.handleProtocolDisconnected.bind(this));
      this.protocol.on('error', this.handleProtocolError.bind(this));

      if ((this.protocol as any).connectionState === 3) {
        this.handleProtocolConnected();
      }
    } catch (error) {
      this._state = ProxyState.Error;
      this.stateCallbacks.forEach(cb => cb(ProxyState.Connecting, this._state));
      throw error;
    }
  }

  disconnectRemoting(): void {
    const oldState = this._state;
    this._state = ProxyState.Disconnected;
    this.stateCallbacks.forEach(cb => cb(oldState, this._state));

    if (this.dynamicReplica) {
      DynamicReplicaFactory.releaseReplica(this.dynamicReplica);
      this.dynamicReplica = null;
    }

    if (this.modelReplica) {
      this.modelReplica.destroy();
      this.modelReplica = null;
    }

    if (this.protocol) {
      this.protocol.off('connected', this.handleProtocolConnected.bind(this));
      this.protocol.off('disconnected', this.handleProtocolDisconnected.bind(this));
      this.protocol.off('error', this.handleProtocolError.bind(this));
    }

    this._connected = false;
    this.connectedCallbacks.forEach(cb => cb(false));
  }

  async connectDynamic(objectName: string): Promise<DynamicReplica> {
    if (!this.protocol) {
      throw new Error('Protocol not set');
    }

    try {
      this.dynamicReplica = await DynamicReplicaFactory.createReplica(objectName);
      this.dynamicPtr = this.dynamicReplica.getObjectId();

      if (this.dynamicReplica.isInitialized()) {
        this.dynamicConnected(this.dynamicPtr);
      }

      return this.dynamicReplica;
    } catch (error) {
      console.error(`Failed to connect dynamic replica for ${objectName}:`, error);
      throw error;
    }
  }

  async connectModel(modelType: number): Promise<ReplicaModel> {
    if (!this.protocol) {
      throw new Error('Protocol not set');
    }

    const objectId = this._objectId || this.modelPtr;
    
    if (modelType === 0) {
      this.modelReplica = new ConcreteReplicaModel(objectId, this.protocol);
    } else if (modelType === 1) {
      this.modelReplica = new ConcreteTreeReplicaModel(objectId, this.protocol);
    } else {
      throw new Error(`Unknown model type: ${modelType}`);
    }

    this._modelType = modelType;
    this.modelTypeCallbacks.forEach(cb => cb(modelType));

    if (this.modelReplica) {
      this.modelReplica.setInitialized(true);
      this.modelConnected(objectId);
    }

    return this.modelReplica!;
  }

  connectedChanged(connected: boolean): void {
    const oldConnected = this._connected;
    this._connected = connected;

    if (oldConnected !== connected) {
      this.connectedCallbacks.forEach(cb => cb(connected));
    }
  }

  objectTypeChanged(type: ObjectType): void {
    const oldType = this._objectType;
    this._objectType = type;

    if (oldType !== type) {
      this.objectTypeCallbacks.forEach(cb => cb(type));
    }
  }

  modelTypeChanged(type: number): void {
    const oldType = this._modelType;
    this._modelType = type;

    if (oldType !== type) {
      this.modelTypeCallbacks.forEach(cb => cb(type));
    }
  }

  setObjectType(type: ObjectType): void {
    this._objectType = type;
    this.objectTypeChanged(type);
  }

  setModelType(type: number): void {
    this._modelType = type;
    this.modelTypeChanged(type);
  }

  dynamicConnected(ptr: number): void {
    this.dynamicPtr = ptr;
    this._connected = true;
    this.connectedChanged(true);
    this.emitConnectionUpdate(ptr);
  }

  modelConnected(ptr: number): void {
    this.modelPtr = ptr;
    this._connected = true;
    this.connectedChanged(true);
    this.emitConnectionUpdate(ptr);
  }

  updateConnected(ptr: number): void {
    if (ptr === this.dynamicPtr) {
      this._connected = true;
      this.connectedChanged(true);
    } else if (ptr === this.modelPtr) {
      this._connected = true;
      this.connectedChanged(true);
    }
  }

  sendRemoteDynamicPtr(ptr: number): void {
    if (!this.protocol) {
      throw new Error('Protocol not set');
    }

    this.dynamicPtr = ptr;

    const QDataStream = require('../protocol/qdatastream').QDataStream;
    const stream = new QDataStream();
    stream.writeUInt32(ptr);
    stream.writeString(this.objectName);

    this.protocol.sendRequest(MessageType.DynamicObjectRequest, stream.getBuffer()).catch(err => {
      console.error('Failed to send remote dynamic ptr:', err);
    });
  }

  retry(): void {
    if (this.retryAttempts >= this.maxRetryAttempts) {
      console.error('Max retry attempts reached');
      return;
    }

    this.retryAttempts++;
    const delay = this.retryDelay * Math.pow(2, this.retryAttempts - 1);

    const oldState = this._state;
    this._state = ProxyState.Reconnecting;
    this.stateCallbacks.forEach(cb => cb(oldState, this._state));

    setTimeout(() => {
      if (!this._connected) {
        this.connectRemoting();
      }
    }, delay);
  }

  stateChanged(oldState: number, newState: number): void {
    const oldProxyState = this._state;
    this._state = newState as ProxyState;
    this.stateCallbacks.forEach(cb => cb(oldProxyState, this._state));
  }

  setProtocol(protocol: QuickQProtocol): void {
    this.protocol = protocol;
    DynamicReplicaFactory.initialize(protocol);
  }

  getProtocol(): QuickQProtocol | null {
    return this.protocol;
  }

  get objectId(): number | null {
    return this._objectId;
  }

  set objectId(id: number | null) {
    this._objectId = id;
  }

  get connected(): boolean {
    return this._connected;
  }

  get objectType(): ObjectType {
    return this._objectType;
  }

  get modelType(): number {
    return this._modelType;
  }

  get state(): ProxyState {
    return this._state;
  }

  get proxyObjectName(): string {
    return this.objectName;
  }

  getDynamicReplica(): DynamicReplica | null {
    return this.dynamicReplica;
  }

  getModelReplica(): ReplicaModel | null {
    return this.modelReplica;
  }

  onConnectedChanged(callback: (connected: boolean) => void): void {
    this.connectedCallbacks.add(callback);
  }

  offConnectedChanged(callback: (connected: boolean) => void): void {
    this.connectedCallbacks.delete(callback);
  }

  onObjectTypeChanged(callback: (type: ObjectType) => void): void {
    this.objectTypeCallbacks.add(callback);
  }

  offObjectTypeChanged(callback: (type: ObjectType) => void): void {
    this.objectTypeCallbacks.delete(callback);
  }

  onModelTypeChanged(callback: (type: number) => void): void {
    this.modelTypeCallbacks.add(callback);
  }

  offModelTypeChanged(callback: (type: number) => void): void {
    this.modelTypeCallbacks.delete(callback);
  }

  onStateChanged(callback: (oldState: number, newState: number) => void): void {
    this.stateCallbacks.add(callback);
  }

  offStateChanged(callback: (oldState: number, newState: number) => void): void {
    this.stateCallbacks.delete(callback);
  }

  setMaxRetryAttempts(maxAttempts: number): void {
    this.maxRetryAttempts = maxAttempts;
  }

  setRetryDelay(delay: number): void {
    this.retryDelay = delay;
  }

  resetRetryAttempts(): void {
    this.retryAttempts = 0;
  }

  destroy(): void {
    this.disconnectRemoting();
    this.connectedCallbacks.clear();
    this.objectTypeCallbacks.clear();
    this.modelTypeCallbacks.clear();
    this.stateCallbacks.clear();
  }

  private handleProtocolConnected(): void {
    const oldState = this._state;
    this._state = ProxyState.Connected;
    this.stateCallbacks.forEach(cb => cb(oldState, this._state));
    this.connectedChanged(true);
  }

  private handleProtocolDisconnected(): void {
    const oldState = this._state;
    this._state = ProxyState.Disconnected;
    this.stateCallbacks.forEach(cb => cb(oldState, this._state));
    this.connectedChanged(false);
  }

  private handleProtocolError(error: Error): void {
    const oldState = this._state;
    this._state = ProxyState.Error;
    this.stateCallbacks.forEach(cb => cb(oldState, this._state));
    console.error('RemoteObjectProxy protocol error:', error);
  }

  private emitConnectionUpdate(ptr: number): void {
    if (this.protocol) {
      this.protocol.emit('remoteObjectConnected', { ptr, objectName: this.objectName });
    }
  }
}

export class RemoteObjectProxyFactory {
  private static proxies: Map<string, RemoteObjectProxy> = new Map();
  private static protocol: QuickQProtocol | null = null;

  static initialize(protocol: QuickQProtocol): void {
    this.protocol = protocol;
    DynamicReplicaFactory.initialize(protocol);
  }

  static createProxy(objectName: string): RemoteObjectProxy {
    const proxy = new RemoteObjectProxy(objectName);
    
    if (this.protocol) {
      proxy.setProtocol(this.protocol);
    }

    this.proxies.set(objectName, proxy);
    return proxy;
  }

  static getProxy(objectName: string): RemoteObjectProxy | undefined {
    return this.proxies.get(objectName);
  }

  static releaseProxy(proxy: RemoteObjectProxy): void {
    const name = proxy.proxyObjectName;
    proxy.destroy();
    this.proxies.delete(name);
  }

  static releaseAllProxies(): void {
    for (const proxy of this.proxies.values()) {
      proxy.destroy();
    }
    this.proxies.clear();
  }

  static getProxyCount(): number {
    return this.proxies.size;
  }

  static getAllProxies(): RemoteObjectProxy[] {
    return Array.from(this.proxies.values());
  }
}
