import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import {
  TransferQueue,
  Transfer,
  TransferStatistics
} from '../managers/transfer-queue';
import {
  TimeoutManager,
  TimeoutEvent,
  TimeoutStatistics
} from '../managers/timeout-manager';
import {
  ConnectionHealthMonitor,
  ConnectionHealth,
  HealthCheckResult
} from '../managers/connection-health-monitor';
import {
  EnhancedPasswordManager,
  PasswordEntry
} from '../managers/enhanced-password-manager';
import {
  EnhancedEnumObject,
  EnumObjectFactory,
  EnumOption,
  EnumChangeNotification
} from '../models/enhanced-enum-object';
import { QuickQProtocol } from '../protocol/quickq-protocol';

describe('TransferQueue', () => {
  let queue: TransferQueue;
  let mockTransferFunction: jest.Mock;

  beforeEach(() => {
    mockTransferFunction = jest.fn().mockResolvedValue(undefined);
    queue = new TransferQueue(mockTransferFunction);
  });

  afterEach(() => {
    queue.destroy();
  });

  it('should create a transfer queue', () => {
    expect(queue).toBeInstanceOf(TransferQueue);
    expect(queue.getQueueLength()).toBe(0);
    expect(queue.getActiveCount()).toBe(0);
  });

  it('should upload a file', async () => {
    const data = Buffer.from('test data');
    const transfer = await queue.upload('test.txt', data, 1.0);

    expect(transfer).toBeDefined();
    expect(transfer.filename).toBe('test.txt');
    expect(transfer.type).toBe('upload');
    expect(transfer.priority).toBe(1.0);
    expect(transfer.status).toBe('pending');
  });

  it('should download a file', async () => {
    const transfer = await queue.download('test.txt', 1024, 1.0);

    expect(transfer).toBeDefined();
    expect(transfer.filename).toBe('test.txt');
    expect(transfer.type).toBe('download');
    expect(transfer.priority).toBe(1.0);
  });

  it('should cancel a transfer', async () => {
    const transfer = await queue.upload('test.txt', Buffer.from('test'), 1.0);
    const cancelled = queue.cancelTransfer(transfer.id);

    expect(cancelled).toBe(true);
    expect(transfer.status).toBe('cancelled');
  });

  it('should get transfer statistics', async () => {
    const transfer = await queue.download('test.txt', 1024, 1.0);
    const stats = queue.getTransferStatistics(transfer.id);

    expect(stats).toBeDefined();
    expect(stats?.filename).toBe('test.txt');
    expect(stats?.type).toBe('download');
    expect(stats?.progress).toBe(0);
  });

  it('should get all transfer statistics', async () => {
    await queue.upload('test1.txt', Buffer.from('test1'), 1.0);
    await queue.upload('test2.txt', Buffer.from('test2'), 2.0);

    const stats = queue.getAllTransferStatistics();
    expect(stats).toHaveLength(2);
  });

  it('should set max concurrent transfers', () => {
    queue.setMaxConcurrent(5);
    expect(queue.getMaxConcurrent()).toBe(5);
  });

  it('should set chunk size', () => {
    queue.setChunkSize(32768);
    expect(queue.getChunkSize()).toBe(32768);
  });

  it('should clear completed transfers', async () => {
    const transfer1 = await queue.upload('test1.txt', Buffer.from('test1'), 1.0);
    const transfer2 = await queue.upload('test2.txt', Buffer.from('test2'), 2.0);

    transfer1.status = 'completed';
    queue.clearCompleted();

    const remaining = queue.getAllTransfers();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe(transfer2.id);
  });
});

