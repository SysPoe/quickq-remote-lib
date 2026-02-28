export interface QuickQConnectionOptions {
  host: string;
  port?: number;
  password?: string;
  uuid?: string;
  timeout?: number;
  heartbeatInterval?: number;
  useSSL?: boolean;
  autoReconnect?: boolean;
}

export enum ConnectionState {
  Disconnected = 0,
  Connecting = 1,
  Authenticating = 2,
  Connected = 3,
  Error = 4
}

export interface RemoteObjectProperties {
  [key: string]: any;
}

export interface RemoteObjectSignal {
  name: string;
  callback: (...args: any[]) => void;
}

export interface RemoteObjectMethod {
  name: string;
  parameters: any[];
}

export enum MessageType {
  Ping = 0,
  Pong = 1,
  Error0 = 2,
  Error1 = 3,
  Error2 = 4,
  Error3 = 5,
  Error4 = 6,
  AuthenticationChallenge = 7,
  AuthenticationResponse = 8,
  ObjectRequest = 0x10,
  PropertySet = 0x11,
  PropertyUpdate = 0x12,
  SignalEmit = 0x13,
  MethodCall = 0x14,
  MethodReturn = 0x15,
  SignalSubscribe = 0x16,
  SignalUnsubscribe = 0x17,
  PropertySubscribe = 0x18,
  PropertyUnsubscribe = 0x19,
  TranslationFileRequest = 0x1a,
  TranslationFileResponse = 0x1b,
  TranslationFileNotFound = 0x1c,
  ModelDataChanged = 0x1d,
  ModelRowsInserted = 0x1e,
  ModelRowsRemoved = 0x1f,
  QMLMessage = 0x20,
  DynamicObjectRequest = 0x21,
  DynamicObjectResponse = 0x22,
  FileTransferStart = 0x30,
  FileTransferChunk = 0x31,
  FileTransferComplete = 0x32,
  FileTransferCancel = 0x33,
  FileTransferError = 0x34,
  FileChunkRequest = 0x35,
  FileReceived = 0x36,
  Error = 99
}

export interface ProtocolMessage {
  type: MessageType;
  objectId?: number;
  data?: Buffer;
  timestamp?: number;
}

export enum ObjectType {
  Playback = 0x23,
  Scene = 0x2e,
  Channel = 0x2f,
  Enum = 0x29,
  Visualizer = 0x1c,
  Encoder = 0x30,
  CueStack = 0x31,
  Fixture = 0x32,
  Group = 0x33,
  PlaybackFader = 0x08,
  Button = 0x09,
  Effect = 0x34,
  Macro = 0x35,
  Preset = 0x36
}

export interface VersionInfo {
  major: number;
  minor: number;
  patch: number;
}

export interface ConsoleInfo {
  uuid: string;
  name: string;
  apiVersion: VersionInfo;
  softwareVersion: VersionInfo;
}

export interface ChannelValue {
  channelId: number;
  value: number;
}

export interface PlaybackState {
  playbackId: number;
  level: number;
  active: boolean;
  flash: boolean;
}

export interface CueInfo {
  cueNumber: number;
  cueListId: number;
  fadeUp: number;
  fadeDown: number;
  waitTime: number;
  linked: number;
}

export interface AttributeInfo {
  attributeId: number;
  name: string;
  value: number;
  min: number;
  max: number;
  fine: boolean;
}

export interface FixtureInfo {
  fixtureId: number;
  name: string;
  address: number;
  universe: number;
  channelCount: number;
  attributes: AttributeInfo[];
}

export interface GroupInfo {
  groupId: number;
  name: string;
  channels: number[];
  value: number;
}

export interface ObjectInfo {
  objectId: number;
  name: string;
  type: ObjectType;
}

export interface EffectInfo {
  effectId: number;
  name: string;
  speed: number;
  size: number;
}

export interface MacroInfo {
  macroId: number;
  name: string;
  stepCount: number;
  isRecording: boolean;
}

export interface PresetInfo {
  presetId: number;
  name: string;
  type: string;
}

export interface SignalSubscription {
  objectId: number;
  signalName: string;
  callback: (...args: any[]) => void;
}

export interface PropertySubscription {
  objectId: number;
  propertyName: string;
  callback: (value: any) => void;
}

export type Variant = null | boolean | number | string | Buffer | Variant[] | { [key: string]: Variant };

export enum ErrorCode {
  Success = 0,
  ObjectNotFound = 1,
  PropertyNotFound = 2,
  MethodNotFound = 3,
  InvalidParameter = 4,
  PermissionDenied = 5,
  AuthenticationFailed = 6,
  ConnectionLost = 7,
  Timeout = 8,
  InternalError = 9,
  FileTransferError = 10,
  InvalidObjectType = 11,
  SubscriptionFailed = 12,
  UnsubscriptionFailed = 13,
  SignalNotFound = 14,
  InvalidMessageFormat = 15,
  VersionMismatch = 16,
  BufferOverflow = 17,
  InvalidState = 18
}

