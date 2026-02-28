import { QuickQProtocol } from '../protocol/quickq-protocol';
import { DynamicObjectInfo, DynamicPropertyInfo, DynamicMethodInfo, DynamicSignalInfo, DynamicParameterInfo, Variant } from '../types';
import { RemoteObjectProxy, RemoteObjectProxyFactory } from './remote-object-proxy';

export class DynamicReplica {
  protected objectId: number;
  protected protocol: QuickQProtocol;
  protected objectInfo: DynamicObjectInfo | null = null;
  protected properties: Map<string, Variant> = new Map();
  protected signalCallbacks: Map<string, Set<(...args: any[]) => void>> = new Map();
  protected propertyCallbacks: Map<string, Set<(value: Variant) => void>> = new Map();
  protected initialized: boolean = false;

  constructor(objectId: number, protocol: QuickQProtocol) {
    this.objectId = objectId;
    this.protocol = protocol;
    this.setupEventHandlers();
  }

  private setupEventHandlers(): void {
    this.protocol.on('propertyUpdate', (data: any) => {
      if (data.objectId === this.objectId) {
        this.handlePropertyUpdate(data.propertyName, data.value);
      }
    });

    this.protocol.on('signalEmit', (data: any) => {
      if (data.objectId === this.objectId) {
        this.handleSignalEmit(data.signalName, data.parameters);
      }
    });
  }

  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    const objectName = await this.getObjectName();

    const stream = new (require('./qdatastream')).QDataStream();
    stream.writeString(objectName);

    this.objectInfo = await this.protocol['acquireDynamicObject'](objectName);

    if (this.objectInfo) {
      this.initialized = true;
      this.onInitialized();
    }
  }

  async getProperties(): Promise<DynamicPropertyInfo[]> {
    await this.ensureInitialized();
    return this.objectInfo?.properties || [];
  }

  async getMethods(): Promise<DynamicMethodInfo[]> {
    await this.ensureInitialized();
    return this.objectInfo?.methods || [];
  }

  async getSignals(): Promise<DynamicSignalInfo[]> {
    await this.ensureInitialized();
    return this.objectInfo?.signals || [];
  }

  async getProperty(name: string): Promise<Variant> {
    await this.ensureInitialized();

    if (this.properties.has(name)) {
      return this.properties.get(name)!;
    }

    const value = this.protocol.getProperty(this.objectId, name);
    this.properties.set(name, value);
    return value;
  }

  async setProperty(name: string, value: Variant): Promise<void> {
    await this.ensureInitialized();

    const propertyInfo = this.objectInfo?.properties.find(p => p.name === name);
    if (!propertyInfo) {
      throw new Error(`Property ${name} not found`);
    }

    if (!propertyInfo.writable) {
      throw new Error(`Property ${name} is read-only`);
    }

    this.protocol.sendPropertySet(this.objectId, name, value);
    this.properties.set(name, value);
  }

  async callMethod(name: string, ...args: Variant[]): Promise<Variant> {
    await this.ensureInitialized();

    const methodInfo = this.objectInfo?.methods.find(m => m.name === name);
    if (!methodInfo) {
      throw new Error(`Method ${name} not found`);
    }

    return this.protocol.sendMethodCall(this.objectId, name, args);
  }

  async callMethodWithNamedParameters(name: string, params: { [key: string]: Variant }): Promise<Variant> {
    await this.ensureInitialized();

    const methodInfo = this.objectInfo?.methods.find(m => m.name === name);
    if (!methodInfo) {
      throw new Error(`Method ${name} not found`);
    }

    const args: Variant[] = [];
    for (const paramInfo of methodInfo.parameters) {
      const value = params[paramInfo.name];
      if (value === undefined) {
        throw new Error(`Missing parameter: ${paramInfo.name}`);
      }
      args.push(value);
    }

    return this.protocol.sendMethodCall(this.objectId, name, args);
  }

  subscribeSignal(name: string, callback: (...args: any[]) => void): void {
    if (!this.signalCallbacks.has(name)) {
      this.signalCallbacks.set(name, new Set());
      this.protocol.sendSignalSubscribe(this.objectId, name);
    }

    this.signalCallbacks.get(name)!.add(callback);
  }

  unsubscribeSignal(name: string, callback: (...args: any[]) => void): void {
    const callbacks = this.signalCallbacks.get(name);
    if (!callbacks) {
      return;
    }

    callbacks.delete(callback);

    if (callbacks.size === 0) {
      this.signalCallbacks.delete(name);
      this.protocol.sendSignalUnsubscribe(this.objectId, name);
    }
  }

  subscribeProperty(name: string, callback: (value: Variant) => void): void {
    if (!this.propertyCallbacks.has(name)) {
      this.propertyCallbacks.set(name, new Set());
      this.protocol.sendPropertySubscribe(this.objectId, name);
    }

    this.propertyCallbacks.get(name)!.add(callback);
  }

  unsubscribeProperty(name: string, callback: (value: Variant) => void): void {
    const callbacks = this.propertyCallbacks.get(name);
    if (!callbacks) {
      return;
    }

    callbacks.delete(callback);

    if (callbacks.size === 0) {
      this.propertyCallbacks.delete(name);
      this.protocol.sendPropertyUnsubscribe(this.objectId, name);
    }
  }

  private handlePropertyUpdate(propertyName: string, value: Variant): void {
    this.properties.set(propertyName, value);

    const callbacks = this.propertyCallbacks.get(propertyName);
    if (callbacks) {
      for (const callback of callbacks) {
        try {
          callback(value);
        } catch (error) {
          console.error(`Error in property callback for ${propertyName}:`, error);
        }
      }
    }

    this.onPropertyChanged(propertyName, value);
  }

  private handleSignalEmit(signalName: string, parameters: any[]): void {
    const callbacks = this.signalCallbacks.get(signalName);
    if (callbacks) {
      for (const callback of callbacks) {
        try {
          callback(...parameters);
        } catch (error) {
          console.error(`Error in signal callback for ${signalName}:`, error);
        }
      }
    }

    this.onSignalEmitted(signalName, parameters);
  }

  getObjectInfo(): DynamicObjectInfo | null {
    return this.objectInfo;
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  getObjectId(): number {
    return this.objectId;
  }

  async refreshObjectInfo(): Promise<void> {
    this.objectInfo = null;
    this.initialized = false;
    await this.initialize();
  }

  protected onPropertyChanged(propertyName: string, value: Variant): void {}
  protected onSignalEmitted(signalName: string, parameters: any[]): void {}
  protected onInitialized(): void {}

  protected async ensureInitialized(): Promise<void> {
    if (!this.initialized) {
      await this.initialize();
    }
  }

  private async getObjectName(): Promise<string> {
    return `dynamic_${this.objectId}`;
  }

  destroy(): void {
    for (const [signalName, callbacks] of this.signalCallbacks) {
      for (const callback of callbacks) {
        this.protocol.sendSignalUnsubscribe(this.objectId, signalName);
      }
    }

    for (const [propertyName, callbacks] of this.propertyCallbacks) {
      for (const callback of callbacks) {
        this.protocol.sendPropertyUnsubscribe(this.objectId, propertyName);
      }
    }

    this.signalCallbacks.clear();
    this.propertyCallbacks.clear();
    this.properties.clear();
    this.objectInfo = null;
    this.initialized = false;
  }
}

