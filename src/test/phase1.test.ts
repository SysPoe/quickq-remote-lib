import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { ReplicaModel, TreeReplicaModel } from '../models/replica-model';
import { DynamicReplica, DynamicReplicaFactory } from '../models/dynamic-replica';
import { AuthManager, PasswordManager, ConnectionManager } from '../managers/connection-manager';
import { QuickQProtocol } from '../protocol/quickq-protocol';
import { Variant } from '../types';

describe('ReplicaModel', () => {
  let model: ReplicaModel;
  let mockProtocol: any;

  beforeEach(() => {
    mockProtocol = {
      on: jest.fn(),
      off: jest.fn(),
      sendPropertySet: jest.fn(),
      sendSignalSubscribe: jest.fn(),
      sendSignalUnsubscribe: jest.fn(),
      sendPropertySubscribe: jest.fn(),
      sendPropertyUnsubscribe: jest.fn(),
      getProperty: jest.fn(),
    };
    model = new ReplicaModel(1, mockProtocol);
  });

  afterEach(() => {
    model.destroy();
  });

  it('should create a model with zero rows and columns initially', () => {
    expect(model.rowCount()).toBe(0);
    expect(model.columnCount()).toBe(0);
  });

  it('should handle data changes', () => {
    let changeReceived = false;
    model.onDataChanged = (change) => {
      changeReceived = true;
      expect(change.topLeft.row).toBe(0);
      expect(change.topLeft.column).toBe(0);
      expect(change.bottomRight.row).toBe(2);
      expect(change.bottomRight.column).toBe(2);
    };

    const change = {
      objectId: 1,
      topLeft: { row: 0, column: 0 },
      bottomRight: { row: 2, column: 2 },
      roles: ['display']
    };

    model['handleDataChanged'](change);
    expect(changeReceived).toBe(true);
  });

  it('should handle row insertions', () => {
    let insertionReceived = false;
    model.onRowsInserted = (insertion) => {
      insertionReceived = true;
      expect(insertion.start).toBe(0);
      expect(insertion.end).toBe(2);
    };

    const insertion = {
      objectId: 1,
      parent: { row: -1, column: -1 },
      start: 0,
      end: 2
    };

    model['handleRowsInserted'](insertion);
    expect(insertionReceived).toBe(true);
    expect(model.rowCount()).toBe(3);
  });

  it('should handle row removals', () => {
    model['handleRowsInserted']({
      objectId: 1,
      parent: { row: -1, column: -1 },
      start: 0,
      end: 4
    });

    let removalReceived = false;
    model.onRowsRemoved = (removal) => {
      removalReceived = true;
      expect(removal.start).toBe(1);
      expect(removal.end).toBe(2);
    };

    const removal = {
      objectId: 1,
      parent: { row: -1, column: -1 },
      start: 1,
      end: 2
    };

    model['handleRowsRemoved'](removal);
    expect(removalReceived).toBe(true);
    expect(model.rowCount()).toBe(3);
  });

  it('should get and set data correctly', () => {
    model['handleRowsInserted']({
      objectId: 1,
      parent: { row: -1, column: -1 },
      start: 0,
      end: 2
    });

    const value = 'test value';
    model.setData(0, 0, value);
    expect(model.data(0, 0)).toBe(value);
  });

  it('should handle header data', () => {
    const headerValue = 'Column 1';
    model.setHeaderData(0, 'horizontal', headerValue);
    expect(model.headerData(0, 'horizontal')).toBe(headerValue);
  });

  it('should return null for out of bounds indices', () => {
    expect(model.data(999, 999)).toBeNull();
    expect(model.headerData(999, 'horizontal')).toBeNull();
  });

  it('should initialize and destroy correctly', () => {
    expect(model.isInitialized()).toBe(false);
    model.setInitialized(true);
    expect(model.isInitialized()).toBe(true);

    let initializedCalled = false;
    model.onInitialized = () => {
      initializedCalled = true;
    };
    model.setInitialized(true);
    expect(initializedCalled).toBe(true);

    model.destroy();
    expect(mockProtocol.off).toHaveBeenCalled();
  });
});

