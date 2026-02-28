import { QDataStream } from './qdatastream';
import { QuickQProtocol } from './quickq-protocol';

const CHUNK_SIZE = 1048576;

export interface FileTransferOptions {
  filename: string;
  priority?: number;
  onProgress?: (transferred: number, total: number) => void;
}

export interface FileUploadOptions extends FileTransferOptions {
  data: Buffer;
}

export interface FileDownloadOptions {
  fileId: number;
  filename: string;
  onProgress?: (transferred: number, total: number) => void;
}

export class ChunkedFileTransfer {
  private protocol: QuickQProtocol;
  private pendingTransfers: Map<number, FileTransferContext> = new Map();
  private transferIdCounter: number = 0;
  private requestQueue: ChunkRequest[] = [];
  private processingQueue: boolean = false;
  private heartbeatInterval: number = 30;
  private heartbeatTimeout: number = 60;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private lastPingTime: number = 0;

  constructor(protocol: QuickQProtocol) {
    this.protocol = protocol;
    this.setupHandlers();
  }

  private setupHandlers(): void {
    this.protocol.on('signalEmit', (data: any) => {
      if (data.signalName === 'fileChunkReceived') {
        this.handleChunkReceived(data);
      }
    });
  }

  async uploadFile(options: FileUploadOptions): Promise<number> {
    return new Promise((resolve, reject) => {
      const transferId = this.transferIdCounter++;
      const { data, filename, priority = 0, onProgress } = options;
      const totalSize = data.length;

      const context: FileTransferContext = {
        transferId,
        filename,
        totalSize,
        transferred: 0,
        data,
        resolve,
        reject,
        onProgress
      };

      this.pendingTransfers.set(transferId, context);

      this.startUpload(context, priority);
    });
  }

  async downloadFile(options: FileDownloadOptions): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const { fileId, filename, onProgress } = options;

      const context: FileTransferContext = {
        transferId: fileId,
        filename,
        totalSize: 0,
        transferred: 0,
        data: Buffer.alloc(0),
        resolve,
        reject,
        onProgress
      };

      this.pendingTransfers.set(fileId, context);

      this.startDownload(context);
    });
  }

  private async startUpload(context: FileTransferContext, priority: number): Promise<void> {
    try {
      await this.protocol.sendMethodCall(0, 'receiveStartFileUpload', [
        context.transferId,
        context.totalSize,
        context.filename,
        priority
      ]);

      this.sendNextChunk(context);
    } catch (error) {
      context.reject(error);
      this.pendingTransfers.delete(context.transferId);
    }
  }

  private sendNextChunk(context: FileTransferContext): void {
    if (context.transferred >= context.totalSize) {
      context.resolve(context.transferId);
      this.pendingTransfers.delete(context.transferId);
      return;
    }

    const chunkSize = Math.min(CHUNK_SIZE, context.totalSize - context.transferred);
    const chunk = context.data.subarray(context.transferred, context.transferred + chunkSize);

    this.protocol.sendMethodCall(0, 'receiveFileChunk', [
      context.transferId,
      chunk
    ]).then(() => {
      context.transferred += chunkSize;

      if (context.onProgress) {
        context.onProgress(context.transferred, context.totalSize);
      }

      this.sendNextChunk(context);
    }).catch((error) => {
      context.reject(error);
      this.pendingTransfers.delete(context.transferId);
    });
  }

  async requestChunk(transferId: number, offset: number, chunkSize: number, priority: number = 1.0): Promise<void> {
    const requestId = this.transferIdCounter++;

    this.enqueueChunkRequest({
      transferId,
      offset,
      chunkSize,
      requestId,
      priority,
      timestamp: Date.now(),
      retryCount: 0
    });
  }

  private startDownload(context: FileTransferContext): void {
    this.protocol.sendMethodCall(0, 'requestStartFileUpload', [
      context.filename,
      -1
    ]);
  }

  private handleChunkReceived(data: any): void {
    const { parameters } = data;
    const [fileId, chunk] = parameters;

    const context = this.pendingTransfers.get(fileId);
    if (!context) {
      return;
    }

    context.data = Buffer.concat([context.data, chunk]);
    context.transferred += chunk.length;

    if (context.onProgress) {
      context.onProgress(context.transferred, context.totalSize);
    }

    if (chunk.length < CHUNK_SIZE) {
      context.resolve(context.data);
      this.pendingTransfers.delete(fileId);
    }
  }

  cancelTransfer(transferId: number): void {
    const context = this.pendingTransfers.get(transferId);
    if (context) {
      context.reject(new Error('Transfer cancelled'));
      this.pendingTransfers.delete(transferId);
    }
  }

  setHeartbeatInterval(interval: number): void {
    this.heartbeatInterval = interval;
    if (this.heartbeatTimer) {
      this.stopHeartbeat();
      this.startHeartbeat();
    }
  }

  setHeartbeatTimeout(timeout: number): void {
    this.heartbeatTimeout = timeout;
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
    }
    this.heartbeatTimer = setInterval(() => {
      this.sendHeartbeat();
    }, this.heartbeatInterval * 1000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private async sendHeartbeat(): Promise<void> {
    try {
      const now = Date.now();
      await this.protocol.sendMethodCall(0, 'receivePing', [now]);
      this.lastPingTime = now;
    } catch (error) {
      console.error('Failed to send heartbeat:', error);
    }
  }

  async receiveStartHeartbeat(interval: number, timeout: number): Promise<void> {
    this.heartbeatInterval = interval;
    this.heartbeatTimeout = timeout;
    this.startHeartbeat();
  }

  private async checkFileTransferRequests(): Promise<void> {
    if (this.processingQueue || this.requestQueue.length === 0) {
      return;
    }

    this.processingQueue = true;

    while (this.requestQueue.length > 0) {
      const request = this.requestQueue.shift()!;
      await this.processChunkRequest(request);
    }

    this.processingQueue = false;
  }

  private async processChunkRequest(request: ChunkRequest): Promise<void> {
    try {
      await this.protocol.sendMethodCall(0, 'fileChunkRequest', [
        request.transferId,
        request.offset,
        request.chunkSize,
        request.requestId
      ]);
    } catch (error) {
      console.error(`Failed to process chunk request for transfer ${request.transferId}:`, error);
      if (request.retryCount < 3) {
        request.retryCount++;
        this.requestQueue.unshift(request);
      }
    }
  }

  private enqueueChunkRequest(request: ChunkRequest): void {
    this.requestQueue.push(request);
    this.sortRequestQueue();
    setImmediate(() => this.checkFileTransferRequests());
  }

  private sortRequestQueue(): void {
    this.requestQueue.sort((a, b) => {
      if (a.priority !== b.priority) {
        return b.priority - a.priority;
      }
      return a.timestamp - b.timestamp;
    });
  }

  destroy(): void {
    this.stopHeartbeat();
    this.requestQueue = [];
    this.pendingTransfers.clear();
  }
}

interface FileTransferContext {
  transferId: number;
  filename: string;
  totalSize: number;
  transferred: number;
  data: Buffer;
  resolve: (value: any) => void;
  reject: (reason?: any) => void;
  onProgress?: (transferred: number, total: number) => void;
}

interface ChunkRequest {
  transferId: number;
  offset: number;
  chunkSize: number;
  requestId: number;
  priority: number;
  timestamp: number;
  retryCount: number;
}