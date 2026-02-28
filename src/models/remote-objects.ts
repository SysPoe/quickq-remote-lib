import { QuickQProtocol } from '../protocol/quickq-protocol';
import { ObjectType } from '../types';

export abstract class RemoteObject {
  protected protocol: QuickQProtocol;
  protected objectId: number | null = null;
  protected objectName: string;
  protected objectType: ObjectType;

  constructor(protocol: QuickQProtocol, objectName: string, objectType: ObjectType) {
    this.protocol = protocol;
    this.objectName = objectName;
    this.objectType = objectType;
  }

  async acquire(): Promise<void> {
    this.objectId = await this.protocol.acquireObject(this.objectName, this.objectType);
  }

  release(): void {
    if (this.objectId !== null) {
      this.protocol.releaseObject(this.objectId);
      this.objectId = null;
    }
  }

  protected async setProperty(propertyName: string, value: any): Promise<void> {
    if (this.objectId === null) {
      throw new Error('Object not acquired');
    }
    this.protocol.sendPropertySet(this.objectId, propertyName, value);
  }

  protected async getProperty(propertyName: string): Promise<any> {
    return this.protocol.getProperty(this.objectId!, propertyName);
  }

  protected async callMethod(methodName: string, parameters: any[] = []): Promise<any> {
    if (this.objectId === null) {
      throw new Error('Object not acquired');
    }
    return this.protocol.sendMethodCall(this.objectId, methodName, parameters);
  }

  isAcquired(): boolean {
    return this.objectId !== null;
  }

  getObjectId(): number | null {
    return this.objectId;
  }

  subscribeSignal(signalName: string, callback: (...args: any[]) => void): void {
    if (this.objectId === null) {
      throw new Error('Object not acquired');
    }
    this.protocol.subscribeSignal(this.objectId, signalName, callback);
  }

  unsubscribeSignal(signalName: string, callback: (...args: any[]) => void): void {
    if (this.objectId === null) {
      throw new Error('Object not acquired');
    }
    this.protocol.unsubscribeSignal(this.objectId, signalName, callback);
  }

  subscribeProperty(propertyName: string, callback: (value: any) => void): void {
    if (this.objectId === null) {
      throw new Error('Object not acquired');
    }
    this.protocol.subscribeProperty(this.objectId, propertyName, callback);
  }

  unsubscribeProperty(propertyName: string, callback: (value: any) => void): void {
    if (this.objectId === null) {
      throw new Error('Object not acquired');
    }
    this.protocol.unsubscribeProperty(this.objectId, propertyName, callback);
  }
}

export class CueStack extends RemoteObject {
  constructor(protocol: QuickQProtocol, cueStackId: number) {
    super(protocol, `CueStack_${cueStackId}`, ObjectType.CueStack);
  }

  async getCurrentCue(): Promise<number> {
    return this.getProperty('currentCue');
  }

  async setCurrentCue(cueNumber: number): Promise<void> {
    return this.setProperty('currentCue', cueNumber);
  }

  async getPlayState(): Promise<number> {
    return this.getProperty('playState');
  }

  async go(cueNumber?: number, link?: number): Promise<void> {
    return this.callMethod('go', [cueNumber || 0, link || 0]);
  }

  async stop(): Promise<void> {
    return this.callMethod('stop');
  }

  async halt(): Promise<void> {
    return this.callMethod('halt');
  }

  async previousCue(): Promise<void> {
    return this.callMethod('previousCue');
  }

  async nextCue(): Promise<void> {
    return this.callMethod('nextCue');
  }

  async getFadeUpTime(): Promise<number> {
    return this.getProperty('fadeUpTime');
  }

  async setFadeUpTime(seconds: number): Promise<void> {
    return this.setProperty('fadeUpTime', seconds);
  }

  async getFadeDownTime(): Promise<number> {
    return this.getProperty('fadeDownTime');
  }

  async setFadeDownTime(seconds: number): Promise<void> {
    return this.setProperty('fadeDownTime', seconds);
  }