describe('TreeReplicaModel', () => {
  let model: TreeReplicaModel;
  let mockProtocol: any;

  beforeEach(() => {
    mockProtocol = {
      on: jest.fn(),
      off: jest.fn(),
    };
    model = new TreeReplicaModel(1, mockProtocol);
  });

  afterEach(() => {
    model.destroy();
  });

  it('should create a tree model', () => {
    expect(model).toBeInstanceOf(TreeReplicaModel);
    expect(model.rowCount()).toBe(0);
  });

  it('should handle parent-child relationships', () => {
    const parentIndex = { row: 0, column: 0 };
    const childIndex = { row: 1, column: 0 };

    model['addChild'](childIndex, parentIndex);

    expect(model.hasChildren(parentIndex)).toBe(true);
    expect(model.parent(childIndex)).toEqual(parentIndex);
  });

  it('should remove child correctly', () => {
    const parentIndex = { row: 0, column: 0 };
    const childIndex = { row: 1, column: 0 };

    model['addChild'](childIndex, parentIndex);
    expect(model.hasChildren(parentIndex)).toBe(true);

    model['removeChild'](childIndex);
    expect(model.hasChildren(parentIndex)).toBe(false);
  });

  it('should handle row count with parent', () => {
    const parentIndex = { row: 0, column: 0 };
    const child1 = { row: 1, column: 0 };
    const child2 = { row: 2, column: 0 };

    model['addChild'](child1, parentIndex);
    model['addChild'](child2, parentIndex);

    expect(model.rowCount(parentIndex)).toBe(2);
    expect(model.index(0, 0, parentIndex)).toEqual(child1);
    expect(model.index(1, 0, parentIndex)).toEqual(child2);
  });
});

