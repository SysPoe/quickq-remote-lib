import { RemoteObject } from './remote-objects';
import { ObjectType } from '../types';
import { QuickQProtocol } from '../protocol/quickq-protocol';

export class LiveFeedSource extends RemoteObject {
  private _frameImage: Buffer | null = null;
  private _blankImage: Buffer | null = null;
  private _videoSurface: any | null = null;
  private _isPlaying: boolean = false;
  private _frameRate: number = 30;
  private _width: number = 640;
  private _height: number = 480;
  private _pixelFormat: string = 'RGBA';

  constructor(objectId: number, protocol: QuickQProtocol) {
    super(protocol, `LiveFeed_${objectId}`, ObjectType.Visualizer);
    this.objectId = objectId;
    this.setupSignalHandlers();
  }

  private setupSignalHandlers(): void {
    this.subscribeSignal('frameImageChanged', (frameImage: Buffer) => {
      this._frameImage = frameImage;
    });

    this.subscribeSignal('blankImageChanged', (blankImage: Buffer) => {
      this._blankImage = blankImage;
    });

    this.subscribeProperty('isPlaying', (playing: boolean) => {
      this._isPlaying = playing;
    });

    this.subscribeProperty('frameRate', (fps: number) => {
      this._frameRate = fps;
    });

    this.subscribeProperty('width', (width: number) => {
      this._width = width;
    });

    this.subscribeProperty('height', (height: number) => {
      this._height = height;
    });

    this.subscribeProperty('pixelFormat', (format: string) => {
      this._pixelFormat = format;
    });
  }

  setVideoSurface(surface: any): void {
    this._videoSurface = surface;
    this.setProperty('videoSurface', surface);
  }

  getVideoSurface(): any {
    return this._videoSurface;
  }

  setFrameImage(frameImage: Buffer): void {
    this._frameImage = frameImage;
    this.setProperty('frameImage', frameImage);
  }

  getFrameImage(): Buffer | null {
    return this._frameImage;
  }

  setBlankImage(blankImage: Buffer): void {
    this._blankImage = blankImage;
    this.setProperty('blankImage', blankImage);
  }

  getBlankImage(): Buffer | null {
    return this._blankImage;
  }

  async startFeed(): Promise<void> {
    await this.callMethod('startFeed');
    this._isPlaying = true;
  }

  async stopFeed(): Promise<void> {
    await this.callMethod('stopFeed');
    this._isPlaying = false;
  }

  isPlaying(): boolean {
    return this._isPlaying;
  }

  getFrameRate(): number {
    return this._frameRate;
  }

  async setFrameRate(fps: number): Promise<void> {
    await this.setProperty('frameRate', fps);
    this._frameRate = fps;
  }

  getWidth(): number {
    return this._width;
  }

  getHeight(): number {
    return this._height;
  }

  async setResolution(width: number, height: number): Promise<void> {
    await this.callMethod('setResolution', [width, height]);
    this._width = width;
    this._height = height;
  }

  getPixelFormat(): string {
    return this._pixelFormat;
  }

  async setPixelFormat(format: string): Promise<void> {
    await this.setProperty('pixelFormat', format);
    this._pixelFormat = format;
  }

  async captureFrame(): Promise<Buffer | null> {
    return await this.callMethod('captureFrame') as Buffer | null;
  }

  async requestFrame(): Promise<void> {
    await this.callMethod('requestFrame');
  }

  async enableHardwareAcceleration(enable: boolean): Promise<void> {
    await this.callMethod('enableHardwareAcceleration', [enable]);
  }

  async setBrightness(brightness: number): Promise<void> {
    await this.setProperty('brightness', Math.max(0, Math.min(100, brightness)));
  }

  async setContrast(contrast: number): Promise<void> {
    await this.setProperty('contrast', Math.max(0, Math.min(100, contrast)));
  }

  async setSaturation(saturation: number): Promise<void> {
    await this.setProperty('saturation', Math.max(0, Math.min(100, saturation)));
  }

  async resetVideoSettings(): Promise<void> {
    await this.callMethod('resetVideoSettings');
  }

  onFrameImageChanged(callback: (frame: Buffer) => void): void {
    this.subscribeSignal('frameImageChanged', callback);
  }

  onBlankImageChanged(callback: (blankImage: Buffer) => void): void {
    this.subscribeSignal('blankImageChanged', callback);
  }

  onPlayingStateChanged(callback: (playing: boolean) => void): void {
    this.subscribeProperty('isPlaying', callback);
  }

  onFrameRateChanged(callback: (fps: number) => void): void {
    this.subscribeProperty('frameRate', callback);
  }

  onResolutionChanged(callback: (width: number, height: number) => void): void {
    let lastWidth = this._width;
    let lastHeight = this._height;
    const combinedCallback = () => {
      callback(this._width, this._height);
    };
    this.subscribeProperty('width', () => {
      if (this._height === lastHeight) combinedCallback();
      lastWidth = this._width;
    });
    this.subscribeProperty('height', () => {
      if (this._width === lastWidth) combinedCallback();
      lastHeight = this._height;
    });
  }
}