  async getWaitTime(): Promise<number> {
    return this.getProperty('waitTime');
  }

  async setWaitTime(seconds: number): Promise<void> {
    return this.setProperty('waitTime', seconds);
  }

  async getTotalCues(): Promise<number> {
    return this.getProperty('totalCues');
  }

  async getCueInfo(cueNumber: number): Promise<any> {
    try {
      return this.callMethod('getCueInfo', [cueNumber]);
    } catch (error) {
      throw new Error(`Failed to get cue info for cue ${cueNumber}: ${error}`);
    }
  }

  async setCueListName(name: string): Promise<void> {
    try {
      await this.setProperty('cueListName', name);
    } catch (error) {
      throw new Error(`Failed to set cue list name to ${name}: ${error}`);
    }
  }

  async getCueListName(): Promise<string> {
    return this.getProperty('cueListName');
  }

  async setLinkCue(cueNumber: number): Promise<void> {
    try {
      await this.callMethod('setLinkCue', [cueNumber]);
    } catch (error) {
      throw new Error(`Failed to set link cue to ${cueNumber}: ${error}`);
    }
  }

  async getLinkCue(): Promise<number> {
    return this.getProperty('linkCue');
  }

  async loadSnapshot(snapshotId: number): Promise<void> {
    try {
      await this.callMethod('loadSnapshot', [snapshotId]);
    } catch (error) {
      throw new Error(`Failed to load snapshot ${snapshotId}: ${error}`);
    }
  }
}

export class PlaybackFader extends RemoteObject {
  constructor(protocol: QuickQProtocol, playbackId: number) {
    super(protocol, `Playback_${playbackId}`, ObjectType.PlaybackFader);
  }

  async getLevel(): Promise<number> {
    return this.getProperty('level');
  }

  async setLevel(level: number): Promise<void> {
    return this.setProperty('level', Math.max(0, Math.min(100, level)));
  }

  async getActive(): Promise<boolean> {
    return this.getProperty('active');
  }

  async setActive(active: boolean): Promise<void> {
    return this.setProperty('active', active);
  }

  async flash(): Promise<void> {
    return this.callMethod('flash');
  }

  async swop(): Promise<void> {
    return this.callMethod('swop');
  }

  async getLabel(): Promise<string> {
    return this.getProperty('label');
  }

  async setLabel(label: string): Promise<void> {
    return this.setProperty('label', label);
  }

  async getMaster(): Promise<boolean> {
    return this.getProperty('master');
  }

  async setMaster(master: boolean): Promise<void> {
    try {
      await this.setProperty('master', master);
    } catch (error) {
      throw new Error(`Failed to set master to ${master}: ${error}`);
    }
  }

  async getButtonState(buttonId: number): Promise<boolean> {
    try {
      return this.callMethod('getButtonState', [buttonId]);
    } catch (error) {
      throw new Error(`Failed to get button state for button ${buttonId}: ${error}`);
    }
  }

  async getPlaybackWidth(): Promise<number> {
    return this.getProperty('playbackWidth');
  }

  async setPlaybackWidth(width: number): Promise<void> {
    try {
      await this.setProperty('playbackWidth', Math.max(0, Math.min(100, width)));
    } catch (error) {
      throw new Error(`Failed to set playback width to ${width}: ${error}`);
    }
  }
}

export class Channel extends RemoteObject {
  constructor(protocol: QuickQProtocol, channelId: number) {
    super(protocol, `Channel_${channelId}`, ObjectType.Channel);
  }

  async getValue(): Promise<number> {
    return this.getProperty('value');
  }

  async setValue(value: number): Promise<void> {
    return this.setProperty('value', Math.max(0, Math.min(255, value)));
  }

  async getLabel(): Promise<string> {
    return this.getProperty('label');
  }

  async getFixtureType(): Promise<string> {
    return this.getProperty('fixtureType');
  }

  async getUniverse(): Promise<number> {
    return this.getProperty('universe');
  }

  async getAddress(): Promise<number> {
    return this.getProperty('address');
  }

