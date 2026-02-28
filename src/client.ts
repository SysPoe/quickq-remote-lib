import { QuickQProtocol } from './protocol/quickq-protocol';
import { ConnectionState, QuickQConnectionOptions, ProtocolError, ErrorCode, ObjectInfo } from './types';
import {
  CueStack, PlaybackFader, Channel, Button, Encoder,
  AttributeEncoder, Scene, EnumObject, Desk, RemoteFileServer,
  Fixture, Group, Effect, Macro, Preset
} from './models/remote-objects';
import { LiveFeedSource } from './models/live-feed';
import { ImageHandler } from './models/image-handler';
import { CameraController } from './models/camera-controller';
import { DynamicReplica, DynamicReplicaFactory } from './models/dynamic-replica';
import { ReplicaModel, TreeReplicaModel } from './models/replica-model';
import { AuthManager, PasswordManager } from './managers/connection-manager';
import { EnhancedPasswordManager, PasswordRetryConfig } from './managers/enhanced-password-manager';

export interface ClientOptions extends QuickQConnectionOptions {
  autoReconnect?: boolean;
  reconnectInterval?: number;
}

export class QuickQClient {
  private protocol: QuickQProtocol;
  private options: ClientOptions;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private connected: boolean = false;

  private remoteObjects: Map<string, any> = new Map();
  private eventHandlers: Map<string, ((...args: any[]) => void)[]> = new Map();
  private propertySubscriptions: Map<string, Set<(...args: any[]) => void>> = new Map();

  private enhancedPasswordManager: EnhancedPasswordManager;
  private passwordRetryConfig: PasswordRetryConfig = {
    maxAttempts: 3,
    lockoutDuration: 5 * 60 * 1000,
    retryDelay: 1000,
    enableLockout: true
  };
  private passwordChallengeActive: boolean = false;
  private passwordChallengeResolve: ((password: string) => void) | null = null;
  private currentPasswordAttempts: number = 0;
  private lockedUntil: number | null = null;

  constructor(options: ClientOptions) {
    this.options = options;
    this.protocol = new QuickQProtocol(options);
    this.enhancedPasswordManager = new EnhancedPasswordManager(this.passwordRetryConfig);
    AuthManager.initialize();

    this.setupProtocolHandlers();
    this.setupNativeCallbackHandlers();
  }

  private setupProtocolHandlers(): void {
    this.protocol.on('connected', () => {
      this.connected = true;
      this.emit('connected');
      console.log(`Connected to QuickQ desk at ${this.options.host}`);
    });

    this.protocol.on('disconnected', () => {
      this.connected = false;
      this.emit('disconnected');
      console.log('Disconnected from QuickQ desk');

      if (this.options.autoReconnect) {
        this.scheduleReconnect();
      }
    });

    this.protocol.on('error', (error) => {
      this.emit('error', error);
    });

    this.protocol.on('protocolError', (error: ProtocolError) => {
      this.handleProtocolError(error);
    });

    this.protocol.on('authenticated', () => {
      this.emit('authenticated');
      console.log('Authentication successful');
    });
  }

  async connect(): Promise<void> {
    try {
      await this.protocol.connect();
    } catch (error) {
      console.error('Failed to connect:', error);

      if (this.options.autoReconnect) {
        this.scheduleReconnect();
      }
      throw error;
    }
  }

  disconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    for (const obj of this.remoteObjects.values()) {
      if (obj.release) {
        obj.release();
      }
    }
    this.remoteObjects.clear();

    this.propertySubscriptions.clear();

    this.protocol.disconnect();
    this.connected = false;

