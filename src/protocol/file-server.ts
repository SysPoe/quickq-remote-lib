import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { QDataStream } from './qdatastream';
import { QuickQProtocol } from './quickq-protocol';
import { FileTransferInfo, FileTransferStatus, FileTransferProgress } from '../types';

const CHUNK_SIZE = 1048576;
const TEMP_DIR = '/tmp/quickq-transfers';

export class FileServer {
  private protocol: QuickQProtocol;
  private activeTransfers: Map<number, FileTransferInfo> = new Map();
  private tempFilePaths: Map<number, string> = new Map();
  private fileWriteStreams: Map<number, fs.WriteStream> = new Map();
  private progressCallbacks: Map<number, (progress: FileTransferProgress) => void> = new Map();
  private transferIdCounter: number = 0;

  constructor(protocol: QuickQProtocol) {
    this.protocol = protocol;
    this.ensureTempDir();
    this.setupMessageHandlers();
  }

  private ensureTempDir(): void {
    if (!fs.existsSync(TEMP_DIR)) {
      fs.mkdirSync(TEMP_DIR, { recursive: true });
    }
  }

  private setupMessageHandlers(): void {
    this.protocol.on('fileTransferStart', (data: any) => this.handleFileTransferStart(data));
    this.protocol.on('fileTransferChunk', (data: any) => this.handleFileTransferChunk(data));
    this.protocol.on('fileTransferComplete', (data: any) => this.handleFileTransferComplete(data));
    this.protocol.on('fileTransferCancel', (data: any) => this.handleFileTransferCancel(data));
    this.protocol.on('fileChunkRequest', (data: any) => this.handleChunkRequest(data));
  }

  receiveStartFileUpload(fileId: number, fileSize: number, filename: string, priority: number = 0): void {
    const transferInfo: FileTransferInfo = {
      transferId: fileId,
      filename,
      totalSize: fileSize,
      transferred: 0,
      status: FileTransferStatus.InProgress
    };

    this.activeTransfers.set(fileId, transferInfo);

    const tempFilePath = this.generateTempFilePath(filename);
    this.tempFilePaths.set(fileId, tempFilePath);

    const writeStream = fs.createWriteStream(tempFilePath);
    this.fileWriteStreams.set(fileId, writeStream);

    this.emit('fileTransferStarted', transferInfo);
  }

  receiveFileChunk(fileId: number, chunk: Buffer): void {
    const transferInfo = this.activeTransfers.get(fileId);
    if (!transferInfo || transferInfo.status !== FileTransferStatus.InProgress) {
      return;
    }

    const writeStream = this.fileWriteStreams.get(fileId);
    if (!writeStream) {
      this.sendFileTransferFailed(fileId, 'No write stream available');
      return;
    }

    writeStream.write(chunk);
    transferInfo.transferred += chunk.length;

    this.emitProgress(fileId);

    if (transferInfo.transferred >= transferInfo.totalSize) {
      this.finishReceiveFile(fileId);
    }
  }

  finishReceiveFile(fileId: number): void {
    const transferInfo = this.activeTransfers.get(fileId);
    if (!transferInfo) {
      return;
    }

    const writeStream = this.fileWriteStreams.get(fileId);
    if (writeStream) {
      writeStream.end();
      this.fileWriteStreams.delete(fileId);
    }

    transferInfo.status = FileTransferStatus.Completed;
    this.sendFileReceived(fileId);

    this.emit('fileTransferCompleted', transferInfo);
  }

  receiveCancelFileTransfer(fileId: number): void {
    const transferInfo = this.activeTransfers.get(fileId);
    if (!transferInfo) {
      return;
    }

    const writeStream = this.fileWriteStreams.get(fileId);
    if (writeStream) {
      writeStream.destroy();
      this.fileWriteStreams.delete(fileId);
    }

    const tempFilePath = this.tempFilePaths.get(fileId);
    if (tempFilePath && fs.existsSync(tempFilePath)) {
      fs.unlinkSync(tempFilePath);
    }

    this.tempFilePaths.delete(fileId);
    transferInfo.status = FileTransferStatus.Cancelled;
    this.activeTransfers.delete(fileId);

    this.emit('fileTransferCancelled', { transferId: fileId });
  }

  receivePing(pingId: number): void {
    const pongStream = new QDataStream();
    pongStream.writeUInt32(pingId);
    this.protocol.sendRequest(0x01, pongStream.getBuffer());
  }

  startFileUpload(filename: string, data: Buffer, priority: number = 0, onProgress?: (progress: FileTransferProgress) => void): number {
    const transferId = this.transferIdCounter++;

    if (onProgress) {
      this.progressCallbacks.set(transferId, onProgress);
    }

    const stream = new QDataStream();
    stream.writeUInt32(transferId);
    stream.writeUInt32(data.length);
    stream.writeString(filename);
    stream.writeUInt32(priority);

    this.protocol.sendRequest(0x30, stream.getBuffer());

    const chunks = this.splitIntoChunks(data);
    this.sendChunks(transferId, chunks, 0, data.length);

    return transferId;
  }