  async highlight(): Promise<void> {
    return this.callMethod('highlight');
  }

  async blackOut(): Promise<void> {
    return this.callMethod('blackOut');
  }

  async getFixtureId(): Promise<number> {
    return this.getProperty('fixtureId');
  }

  async getAttributeName(): Promise<string> {
    return this.getProperty('attributeName');
  }

  async getAttributeIndex(): Promise<number> {
    return this.getProperty('attributeIndex');
  }

  async isPaired(): Promise<boolean> {
    return this.getProperty('paired');
  }

  async getPairedChannel(): Promise<number> {
    try {
      return this.callMethod('getPairedChannel');
    } catch (error) {
      throw new Error(`Failed to get paired channel: ${error}`);
    }
  }

  async snap(): Promise<void> {
    try {
      await this.callMethod('snap');
    } catch (error) {
      throw new Error(`Failed to snap channel: ${error}`);
    }
  }
}

export class Encoder extends RemoteObject {
  constructor(protocol: QuickQProtocol, encoderId: number) {
    super(protocol, `Encoder_${encoderId}`, ObjectType.Encoder);
  }

  async getValue(): Promise<number> {
    return this.getProperty('value');
  }

  async setValue(value: number): Promise<void> {
    return this.setProperty('value', Math.max(0, Math.min(1, value)));
  }

  async getMin(): Promise<number> {
    return this.getProperty('min');
  }

  async setMin(min: number): Promise<void> {
    return this.setProperty('min', min);
  }

  async getMax(): Promise<number> {
    return this.getProperty('max');
  }

  async setMax(max: number): Promise<void> {
    return this.setProperty('max', max);
  }

  async getValueString(): Promise<string> {
    return this.getProperty('valueString');
  }

  async setValueString(str: string): Promise<void> {
    return this.setProperty('valueString', str);
  }

  async getEnabled(): Promise<boolean> {
    return this.getProperty('enabled');
  }

  async setEnabled(enabled: boolean): Promise<void> {
    return this.setProperty('enabled', enabled);
  }

  async getActive(): Promise<boolean> {
    return this.getProperty('active');
  }

  async setActive(active: boolean): Promise<void> {
    return this.setProperty('active', active);
  }

  async getModelIndex(): Promise<number> {
    return this.getProperty('modelIndex');
  }

  async setModelIndex(index: number): Promise<void> {
    return this.setProperty('modelIndex', index);
  }

  async adjustValue(direction: boolean, amount: number): Promise<void> {
    return this.callMethod('adjustValue', [direction, amount]);
  }

  async increment(amount: number = 0.01): Promise<void> {
    return this.adjustValue(true, amount);
  }

  async decrement(amount: number = 0.01): Promise<void> {
    return this.adjustValue(false, amount);
  }

  async upPressed(): Promise<void> {
    return this.callMethod('upPressed');
  }

  async midPressed(): Promise<void> {
    return this.callMethod('midPressed');
  }

  async downPressed(): Promise<void> {
    return this.callMethod('downPressed');
  }

  async reset(): Promise<void> {
    try {
      await this.callMethod('reset');
    } catch (error) {
      throw new Error(`Failed to reset encoder: ${error}`);
    }
  }

  async getClicksPerStep(): Promise<number> {
    return this.getProperty('clicksPerStep');
  }

  async setClicksPerStep(clicks: number): Promise<void> {
    try {
      await this.setProperty('clicksPerStep', Math.max(1, clicks));
    } catch (error) {
      throw new Error(`Failed to set clicks per step to ${clicks}: ${error}`);
    }
  }

  async longPress(): Promise<void> {
    try {
      await this.callMethod('longPress');
    } catch (error) {
      throw new Error(`Failed to long press encoder: ${error}`);
    }
  }

  async getUpCaption(): Promise<string> {
    return this.getProperty('upCaption');
  }

  async setUpCaption(caption: string): Promise<void> {
    return this.setProperty('upCaption', caption);
  }

