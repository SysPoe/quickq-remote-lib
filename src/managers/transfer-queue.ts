export interface Transfer {
  id: string;
  filename: string;
  type: 'upload' | 'download';
  priority: number;
  size: number;
  transferred: number;
  startTime: number;
  endTime?: number;
  status: 'pending' | 'transferring' | 'completed' | 'failed' | 'cancelled';
  error?: string;
  retryCount: number;
  maxRetries: number;
  chunkSize: number;
  chunks: { number: number; received: boolean }[];
}

export interface TransferStatistics {
  id: string;
  filename: string;
  type: 'upload' | 'download';
  priority: number;
  status: 'pending' | 'transferring' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  transferRate: number;
  eta: number;
  elapsedTime: number;
  transferredBytes: number;
  totalBytes: number;
}

export interface TransferProgressCallback {
  (stats: TransferStatistics): void;
}

export interface TransferCompleteCallback {
  (transfer: Transfer): void;
}

export class TransferQueue {
  private queue: Transfer[] = [];
  private active: Map<string, Transfer> = new Map();
  private maxConcurrent: number = 3;
  private chunkSize: number = 1048576;
  private maxRetries: number = 3;
  private progressCallbacks: Map<string, TransferProgressCallback[]> = new Map();
  private completeCallbacks: Map<string, TransferCompleteCallback[]> = new Map();
  private processTimer: NodeJS.Timeout | null = null;
  private privateTransferFunction: (
    filename: string,
    priority: number,
    onProgress?: (transferred: number, total: number) => void
  ) => Promise<void>;

  constructor(transferFunction: (
    filename: string,
    priority: number,
    onProgress?: (transferred: number, total: number) => void
  ) => Promise<void>) {
    this.privateTransferFunction = transferFunction;
    this.startProcessing();
  }

  private startProcessing(): void {
    if (this.processTimer) {
      clearInterval(this.processTimer);
    }

    this.processTimer = setInterval(() => {
      this.processQueue();
    }, 100);
  }

  private stopProcessing(): void {
    if (this.processTimer) {
      clearInterval(this.processTimer);
      this.processTimer = null;
    }
  }

  async upload(filename: string, data: Buffer, priority: number = 1.0): Promise<Transfer> {
    const transfer: Transfer = {
      id: this.generateTransferId(),
      filename,
      type: 'upload',
      priority,
      size: data.length,
      transferred: 0,
      startTime: Date.now(),
      status: 'pending',
      retryCount: 0,
      maxRetries: this.maxRetries,
      chunkSize: this.chunkSize,
      chunks: this.calculateChunks(data.length)
    };

    this.queue.push(transfer);
    this.sortQueue();

    return transfer;
  }

  async download(filename: string, size: number, priority: number = 1.0): Promise<Transfer> {
    const transfer: Transfer = {
      id: this.generateTransferId(),
      filename,
      type: 'download',
      priority,
      size,
      transferred: 0,
      startTime: Date.now(),
      status: 'pending',
      retryCount: 0,
      maxRetries: this.maxRetries,
      chunkSize: this.chunkSize,
      chunks: this.calculateChunks(size)
    };

    this.queue.push(transfer);
    this.sortQueue();

    return transfer;
  }

  private calculateChunks(totalSize: number): { number: number; received: boolean }[] {
    const chunks: { number: number; received: boolean }[] = [];
    const numChunks = Math.ceil(totalSize / this.chunkSize);

    for (let i = 0; i < numChunks; i++) {
      chunks.push({
        number: i,
        received: false
      });
    }

    return chunks;
  }

  private sortQueue(): void {
    this.queue.sort((a, b) => {
      if (a.priority !== b.priority) {
        return b.priority - a.priority;
      }
      return a.startTime - b.startTime;
    });
  }

  private async processQueue(): Promise<void> {
    if (this.active.size >= this.maxConcurrent || this.queue.length === 0) {
      return;
    }

    const transfer = this.queue.shift()!;
    this.active.set(transfer.id, transfer);

    this.executeTransfer(transfer);
  }

