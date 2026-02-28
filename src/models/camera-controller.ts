import { RemoteObject } from './remote-objects';
import { ObjectType } from '../types';
import { QuickQProtocol } from '../protocol/quickq-protocol';

export enum CameraFacing {
  Front = 'front',
  Back = 'back',
  External = 'external'
}

export enum FlashMode {
  Off = 'off',
  On = 'on',
  Auto = 'auto'
}

export enum FocusMode {
  Auto = 'auto',
  Manual = 'manual',
  Continuous = 'continuous'
}

export interface CameraInfo {
  id: string;
  facing: CameraFacing;
  name: string;
  supportedResolutions: { width: number; height: number }[];
  supportedFrameRates: number[];
}

export interface CaptureOptions {
  width?: number;
  height?: number;
  quality?: number;
}

export interface RecordingOptions {
  width?: number;
  height?: number;
  frameRate?: number;
  quality?: 'low' | 'medium' | 'high';
  audioEnabled?: boolean;
}

export class CameraController extends RemoteObject {
  private _isOpened: boolean = false;
  private _isPreviewing: boolean = false;
  private _isRecording: boolean = false;
  private _currentCamera: string = '';
  private _supportedCameras: CameraInfo[] = [];
  private _resolution: { width: number; height: number } = { width: 1920, height: 1080 };
  private _frameRate: number = 30;
  private _flashMode: FlashMode = FlashMode.Off;
  private _focusMode: FocusMode = FocusMode.Auto;
  private _zoomLevel: number = 1.0;
  private _facing: CameraFacing = CameraFacing.Back;

  private onCameraOpenedCallback: (() => void) | null = null;
  private onCameraClosedCallback: (() => void) | null = null;
  private onPreviewStartedCallback: (() => void) | null = null;
  private onPreviewStoppedCallback: (() => void) | null = null;
  private onPhotoCapturedCallback: ((buffer: Buffer) => void) | null = null;
  private onRecordingStartedCallback: (() => void) | null = null;
  private onRecordingStoppedCallback: (() => void) | null = null;
  private onErrorCallback: ((error: string) => void) | null = null;
  private onFrameAvailableCallback: ((buffer: Buffer) => void) | null = null;

  constructor(protocol: QuickQProtocol) {
    super(protocol, 'CameraController', ObjectType.Visualizer);
    this.setupSignalHandlers();
  }

  private setupSignalHandlers(): void {
    this.subscribeSignal('cameraOpened', () => {
      this._isOpened = true;
      if (this.onCameraOpenedCallback) {
        this.onCameraOpenedCallback();
      }
    });

    this.subscribeSignal('cameraClosed', () => {
      this._isOpened = false;
      if (this.onCameraClosedCallback) {
        this.onCameraClosedCallback();
      }
    });

    this.subscribeSignal('previewStarted', () => {
      this._isPreviewing = true;
      if (this.onPreviewStartedCallback) {
        this.onPreviewStartedCallback();
      }
    });

    this.subscribeSignal('previewStopped', () => {
      this._isPreviewing = false;
      if (this.onPreviewStoppedCallback) {
        this.onPreviewStoppedCallback();
      }
    });

    this.subscribeSignal('photoCaptured', (buffer: Buffer) => {
      if (this.onPhotoCapturedCallback) {
        this.onPhotoCapturedCallback(buffer);
      }
    });

    this.subscribeSignal('recordingStarted', () => {
      this._isRecording = true;
      if (this.onRecordingStartedCallback) {
        this.onRecordingStartedCallback();
      }
    });

    this.subscribeSignal('recordingStopped', () => {
      this._isRecording = false;
      if (this.onRecordingStoppedCallback) {
        this.onRecordingStoppedCallback();
      }
    });

    this.subscribeSignal('error', (error: string) => {
      if (this.onErrorCallback) {
        this.onErrorCallback(error);
      }
    });

    this.subscribeSignal('frameAvailable', (buffer: Buffer) => {
      if (this.onFrameAvailableCallback) {
        this.onFrameAvailableCallback(buffer);
      }
    });

    this.subscribeProperty('isOpened', (opened: boolean) => {
      this._isOpened = opened;
    });

    this.subscribeProperty('isPreviewing', (previewing: boolean) => {
      this._isPreviewing = previewing;
    });

    this.subscribeProperty('isRecording', (recording: boolean) => {
      this._isRecording = recording;
    });

    this.subscribeProperty('currentCamera', (camera: string) => {
      this._currentCamera = camera;
    });

    this.subscribeProperty('supportedCameras', (cameras: CameraInfo[]) => {
      this._supportedCameras = cameras;
    });

    this.subscribeProperty('resolution', (resolution: { width: number; height: number }) => {
      this._resolution = resolution;
    });

    this.subscribeProperty('frameRate', (fps: number) => {
      this._frameRate = fps;
    });

    this.subscribeProperty('flashMode', (mode: string) => {
      this._flashMode = mode as FlashMode;
    });

    this.subscribeProperty('focusMode', (mode: string) => {
      this._focusMode = mode as FocusMode;
    });

    this.subscribeProperty('zoomLevel', (level: number) => {
      this._zoomLevel = level;
    });

    this.subscribeProperty('facing', (facing: string) => {
      this._facing = facing as CameraFacing;
    });
  }