  async getDownCaption(): Promise<string> {
    return this.getProperty('downCaption');
  }

  async setDownCaption(caption: string): Promise<void> {
    return this.setProperty('downCaption', caption);
  }

  async getMidCaption(): Promise<string> {
    return this.getProperty('midCaption');
  }

  async setMidCaption(caption: string): Promise<void> {
    return this.setProperty('midCaption', caption);
  }

  async getIndicatorState(): Promise<number> {
    return this.getProperty('indicatorState');
  }

  async setIndicatorState(state: number): Promise<void> {
    return this.setProperty('indicatorState', state);
  }

  async getIndicatorEnabled(): Promise<boolean> {
    return this.getProperty('indicatorEnabled');
  }

  async setIndicatorEnabled(enabled: boolean): Promise<void> {
    return this.setProperty('indicatorEnabled', enabled);
  }

  async getIndicatorRadius(): Promise<number> {
    return this.getProperty('indicatorRadius');
  }

  async setIndicatorRadius(radius: number): Promise<void> {
    return this.setProperty('indicatorRadius', Math.max(0, radius));
  }

  onUpCaptionChanged(callback: (caption: string) => void): void {
    this.subscribeProperty('upCaption', callback);
  }

  onDownCaptionChanged(callback: (caption: string) => void): void {
    this.subscribeProperty('downCaption', callback);
  }

  onMidCaptionChanged(callback: (caption: string) => void): void {
    this.subscribeProperty('midCaption', callback);
  }

  onIndicatorStateChanged(callback: (state: number) => void): void {
    this.subscribeProperty('indicatorState', callback);
  }
}

export class AttributeEncoder extends Encoder {
  constructor(protocol: QuickQProtocol, attributeId: number) {
    super(protocol, attributeId);
    this.objectName = `Attribute_${attributeId}`;
  }

  async getAttributeName(): Promise<string> {
    return this.getProperty('attributeName');
  }

  async getFineMode(): Promise<boolean> {
    return this.getProperty('fine');
  }

  async setFineMode(fine: boolean): Promise<void> {
    return this.setProperty('fine', fine);
  }
}

export class Button extends RemoteObject {
  constructor(protocol: QuickQProtocol, buttonId: number) {
    super(protocol, `Button_${buttonId}`, ObjectType.Button);
  }

  async getState(): Promise<boolean> {
    return this.getProperty('state');
  }

  async setState(state: boolean): Promise<void> {
    return this.setProperty('state', state);
  }

  async getLabel(): Promise<string> {
    return this.getProperty('label');
  }

  async setLabel(label: string): Promise<void> {
    return this.setProperty('label', label);
  }

  async press(): Promise<void> {
    return this.callMethod('press');
  }

  async release(): Promise<void> {
    return this.callMethod('release');
  }

  async getEnabled(): Promise<boolean> {
    return this.getProperty('enabled');
  }

  async setEnabled(enabled: boolean): Promise<void> {
    return this.setProperty('enabled', enabled);
  }

  async getColor(): Promise<string> {
    return this.getProperty('color');
  }

  async setColor(color: string): Promise<void> {
    try {
      await this.setProperty('color', color);
    } catch (error) {
      throw new Error(`Failed to set button color to ${color}: ${error}`);
    }
  }

  async getFlashColor(): Promise<string> {
    return this.getProperty('flashColor');
  }

  async setFlashColor(color: string): Promise<void> {
    try {
      await this.setProperty('flashColor', color);
    } catch (error) {
      throw new Error(`Failed to set flash color to ${color}: ${error}`);
    }
  }

  async getIcon(): Promise<string> {
    return this.getProperty('icon');
  }
}

export class Scene extends RemoteObject {
  constructor(protocol: QuickQProtocol, sceneId: number) {
    super(protocol, `Scene_${sceneId}`, ObjectType.Scene);
  }

  async getName(): Promise<string> {
    return this.getProperty('name');
  }

  async setName(name: string): Promise<void> {
    return this.setProperty('name', name);
  }