  private async executeTransfer(transfer: Transfer): Promise<void> {
    transfer.status = 'transferring';
    this.notifyProgress(transfer);

    try {
      await this.privateTransferFunction(
        transfer.filename,
        transfer.priority,
        (transferred, total) => {
          transfer.transferred = transferred;
          this.notifyProgress(transfer);
        }
      );

      transfer.status = 'completed';
      transfer.endTime = Date.now();
      this.active.delete(transfer.id);
      this.notifyComplete(transfer);

    } catch (error) {
      transfer.retryCount++;

      if (transfer.retryCount < transfer.maxRetries) {
        transfer.status = 'pending';
        this.active.delete(transfer.id);
        this.queue.unshift(transfer);
        console.log(`Transfer ${transfer.id} failed, retrying (${transfer.retryCount}/${transfer.maxRetries})`);
      } else {
        transfer.status = 'failed';
        transfer.error = (error as Error).message;
        transfer.endTime = Date.now();
        this.active.delete(transfer.id);
        this.notifyComplete(transfer);
      }
    }

    this.notifyProgress(transfer);
  }

  private generateTransferId(): string {
    return `transfer_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  cancelTransfer(transferId: string): boolean {
    const activeTransfer = this.active.get(transferId);
    if (activeTransfer) {
      activeTransfer.status = 'cancelled';
      activeTransfer.endTime = Date.now();
      this.active.delete(transferId);
      this.notifyComplete(activeTransfer);
      return true;
    }

    const queuedIndex = this.queue.findIndex(t => t.id === transferId);
    if (queuedIndex >= 0) {
      const transfer = this.queue.splice(queuedIndex, 1)[0];
      transfer.status = 'cancelled';
      transfer.endTime = Date.now();
      this.notifyComplete(transfer);
      return true;
    }

    return false;
  }

  pauseTransfer(transferId: string): boolean {
    const activeTransfer = this.active.get(transferId);
    if (activeTransfer) {
      activeTransfer.status = 'pending';
      this.active.delete(transferId);
      this.queue.unshift(activeTransfer);
      return true;
    }

    return false;
  }

  resumeTransfer(transferId: string): boolean {
    const queuedTransfer = this.queue.find(t => t.id === transferId);
    if (queuedTransfer && queuedTransfer.status === 'pending') {
      this.sortQueue();
      return true;
    }

    return false;
  }

  getTransfer(transferId: string): Transfer | undefined {
    const activeTransfer = this.active.get(transferId);
    if (activeTransfer) return activeTransfer;

    return this.queue.find(t => t.id === transferId);
  }

  getAllTransfers(): Transfer[] {
    return [...this.queue, ...this.active.values()];
  }

  getActiveTransfers(): Transfer[] {
    return Array.from(this.active.values());
  }

  getQueuedTransfers(): Transfer[] {
    return [...this.queue];
  }

  getTransferStatistics(transferId: string): TransferStatistics | undefined {
    const transfer = this.getTransfer(transferId);
    if (!transfer) return undefined;

    const now = Date.now();
    const elapsedTime = transfer.endTime ? transfer.endTime - transfer.startTime : now - transfer.startTime;
    const transferRate = elapsedTime > 0 ? (transfer.transferred / elapsedTime) * 1000 : 0;
    const remainingBytes = transfer.size - transfer.transferred;
    const eta = transferRate > 0 ? remainingBytes / transferRate : 0;
    const progress = transfer.size > 0 ? (transfer.transferred / transfer.size) * 100 : 0;

    return {
      id: transfer.id,
      filename: transfer.filename,
      type: transfer.type,
      priority: transfer.priority,
      status: transfer.status,
      progress,
      transferRate,
      eta,
      elapsedTime,
      transferredBytes: transfer.transferred,
      totalBytes: transfer.size
    };
  }

  getAllTransferStatistics(): TransferStatistics[] {
    return this.getAllTransfers()
      .map(transfer => this.getTransferStatistics(transfer.id)!)
      .filter((stats): stats is TransferStatistics => stats !== undefined);
  }

  getTransferRate(): number {
    const activeTransfers = this.getActiveTransfers();
    if (activeTransfers.length === 0) return 0;

    const totalRate = activeTransfers.reduce((sum, transfer) => {
      const stats = this.getTransferStatistics(transfer.id);
      return sum + (stats?.transferRate || 0);
    }, 0);

    return totalRate;
  }

  getAverageTransferRate(): number {
    const activeTransfers = this.getActiveTransfers();
    if (activeTransfers.length === 0) return 0;

    return this.getTransferRate() / activeTransfers.length;
  }

  getTotalETA(): number {
    const activeTransfers = this.getActiveTransfers();
    if (activeTransfers.length === 0) return 0;

    let maxETA = 0;
    for (const transfer of activeTransfers) {
      const stats = this.getTransferStatistics(transfer.id);
      if (stats && stats.eta > maxETA) {
        maxETA = stats.eta;
      }
    }

    return maxETA;
  }

  onProgress(transferId: string, callback: TransferProgressCallback): void {
    if (!this.progressCallbacks.has(transferId)) {
      this.progressCallbacks.set(transferId, []);
    }
    this.progressCallbacks.get(transferId)!.push(callback);
  }

  offProgress(transferId: string, callback: TransferProgressCallback): void {
    const callbacks = this.progressCallbacks.get(transferId);
    if (callbacks) {
      const index = callbacks.indexOf(callback);
      if (index >= 0) {
        callbacks.splice(index, 1);
      }
    }
  }

  onComplete(transferId: string, callback: TransferCompleteCallback): void {
    if (!this.completeCallbacks.has(transferId)) {
      this.completeCallbacks.set(transferId, []);
    }
    this.completeCallbacks.get(transferId)!.push(callback);
  }

  offComplete(transferId: string, callback: TransferCompleteCallback): void {
    const callbacks = this.completeCallbacks.get(transferId);
    if (callbacks) {
      const index = callbacks.indexOf(callback);
      if (index >= 0) {
        callbacks.splice(index, 1);
      }
    }
  }

  private notifyProgress(transfer: Transfer): void {
    const stats = this.getTransferStatistics(transfer.id);
    if (!stats) return;

    const callbacks = this.progressCallbacks.get(transfer.id);
    if (callbacks) {
      for (const callback of callbacks) {
        try {
          callback(stats);
        } catch (error) {
          console.error(`Error in progress callback for transfer ${transfer.id}:`, error);
        }
      }
    }
  }

  private notifyComplete(transfer: Transfer): void {
    const callbacks = this.completeCallbacks.get(transfer.id);
    if (callbacks) {
      for (const callback of callbacks) {
        try {
          callback(transfer);
        } catch (error) {
          console.error(`Error in complete callback for transfer ${transfer.id}:`, error);
        }
      }
    }

    this.progressCallbacks.delete(transfer.id);
    this.completeCallbacks.delete(transfer.id);
  }

  clearCompleted(): void {
    this.queue = this.queue.filter(t => t.status === 'pending');
  }

  clearAll(): void {
    this.stopProcessing();
    this.queue = [];
    this.active.clear();
    this.progressCallbacks.clear();
    this.completeCallbacks.clear();
  }

  setMaxConcurrent(max: number): void {
    this.maxConcurrent = Math.max(1, max);
  }

  setChunkSize(size: number): void {
    this.chunkSize = Math.max(1024, size);
  }

  setMaxRetries(max: number): void {
    this.maxRetries = Math.max(0, max);
  }

  getMaxConcurrent(): number {
    return this.maxConcurrent;
  }

  getChunkSize(): number {
    return this.chunkSize;
  }

  getMaxRetries(): number {
    return this.maxRetries;
  }

  getQueueLength(): number {
    return this.queue.length;
  }

  getActiveCount(): number {
    return this.active.size;
  }

  destroy(): void {
    this.stopProcessing();
    this.clearAll();
  }
}