describe('TimeoutManager', () => {
  let manager: TimeoutManager;

  beforeEach(() => {
    manager = new TimeoutManager();
  });

  afterEach(() => {
    manager.destroy();
  });

  it('should create a timeout manager', () => {
    expect(manager).toBeInstanceOf(TimeoutManager);
    expect(manager.getWarningCount()).toBe(0);
    expect(manager.isWarning()).toBe(false);
  });

  it('should record local ping', () => {
    manager.sendLocalPing();
    manager.receiveLocalPong(1);

    expect(manager.getAverageLatency()).toBeGreaterThan(0);
  });

  it('should record remote ping', () => {
    manager.sendRemotePing();
    manager.receiveRemotePong(1);

    expect(manager.getAverageLatency()).toBeGreaterThan(0);
  });

  it('should get latency statistics', () => {
    manager.sendLocalPing();
    manager.receiveLocalPong(1);
    manager.sendLocalPing();
    manager.receiveLocalPong(2);

    expect(manager.getAverageLatency()).toBeGreaterThan(0);
    expect(manager.getMaxLatency()).toBeGreaterThan(0);
    expect(manager.getMinLatency()).toBeGreaterThan(0);
  });

  it('should detect timeout', (done) => {
    manager.setLocalThreshold(100);

    manager.onLocalTimeout((latency) => {
      expect(latency).toBe(100);
      done();
    });

    manager.sendLocalPing();

    setTimeout(() => {
      manager.sendLocalPing();
    }, 150);
  });

  it('should get timeout statistics', () => {
    const stats = manager.getStatistics();

    expect(stats.totalLocalTimeouts).toBe(0);
    expect(stats.totalRemoteTimeouts).toBe(0);
    expect(stats.totalWarnings).toBe(0);
  });

  it('should set thresholds', () => {
    manager.setLocalThreshold(5000);
    manager.setRemoteThreshold(5000);
    manager.setWarningThreshold(2000);

    expect(manager.getLocalThreshold()).toBe(5000);
    expect(manager.getRemoteThreshold()).toBe(5000);
    expect(manager.getWarningThreshold()).toBe(2000);
  });

  it('should enable adaptive interval', () => {
    manager.setAdaptiveInterval(true);
    expect(manager.isAdaptiveInterval()).toBe(true);
  });
});