describe('DynamicReplica', () => {
  let mockProtocol: any;

  beforeEach(() => {
    mockProtocol = {
      on: jest.fn(),
      off: jest.fn(),
      getProperty: jest.fn(),
      sendPropertySet: jest.fn(),
      sendMethodCall: jest.fn(),
      sendSignalSubscribe: jest.fn(),
      sendSignalUnsubscribe: jest.fn(),
      sendPropertySubscribe: jest.fn(),
      sendPropertyUnsubscribe: jest.fn(),
      acquireDynamicObject: jest.fn(),
    };
  });

  it('should create a dynamic replica', () => {
    const replica = new DynamicReplica(1, mockProtocol);
    expect(replica.getObjectId()).toBe(1);
    expect(replica.isInitialized()).toBe(false);
  });

  it('should get properties when initialized', async () => {
    const mockObjectInfo = {
      name: 'testObject',
      className: 'TestClass',
      properties: [
        { name: 'testProp', typeName: 'string', readable: true, writable: true }
      ],
      methods: [],
      signals: []
    };

    mockProtocol.acquireDynamicObject.mockResolvedValue(mockObjectInfo);
    mockProtocol.getProperty.mockReturnValue('test value');

    const replica = new DynamicReplica(1, mockProtocol);
    await replica.initialize();

    const properties = await replica.getProperties();
    expect(properties).toHaveLength(1);
    expect(properties[0].name).toBe('testProp');
  });

  it('should get property value', async () => {
    const mockObjectInfo = {
      name: 'testObject',
      className: 'TestClass',
      properties: [
        { name: 'testProp', typeName: 'string', readable: true, writable: true }
      ],
      methods: [],
      signals: []
    };

    mockProtocol.acquireDynamicObject.mockResolvedValue(mockObjectInfo);
    mockProtocol.getProperty.mockReturnValue('test value');

    const replica = new DynamicReplica(1, mockProtocol);
    await replica.initialize();

    const value = await replica.getProperty('testProp');
    expect(value).toBe('test value');
  });

  it('should set property value', async () => {
    const mockObjectInfo = {
      name: 'testObject',
      className: 'TestClass',
      properties: [
        { name: 'testProp', typeName: 'string', readable: true, writable: true }
      ],
      methods: [],
      signals: []
    };

    mockProtocol.acquireDynamicObject.mockResolvedValue(mockObjectInfo);

    const replica = new DynamicReplica(1, mockProtocol);
    await replica.initialize();

    await replica.setProperty('testProp', 'new value');
    expect(mockProtocol.sendPropertySet).toHaveBeenCalledWith(1, 'testProp', 'new value');
  });

  it('should call method', async () => {
    const mockObjectInfo = {
      name: 'testObject',
      className: 'TestClass',
      properties: [],
      methods: [
        { name: 'testMethod', parameters: [], returnType: 'void' }
      ],
      signals: []
    };

    mockProtocol.acquireDynamicObject.mockResolvedValue(mockObjectInfo);
    mockProtocol.sendMethodCall.mockResolvedValue('result');

    const replica = new DynamicReplica(1, mockProtocol);
    await replica.initialize();

    const result = await replica.callMethod('testMethod');
    expect(mockProtocol.sendMethodCall).toHaveBeenCalledWith(1, 'testMethod', []);
    expect(result).toBe('result');
  });

  it('should subscribe and unsubscribe from signals', async () => {
    const mockObjectInfo = {
      name: 'testObject',
      className: 'TestClass',
      properties: [],
      methods: [],
      signals: [
        { name: 'testSignal', parameters: [] }
      ]
    };

    mockProtocol.acquireDynamicObject.mockResolvedValue(mockObjectInfo);

    const replica = new DynamicReplica(1, mockProtocol);
    await replica.initialize();

    const callback = jest.fn();
    replica.subscribeSignal('testSignal', callback);
    expect(mockProtocol.sendSignalSubscribe).toHaveBeenCalledWith(1, 'testSignal');

    replica.unsubscribeSignal('testSignal', callback);
    expect(mockProtocol.sendSignalUnsubscribe).toHaveBeenCalledWith(1, 'testSignal');
  });

  it('should subscribe and unsubscribe from properties', async () => {
    const mockObjectInfo = {
      name: 'testObject',
      className: 'TestClass',
      properties: [
        { name: 'testProp', typeName: 'string', readable: true, writable: true }
      ],
      methods: [],
      signals: []
    };

    mockProtocol.acquireDynamicObject.mockResolvedValue(mockObjectInfo);

    const replica = new DynamicReplica(1, mockProtocol);
    await replica.initialize();

    const callback = jest.fn();
    replica.subscribeProperty('testProp', callback);
    expect(mockProtocol.sendPropertySubscribe).toHaveBeenCalledWith(1, 'testProp');

    replica.unsubscribeProperty('testProp', callback);
    expect(mockProtocol.sendPropertyUnsubscribe).toHaveBeenCalledWith(1, 'testProp');
  });

  it('should handle property updates', async () => {
    const mockObjectInfo = {
      name: 'testObject',
      className: 'TestClass',
      properties: [
        { name: 'testProp', typeName: 'string', readable: true, writable: true }
      ],
      methods: [],
      signals: []
    };

    mockProtocol.acquireDynamicObject.mockResolvedValue(mockObjectInfo);

    const replica = new DynamicReplica(1, mockProtocol);
    await replica.initialize();

    const callback = jest.fn();
    replica.subscribeProperty('testProp', callback);

    mockProtocol.emit('propertyUpdate', {
      objectId: 1,
      propertyName: 'testProp',
      value: 'updated value'
    });

    expect(callback).toHaveBeenCalledWith('updated value');
  });

  it('should destroy correctly', async () => {
    const mockObjectInfo = {
      name: 'testObject',
      className: 'TestClass',
      properties: [],
      methods: [],
      signals: []
    };

    mockProtocol.acquireDynamicObject.mockResolvedValue(mockObjectInfo);

    const replica = new DynamicReplica(1, mockProtocol);
    await replica.initialize();

    replica.destroy();
    expect(mockProtocol.sendSignalUnsubscribe).toHaveBeenCalled();
    expect(mockProtocol.sendPropertyUnsubscribe).toHaveBeenCalled();
  });
});

