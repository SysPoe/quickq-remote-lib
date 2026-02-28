import { QuickQProtocol } from '../protocol/quickq-protocol';
import { RemoteObject } from './remote-objects';
import { DynamicReplica } from './dynamic-replica';
import { Variant } from '../types';

export interface EnumOption {
  value: string;
  label: string;
  enabled: boolean;
  index: number;
}

export interface EnumChangeNotification {
  enumName: string;
  oldIndex: number;
  newIndex: number;
  oldOption: string;
  newOption: string;
  timestamp: number;
}

export class EnhancedEnumObject extends RemoteObject {
  private dynamicReplica: DynamicReplica | null = null;
  private cachedOptions: EnumOption[] = [];
  private optionsLastUpdated: number = 0;
  private currentIndex: number = -1;
  private indexLastUpdated: number = 0;
  private subscriptionCallbacks: Set<(change: EnumChangeNotification) => void> = new Set();
  private initialized: boolean = false;
  private refreshInterval: NodeJS.Timeout | null = null;
  private autoRefreshInterval: number = 0;
  private enumName: string;

  constructor(protocol: QuickQProtocol, enumName: string) {
    super(protocol, `Enum_${enumName}`, 0x29);
    this.enumName = enumName;
  }

  private eventListeners: Map<string, Set<(...args: any[]) => void>> = new Map();