  async openCamera(): Promise<void> {
    await this.callMethod('openCamera');
    this._isOpened = true;
  }

  async closeCamera(): Promise<void> {
    await this.callMethod('closeCamera');
    this._isOpened = false;
    this._isPreviewing = false;
    this._isRecording = false;
  }

  async startPreview(): Promise<void> {
    await this.callMethod('startPreview');
    this._isPreviewing = true;
  }

  async stopPreview(): Promise<void> {
    await this.callMethod('stopPreview');
    this._isPreviewing = false;
  }

  async capturePhoto(options?: CaptureOptions): Promise<Buffer | null> {
    const params: any[] = [];
    if (options) {
      if (options.width !== undefined) params.push(options.width);
      if (options.height !== undefined) params.push(options.height);
      if (options.quality !== undefined) params.push(options.quality);
    }
    return await this.callMethod('capturePhoto', params) as Buffer | null;
  }

  async startRecording(options?: RecordingOptions): Promise<void> {
    const params: any[] = [];
    if (options) {
      if (options.width !== undefined) params.push(options.width);
      if (options.height !== undefined) params.push(options.height);
      if (options.frameRate !== undefined) params.push(options.frameRate);
      if (options.quality !== undefined) params.push(options.quality);
      if (options.audioEnabled !== undefined) params.push(options.audioEnabled);
    }
    await this.callMethod('startRecording', params);
    this._isRecording = true;
  }

  async stopRecording(): Promise<void> {
    await this.callMethod('stopRecording');
    this._isRecording = false;
  }

  async setResolution(width: number, height: number): Promise<void> {
    await this.callMethod('setResolution', [width, height]);
    this._resolution = { width, height };
  }

  async setFrameRate(fps: number): Promise<void> {
    await this.callMethod('setFrameRate', [fps]);
    this._frameRate = fps;
  }

  async setFlash(mode: FlashMode): Promise<void> {
    await this.setProperty('flashMode', mode);
    this._flashMode = mode;
  }

  async setFocusMode(mode: FocusMode): Promise<void> {
    await this.setProperty('focusMode', mode);
    this._focusMode = mode;
  }

  async setZoom(level: number): Promise<void> {
    await this.setProperty('zoomLevel', Math.max(1.0, Math.min(10.0, level)));
    this._zoomLevel = level;
  }

  async switchCamera(facing: CameraFacing): Promise<void> {
    await this.callMethod('switchCamera', [facing]);
    this._facing = facing;
  }

  async getSupportedCameras(): Promise<CameraInfo[]> {
    return await this.getProperty('supportedCameras') as CameraInfo[];
  }

  async getCurrentCamera(): Promise<string> {
    return await this.getProperty('currentCamera') as string;
  }

  async setCurrentCamera(cameraId: string): Promise<void> {
    await this.setProperty('currentCamera', cameraId);
    this._currentCamera = cameraId;
  }

  get isOpened(): boolean {
    return this._isOpened;
  }

  get isPreviewing(): boolean {
    return this._isPreviewing;
  }

  get isRecording(): boolean {
    return this._isRecording;
  }

  get currentCamera(): string {
    return this._currentCamera;
  }

  get supportedCameras(): CameraInfo[] {
    return this._supportedCameras;
  }

  get resolution(): { width: number; height: number } {
    return this._resolution;
  }

  get frameRate(): number {
    return this._frameRate;
  }

  get flashMode(): FlashMode {
    return this._flashMode;
  }

  get focusMode(): FocusMode {
    return this._focusMode;
  }

  get zoomLevel(): number {
    return this._zoomLevel;
  }

  get facing(): CameraFacing {
    return this._facing;
  }

  onCameraOpened(callback: () => void): void {
    this.onCameraOpenedCallback = callback;
  }

  onCameraClosed(callback: () => void): void {
    this.onCameraClosedCallback = callback;
  }

  onPreviewStarted(callback: () => void): void {
    this.onPreviewStartedCallback = callback;
  }

  onPreviewStopped(callback: () => void): void {
    this.onPreviewStoppedCallback = callback;
  }

  onPhotoCaptured(callback: (buffer: Buffer) => void): void {
    this.onPhotoCapturedCallback = callback;
  }

  onRecordingStarted(callback: () => void): void {
    this.onRecordingStartedCallback = callback;
  }

  onRecordingStopped(callback: () => void): void {
    this.onRecordingStoppedCallback = callback;
  }

  onError(callback: (error: string) => void): void {
    this.onErrorCallback = callback;
  }

  onFrameAvailable(callback: (buffer: Buffer) => void): void {
    this.onFrameAvailableCallback = callback;
  }
}