  async isActive(): Promise<boolean> {
    return this.getProperty('active');
  }

  async recall(): Promise<void> {
    return this.callMethod('recall');
  }

  async store(): Promise<void> {
    return this.callMethod('store');
  }

  async getChannelValues(): Promise<{channelId: number, value: number}[]> {
    return this.getProperty('channelValues');
  }

  async setChannelValues(values: {channelId: number, value: number}[]): Promise<void> {
    return this.setProperty('channelValues', values);
  }

  async getMergeMode(): Promise<number> {
    return this.getProperty('mergeMode');
  }

  async setMergeMode(mode: number): Promise<void> {
    try {
      await this.setProperty('mergeMode', mode);
    } catch (error) {
      throw new Error(`Failed to set merge mode to ${mode}: ${error}`);
    }
  }

  async getTiming(): Promise<any> {
    return this.getProperty('timing');
  }

  async setTiming(timing: any): Promise<void> {
    try {
      await this.setProperty('timing', timing);
    } catch (error) {
      throw new Error(`Failed to set timing: ${error}`);
    }
  }
}

export class EnumObject extends RemoteObject {
  constructor(protocol: QuickQProtocol, enumName: string) {
    super(protocol, `Enum_${enumName}`, ObjectType.Enum);
  }

  async getCurrentIndex(): Promise<number> {
    return this.getProperty('currentIndex');
  }

  async setCurrentIndex(index: number): Promise<void> {
    return this.callMethod('setCurrentIndex', [index]);
  }

  async getOptions(): Promise<string[]> {
    return this.getProperty('options');
  }

  async getCurrentOption(): Promise<string> {
    const index = await this.getCurrentIndex();
    const options = await this.getOptions();
    return options[index] || '';
  }
}

export class Desk extends RemoteObject {
  constructor(protocol: QuickQProtocol) {
    super(protocol, 'Desk', ObjectType.Playback);
  }

  async getMasterLevel(): Promise<number> {
    return this.getProperty('masterLevel');
  }

  async setMasterLevel(level: number): Promise<void> {
    return this.setProperty('masterLevel', Math.max(0, Math.min(100, level)));
  }

  async getGrandMaster(): Promise<number> {
    return this.getProperty('grandMaster');
  }

  async setGrandMaster(level: number): Promise<void> {
    return this.setProperty('grandMaster', Math.max(0, Math.min(100, level)));
  }

  async getBlackout(): Promise<boolean> {
    return this.getProperty('blackout');
  }

  async setBlackout(blackout: boolean): Promise<void> {
    return this.setProperty('blackout', blackout);
  }

  async blackoutAll(): Promise<void> {
    return this.setBlackout(true);
  }

  async clearAll(): Promise<void> {
    return this.callMethod('clearAll');
  }

  async reset(): Promise<void> {
    return this.callMethod('reset');
  }

  async getConsoleInfo(): Promise<{name: string, version: string}> {
    return this.getProperty('consoleInfo');
  }

  async getPlaybackBarState(): Promise<number> {
    return this.getProperty('playbackBarState');
  }

  async setPlaybackBarState(state: number): Promise<void> {
    return this.setProperty('playbackBarState', state);
  }

  async nextPlaybackBarState(): Promise<void> {
    return this.callMethod('nextPlaybackBarState');
  }

  async setShowPlaybackBar(show: boolean): Promise<void> {
    return this.setProperty('showPlaybackBar', show);
  }

  async setShowVisualizer(show: boolean): Promise<void> {
    return this.setProperty('showVisualizer', show);
  }

  async setExternalMonitorWindow(option: number): Promise<void> {
    return this.setProperty('externalMonitorWindow', option);
  }

  async setShowPanel(show: boolean): Promise<void> {
    return this.setProperty('showPanel', show);
  }

  async getDateTime(): Promise<Date> {
    const timestamp = await this.getProperty('dateTime');
    return new Date(timestamp);
  }