  on(event: string, callback: (...args: any[]) => void): void {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, new Set());
    }
    this.eventListeners.get(event)!.add(callback);
  }

  off(event: string, callback: (...args: any[]) => void): void {
    const listeners = this.eventListeners.get(event);
    if (listeners) {
      listeners.delete(callback);
    }
  }

  emit(event: string, ...args: any[]): void {
    const listeners = this.eventListeners.get(event);
    if (listeners) {
      listeners.forEach(callback => callback(...args));
    }
  }

  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    try {
      this.dynamicReplica = new DynamicReplica(this.objectId!, this.protocol);
      await this.dynamicReplica.initialize();

      await this.refreshOptions();
      await this.refreshIndex();

      this.initialized = true;
      this.setupPropertySubscription();
    } catch (error) {
      console.error(`Failed to initialize enhanced enum ${this.enumName}:`, error);
      throw error;
    }
  }

  private setupPropertySubscription(): void {
    if (!this.dynamicReplica) {
      return;
    }

    const oldIndex = this.currentIndex;

    this.dynamicReplica.subscribeProperty('currentIndex', async (value: Variant) => {
      const newIndex = value as number;

      if (newIndex !== oldIndex) {
        this.handleIndexChanged(newIndex, oldIndex);
      }
    });

    this.dynamicReplica.subscribeProperty('options', async (value: Variant) => {
      const newOptions = value as string[];
      await this.handleOptionsChanged(newOptions);
    });
  }

  private async handleIndexChanged(newIndex: number, oldIndex: number): Promise<void> {
    const oldOption = this.cachedOptions[oldIndex]?.value || '';
    const newOption = this.cachedOptions[newIndex]?.value || '';

    this.currentIndex = newIndex;
    this.indexLastUpdated = Date.now();

    const change: EnumChangeNotification = {
      enumName: this.enumName,
      oldIndex,
      newIndex,
      oldOption,
      newOption,
      timestamp: Date.now()
    };

    this.notifyChange(change);
  }

  private async handleOptionsChanged(newOptions: string[]): Promise<void> {
    const oldOptions = [...this.cachedOptions];
    this.cachedOptions = newOptions.map((value, index) => ({
      value,
      label: value,
      enabled: true,
      index
    }));
    this.optionsLastUpdated = Date.now();

    this.emitOptionsChanged(oldOptions, this.cachedOptions);
  }

  async refreshOptions(): Promise<EnumOption[]> {
    try {
      let options: string[];

      if (this.dynamicReplica) {
        const value = await this.dynamicReplica.getProperty('options');
        options = value as string[];
      } else {
        options = await this.getProperty('options');
      }

      this.cachedOptions = options.map((value, index) => ({
        value,
        label: value,
        enabled: true,
        index
      }));

      this.optionsLastUpdated = Date.now();
      return this.cachedOptions;
    } catch (error) {
      console.error(`Failed to refresh options for enum ${this.enumName}:`, error);
      throw error;
    }
  }

  async refreshIndex(): Promise<number> {
    try {
      let index: number;

      if (this.dynamicReplica) {
        const value = await this.dynamicReplica.getProperty('currentIndex');
        index = value as number;
      } else {
        index = await this.getProperty('currentIndex');
      }

      this.currentIndex = index;
      this.indexLastUpdated = Date.now();
      return index;
    } catch (error) {
      console.error(`Failed to refresh index for enum ${this.enumName}:`, error);
      throw error;
    }
  }

  async refresh(): Promise<void> {
    if (!this.initialized) {
      await this.initialize();
      return;
    }

    const oldOptions = [...this.cachedOptions];
    const oldIndex = this.currentIndex;

    await this.refreshOptions();
    await this.refreshIndex();

    if (oldIndex !== this.currentIndex) {
      this.handleIndexChanged(this.currentIndex, oldIndex);
    }

    if (JSON.stringify(oldOptions) !== JSON.stringify(this.cachedOptions)) {
      this.handleOptionsChanged(this.cachedOptions.map(o => o.value));
    }
  }

  async getOptions(): Promise<EnumOption[]> {
    if (this.cachedOptions.length === 0 || Date.now() - this.optionsLastUpdated > 5000) {
      await this.refreshOptions();
    }

    return this.cachedOptions;
  }

  async getCurrentIndex(): Promise<number> {
    if (this.currentIndex === -1 || Date.now() - this.indexLastUpdated > 5000) {
      await this.refreshIndex();
    }

    return this.currentIndex;
  }

  async getCurrentOption(): Promise<EnumOption | null> {
    const index = await this.getCurrentIndex();
    return this.cachedOptions[index] || null;
  }

  async setCurrentIndex(index: number): Promise<void> {
    const oldIndex = this.currentIndex;

    if (this.dynamicReplica) {
      await this.dynamicReplica.setProperty('currentIndex', index);
    } else {
      await this.callMethod('setCurrentIndex', [index]);
    }

    await this.handleIndexChanged(index, oldIndex);
  }

  async setCurrentOption(optionValue: string): Promise<boolean> {
    const options = await this.getOptions();
    const target = options.find(opt => opt.value === optionValue);

    if (!target) {
      return false;
    }

    await this.setCurrentIndex(target.index);
    return true;
  }

  subscribeToChanges(callback: (change: EnumChangeNotification) => void): void {
    this.subscriptionCallbacks.add(callback);
  }

  unsubscribeFromChanges(callback: (change: EnumChangeNotification) => void): void {
    this.subscriptionCallbacks.delete(callback);
  }

  private notifyChange(change: EnumChangeNotification): void {
    for (const callback of this.subscriptionCallbacks) {
      try {
        callback(change);
      } catch (error) {
        console.error(`Error in enum change callback for ${this.enumName}:`, error);
      }
    }
  }

  onOptionsChanged(callback: (oldOptions: EnumOption[], newOptions: EnumOption[]) => void): void {
    this.on('optionsChanged', callback);
  }

  offOptionsChanged(callback: (oldOptions: EnumOption[], newOptions: EnumOption[]) => void): void {
    this.off('optionsChanged', callback);
  }

  private emitOptionsChanged(oldOptions: EnumOption[], newOptions: EnumOption[]): void {
    this.emit('optionsChanged', oldOptions, newOptions);
  }

  enableAutoRefresh(intervalMs: number): void {
    this.disableAutoRefresh();
    this.autoRefreshInterval = intervalMs;
    this.refreshInterval = setInterval(() => {
      this.refresh();
    }, intervalMs);
  }

  disableAutoRefresh(): void {
    if (this.refreshInterval) {
      clearInterval(this.refreshInterval);
      this.refreshInterval = null;
      this.autoRefreshInterval = 0;
    }
  }

  isAutoRefreshEnabled(): boolean {
    return this.refreshInterval !== null;
  }

  getAutoRefreshInterval(): number {
    return this.autoRefreshInterval;
  }

  getCacheAge(): number {
    return Date.now() - Math.max(this.optionsLastUpdated, this.indexLastUpdated);
  }

  isCacheStale(maxAge: number = 5000): boolean {
    return this.getCacheAge() > maxAge;
  }

  async getAvailableProperties(): Promise<string[]> {
    if (!this.dynamicReplica) {
      return ['currentIndex', 'options'];
    }

    const properties = await this.dynamicReplica.getProperties();
    return properties.map(p => p.name);
  }

  async getAvailableMethods(): Promise<string[]> {
    if (!this.dynamicReplica) {
      return ['setCurrentIndex'];
    }

    const methods = await this.dynamicReplica.getMethods();
    return methods.map(m => m.name);
  }

  async hasMethod(methodName: string): Promise<boolean> {
    const methods = await this.getAvailableMethods();
    return methods.includes(methodName);
  }

  async hasProperty(propertyName: string): Promise<boolean> {
    const properties = await this.getAvailableProperties();
    return properties.includes(propertyName);
  }

  async getOptionByIndex(index: number): Promise<EnumOption | null> {
    const options = await this.getOptions();
    return options.find(opt => opt.index === index) || null;
  }

  async getOptionByValue(value: string): Promise<EnumOption | null> {
    const options = await this.getOptions();
    return options.find(opt => opt.value === value) || null;
  }

  async getOptionsByFilter(filter: (option: EnumOption) => boolean): Promise<EnumOption[]> {
    const options = await this.getOptions();
    return options.filter(filter);
  }

  async getEnabledOptions(): Promise<EnumOption[]> {
    return this.getOptionsByFilter(opt => opt.enabled);
  }

  getEnumName(): string {
    return this.enumName;
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  async waitForOptionChange(timeout: number = 30000): Promise<EnumChangeNotification> {
    return new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        this.unsubscribeFromChanges(callback);
        reject(new Error('Timeout waiting for option change'));
      }, timeout);

      const callback = (change: EnumChangeNotification) => {
        clearTimeout(timeoutId);
        this.unsubscribeFromChanges(callback);
        resolve(change);
      };

      this.subscribeToChanges(callback);
    });
  }

  async waitForOptionAvailable(optionValue: string, timeout: number = 30000): Promise<EnumOption> {
    const startTime = Date.now();
    const checkInterval = 100;

    return new Promise((resolve, reject) => {
      const checkOption = async () => {
        if (Date.now() - startTime >= timeout) {
          reject(new Error(`Timeout waiting for option "${optionValue}" to become available`));
          return;
        }

        const options = await this.getOptions();
        const target = options.find(opt => opt.value === optionValue);

        if (target) {
          resolve(target);
          return;
        }

        setTimeout(checkOption, checkInterval);
      };

      checkOption();
    });
  }

  invalidateCache(): void {
    this.cachedOptions = [];
    this.optionsLastUpdated = 0;
    this.currentIndex = -1;
    this.indexLastUpdated = 0;
  }

  async setOptionEnabled(index: number, enabled: boolean): Promise<void> {
    const optionIndex = this.cachedOptions.findIndex(opt => opt.index === index);

    if (optionIndex >= 0) {
      this.cachedOptions[optionIndex].enabled = enabled;
    }
  }

  async setOptionLabel(index: number, label: string): Promise<void> {
    const optionIndex = this.cachedOptions.findIndex(opt => opt.index === index);

    if (optionIndex >= 0) {
      this.cachedOptions[optionIndex].label = label;
    }
  }

  getOptionCount(): number {
    return this.cachedOptions.length;
  }

  hasOptions(): boolean {
    return this.cachedOptions.length > 0;
  }

  getCacheStatistics(): {
    optionsAge: number;
    indexAge: number;
    optionCount: number;
    currentIndex: number;
    isStale: boolean;
  } {
    return {
      optionsAge: Date.now() - this.optionsLastUpdated,
      indexAge: Date.now() - this.indexLastUpdated,
      optionCount: this.cachedOptions.length,
      currentIndex: this.currentIndex,
      isStale: this.isCacheStale()
    };
  }

  async exportState(): Promise<{
    enumName: string;
    currentIndex: number;
    options: EnumOption[];
    exportTime: number;
  }> {
    return {
      enumName: this.enumName,
      currentIndex: await this.getCurrentIndex(),
      options: await this.getOptions(),
      exportTime: Date.now()
    };
  }

  async importState(state: {
    enumName: string;
    currentIndex: number;
    options?: EnumOption[];
  }): Promise<boolean> {
    if (state.enumName !== this.enumName) {
      return false;
    }

    if (state.options) {
      this.cachedOptions = state.options;
      this.optionsLastUpdated = Date.now();
    }

    if (state.currentIndex !== undefined) {
      await this.setCurrentIndex(state.currentIndex);
    }

    return true;
  }

  destroy(): void {
    this.disableAutoRefresh();
    this.subscriptionCallbacks.clear();

    if (this.dynamicReplica) {
      this.dynamicReplica.destroy();
      this.dynamicReplica = null;
    }

    this.invalidateCache();
    this.initialized = false;
  }
}

export class EnumObjectFactory {
  private static instances: Map<string, EnhancedEnumObject> = new Map();

  static async create(
    protocol: QuickQProtocol,
    enumName: string,
    autoRefreshInterval?: number
  ): Promise<EnhancedEnumObject> {
    if (this.instances.has(enumName)) {
      return this.instances.get(enumName)!;
    }

    const enumObject = new EnhancedEnumObject(protocol, enumName);
    await enumObject.initialize();

    if (autoRefreshInterval && autoRefreshInterval > 0) {
      enumObject.enableAutoRefresh(autoRefreshInterval);
    }

    this.instances.set(enumName, enumObject);
    return enumObject;
  }

  static get(enumName: string): EnhancedEnumObject | undefined {
    return this.instances.get(enumName);
  }

  static destroy(enumName: string): void {
    const instance = this.instances.get(enumName);
    if (instance) {
      instance.destroy();
      this.instances.delete(enumName);
    }
  }

  static destroyAll(): void {
    for (const instance of this.instances.values()) {
      instance.destroy();
    }
    this.instances.clear();
  }

  static getInstanceNames(): string[] {
    return Array.from(this.instances.keys());
  }

  static getInstanceCount(): number {
    return this.instances.size;
  }
}