  private sendChunks(transferId: number, chunks: Buffer[], offset: number, totalSize: number): void {
    if (offset >= chunks.length) {
      this.sendFileReceived(transferId);
      return;
    }

    const chunk = chunks[offset];
    const chunkStream = new QDataStream();
    chunkStream.writeUInt32(transferId);
    chunkStream.writeByteArray(chunk);

    this.protocol.sendRequest(0x31, chunkStream.getBuffer());

    const progressCallback = this.progressCallbacks.get(transferId);
    if (progressCallback) {
      const transferred = Math.min((offset + 1) * CHUNK_SIZE, totalSize);
      progressCallback({
        transferId,
        filename: '',
        transferred,
        total: totalSize,
        percentage: (transferred / totalSize) * 100
      });
    }

    setTimeout(() => this.sendChunks(transferId, chunks, offset + 1, totalSize), 10);
  }

  requestFileChunk(transferId: number, offset: number, chunkSize: number): void {
    const stream = new QDataStream();
    stream.writeUInt32(transferId);
    stream.writeUInt32(offset);
    stream.writeUInt32(chunkSize);

    this.protocol.sendRequest(0x35, stream.getBuffer());
  }

  sendFileReceived(transferId: number): void {
    const stream = new QDataStream();
    stream.writeUInt32(transferId);

    this.protocol.sendRequest(0x36, stream.getBuffer());

    this.progressCallbacks.delete(transferId);
  }

  sendFileTransferFailed(transferId: number, errorMessage: string): void {
    const stream = new QDataStream();
    stream.writeUInt32(transferId);
    stream.writeString(errorMessage);

    this.protocol.sendRequest(0x34, stream.getBuffer());

    const transferInfo = this.activeTransfers.get(transferId);
    if (transferInfo) {
      transferInfo.status = FileTransferStatus.Failed;
      this.activeTransfers.delete(transferId);
    }

    this.progressCallbacks.delete(transferId);
    this.emit('fileTransferFailed', { transferId, error: errorMessage });
  }

  private splitIntoChunks(data: Buffer): Buffer[] {
    const chunks: Buffer[] = [];
    let offset = 0;

    while (offset < data.length) {
      const chunkSize = Math.min(CHUNK_SIZE, data.length - offset);
      const chunk = data.subarray(offset, offset + chunkSize);
      chunks.push(chunk);
      offset += chunkSize;
    }

    return chunks;
  }

  private generateTempFilePath(filename: string): string {
    const hash = crypto.randomBytes(8).toString('hex');
    const sanitizedFilename = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    return path.join(TEMP_DIR, `${hash}_${sanitizedFilename}`);
  }

  private handleFileTransferStart(data: any): void {
    const { transferId, fileSize, filename, priority } = data;
    this.receiveStartFileUpload(transferId, fileSize, filename, priority);
  }

  private handleFileTransferChunk(data: any): void {
    const { transferId, chunk } = data;
    this.receiveFileChunk(transferId, chunk);
  }

  private handleFileTransferComplete(data: any): void {
    const { transferId } = data;
    this.finishReceiveFile(transferId);
  }

  private handleFileTransferCancel(data: any): void {
    const { transferId } = data;
    this.receiveCancelFileTransfer(transferId);
  }

  private handleChunkRequest(data: any): void {
    const { transferId, offset, chunkSize } = data;
    this.requestFileChunk(transferId, offset, chunkSize);
  }

  private emitProgress(fileId: number): void {
    const transferInfo = this.activeTransfers.get(fileId);
    if (!transferInfo) {
      return;
    }

    const progress: FileTransferProgress = {
      transferId: fileId,
      filename: transferInfo.filename,
      transferred: transferInfo.transferred,
      total: transferInfo.totalSize,
      percentage: (transferInfo.transferred / transferInfo.totalSize) * 100
    };

    this.emit('fileTransferProgress', progress);
  }

  getActiveTransfer(fileId: number): FileTransferInfo | undefined {
    return this.activeTransfers.get(fileId);
  }

  getAllActiveTransfers(): FileTransferInfo[] {
    return Array.from(this.activeTransfers.values());
  }

  cancelTransfer(fileId: number): void {
    this.receiveCancelFileTransfer(fileId);
  }

  getTempFilePath(fileId: number): string | undefined {
    return this.tempFilePaths.get(fileId);
  }

  private on(event: string, handler: (...args: any[]) => void): void {
    this.protocol.on(event, handler);
  }

  private emit(event: string, data?: any): void {
    this.protocol.emit(event, data);
  }

  destroy(): void {
    for (const [fileId, writeStream] of this.fileWriteStreams) {
      writeStream.destroy();
    }
    this.fileWriteStreams.clear();

    for (const tempFilePath of this.tempFilePaths.values()) {
      if (fs.existsSync(tempFilePath)) {
        fs.unlinkSync(tempFilePath);
      }
    }
    this.tempFilePaths.clear();

    this.activeTransfers.clear();
    this.progressCallbacks.clear();
  }
}