  async setDateTime(datetime: Date): Promise<void> {
    try {
      await this.setProperty('dateTime', datetime.getTime());
    } catch (error) {
      throw new Error(`Failed to set date time to ${datetime}: ${error}`);
    }
  }

  async getNetworkInfo(): Promise<any> {
    return this.getProperty('networkInfo');
  }

  async saveShow(): Promise<void> {
    try {
      await this.callMethod('saveShow');
    } catch (error) {
      throw new Error(`Failed to save show: ${error}`);
    }
  }

  async loadShow(filename: string): Promise<void> {
    try {
      await this.callMethod('loadShow', [filename]);
    } catch (error) {
      throw new Error(`Failed to load show ${filename}: ${error}`);
    }
  }

  async getShowName(): Promise<string> {
    return this.getProperty('showName');
  }

  async getDiskSpace(): Promise<number> {
    try {
      return this.callMethod('getDiskSpace');
    } catch (error) {
      throw new Error(`Failed to get disk space: ${error}`);
    }
  }

  async shutdown(): Promise<void> {
    try {
      await this.callMethod('shutdown');
    } catch (error) {
      throw new Error(`Failed to shutdown desk: ${error}`);
    }
  }

  async getAvailableObjects(): Promise<any[]> {
    try {
      return await this.getProperty('availableObjects');
    } catch (error) {
      throw new Error(`Failed to get available objects: ${error}`);
    }
  }

  async saveShowToFile(filename?: string): Promise<void> {
    try {
      if (filename) {
        await this.setProperty('saveFileName', filename);
      }
      await this.callMethod('saveShow');
    } catch (error) {
      throw new Error(`Failed to save show${filename ? ` to ${filename}` : ''}: ${error}`);
    }
  }

  async isSmallScreen(): Promise<boolean> {
    try {
      return await this.callMethod('isSmallScreen');
    } catch (error) {
      console.error('Failed to check small screen:', error);
      return false;
    }
  }

  async getTitleBarHeight(): Promise<number> {
    try {
      return await this.callMethod('titleBarHeight');
    } catch (error) {
      console.error('Failed to get title bar height:', error);
      return 0;
    }
  }

  async getLayoutLocked(): Promise<boolean> {
    return this.getProperty('layoutLocked');
  }

  async setLayoutLocked(locked: boolean): Promise<void> {
    return this.setProperty('layoutLocked', locked);
  }

  async getScreenSaverOpaque(): Promise<boolean> {
    return this.getProperty('screenSaverOpaque');
  }

  async setScreenSaverOpaque(opaque: boolean): Promise<void> {
    return this.setProperty('screenSaverOpaque', opaque);
  }

  async getPanelHeight(): Promise<number> {
    return this.getProperty('panelHeight');
  }

  async setPanelHeight(height: number): Promise<void> {
    return this.setProperty('panelHeight', Math.max(0, height));
  }

  async setShowName(name: string): Promise<void> {
    return this.setProperty('showName', name);
  }

  onLayoutLockedChanged(callback: (locked: boolean) => void): void {
    this.subscribeProperty('layoutLocked', callback);
  }

  onScreenSaverOpaqueChanged(callback: (opaque: boolean) => void): void {
    this.subscribeProperty('screenSaverOpaque', callback);
  }

  onPanelHeightChanged(callback: (height: number) => void): void {
    this.subscribeProperty('panelHeight', callback);
  }
}

export class RemoteFileServer extends RemoteObject {
  constructor(protocol: QuickQProtocol) {
    super(protocol, 'FileServer', ObjectType.Playback);
  }

  async receiveFileChunk(fileId: number, chunk: Buffer): Promise<void> {
    return this.callMethod('receiveFileChunk', [fileId, chunk]);
  }

  async receiveStartFileUpload(fileId: number, fileSize: number, filename: string, priority: number): Promise<void> {
    return this.callMethod('receiveStartFileUpload', [fileId, fileSize, filename, priority]);
  }

  async requestStartFileUpload(filename: string, fileSize: number): Promise<void> {
    return this.callMethod('requestStartFileUpload', [filename, fileSize]);
  }