export class DynamicReplicaFactory {
  private static replicas: Map<number, DynamicReplica> = new Map();
  private static protocol: QuickQProtocol | null = null;
  private static nextObjectId: number = 1000;
  private static remoteObjectProxy: RemoteObjectProxy | null = null;

  static initialize(protocol: QuickQProtocol): void {
    this.protocol = protocol;
    RemoteObjectProxyFactory.initialize(protocol);
  }

  static setRemoteObjectProxy(proxy: RemoteObjectProxy): void {
    this.remoteObjectProxy = proxy;
    this.remoteObjectProxy.setProtocol(this.protocol!);
  }

  static getRemoteObjectProxy(): RemoteObjectProxy | null {
    return this.remoteObjectProxy;
  }

  static async createReplica(objectName: string): Promise<DynamicReplica> {
    if (!this.protocol) {
      throw new Error('DynamicReplicaFactory not initialized');
    }

    if (this.remoteObjectProxy) {
      return this.remoteObjectProxy.connectDynamic(objectName);
    }

    const objectId = this.nextObjectId++;
    const replica = new DynamicReplica(objectId, this.protocol);
    await replica.initialize();

    this.replicas.set(objectId, replica);
    return replica;
  }

  static getReplica(objectId: number): DynamicReplica | undefined {
    return this.replicas.get(objectId);
  }

  static getReplicaByObjectName(objectName: string): DynamicReplica | undefined {
    for (const replica of this.replicas.values()) {
      const info = replica.getObjectInfo();
      if (info && info.name === objectName) {
        return replica;
      }
    }
    return undefined;
  }

  static releaseReplica(replica: DynamicReplica): void {
    replica.destroy();
    this.replicas.delete(replica.getObjectId());
  }

  static releaseAllReplicas(): void {
    for (const replica of this.replicas.values()) {
      replica.destroy();
    }
    this.replicas.clear();
  }

  static getReplicaCount(): number {
    return this.replicas.size;
  }
}
