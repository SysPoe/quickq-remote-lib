import * as crypto from 'crypto';
import { ConnectionInfo, PasswordCache, VersionInfo } from '../types';

export class PasswordManager {
  private static passwordCache: PasswordCache = {};
  private static CACHE_DURATION = 30 * 24 * 60 * 60 * 1000;
  private static maxCacheEntries = 50;

  static storePassword(serverKey: string, password: string): void {
    this.cleanExpiredEntries();

    if (Object.keys(this.passwordCache).length >= this.maxCacheEntries) {
      const oldestKey = Object.keys(this.passwordCache).reduce((a, b) =>
        this.passwordCache[a]!.timestamp < this.passwordCache[b]!.timestamp ? a : b
      );
      delete this.passwordCache[oldestKey];
    }

    this.passwordCache[serverKey] = {
      password,
      timestamp: Date.now()
    };
  }

  static getPassword(serverKey: string): string | null {
    const entry = this.passwordCache[serverKey];
    if (!entry) {
      return null;
    }

    if (Date.now() - entry.timestamp > this.CACHE_DURATION) {
      delete this.passwordCache[serverKey];
      return null;
    }

    return entry.password;
  }

  static removePassword(serverKey: string): void {
    delete this.passwordCache[serverKey];
  }

  static clearAllPasswords(): void {
    this.passwordCache = {};
  }

  static getServerKey(host: string, port: number, uuid?: string): string {
    if (uuid) {
      return `${uuid}@${host}:${port}`;
    }
    return `${host}:${port}`;
  }

  private static cleanExpiredEntries(): void {
    const now = Date.now();
    for (const [key, entry] of Object.entries(this.passwordCache)) {
      if (now - entry.timestamp > this.CACHE_DURATION) {
        delete this.passwordCache[key];
      }
    }
  }

  static getCacheSize(): number {
    return Object.keys(this.passwordCache).length;
  }
}

export class ConnectionManager {
  private static connectionUuid: string | null = null;
  private static connections: Map<string, ConnectionInfo> = new Map();
  private static maxConnections = 10;

  static initialize(): void {
    this.connectionUuid = this.generateUuid();
  }

  static getConnectionUuid(): string {
    if (!this.connectionUuid) {
      this.connectionUuid = this.generateUuid();
    }
    return this.connectionUuid;
  }

  static registerConnection(
    host: string,
    port: number,
    consoleUuid?: string,
    consoleName?: string,
    apiVersion?: VersionInfo,
    softwareVersion?: VersionInfo
  ): string {
    this.cleanOldConnections();

    if (this.connections.size >= this.maxConnections) {
      const oldest = Array.from(this.connections.values()).sort((a, b) =>
        a.connectedAt - b.connectedAt
      )[0];
      this.connections.delete(oldest.uuid);
    }

    const connectionUuid = consoleUuid || this.generateConnectionKey(host, port);
    const connectionInfo: ConnectionInfo = {
      uuid: connectionUuid,
      host,
      port,
      consoleUuid,
      consoleName,
      apiVersion,
      softwareVersion,
      connectedAt: Date.now(),
      lastConnectedAt: Date.now()
    };

    this.connections.set(connectionUuid, connectionInfo);
    return connectionUuid;
  }

  static updateConnection(
    connectionUuid: string,
    updates: Partial<ConnectionInfo>
  ): void {
    const connection = this.connections.get(connectionUuid);
    if (connection) {
      Object.assign(connection, updates);
      connection.lastConnectedAt = Date.now();
    }
  }

  static getConnection(connectionUuid: string): ConnectionInfo | undefined {
    return this.connections.get(connectionUuid);
  }

  static getConnectionByHost(host: string, port: number): ConnectionInfo | undefined {
    return Array.from(this.connections.values()).find(
      conn => conn.host === host && conn.port === port
    );
  }

  static removeConnection(connectionUuid: string): void {
    this.connections.delete(connectionUuid);
  }

  static getAllConnections(): ConnectionInfo[] {
    return Array.from(this.connections.values());
  }

  static getRecentConnections(limit: number = 5): ConnectionInfo[] {
    return Array.from(this.connections.values())
      .sort((a, b) => b.lastConnectedAt - a.lastConnectedAt)
      .slice(0, limit);
  }

  static clearAllConnections(): void {
    this.connections.clear();
  }

  static getConnectionCount(): number {
    return this.connections.size;
  }

  private static cleanOldConnections(): void {
    const now = Date.now();
    const maxAge = 24 * 60 * 60 * 1000;

    for (const [uuid, connection] of this.connections.entries()) {
      if (now - connection.lastConnectedAt > maxAge) {
        this.connections.delete(uuid);
      }
    }
  }

  private static generateUuid(): string {
    return crypto.randomUUID();
  }

  private static generateConnectionKey(host: string, port: number): string {
    return crypto.createHash('md5')
      .update(`${host}:${port}:${Date.now()}:${Math.random()}`)
      .digest('hex');
  }
}

export class AuthManager {
  private static passwordManager = PasswordManager;
  private static connectionManager = ConnectionManager;

  static initialize(): void {
    this.connectionManager.initialize();
  }

  static async authenticate(
    host: string,
    port: number,
    password: string | undefined,
    serverUuid: string | null = null
  ): Promise<{ success: boolean; message: string }> {
    const serverKey = this.passwordManager.getServerKey(host, port, serverUuid || undefined);

    if (!password) {
      const cachedPassword = this.passwordManager.getPassword(serverKey);
      if (cachedPassword) {
        password = cachedPassword;
      } else {
        return {
          success: false,
          message: 'Password required'
        };
      }
    } else {
      this.passwordManager.storePassword(serverKey, password);
    }

    return {
      success: true,
      message: 'Authentication successful'
    };
  }

  static storePassword(host: string, port: number, password: string, consoleUuid?: string): void {
    const serverKey = this.passwordManager.getServerKey(host, port, consoleUuid);
    this.passwordManager.storePassword(serverKey, password);
  }

  static getPassword(host: string, port: number, consoleUuid?: string): string | null {
    const serverKey = this.passwordManager.getServerKey(host, port, consoleUuid);
    return this.passwordManager.getPassword(serverKey);
  }

  static clearPassword(host: string, port: number, consoleUuid?: string): void {
    const serverKey = this.passwordManager.getServerKey(host, port, consoleUuid);
    this.passwordManager.removePassword(serverKey);
  }

  static registerConnection(
    host: string,
    port: number,
    consoleUuid?: string,
    consoleName?: string,
    apiVersion?: VersionInfo,
    softwareVersion?: VersionInfo
  ): string {
    return this.connectionManager.registerConnection(
      host,
      port,
      consoleUuid,
      consoleName,
      apiVersion,
      softwareVersion
    );
  }

  static getConnection(connectionUuid: string): ConnectionInfo | undefined {
    return this.connectionManager.getConnection(connectionUuid);
  }

  static getRecentConnections(limit: number = 5): ConnectionInfo[] {
    return this.connectionManager.getRecentConnections(limit);
  }

  static clearAllConnections(): void {
    this.connectionManager.clearAllConnections();
  }

  static clearAllPasswords(): void {
    this.passwordManager.clearAllPasswords();
  }

  static getClientUuid(): string {
    return this.connectionManager.getConnectionUuid();
  }
}
