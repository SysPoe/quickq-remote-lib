import { RemoteObject } from './remote-objects';
import { ObjectType } from '../types';
import { QuickQProtocol } from '../protocol/quickq-protocol';

export class ImageHandler extends RemoteObject {
  private _imageGrabberReady: boolean = false;
  private _imageFormat: string = 'PNG';
  private _quality: number = 90;

  constructor(objectId: number, protocol: QuickQProtocol) {
    super(protocol, `ImageHandler_${objectId}`, ObjectType.Visualizer);
    this.objectId = objectId;
    this.setupSignalHandlers();
  }

  private setupSignalHandlers(): void {
    this.subscribeSignal('imageGrabberReady', (ready: boolean) => {
      this._imageGrabberReady = ready;
    });

    this.subscribeProperty('imageGrabberReady', (ready: boolean) => {
      this._imageGrabberReady = ready;
    });

    this.subscribeProperty('imageFormat', (format: string) => {
      this._imageFormat = format;
    });

    this.subscribeProperty('quality', (quality: number) => {
      this._quality = quality;
    });
  }

  async extractImage(
    sourceObjectId: number,
    x: number = 0,
    y: number = 0,
    width: number = -1,
    height: number = -1
  ): Promise<Buffer> {
    return await this.callMethod('extractImage', [
      sourceObjectId,
      x,
      y,
      width,
      height
    ]) as Buffer;
  }

  async saveImage(
    sourceObjectId: number,
    filename: string,
    x: number = 0,
    y: number = 0,
    width: number = -1,
    height: number = -1
  ): Promise<boolean> {
    return await this.callMethod('save', [
      sourceObjectId,
      filename,
      x,
      y,
      width,
      height
    ]) as boolean;
  }

  async captureScreenshot(
    filename?: string,
    includeOverlay: boolean = false
  ): Promise<Buffer> {
    if (filename) {
      await this.callMethod('saveScreenshot', [filename, includeOverlay]);
      return Buffer.alloc(0);
    }
    return await this.callMethod('captureScreenshot', [includeOverlay]) as Buffer;
  }

  async captureRegion(
    x: number,
    y: number,
    width: number,
    height: number,
    includeOverlay: boolean = false
  ): Promise<Buffer> {
    return await this.callMethod('captureRegion', [
      x,
      y,
      width,
      height,
      includeOverlay
    ]) as Buffer;
  }

  async grabImageFromSource(
    sourceObjectId: number
  ): Promise<Buffer | null> {
    return await this.callMethod('grabImage', [sourceObjectId]) as Buffer | null;
  }

  isImageGrabberReady(): boolean {
    return this._imageGrabberReady;
  }

  getImageFormat(): string {
    return this._imageFormat;
  }

  async setImageFormat(format: string): Promise<void> {
    const validFormats = ['PNG', 'JPEG', 'WEBP', 'BMP'];
    if (!validFormats.includes(format.toUpperCase())) {
      throw new Error(`Invalid image format: ${format}. Valid formats are: ${validFormats.join(', ')}`);
    }
    await this.setProperty('imageFormat', format.toUpperCase());
    this._imageFormat = format.toUpperCase();
  }

  getQuality(): number {
    return this._quality;
  }

  async setQuality(quality: number): Promise<void> {
    const clampedQuality = Math.max(0, Math.min(100, quality));
    await this.setProperty('quality', clampedQuality);
    this._quality = clampedQuality;
  }

  async scaleImage(
    image: Buffer,
    targetWidth: number,
    targetHeight: number,
    maintainAspectRatio: boolean = true
  ): Promise<Buffer> {
    return await this.callMethod('scaleImage', [
      image,
      targetWidth,
      targetHeight,
      maintainAspectRatio
    ]) as Buffer;
  }

  async rotateImage(image: Buffer, degrees: number): Promise<Buffer> {
    return await this.callMethod('rotateImage', [image, degrees]) as Buffer;
  }

  async flipImage(image: Buffer, horizontal: boolean, vertical: boolean): Promise<Buffer> {
    return await this.callMethod('flipImage', [image, horizontal, vertical]) as Buffer;
  }

  async cropImage(
    image: Buffer,
    x: number,
    y: number,
    width: number,
    height: number
  ): Promise<Buffer> {
    return await this.callMethod('cropImage', [
      image,
      x,
      y,
      width,
      height
    ]) as Buffer;
  }

  async convertImageFormat(
    image: Buffer,
    targetFormat: string
  ): Promise<Buffer> {
    return await this.callMethod('convertFormat', [image, targetFormat]) as Buffer;
  }

  async applyFilter(
    image: Buffer,
    filterName: string,
    parameters?: { [key: string]: any }
  ): Promise<Buffer> {
    return await this.callMethod('applyFilter', [
      image,
      filterName,
      parameters || {}
    ]) as Buffer;
  }

  async getImageInfo(image: Buffer): Promise<{
    width: number;
    height: number;
    format: string;
    size: number;
  }> {
    return await this.callMethod('getImageInfo', [image]) as {
      width: number;
      height: number;
      format: string;
      size: number;
    };
  }

  async optimizeImage(image: Buffer): Promise<Buffer> {
    return await this.callMethod('optimizeImage', [image]) as Buffer;
  }

  async createThumbnail(
    image: Buffer,
    maxSize: number = 256
  ): Promise<Buffer> {
    return await this.callMethod('createThumbnail', [image, maxSize]) as Buffer;
  }

  async batchConvert(
    images: Buffer[],
    targetFormat: string
  ): Promise<Buffer[]> {
    return await this.callMethod('batchConvert', [images, targetFormat]) as Buffer[];
  }

  async saveMultipleImages(
    images: { data: Buffer; filename: string }[]
  ): Promise<boolean[]> {
    return await this.callMethod('saveMultiple', [images]) as boolean[];
  }

  onImageGrabberReadyChanged(callback: (ready: boolean) => void): void {
    this.subscribeSignal('imageGrabberReady', callback);
    this.subscribeProperty('imageGrabberReady', callback);
  }

  onImageFormatChanged(callback: (format: string) => void): void {
    this.subscribeProperty('imageFormat', callback);
  }

  onQualityChanged(callback: (quality: number) => void): void {
    this.subscribeProperty('quality', callback);
  }
}