  async sendFile(filename: string, priority: number): Promise<void> {
    return this.callMethod('sendFile', [filename, priority]);
  }

  async receivePing(pingId: number): Promise<void> {
    return this.callMethod('receivePing', [pingId]);
  }

  async receiveStartHeartbeat(interval: number, timeout: number): Promise<void> {
    return this.callMethod('receiveStartHeartbeat', [interval, timeout]);
  }
}

export class Fixture extends RemoteObject {
  constructor(protocol: QuickQProtocol, fixtureId: number) {
    super(protocol, `Fixture_${fixtureId}`, ObjectType.Fixture);
  }

  async getAddress(): Promise<number> {
    return this.getProperty('address');
  }

  async getUniverse(): Promise<number> {
    return this.getProperty('universe');
  }

  async getChannelCount(): Promise<number> {
    return this.getProperty('channelCount');
  }

  async getAttributes(): Promise<any[]> {
    return this.getProperty('attributes');
  }

  async setAttribute(attributeId: number, value: number): Promise<void> {
    try {
      await this.callMethod('setAttribute', [attributeId, value]);
    } catch (error) {
      throw new Error(`Failed to set attribute ${attributeId} to ${value}: ${error}`);
    }
  }

  async getAttribute(attributeId: number): Promise<number> {
    try {
      const attributes = await this.getAttributes();
      const attribute = attributes.find((attr: any) => attr.attributeId === attributeId);
      if (!attribute) {
        throw new Error(`Attribute ${attributeId} not found`);
      }
      return attribute.value;
    } catch (error) {
      throw new Error(`Failed to get attribute ${attributeId}: ${error}`);
    }
  }

  async highlight(): Promise<void> {
    return this.callMethod('highlight');
  }

  async select(): Promise<void> {
    return this.callMethod('select');
  }

  async deselect(): Promise<void> {
    return this.callMethod('deselect');
  }
}

export class Group extends RemoteObject {
  constructor(protocol: QuickQProtocol, groupId: number) {
    super(protocol, `Group_${groupId}`, ObjectType.Group);
  }

  async getChannels(): Promise<number[]> {
    return this.getProperty('channels');
  }

  async setChannels(channels: number[]): Promise<void> {
    try {
      await this.setProperty('channels', channels);
    } catch (error) {
      throw new Error(`Failed to set channels: ${error}`);
    }
  }

  async addChannel(channel: number): Promise<void> {
    try {
      await this.callMethod('addChannel', [channel]);
    } catch (error) {
      throw new Error(`Failed to add channel ${channel}: ${error}`);
    }
  }

  async removeChannel(channel: number): Promise<void> {
    try {
      await this.callMethod('removeChannel', [channel]);
    } catch (error) {
      throw new Error(`Failed to remove channel ${channel}: ${error}`);
    }
  }

  async getValue(): Promise<number> {
    return this.getProperty('value');
  }

  async setValue(value: number): Promise<void> {
    try {
      await this.setProperty('value', Math.max(0, Math.min(255, value)));
    } catch (error) {
      throw new Error(`Failed to set value to ${value}: ${error}`);
    }
  }

  async highlight(): Promise<void> {
    return this.callMethod('highlight');
  }
}

export class Effect extends RemoteObject {
  constructor(protocol: QuickQProtocol, effectId: number) {
    super(protocol, `Effect_${effectId}`, ObjectType.Effect);
  }

  async getName(): Promise<string> {
    return this.getProperty('name');
  }

  async setName(name: string): Promise<void> {
    try {
      await this.setProperty('name', name);
    } catch (error) {
      throw new Error(`Failed to set effect name to "${name}": ${error}`);
    }
  }

  async isActive(): Promise<boolean> {
    return this.getProperty('active');
  }

  async setActive(active: boolean): Promise<void> {
    try {
      await this.setProperty('active', active);
    } catch (error) {
      throw new Error(`Failed to set effect active state to ${active}: ${error}`);
    }
  }