export interface ProtocolError {
  code: ErrorCode;
  message: string;
  details?: any;
  timestamp: number;
  isTransient: boolean;
  isFatal: boolean;
  canRetry: boolean;
}

export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  [ErrorCode.Success]: 'Success',
  [ErrorCode.ObjectNotFound]: 'Remote object not found',
  [ErrorCode.PropertyNotFound]: 'Property not found on object',
  [ErrorCode.MethodNotFound]: 'Method not found on object',
  [ErrorCode.InvalidParameter]: 'Invalid parameter provided',
  [ErrorCode.PermissionDenied]: 'Permission denied',
  [ErrorCode.AuthenticationFailed]: 'Authentication failed',
  [ErrorCode.ConnectionLost]: 'Connection to desk lost',
  [ErrorCode.Timeout]: 'Request timeout',
  [ErrorCode.InternalError]: 'Internal server error',
  [ErrorCode.FileTransferError]: 'File transfer error',
  [ErrorCode.InvalidObjectType]: 'Invalid object type',
  [ErrorCode.SubscriptionFailed]: 'Failed to subscribe to signal/property',
  [ErrorCode.UnsubscriptionFailed]: 'Failed to unsubscribe from signal/property',
  [ErrorCode.SignalNotFound]: 'Signal not found on object',
  [ErrorCode.InvalidMessageFormat]: 'Invalid message format',
  [ErrorCode.VersionMismatch]: 'Protocol version mismatch',
  [ErrorCode.BufferOverflow]: 'Buffer overflow',
  [ErrorCode.InvalidState]: 'Invalid state for operation'
};

export const TRANSIENT_ERRORS: Set<ErrorCode> = new Set([
  ErrorCode.ConnectionLost,
  ErrorCode.Timeout
]);

export const FATAL_ERRORS: Set<ErrorCode> = new Set([
  ErrorCode.AuthenticationFailed,
  ErrorCode.VersionMismatch,
  ErrorCode.InvalidState
]);

export const RETRYABLE_ERRORS: Set<ErrorCode> = new Set([
  ErrorCode.ConnectionLost,
  ErrorCode.Timeout,
  ErrorCode.InternalError
]);

export interface TranslationFile {
  locale: string;
  version: number;
  data: Buffer;
  timestamp: number;
}

export interface TranslationCache {
  [locale: string]: TranslationFile;
}

export interface ModelIndex {
  row: number;
  column: number;
}

export interface ModelChange {
  topLeft: ModelIndex;
  bottomRight: ModelIndex;
  roles?: string[];
}

export interface ModelRowsInsertion {
  parent: ModelIndex;
  start: number;
  end: number;
}

export interface ModelRowsRemoval {
  parent: ModelIndex;
  start: number;
  end: number;
}

export interface DynamicObjectInfo {
  name: string;
  className: string;
  properties: DynamicPropertyInfo[];
  methods: DynamicMethodInfo[];
  signals: DynamicSignalInfo[];
}

export interface DynamicPropertyInfo {
  name: string;
  typeName: string;
  readable: boolean;
  writable: boolean;
  notifySignal?: string;
}

export interface DynamicMethodInfo {
  name: string;
  parameters: DynamicParameterInfo[];
  returnType: string;
}

export interface DynamicParameterInfo {
  name: string;
  typeName: string;
}

export interface DynamicSignalInfo {
  name: string;
  parameters: DynamicParameterInfo[];
}

export interface ConnectionInfo {
  uuid: string;
  host: string;
  port: number;
  consoleUuid?: string;
  consoleName?: string;
  apiVersion?: VersionInfo;
  softwareVersion?: VersionInfo;
  connectedAt: number;
  lastConnectedAt: number;
}

export interface PasswordCache {
  [serverKey: string]: {
    password: string;
    timestamp: number;
  };
}

export interface FileTransferInfo {
  transferId: number;
  filename: string;
  totalSize: number;
  transferred: number;
  status: FileTransferStatus;
}

export enum FileTransferStatus {
  Pending = 0,
  InProgress = 1,
  Completed = 2,
  Failed = 3,
  Cancelled = 4
}

export interface FileChunkInfo {
  transferId: number;
  offset: number;
  chunkSize: number;
  data?: Buffer;
}

export interface FileTransferProgress {
  transferId: number;
  filename: string;
  transferred: number;
  total: number;
  percentage: number;
}