describe('PasswordManager', () => {
  beforeEach(() => {
    PasswordManager.clearAllPasswords();
  });

  it('should store and retrieve password', () => {
    const serverKey = 'test-server';
    PasswordManager.storePassword(serverKey, 'test-password');

    const password = PasswordManager.getPassword(serverKey);
    expect(password).toBe('test-password');
  });

  it('should return null for non-existent password', () => {
    const password = PasswordManager.getPassword('non-existent');
    expect(password).toBeNull();
  });

  it('should remove password', () => {
    const serverKey = 'test-server';
    PasswordManager.storePassword(serverKey, 'test-password');

    PasswordManager.removePassword(serverKey);
    expect(PasswordManager.getPassword(serverKey)).toBeNull();
  });

  it('should generate server key with UUID', () => {
    const key = PasswordManager.getServerKey('192.168.1.1', 9999, 'uuid-123');
    expect(key).toBe('uuid-123@192.168.1.1:9999');
  });

  it('should generate server key without UUID', () => {
    const key = PasswordManager.getServerKey('192.168.1.1', 9999);
    expect(key).toBe('192.168.1.1:9999');
  });

  it('should clear all passwords', () => {
    PasswordManager.storePassword('server1', 'pass1');
    PasswordManager.storePassword('server2', 'pass2');

    PasswordManager.clearAllPasswords();

    expect(PasswordManager.getPassword('server1')).toBeNull();
    expect(PasswordManager.getPassword('server2')).toBeNull();
  });

  it('should report cache size', () => {
    expect(PasswordManager.getCacheSize()).toBe(0);

    PasswordManager.storePassword('server1', 'pass1');
    PasswordManager.storePassword('server2', 'pass2');

    expect(PasswordManager.getCacheSize()).toBe(2);
  });
});

describe('ConnectionManager', () => {
  beforeEach(() => {
    ConnectionManager['connections'].clear();
    ConnectionManager['connectionUuid'] = null;
  });

  it('should initialize with a UUID', () => {
    ConnectionManager.initialize();
    const uuid = ConnectionManager.getConnectionUuid();
    expect(uuid).toBeDefined();
    expect(typeof uuid).toBe('string');
  });

  it('should register a connection', () => {
    ConnectionManager.initialize();
    const uuid = ConnectionManager.registerConnection('192.168.1.1', 9999);

    expect(uuid).toBeDefined();
    const connection = ConnectionManager.getConnection(uuid);
    expect(connection).toBeDefined();
    expect(connection?.host).toBe('192.168.1.1');
    expect(connection?.port).toBe(9999);
  });

  it('should get connection by host and port', () => {
    ConnectionManager.initialize();
    ConnectionManager.registerConnection('192.168.1.1', 9999);

    const connection = ConnectionManager.getConnectionByHost('192.168.1.1', 9999);
    expect(connection).toBeDefined();
  });

  it('should get recent connections', () => {
    ConnectionManager.initialize();
    ConnectionManager.registerConnection('192.168.1.1', 9999);
    ConnectionManager.registerConnection('192.168.1.2', 9999);

    const recent = ConnectionManager.getRecentConnections(5);
    expect(recent).toHaveLength(2);
  });

  it('should remove connection', () => {
    ConnectionManager.initialize();
    const uuid = ConnectionManager.registerConnection('192.168.1.1', 9999);

    ConnectionManager.removeConnection(uuid);
    expect(ConnectionManager.getConnection(uuid)).toBeUndefined();
  });

  it('should clear all connections', () => {
    ConnectionManager.initialize();
    ConnectionManager.registerConnection('192.168.1.1', 9999);
    ConnectionManager.registerConnection('192.168.1.2', 9999);

    ConnectionManager.clearAllConnections();
    expect(ConnectionManager.getConnectionCount()).toBe(0);
  });

  it('should update connection info', () => {
    ConnectionManager.initialize();
    const uuid = ConnectionManager.registerConnection('192.168.1.1', 9999);

    ConnectionManager.updateConnection(uuid, {
      consoleName: 'Test Console'
    });

    const connection = ConnectionManager.getConnection(uuid);
    expect(connection?.consoleName).toBe('Test Console');
  });

  it('should report connection count', () => {
    ConnectionManager.initialize();
    expect(ConnectionManager.getConnectionCount()).toBe(0);

    ConnectionManager.registerConnection('192.168.1.1', 9999);
    expect(ConnectionManager.getConnectionCount()).toBe(1);
  });
});