  async getParameters(): Promise<any[]> {
    try {
      return await this.getProperty('parameters');
    } catch (error) {
      throw new Error(`Failed to get effect parameters: ${error}`);
    }
  }

  async setParameter(paramId: number, value: any): Promise<void> {
    try {
      await this.callMethod('setParameter', [paramId, value]);
    } catch (error) {
      throw new Error(`Failed to set parameter ${paramId} to ${value}: ${error}`);
    }
  }

  async getParameter(paramId: number): Promise<any> {
    try {
      const parameters = await this.getParameters();
      const parameter = parameters.find((param: any) => param.paramId === paramId);
      if (!parameter) {
        throw new Error(`Parameter ${paramId} not found`);
      }
      return parameter.value;
    } catch (error) {
      throw new Error(`Failed to get parameter ${paramId}: ${error}`);
    }
  }

  async start(): Promise<void> {
    try {
      await this.callMethod('start');
    } catch (error) {
      throw new Error(`Failed to start effect: ${error}`);
    }
  }

  async stop(): Promise<void> {
    try {
      await this.callMethod('stop');
    } catch (error) {
      throw new Error(`Failed to stop effect: ${error}`);
    }
  }
}

export class Macro extends RemoteObject {
  constructor(protocol: QuickQProtocol, macroId: number) {
    super(protocol, `Macro_${macroId}`, ObjectType.Macro);
  }

  async getName(): Promise<string> {
    return this.getProperty('name');
  }

  async setName(name: string): Promise<void> {
    try {
      await this.setProperty('name', name);
    } catch (error) {
      throw new Error(`Failed to set macro name to "${name}": ${error}`);
    }
  }

  async getStepCount(): Promise<number> {
    try {
      return await this.getProperty('stepCount');
    } catch (error) {
      throw new Error(`Failed to get macro step count: ${error}`);
    }
  }

  async run(): Promise<void> {
    try {
      await this.callMethod('run');
    } catch (error) {
      throw new Error(`Failed to run macro: ${error}`);
    }
  }

  async stop(): Promise<void> {
    try {
      await this.callMethod('stop');
    } catch (error) {
      throw new Error(`Failed to stop macro: ${error}`);
    }
  }

  async record(): Promise<void> {
    try {
      await this.callMethod('record');
    } catch (error) {
      throw new Error(`Failed to start recording macro: ${error}`);
    }
  }

  async getRecordingState(): Promise<boolean> {
    try {
      return await this.getProperty('recording');
    } catch (error) {
      throw new Error(`Failed to get macro recording state: ${error}`);
    }
  }
}

export class Preset extends RemoteObject {
  constructor(protocol: QuickQProtocol, presetId: number) {
    super(protocol, `Preset_${presetId}`, ObjectType.Preset);
  }

  async getName(): Promise<string> {
    return this.getProperty('name');
  }

  async setName(name: string): Promise<void> {
    try {
      await this.setProperty('name', name);
    } catch (error) {
      throw new Error(`Failed to set preset name to "${name}": ${error}`);
    }
  }

  async recall(): Promise<void> {
    try {
      await this.callMethod('recall');
    } catch (error) {
      throw new Error(`Failed to recall preset: ${error}`);
    }
  }

  async store(): Promise<void> {
    try {
      await this.callMethod('store');
    } catch (error) {
      throw new Error(`Failed to store preset: ${error}`);
    }
  }

  async merge(): Promise<void> {
    try {
      await this.callMethod('merge');
    } catch (error) {
      throw new Error(`Failed to merge preset: ${error}`);
    }
  }

  async getChannelValues(): Promise<{channelId: number, value: number}[]> {
    try {
      return await this.getProperty('channelValues');
    } catch (error) {
      throw new Error(`Failed to get preset channel values: ${error}`);
    }
  }

  async setChannelValues(values: {channelId: number, value: number}[]): Promise<void> {
    try {
      await this.setProperty('channelValues', values);
    } catch (error) {
      throw new Error(`Failed to set preset channel values: ${error}`);
    }
  }
}