    console.log('Disconnected from QuickQ desk');
  }

  async reconnect(): Promise<void> {
    this.disconnect();
    await this.connect();
  }

  getConnectionState(): ConnectionState {
    return this.protocol.getConnectionState();
  }

  isConnected(): boolean {
    return this.connected && this.protocol.getConnectionState() === ConnectionState.Connected;
  }

  async getCueStack(cueStackId: number = 0): Promise<CueStack> {
    const name = `CueStack_${cueStackId}`;
    if (!this.remoteObjects.has(name)) {
      const cueStack = new CueStack(this.protocol, cueStackId);
      await cueStack.acquire();
      this.remoteObjects.set(name, cueStack);
    }
    return this.remoteObjects.get(name);
  }

  async getPlaybackFader(playbackId: number = 0): Promise<PlaybackFader> {
    const name = `Playback_${playbackId}`;
    if (!this.remoteObjects.has(name)) {
      const playback = new PlaybackFader(this.protocol, playbackId);
      await playback.acquire();
      this.remoteObjects.set(name, playback);
    }
    return this.remoteObjects.get(name);
  }

  async getChannel(channelId: number): Promise<Channel> {
    const name = `Channel_${channelId}`;
    if (!this.remoteObjects.has(name)) {
      const channel = new Channel(this.protocol, channelId);
      await channel.acquire();
      this.remoteObjects.set(name, channel);
    }
    return this.remoteObjects.get(name);
  }

  async getButton(buttonId: number): Promise<Button> {
    const name = `Button_${buttonId}`;
    if (!this.remoteObjects.has(name)) {
      const button = new Button(this.protocol, buttonId);
      await button.acquire();
      this.remoteObjects.set(name, button);
    }
    return this.remoteObjects.get(name);
  }

  async getEncoder(encoderId: number): Promise<Encoder> {
    const name = `Encoder_${encoderId}`;
    if (!this.remoteObjects.has(name)) {
      const encoder = new Encoder(this.protocol, encoderId);
      await encoder.acquire();
      this.remoteObjects.set(name, encoder);
    }
    return this.remoteObjects.get(name);
  }

  async getAttributeEncoder(attributeId: number): Promise<AttributeEncoder> {
    const name = `Attribute_${attributeId}`;
    if (!this.remoteObjects.has(name)) {
      const encoder = new AttributeEncoder(this.protocol, attributeId);
      await encoder.acquire();
      this.remoteObjects.set(name, encoder);
    }
    return this.remoteObjects.get(name);
  }

  async getScene(sceneId: number): Promise<Scene> {
    const name = `Scene_${sceneId}`;
    if (!this.remoteObjects.has(name)) {
      const scene = new Scene(this.protocol, sceneId);
      await scene.acquire();
      this.remoteObjects.set(name, scene);
    }
    return this.remoteObjects.get(name);
  }

  async getEnum(enumName: string): Promise<EnumObject> {
    const name = `Enum_${enumName}`;
    if (!this.remoteObjects.has(name)) {
      const enumObj = new EnumObject(this.protocol, enumName);
      await enumObj.acquire();
      this.remoteObjects.set(name, enumObj);
    }
    return this.remoteObjects.get(name);
  }

  async getDesk(): Promise<Desk> {
    const name = 'Desk';
    if (!this.remoteObjects.has(name)) {
      const desk = new Desk(this.protocol);
      await desk.acquire();
      this.remoteObjects.set(name, desk);
    }
    return this.remoteObjects.get(name);
  }

  async getFileServer(): Promise<RemoteFileServer> {
    const name = 'FileServer';
    if (!this.remoteObjects.has(name)) {
      const fileServer = new RemoteFileServer(this.protocol);
      await fileServer.acquire();
      this.remoteObjects.set(name, fileServer);
    }
    return this.remoteObjects.get(name);
  }

  async getFixture(fixtureId: number): Promise<Fixture> {
    const name = `Fixture_${fixtureId}`;
    if (!this.remoteObjects.has(name)) {
      const fixture = new Fixture(this.protocol, fixtureId);
      await fixture.acquire();
      this.remoteObjects.set(name, fixture);
    }
    return this.remoteObjects.get(name);
  }

  async getGroup(groupId: number): Promise<Group> {
    const name = `Group_${groupId}`;
    if (!this.remoteObjects.has(name)) {
      const group = new Group(this.protocol, groupId);
      await group.acquire();
      this.remoteObjects.set(name, group);
    }
    return this.remoteObjects.get(name);
  }

  async getEffect(effectId: number): Promise<Effect> {
    const name = `Effect_${effectId}`;
    if (!this.remoteObjects.has(name)) {
      const effect = new Effect(this.protocol, effectId);
      await effect.acquire();
      this.remoteObjects.set(name, effect);
    }
    return this.remoteObjects.get(name);
  }

  async getMacro(macroId: number): Promise<Macro> {
    const name = `Macro_${macroId}`;
    if (!this.remoteObjects.has(name)) {
      const macro = new Macro(this.protocol, macroId);
      await macro.acquire();
      this.remoteObjects.set(name, macro);
    }
    return this.remoteObjects.get(name);
  }

  async getPreset(presetId: number): Promise<Preset> {
    const name = `Preset_${presetId}`;
    if (!this.remoteObjects.has(name)) {
      const preset = new Preset(this.protocol, presetId);
      await preset.acquire();
      this.remoteObjects.set(name, preset);
    }
    return this.remoteObjects.get(name);
  }

  async getLiveFeed(liveFeedId: number = 0): Promise<LiveFeedSource> {
    const name = `LiveFeed_${liveFeedId}`;
    if (!this.remoteObjects.has(name)) {
      const liveFeed = new LiveFeedSource(liveFeedId, this.protocol);
      await liveFeed.acquire();
      this.remoteObjects.set(name, liveFeed);
    }
    return this.remoteObjects.get(name);
  }

  async getImageHandler(): Promise<ImageHandler> {
    const name = 'ImageHandler';
    if (!this.remoteObjects.has(name)) {
      const imageHandler = new ImageHandler(0, this.protocol);
      await imageHandler.acquire();
      this.remoteObjects.set(name, imageHandler);
    }
    return this.remoteObjects.get(name);
  }

  async getCameraController(): Promise<CameraController> {
    const name = 'CameraController';
    if (!this.remoteObjects.has(name)) {
      const cameraController = new CameraController(this.protocol);
      await cameraController.acquire();
      this.remoteObjects.set(name, cameraController);
    }
    return this.remoteObjects.get(name);
  }

  async setChannel(channel: number, value: number): Promise<void> {
    const ch = await this.getChannel(channel);
    await ch.setValue(value);
  }

  async setPlaybackLevel(playbackId: number, level: number): Promise<void> {
    const pb = await this.getPlaybackFader(playbackId);
    await pb.setLevel(level);
  }

  async goCue(cueStackId: number, cueNumber?: number): Promise<void> {
    const cs = await this.getCueStack(cueStackId);
    await cs.go(cueNumber);
  }

  async stopPlayback(cueStackId: number): Promise<void> {
    const cs = await this.getCueStack(cueStackId);
    await cs.stop();
  }

  async haltPlayback(cueStackId: number): Promise<void> {
    const cs = await this.getCueStack(cueStackId);
    await cs.halt();
  }

  async setMasterLevel(level: number): Promise<void> {
    const desk = await this.getDesk();
    await desk.setMasterLevel(level);
  }

  async setGrandMaster(level: number): Promise<void> {
    const desk = await this.getDesk();
    await desk.setGrandMaster(level);
  }

  async blackoutAll(): Promise<void> {
    const desk = await this.getDesk();
    await desk.blackoutAll();
  }

  async clearAll(): Promise<void> {
    const desk = await this.getDesk();
    await desk.clearAll();
  }

  async setEncoderValue(encoderId: number, value: number): Promise<void> {
    const enc = await this.getEncoder(encoderId);
    await enc.setValue(value);
  }

  async adjustEncoder(encoderId: number, direction: boolean, amount: number = 0.01): Promise<void> {
    const enc = await this.getEncoder(encoderId);
    await enc.adjustValue(direction, amount);
  }

  async recallScene(sceneId: number): Promise<void> {
    const scene = await this.getScene(sceneId);
    await scene.recall();
  }

  async pressButton(buttonId: number): Promise<void> {
    const btn = await this.getButton(buttonId);
    await btn.press();
  }

  async releaseButton(buttonId: number): Promise<void> {
    const btn = await this.getButton(buttonId);
    await btn.release();
  }

  async setFixtureAttribute(fixtureId: number, attributeId: number, value: number): Promise<void> {
    const fixture = await this.getFixture(fixtureId);
    await fixture.setAttribute(attributeId, value);
  }

  async setGroupLevel(groupId: number, level: number): Promise<void> {
    const group = await this.getGroup(groupId);
    await group.setValue(level);
  }

  subscribePropertyUpdates(objectId: number, property: string, callback: (value: any) => void): void {
    const key = `${objectId}_${property}`;
    if (!this.propertySubscriptions.has(key)) {
      this.propertySubscriptions.set(key, new Set());
    }
    this.propertySubscriptions.get(key)!.add(callback);

    const signalKey = `propertyUpdate_${objectId}_${property}`;
    this.protocol.on(signalKey, callback);
  }

  unsubscribePropertyUpdates(objectId: number, property: string, callback: (value: any) => void): void {
    const key = `${objectId}_${property}`;
    const subscriptions = this.propertySubscriptions.get(key);
    if (subscriptions) {
      subscriptions.delete(callback);
      if (subscriptions.size === 0) {
        this.propertySubscriptions.delete(key);
      }
    }

    const signalKey = `propertyUpdate_${objectId}_${property}`;
    this.protocol.off(signalKey, callback);
  }

  async getAvailableObjects(): Promise<ObjectInfo[]> {
    try {
      const desk = await this.getDesk();
      const objectList = await desk.getAvailableObjects();
      return objectList || [];
    } catch (error) {
      throw new Error(`Failed to get available objects: ${error}`);
    }
  }

  async waitForCondition(condition: () => boolean | Promise<boolean>, timeout: number = 30000): Promise<boolean> {
    const startTime = Date.now();
    const pollInterval = 100;

    return new Promise((resolve, reject) => {
      const checkCondition = async () => {
        if (await condition()) {
          resolve(true);
          return;
        }

        if (Date.now() - startTime >= timeout) {
          reject(new Error(`Condition not met within ${timeout}ms timeout`));
          return;
        }

        setTimeout(checkCondition, pollInterval);
      };

      checkCondition();
    });
  }

  async saveShow(filename?: string): Promise<void> {
    try {
      const desk = await this.getDesk();
      await desk.saveShowToFile(filename);
    } catch (error) {
      throw new Error(`Failed to save show${filename ? ` to ${filename}` : ''}: ${error}`);
    }
  }

  async loadShow(filename: string): Promise<void> {
    try {
      const desk = await this.getDesk();
      await desk.loadShow(filename);
    } catch (error) {
      throw new Error(`Failed to load show from ${filename}: ${error}`);
    }
  }

  private handleProtocolError(error: ProtocolError): void {
    this.emit('protocolError', error);
    console.error(`Protocol error [${ErrorCode[error.code]}]: ${error.message}`);

    if (error.isFatal) {
      this.disconnect();
      this.emit('fatalError', error);
    } else if (error.isTransient) {
      if (this.options.autoReconnect && error.canRetry) {
        this.scheduleReconnect();
      }
    }
  }

  validateConnection(): boolean {
    const state = this.getConnectionState();
    if (state !== ConnectionState.Connected) {
      console.error('Operation failed: not connected to desk');
      return false;
    }
    return true;
  }

  validateRequest(objectId?: number, methodName?: string, parameters?: any[]): boolean {
    if (objectId !== undefined && objectId < 0) {
      console.error('Invalid request: objectId must be non-negative');
      return false;
    }

    if (methodName !== undefined && typeof methodName !== 'string') {
      console.error('Invalid request: methodName must be a string');
      return false;
    }

    if (parameters !== undefined && !Array.isArray(parameters)) {
      console.error('Invalid request: parameters must be an array');
      return false;
    }

    return true;
  }

  private async executeWithValidation<T>(
    operation: () => Promise<T>,
    errorContext: string
  ): Promise<T> {
    if (!this.validateConnection()) {
      throw new Error(`Cannot ${errorContext}: not connected`);
    }

    try {
      return await operation();
    } catch (error: any) {
      if (error.code === ErrorCode.ConnectionLost && this.options.autoReconnect) {
        console.log(`Connection lost during ${errorContext}, attempting reconnection...`);
        await this.reconnect();
        return await operation();
      }
      throw error;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }

    const interval = this.options.reconnectInterval || 5000;
    console.log(`Attempting to reconnect in ${interval}ms...`);

    this.reconnectTimer = setTimeout(async () => {
      try {
        await this.connect();
      } catch (error) {
        if (this.options.autoReconnect) {
          this.scheduleReconnect();
        }
      }
    }, interval);
  }

  on(event: string, callback: (...args: any[]) => void): void {
    if (!this.eventHandlers.has(event)) {
      this.eventHandlers.set(event, []);
    }
    this.eventHandlers.get(event)!.push(callback);
  }

  off(event: string, callback?: (...args: any[]) => void): void {
    const handlers = this.eventHandlers.get(event);
    if (handlers) {
      if (callback) {
        const index = handlers.indexOf(callback);
        if (index >= 0) {
          handlers.splice(index, 1);
        }
      } else {
        handlers.length = 0;
      }
    }
  }

  private emit(event: string, ...args: any[]): void {
    const handlers = this.eventHandlers.get(event);
    if (handlers) {
      for (const handler of handlers) {
        handler(...args);
      }
    }
  }

  async fetchTranslationFile(locale: string, force: boolean = false): Promise<Buffer> {
    try {
      return await this.protocol.fetchTranslationFile(locale, force);
    } catch (error) {
      console.error(`Failed to fetch translation file for locale ${locale}:`, error);
      throw error;
    }
  }

  getTranslationCache(): { [locale: string]: { data: Buffer; version: number; timestamp: number } } {
    return this.protocol.getTranslationCache();
  }

  clearTranslationCache(): void {
    this.protocol.clearTranslationCache();
  }

  async createDynamicReplica(objectName: string): Promise<DynamicReplica> {
    try {
      const objectId = Math.floor(Math.random() * 10000) + 10000;
      const replica = new DynamicReplica(objectId, this.protocol);
      await replica.initialize();
      return replica;
    } catch (error) {
      console.error(`Failed to create dynamic replica for ${objectName}:`, error);
      throw error;
    }
  }

  async acquireDynamicObject(objectName: string): Promise<any> {
    try {
      return await this.protocol.acquireDynamicObject(objectName);
    } catch (error) {
      console.error(`Failed to acquire dynamic object ${objectName}:`, error);
      throw error;
    }
  }

  // createReplicaModel and createTreeReplicaModel methods removed - ReplicaModel is abstract

  async storePassword(consoleUuid?: string): Promise<void> {
    if (!this.options.password) {
      throw new Error('No password provided');
    }

    const serverUuid = this.protocol.getServerUuid();
    AuthManager.storePassword(
      this.options.host,
      this.options.port || 9999,
      this.options.password,
      consoleUuid || (serverUuid ? serverUuid.toString('hex') : undefined)
    );
  }

  async getStoredPassword(consoleUuid?: string): Promise<string | null> {
    const serverUuid = this.protocol.getServerUuid();
    return AuthManager.getPassword(
      this.options.host,
      this.options.port || 9999,
      consoleUuid || (serverUuid ? serverUuid.toString('hex') : undefined)
    );
  }

  clearStoredPassword(consoleUuid?: string): void {
    const serverUuid = this.protocol.getServerUuid();
    AuthManager.clearPassword(
      this.options.host,
      this.options.port || 9999,
      consoleUuid || (serverUuid ? serverUuid.toString('hex') : undefined)
    );
  }

  getClientUuid(): string {
    return AuthManager.getClientUuid();
  }

  registerConnectionInfo(
    consoleUuid?: string,
    consoleName?: string,
    apiVersion?: any,
    softwareVersion?: any
  ): string {
    return AuthManager.registerConnection(
      this.options.host,
      this.options.port || 9999,
      consoleUuid,
      consoleName,
      apiVersion,
      softwareVersion
    );
  }

  getRecentConnections(limit: number = 5): any[] {
    return AuthManager.getRecentConnections(limit);
  }

  clearConnectionHistory(): void {
    AuthManager.clearAllConnections();
  }

  clearPasswordCache(): void {
    AuthManager.clearAllPasswords();
  }

  // Cache Management Methods
  private fileCacheCleared: boolean = false;
  private componentCacheCleared: boolean = false;
  private remoteCacheId: Buffer | null = null;
  private fileRequestCount: number = 0;

  clearFileCache(): void {
    this.fileCacheCleared = true;
    this.emit('fileCacheCleared');
    console.log('File cache cleared');
  }

  clearFileCacheImpl(): void {
    this.fileCacheCleared = false;
    this.emit('fileCacheClearedImpl');
    console.log('File cache cleared internally');
  }

  clearComponentCache(): void {
    this.componentCacheCleared = true;
    this.emit('componentCacheCleared');
    console.log('Component cache cleared');
  }

  requestClearFileCaches(): void {
    this.emit('clearFileCachesRequested');
    console.log('File cache clearing requested');
  }

  setRemoteCacheId(cacheId: Buffer): void {
    this.remoteCacheId = cacheId;
    this.remoteCacheIdChanged();
  }

  remoteCacheIdChanged(): void {
    this.emit('remoteCacheIdChanged', this.remoteCacheId);
  }

  resetFileRequests(): void {
    this.fileRequestCount = 0;
    this.emit('fileRequestsReset');
  }

  incFileRequests(): void {
    this.fileRequestCount++;
    this.emit('fileRequestsIncremented', this.fileRequestCount);
  }

  decFileRequests(): void {
    if (this.fileRequestCount > 0) {
      this.fileRequestCount--;
    }
    this.emit('fileRequestsDecremented', this.fileRequestCount);
  }

  getFileRequestCount(): number {
    return this.fileRequestCount;
  }

  // UI Management Methods
  private currentViewSource: string = '';
  private uiVisible: boolean = false;
  private isFinishedLoading: boolean = false;

  showView(): void {
    this.uiVisible = true;
    this.showUIChanged(true);
    this.emit('viewShown');
  }

  destroyView(): void {
    this.uiVisible = false;
    this.currentViewSource = '';
    this.emit('viewDestroyed');
  }

  setSource(url: string): void {
    this.currentViewSource = url;
    this.emit('sourceChanged', url);
    console.log(`QML source set to: ${url}`);
  }

  clearSource(): void {
    this.currentViewSource = '';
    this.emit('sourceCleared');
    console.log('QML source cleared');
  }

  getSource(): string {
    return this.currentViewSource;
  }

  showUIChanged(isVisible: boolean): void {
    this.uiVisible = isVisible;
    this.emit('showUIChanged', isVisible);
  }

  isUIVisible(): boolean {
    return this.uiVisible;
  }

  showErrorNotification(message: string, timeout: number): void {
    this.emit('errorNotification', { message, timeout });
    console.error(`Error notification: ${message} (timeout: ${timeout}ms)`);
  }

  // Node Management Methods
  private nodeConnected: boolean = false;

  connectNode(): void {
    this.nodeConnected = true;
    this.emit('nodeConnected');
    console.log('Node connected');
  }

  deleteReplicas(): void {
    for (const [name, obj] of this.remoteObjects.entries()) {
      if (obj.release) {
        obj.release();
      }
    }
    this.remoteObjects.clear();
    this.emit('replicasDeleted');
    console.log('Replicas deleted');
  }

  destroyFactoryAndNode(): void {
    this.nodeConnected = false;
    this.deleteReplicas();
    DynamicReplicaFactory.releaseAllReplicas();
    this.protocol = null!;
    this.emit('factoryAndNodeDestroyed');
    console.log('Factory and node destroyed');
  }

  onNodeDestroyed(): void {
    this.nodeConnected = false;
    this.emit('nodeDestroyed');
    console.log('Node destroyed');
  }

  nodeError(error: string): void {
    this.emit('nodeError', error);
    console.error(`Node error: ${error}`);
  }

  setupGlobalProxies(): void {
    this.emit('globalProxiesSetup');
    console.log('Global proxies set up');
  }

  isNodeConnected(): boolean {
    return this.nodeConnected;
  }

  // Connection State Methods
  private autoRestore: boolean = false;
  private connectionAttemptCancelled: boolean = false;

  cancelConnectionAttempt(): void {
    this.connectionAttemptCancelled = true;
    this.emit('connectionAttemptCancelled');
    console.log('Connection attempt cancelled');
  }

  resetConnectionParameters(): void {
    this.autoRestore = false;
    this.connectionAttemptCancelled = false;
    this.emit('connectionParametersReset');
  }

  attemptRestoreLostConnectionChanged(autoRestore: boolean): void {
    this.autoRestore = autoRestore;
    this.emit('attemptRestoreLostConnectionChanged', autoRestore);
  }

  isAutoRestoreEnabled(): boolean {
    return this.autoRestore;
  }

  connectionAttemptFailed(): void {
    this.emit('connectionAttemptFailed');
    console.log('Connection attempt failed');
  }

  connectionTimeOut(): void {
    this.emit('connectionTimeOut');
    console.log('Connection timeout');
  }

  connectionLegacyMismatch(): void {
    this.emit('connectionLegacyMismatch');
    console.log('Connection legacy version mismatch');
  }

  isConnectionAttemptCancelled(): boolean {
    return this.connectionAttemptCancelled;
  }

  // File Transfer Methods (direct on client)
  private fileTransferAvailable: boolean = false;
  private fileTransferMessage: string = '';
  private downloadProgress: number = 0;

  setFileTransferAvailable(available: boolean): void {
    this.fileTransferAvailable = available;
    this.fileTransferAvailableChanged(available);
    console.log(`File transfer ${available ? 'enabled' : 'disabled'}`);
  }

  fileTransferAvailableChanged(available: boolean): void {
    this.fileTransferAvailable = available;
    this.emit('fileTransferAvailableChanged', available);
  }

  isFileTransferAvailable(): boolean {
    return this.fileTransferAvailable;
  }

  setFileTransferMessage(message: string): void {
    this.fileTransferMessage = message;
    this.fileTransferMessageChanged(message);
  }

  fileTransferMessageChanged(message: string): void {
    this.fileTransferMessage = message;
    this.emit('fileTransferMessageChanged', message);
  }

  getFileTransferMessage(): string {
    return this.fileTransferMessage;
  }

  downloadProgressChanged(progress: number): void {
    this.downloadProgress = progress;
    this.emit('downloadProgressChanged', progress);
  }

  getDownloadProgress(): number {
    return this.downloadProgress;
  }

  fileTransferFailed(): void {
    this.emit('fileTransferFailed');
    console.log('File transfer failed');
  }

  // Translation Methods
  private legacyTranslationEnabled: boolean = false;

  setLegacyTranslation(enabled: boolean): void {
    this.legacyTranslationEnabled = enabled;
    this.emit('legacyTranslationChanged', enabled);
    console.log(`Legacy translation ${enabled ? 'enabled' : 'disabled'}`);
  }

  isLegacyTranslationEnabled(): boolean {
    return this.legacyTranslationEnabled;
  }

  quickqTranslationFileNotFound(locale: string): void {
    this.emit('translationFileNotFound', locale);
    console.log(`Translation file not found for locale: ${locale}`);
  }

  // Enum Object Methods
  private enumObjectNames: string[] = [];

  updateEnumObjectStates(): void {
    this.emit('enumObjectStatesUpdated');
  }

  setEnumObjectNames(names: string[]): void {
    this.enumObjectNames = names;
    this.emit('enumObjectNamesChanged', names);
  }

  getEnumObjectNames(): string[] {
    return [...this.enumObjectNames];
  }

  disconnectEnumObjects(): void {
    for (const [name, obj] of this.remoteObjects.entries()) {
      if (name.startsWith('Enum_') && obj.release) {
        obj.release();
        this.remoteObjects.delete(name);
      }
    }
    this.enumObjectNames = [];
    this.emit('enumObjectsDisconnected');
    console.log('Enum objects disconnected');
  }

  // QML/View Methods
  private appState: number = 0;
  private lastRequestedFile: string = '';
  private urlBodgeEnabled: boolean = false;

  receiveQMLMessages(messages: string[]): void {
    for (const message of messages) {
      this.emit('qmlMessageReceived', message);
    }
  }

  appStateChanged(state: number): void {
    this.appState = state;
    this.emit('appStateChanged', state);
  }

  getAppState(): number {
    return this.appState;
  }

  setFinishedLoading(loaded: boolean): void {
    this.isFinishedLoading = loaded;
    this.finishedLoadingChanged(loaded);
    console.log(`Finished loading: ${loaded}`);
  }

  finishedLoadingChanged(loaded: boolean): void {
    this.isFinishedLoading = loaded;
    this.emit('finishedLoadingChanged', loaded);
  }

  getFinishedLoading(): boolean {
    return this.isFinishedLoading;
  }

  // Other Methods
  versionMismatch(clientVersion: number, serverVersion: number): void {
    this.emit('versionMismatch', { clientVersion, serverVersion });
    console.error(`Version mismatch: client=${clientVersion}, server=${serverVersion}`);
  }

  networkFileError(): void {
    this.emit('networkFileError');
    console.error('Network file error');
  }

  iconCacheInitialised(): void {
    this.emit('iconCacheInitialised');
    console.log('Icon cache initialized');
  }

  connectIconCacheToQmlEngine(): void {
    this.emit('iconCacheConnectedToQml');
    console.log('Icon cache connected to QML engine');
  }

  urlBodge(): void {
    this.urlBodgeEnabled = true;
    this.urlBodgeChanged(true);
  }

  urlBoggle(): void {
    this.urlBodgeEnabled = false;
    this.urlBodgeChanged(false);
  }

  urlBodgeChanged(enabled: boolean): void {
    this.urlBodgeEnabled = enabled;
    this.emit('urlBodgeChanged', enabled);
  }

  isUrlBodgeEnabled(): boolean {
    return this.urlBodgeEnabled;
  }

  lastRequestedFileChanged(file: string): void {
    this.lastRequestedFile = file;
    this.emit('lastRequestedFileChanged', file);
  }

  getLastRequestedFile(): string {
    return this.lastRequestedFile;
  }

  private hasConnectedThisSession: boolean = false;

  setHasConnectedThisSession(connected: boolean): void {
    this.hasConnectedThisSession = connected;
    this.emit('hasConnectedThisSessionChanged', connected);
  }

  hasConnectedInThisSession(): boolean {
    return this.hasConnectedThisSession;
  }

  rejectConnectionAttempt(): void {
    this.emit('connectionAttemptRejected');
    console.log('Connection attempt rejected');
  }

  reqLocalError(error: string): void {
    this.emit('localError', error);
    console.error(`Local error: ${error}`);
  }

  deleteQMLCache(): void {
    this.emit('qmlCacheDeleted');
    console.log('QML cache deleted');
  }

  private setupNativeCallbackHandlers(): void {
    this.protocol.on('needPassword', () => this.handleNeedPassword());
    this.protocol.on('wrongPassword', () => this.handleWrongPassword());
    this.protocol.on('consoleAPIVersion', (data: any) => this.handleConsoleAPIVersion(data));
    this.protocol.on('passwordChallenge', (challenge: any) => this.handlePasswordChallenge(challenge));
  }

  needPassword(): void {
    this.emit('needPassword');
    console.log('Server requires password authentication');
  }

  private async handleNeedPassword(): Promise<void> {
    this.emit('needPassword');

    const serverKey = this.getServerKey();
    const storedPassword = this.enhancedPasswordManager.getPassword(serverKey);

    if (storedPassword) {
      this.options.password = storedPassword;
      await this.retryAuthentication();
      return;
    }

    if (this.passwordChallengeActive && this.passwordChallengeResolve) {
      return;
    }

    this.passwordChallengeActive = true;

    const password = await new Promise<string>((resolve) => {
      this.passwordChallengeResolve = resolve;
      this.emit('passwordRequired', {
        host: this.options.host,
        port: this.options.port,
        retryCount: this.currentPasswordAttempts,
        maxAttempts: this.passwordRetryConfig.maxAttempts,
        lockoutRemaining: this.getLockoutRemaining()
      });
    });

    this.passwordChallengeActive = false;
    this.passwordChallengeResolve = null;

    this.options.password = password;
    this.enhancedPasswordManager.storePassword(serverKey, password, this.protocol.getServerUuid()?.toString('hex') || undefined);
    await this.retryAuthentication();
  }

  wrongPassword(): void {
    this.emit('authenticationFailed');
    console.log('Authentication failed - wrong password');
  }

  private async handleWrongPassword(): Promise<void> {
    const serverKey = this.getServerKey();
    this.enhancedPasswordManager.recordFailedAttempt(serverKey);
    this.currentPasswordAttempts++;

    this.emit('authenticationFailed', {
      attempt: this.currentPasswordAttempts,
      maxAttempts: this.passwordRetryConfig.maxAttempts,
      remainingAttempts: this.getRemainingAttempts(),
      lockoutRemaining: this.getLockoutRemaining()
    });

    this.clearStoredPassword();
    this.options.password = undefined;

    if (this.isLockedOut()) {
      const lockoutTime = this.getLockoutRemaining();
      this.emit('authenticationLockedOut', {
        lockoutDuration: this.passwordRetryConfig.lockoutDuration,
        lockoutRemaining: lockoutTime,
        retryAfter: new Date(Date.now() + lockoutTime)
      });
      return;
    }

    if (this.currentPasswordAttempts < this.passwordRetryConfig.maxAttempts) {
      await this.delay(this.passwordRetryConfig.retryDelay);
      await this.handleNeedPassword();
    } else {
      this.enableLockout();
      this.emit('authenticationFailed', {
        attempt: this.currentPasswordAttempts,
        maxAttempts: this.passwordRetryConfig.maxAttempts,
        remainingAttempts: 0,
        lockedOut: true,
        lockoutDuration: this.passwordRetryConfig.lockoutDuration
      });
    }
  }

  consoleAPIVersion(version?: number): void {
    if (version !== undefined) {
      this.emit('consoleAPIVersion', { version });
      console.log(`Console API version: ${version}`);
    } else {
      this.emit('consoleAPIVersion', { version: 1 });
    }
  }

  private handleConsoleAPIVersion(data: { version: number }): void {
    this.emit('consoleAPIVersion', data);
    console.log(`Console API version negotiation: ${data.version}`);
  }

  private handlePasswordChallenge(challenge: any): void {
    this.emit('passwordChallenge', challenge);
    this.handleNeedPassword();
  }

  async submitPassword(password: string): Promise<boolean> {
    if (this.passwordChallengeResolve) {
      this.passwordChallengeResolve(password);
      return true;
    }
    return false;
  }

  cancelPasswordChallenge(): void {
    if (this.passwordChallengeResolve) {
      this.passwordChallengeResolve = null;
      this.passwordChallengeActive = false;
      this.emit('passwordChallengeCancelled');
    }
  }

  private async retryAuthentication(): Promise<void> {
    try {
      await this.protocol.reauthenticate();
      this.currentPasswordAttempts = 0;
      this.enhancedPasswordManager.clearFailedAttempts(this.getServerKey());
    } catch (error) {
      console.error('Authentication retry failed:', error);
    }
  }

  private getServerKey(): string {
    const serverUuid = this.protocol.getServerUuid();
    const uuid = serverUuid ? serverUuid.toString('hex') : undefined;
    return this.enhancedPasswordManager.getServerKey(
      this.options.host,
      this.options.port || 9999,
      uuid
    );
  }

  setPasswordRetryConfig(config: Partial<PasswordRetryConfig>): void {
    Object.assign(this.passwordRetryConfig, config);
    this.enhancedPasswordManager.setRetryConfig(config);
    this.emit('passwordRetryConfigUpdated', this.passwordRetryConfig);
  }

  getPasswordRetryConfig(): PasswordRetryConfig {
    return { ...this.passwordRetryConfig };
  }

  isLockedOut(): boolean {
    if (this.lockedUntil && Date.now() < this.lockedUntil) {
      return true;
    }
    return this.enhancedPasswordManager.isLocked(this.getServerKey());
  }

  getLockoutRemaining(): number {
    const lockoutTime = this.enhancedPasswordManager.getLockoutTime(this.getServerKey());
    if (lockoutTime) {
      return Math.max(0, lockoutTime - Date.now());
    }
    if (this.lockedUntil && Date.now() < this.lockedUntil) {
      return this.lockedUntil - Date.now();
    }
    return 0;
  }

  getRemainingAttempts(): number {
    return this.enhancedPasswordManager.getRemainingAttempts(this.getServerKey());
  }

  private enableLockout(): void {
    this.lockedUntil = Date.now() + this.passwordRetryConfig.lockoutDuration;
    this.enhancedPasswordManager.recordFailedAttempt(this.getServerKey());
  }

  unlockPassword(): void {
    this.lockedUntil = null;
    this.currentPasswordAttempts = 0;
    this.enhancedPasswordManager.unlock(this.getServerKey());
    this.emit('passwordUnlocked');
  }

  getPasswordEntry(): { failedAttempts: number; maxAttempts: number; lockoutRemaining: number; lastUsed: number | undefined } | null {
    const entry = this.enhancedPasswordManager.getPasswordEntry(this.getServerKey());
    if (!entry) {
      return null;
    }
    return {
      failedAttempts: entry.failedAttempts,
      maxAttempts: entry.maxAttempts,
      lockoutRemaining: this.getLockoutRemaining(),
      lastUsed: entry.lastUsed
    };
  }

  setPasswordForConsole(consoleUuid: string, password: string): void {
    const serverKey = this.enhancedPasswordManager.getServerKey(
      this.options.host,
      this.options.port || 9999,
      consoleUuid
    );
    this.enhancedPasswordManager.storePassword(serverKey, password, consoleUuid);
    this.emit('passwordStored', { consoleUuid });
  }

  getPasswordForConsole(consoleUuid: string): string | null {
    const serverKey = this.enhancedPasswordManager.getServerKey(
      this.options.host,
      this.options.port || 9999,
      consoleUuid
    );
    return this.enhancedPasswordManager.getPassword(serverKey);
  }

  clearPasswordForConsole(consoleUuid: string): void {
    const serverKey = this.enhancedPasswordManager.getServerKey(
      this.options.host,
      this.options.port || 9999,
      consoleUuid
    );
    this.enhancedPasswordManager.removePassword(serverKey);
    this.emit('passwordCleared', { consoleUuid });
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  getEnhancedPasswordManager(): EnhancedPasswordManager {
    return this.enhancedPasswordManager;
  }

  exportPasswordCache(): string {
    return this.enhancedPasswordManager.exportCache();
  }

  importPasswordCache(data: string): boolean {
    const success = this.enhancedPasswordManager.importCache(data);
    if (success) {
      this.emit('passwordCacheImported');
    }
    return success;
  }
}