describe('ConnectionHealthMonitor', () => {
  let monitor: ConnectionHealthMonitor;

  beforeEach(() => {
    monitor = new ConnectionHealthMonitor();
  });

  afterEach(() => {
    monitor.destroy();
  });

  it('should create a health monitor', () => {
    expect(monitor).toBeInstanceOf(ConnectionHealthMonitor);
    expect(monitor.getConnectionHealth()).toBe('disconnected');
  });

  it('should record connection', () => {
    monitor.recordConnection();
    expect(monitor.getConnectionHealth()).toBe('healthy');
  });

  it('should record disconnection', () => {
    monitor.recordConnection();
    monitor.recordDisconnection();
    expect(monitor.getConnectionHealth()).toBe('disconnected');
    expect(monitor.getReconnectCount()).toBe(1);
  });

  it('should record latency', () => {
    monitor.recordConnection();
    monitor.recordLatency(100);
    monitor.recordLatency(150);
    monitor.recordLatency(200);

    expect(monitor.getAverageLatency()).toBe(150);
  });

  it('should record ping failure', () => {
    monitor.recordConnection();
    monitor.recordPing();
    monitor.recordPingFailure();

    expect(monitor.getPacketLossRate()).toBe(0.5);
  });

  it('should get connection metrics', () => {
    monitor.recordConnection();
    monitor.recordLatency(100);

    const metrics = monitor.getMetrics();
    expect(metrics.latency).toBe(100);
    expect(metrics.errors).toBe(0);
  });

  it('should check health', () => {
    monitor.recordConnection();
    monitor.recordLatency(100);

    const result = monitor.checkHealth();
    expect(result.health).toBe('healthy');
    expect(result.issues).toHaveLength(0);
  });

  it('should detect degraded health', () => {
    monitor.recordConnection();
    monitor.recordLatency(3000);

    const result = monitor.checkHealth();
    expect(result.health).toBe('degraded');
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it('should detect faulty health', () => {
    monitor.recordConnection();
    monitor.recordLatency(6000);

    const result = monitor.checkHealth();
    expect(result.health).toBe('faulty');
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it('should subscribe to health changes', (done) => {
    monitor.recordConnection();

    monitor.onHealthChange((health) => {
      expect(health).toBe('healthy');
      done();
    });

    monitor.recordConnection();
  });

  it('should get latency history', () => {
    monitor.recordConnection();
    monitor.recordLatency(100);
    monitor.recordLatency(200);

    const history = monitor.getLatencyHistory();
    expect(history).toHaveLength(2);
  });

  it('should set thresholds', () => {
    const thresholds = monitor.getThresholds();
    thresholds.latencyWarning = 1000;
    monitor.setThresholds(thresholds);

    const updated = monitor.getThresholds();
    expect(updated.latencyWarning).toBe(1000);
  });

  it('should start and stop monitoring', () => {
    monitor.startMonitoring();
    expect(monitor.isMonitoring()).toBe(true);

    monitor.stopMonitoring();
    expect(monitor.isMonitoring()).toBe(false);
  });
});

describe('EnhancedPasswordManager', () => {
  let manager: EnhancedPasswordManager;

  beforeEach(() => {
    manager = new EnhancedPasswordManager();
  });

  afterEach(() => {
    manager.clearAllPasswords();
  });

  it('should create password manager', () => {
    expect(manager).toBeInstanceOf(EnhancedPasswordManager);
    expect(manager.getCacheSize()).toBe(0);
  });

  it('should store and retrieve password', () => {
    const serverKey = 'test-server';
    manager.storePassword(serverKey, 'test-password');

    const password = manager.getPassword(serverKey);
    expect(password).toBe('test-password');
  });

  it('should validate password', () => {
    const serverKey = 'test-server';
    manager.storePassword(serverKey, 'test-password');

    const valid = manager.validatePassword(serverKey, 'test-password');
    expect(valid).toBe(true);
  });

  it('should detect wrong password', () => {
    const serverKey = 'test-server';
    manager.storePassword(serverKey, 'correct-password');

    const valid = manager.validatePassword(serverKey, 'wrong-password');
    expect(valid).toBe(false);
    expect(manager.getFailedAttemptCount(serverKey)).toBe(1);
  });

  it('should lock after too many attempts', () => {
    const serverKey = 'test-server';
    manager.storePassword(serverKey, 'correct-password');

    for (let i = 0; i < 3; i++) {
      manager.validatePassword(serverKey, 'wrong-password');
    }

    expect(manager.isLocked(serverKey)).toBe(true);
    expect(manager.getRemainingAttempts(serverKey)).toBe(0);
  });

  it('should unlock password', () => {
    const serverKey = 'test-server';
    manager.storePassword(serverKey, 'correct-password');

    for (let i = 0; i < 3; i++) {
      manager.validatePassword(serverKey, 'wrong-password');
    }

    expect(manager.isLocked(serverKey)).toBe(true);

    manager.unlock(serverKey);
    expect(manager.isLocked(serverKey)).toBe(false);
    expect(manager.getRemainingAttempts(serverKey)).toBe(3);
  });

  it('should update password', () => {
    const serverKey = 'test-server';
    manager.storePassword(serverKey, 'old-password');

    const updated = manager.updatePassword(serverKey, 'old-password', 'new-password');
    expect(updated).toBe(true);

    const password = manager.getPassword(serverKey);
    expect(password).toBe('new-password');
  });

  it('should detect password change', () => {
    const serverKey = 'test-server';
    manager.storePassword(serverKey, 'old-password');
    manager.updatePassword(serverKey, 'old-password', 'new-password');

    const changed = manager.hasPasswordChanged(serverKey, 1000);
    expect(changed).toBe(true);
  });

  it('should get password change history', () => {
    const serverKey = 'test-server';
    manager.storePassword(serverKey, 'old-password');
    manager.updatePassword(serverKey, 'old-password', 'new-password');

    const history = manager.getPasswordChangeHistory(serverKey);
    expect(history).toHaveLength(1);
  });

  it('should validate password strength', () => {
    const weak = manager.validatePasswordStrength('weak');
    expect(weak.isValid).toBe(false);
    expect(weak.issues.length).toBeGreaterThan(0);

    const strong = manager.validatePasswordStrength('StrongPass123!');
    expect(strong.isValid).toBe(true);
    expect(strong.issues).toHaveLength(0);
  });

  it('should export and import cache', () => {
    const serverKey = 'test-server';
    manager.storePassword(serverKey, 'test-password');

    const exported = manager.exportCache();
    expect(exported).toBeDefined();

    manager.clearAllPasswords();
    expect(manager.getCacheSize()).toBe(0);

    const imported = manager.importCache(exported);
    expect(imported).toBe(true);
    expect(manager.getPassword(serverKey)).toBe('test-password');
  });

  it('should generate secure password', () => {
    const password = manager.generateSecurePassword(16);
    expect(password).toHaveLength(16);
    expect(password).toMatch(/[A-Za-z0-9!@#$%^&*]/);
  });

  it('should set retry config', () => {
    const config = { maxAttempts: 5, lockoutDuration: 60000 };
    manager.setRetryConfig(config);

    const updated = manager.getRetryConfig();
    expect(updated.maxAttempts).toBe(5);
  });
});

describe('EnhancedEnumObject', () => {
  let enumObject: EnhancedEnumObject;
  let mockProtocol: any;

  beforeEach(() => {
    mockProtocol = {
      on: jest.fn(),
      off: jest.fn(),
      getProperty: jest.fn(),
      setProperty: jest.fn(),
      callMethod: jest.fn(),
      sendSignalSubscribe: jest.fn(),
      sendSignalUnsubscribe: jest.fn()
    };
    enumObject = new EnhancedEnumObject(mockProtocol, 'TestEnum');
  });

  afterEach(() => {
    enumObject.destroy();
  });

  it('should create enhanced enum object', () => {
    expect(enumObject).toBeInstanceOf(EnhancedEnumObject);
    expect(enumObject.getEnumName()).toBe('TestEnum');
    expect(enumObject.isInitialized()).toBe(false);
  });

  it('should initialize with dynamic replica', async () => {
    mockProtocol.getProperty.mockResolvedValue(['option1', 'option2', 'option3']);

    await enumObject.initialize();
    expect(enumObject.isInitialized()).toBe(true);

    const options = await enumObject.getOptions();
    expect(options).toHaveLength(3);
  });

  it('should get options', async () => {
    mockProtocol.getProperty.mockResolvedValue(['option1', 'option2', 'option3']);

    await enumObject.initialize();
    const options = await enumObject.getOptions();

    expect(options).toHaveLength(3);
    expect(options[0].value).toBe('option1');
  });

  it('should get current index', async () => {
    mockProtocol.getProperty.mockResolvedValue(1);

    await enumObject.initialize();
    const index = await enumObject.getCurrentIndex();

    expect(index).toBe(1);
  });

  it('should set current index', async () => {
    mockProtocol.setProperty.mockResolvedValue(undefined);

    await enumObject.initialize();
    await enumObject.setCurrentIndex(2);

    expect(mockProtocol.setProperty).toHaveBeenCalledWith('currentIndex', 2);
  });

  it('should set current option', async () => {
    mockProtocol.setProperty.mockResolvedValue(undefined);
    mockProtocol.getProperty.mockResolvedValue(['option1', 'option2', 'option3']);

    await enumObject.initialize();
    const success = await enumObject.setCurrentOption('option2');

    expect(success).toBe(true);
    expect(mockProtocol.setProperty).toHaveBeenCalledWith('currentIndex', 1);
  });

  it('should subscribe to changes', async () => {
    let changeReceived = false;

    enumObject.subscribeToChanges((change) => {
      changeReceived = true;
      expect(change.enumName).toBe('TestEnum');
    });

    mockProtocol.getProperty.mockResolvedValue(['option1', 'option2']);
    await enumObject.initialize();

    expect(changeReceived).toBe(true);
  });

  it('should refresh options', async () => {
    mockProtocol.getProperty.mockResolvedValue(['option1', 'option2']);

    await enumObject.initialize();
    await enumObject.refreshOptions();

    const options = await enumObject.getOptions();
    expect(options).toHaveLength(2);
  });

  it('should enable auto refresh', async () => {
    mockProtocol.getProperty.mockResolvedValue(['option1']);
    await enumObject.initialize();

    enumObject.enableAutoRefresh(5000);
    expect(enumObject.isAutoRefreshEnabled()).toBe(true);
    expect(enumObject.getAutoRefreshInterval()).toBe(5000);

    enumObject.disableAutoRefresh();
    expect(enumObject.isAutoRefreshEnabled()).toBe(false);
  });

  it('should get cache statistics', async () => {
    mockProtocol.getProperty.mockResolvedValue(['option1', 'option2']);

    await enumObject.initialize();
    const stats = enumObject.getCacheStatistics();

    expect(stats.optionCount).toBe(2);
    expect(stats.isStale).toBe(false);
  });

  it('should get option by index', async () => {
    mockProtocol.getProperty.mockResolvedValue(['option1', 'option2', 'option3']);

    await enumObject.initialize();
    const option = await enumObject.getOptionByIndex(1);

    expect(option).not.toBeNull();
    expect(option?.value).toBe('option2');
  });

  it('should get option by value', async () => {
    mockProtocol.getProperty.mockResolvedValue(['option1', 'option2', 'option3']);

    await enumObject.initialize();
    const option = await enumObject.getOptionByValue('option2');

    expect(option).not.toBeNull();
    expect(option?.value).toBe('option2');
  });

  it('should wait for option change', async () => {
    mockProtocol.getProperty.mockResolvedValue(['option1', 'option2']);

    await enumObject.initialize();

    setTimeout(() => {
      enumObject['handleIndexChanged'](1, 0);
    }, 100);

    const change = await enumObject.waitForOptionChange(1000);
    expect(change.newIndex).toBe(1);
  });

  it('should export and import state', async () => {
    mockProtocol.getProperty.mockResolvedValue(['option1', 'option2']);

    await enumObject.initialize();
    const state = await enumObject.exportState();

    expect(state.enumName).toBe('TestEnum');
    expect(state.options).toHaveLength(2);

    enumObject.invalidateCache();
    expect(enumObject.getOptionCount()).toBe(0);

    const imported = await enumObject.importState(state);
    expect(imported).toBe(true);
    expect(enumObject.getOptionCount()).toBe(2);
  });
});

describe('EnumObjectFactory', () => {
  let mockProtocol: any;

  beforeEach(() => {
    EnumObjectFactory.destroyAll();
    mockProtocol = {
      getProperty: jest.fn().mockResolvedValue(['option1', 'option2'])
    };
  });

  afterEach(() => {
    EnumObjectFactory.destroyAll();
  });

  it('should create enum object', async () => {
    const enumObj = await EnumObjectFactory.create(mockProtocol, 'TestEnum');

    expect(enumObj).toBeInstanceOf(EnhancedEnumObject);
    expect(EnumObjectFactory.getInstanceCount()).toBe(1);
  });

  it('should get existing enum object', async () => {
    const enum1 = await EnumObjectFactory.create(mockProtocol, 'TestEnum');
    const enum2 = EnumObjectFactory.get('TestEnum');

    expect(enum2).toBe(enum1);
  });

  it('should destroy enum object', async () => {
    await EnumObjectFactory.create(mockProtocol, 'TestEnum');
    EnumObjectFactory.destroy('TestEnum');

    expect(EnumObjectFactory.getInstanceCount()).toBe(0);
  });

  it('should get instance names', async () => {
    await EnumObjectFactory.create(mockProtocol, 'Enum1');
    await EnumObjectFactory.create(mockProtocol, 'Enum2');

    const names = EnumObjectFactory.getInstanceNames();
    expect(names).toHaveLength(2);
  });
});