describe('AuthManager', () => {
  beforeEach(() => {
    AuthManager.clearAllConnections();
    AuthManager.clearAllPasswords();
  });

  it('should initialize', () => {
    expect(() => AuthManager.initialize()).not.toThrow();
  });

  it('should store and retrieve password', () => {
    AuthManager.storePassword('192.168.1.1', 9999, 'test-password');

    const password = AuthManager.getPassword('192.168.1.1', 9999);
    expect(password).toBe('test-password');
  });

  it('should register connection', () => {
    AuthManager.initialize();

    const uuid = AuthManager.registerConnection(
      '192.168.1.1',
      9999,
      'console-uuid',
      'Test Console'
    );

    expect(uuid).toBeDefined();
    const connection = AuthManager.getConnection(uuid);
    expect(connection?.host).toBe('192.168.1.1');
    expect(connection?.consoleName).toBe('Test Console');
  });

  it('should get recent connections', () => {
    AuthManager.initialize();
    AuthManager.registerConnection('192.168.1.1', 9999);
    AuthManager.registerConnection('192.168.1.2', 9999);

    const recent = AuthManager.getRecentConnections(5);
    expect(recent.length).toBeGreaterThan(0);
  });

  it('should clear all connections and passwords', () => {
    AuthManager.initialize();
    AuthManager.storePassword('192.168.1.1', 9999, 'pass');
    AuthManager.registerConnection('192.168.1.1', 9999);

    AuthManager.clearAllConnections();
    AuthManager.clearAllPasswords();

    expect(AuthManager.getConnection('test-uuid')).toBeUndefined();
    expect(AuthManager.getPassword('192.168.1.1', 9999)).toBeNull();
  });

  it('should get client UUID', () => {
    AuthManager.initialize();
    const uuid = AuthManager.getClientUuid();
    expect(uuid).toBeDefined();
    expect(typeof uuid).toBe('string');
  });
});

describe('DynamicReplicaFactory', () => {
  let mockProtocol: any;

  beforeEach(() => {
    mockProtocol = {
      on: jest.fn(),
      off: jest.fn(),
      getProperty: jest.fn(),
      sendPropertySet: jest.fn(),
      sendMethodCall: jest.fn(),
      sendSignalSubscribe: jest.fn(),
      sendSignalUnsubscribe: jest.fn(),
      sendPropertySubscribe: jest.fn(),
      sendPropertyUnsubscribe: jest.fn(),
      acquireDynamicObject: jest.fn(),
    };
    DynamicReplicaFactory.initialize(mockProtocol);
  });

  afterEach(() => {
    DynamicReplicaFactory.releaseAllReplicas();
  });

  it('should initialize with protocol', () => {
    expect(() => DynamicReplicaFactory.initialize(mockProtocol)).not.toThrow();
  });

  it('should create a replica', async () => {
    const mockObjectInfo = {
      name: 'testObject',
      className: 'TestClass',
      properties: [],
      methods: [],
      signals: []
    };

    mockProtocol.acquireDynamicObject.mockResolvedValue(mockObjectInfo);

    const replica = await DynamicReplicaFactory.createReplica('testObject');
    expect(replica).toBeInstanceOf(DynamicReplica);
    expect(replica.isInitialized()).toBe(true);
  });

  it('should get a replica by object ID', async () => {
    const mockObjectInfo = {
      name: 'testObject',
      className: 'TestClass',
      properties: [],
      methods: [],
      signals: []
    };

    mockProtocol.acquireDynamicObject.mockResolvedValue(mockObjectInfo);

    const replica1 = await DynamicReplicaFactory.createReplica('testObject');
    const replica2 = DynamicReplicaFactory.getReplica(replica1.getObjectId());

    expect(replica2).toBe(replica1);
  });

  it('should release a replica', async () => {
    const mockObjectInfo = {
      name: 'testObject',
      className: 'TestClass',
      properties: [],
      methods: [],
      signals: []
    };

    mockProtocol.acquireDynamicObject.mockResolvedValue(mockObjectInfo);

    const replica = await DynamicReplicaFactory.createReplica('testObject');
    const objectId = replica.getObjectId();

    DynamicReplicaFactory.releaseReplica(replica);
    expect(DynamicReplicaFactory.getReplica(objectId)).toBeUndefined();
  });

  it('should release all replicas', async () => {
    const mockObjectInfo = {
      name: 'testObject',
      className: 'TestClass',
      properties: [],
      methods: [],
      signals: []
    };

    mockProtocol.acquireDynamicObject.mockResolvedValue(mockObjectInfo);

    await DynamicReplicaFactory.createReplica('testObject1');
    await DynamicReplicaFactory.createReplica('testObject2');

    expect(DynamicReplicaFactory.getReplicaCount()).toBe(2);

    DynamicReplicaFactory.releaseAllReplicas();
    expect(DynamicReplicaFactory.getReplicaCount()).toBe(0);
  });

  it('should report replica count', () => {
    expect(DynamicReplicaFactory.getReplicaCount()).toBe(0);
  });
});
