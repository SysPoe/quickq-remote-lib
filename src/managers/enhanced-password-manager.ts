export interface PasswordEntry {
  password: string;
  timestamp: number;
  lastUsed: number;
  useCount: number;
  failedAttempts: number;
  maxAttempts: number;
  lockUntil?: number;
  consoleUuid?: string;
}

export interface PasswordChangeEvent {
  serverKey: string;
  oldPasswordHash: string;
  newPasswordHash: string;
  timestamp: number;
}

export interface PasswordRetryConfig {
  maxAttempts: number;
  lockoutDuration: number;
  retryDelay: number;
  enableLockout: boolean;
}

export class EnhancedPasswordManager {
  private passwordCache: { [serverKey: string]: PasswordEntry } = {};
  private CACHE_DURATION = 30 * 24 * 60 * 60 * 1000;
  private maxCacheEntries = 50;
  private passwordChangeHistory: PasswordChangeEvent[] = [];
  private maxHistoryEntries = 100;

  private retryConfig: PasswordRetryConfig = {
    maxAttempts: 3,
    lockoutDuration: 5 * 60 * 1000,
    retryDelay: 1000,
    enableLockout: true
  };

  private passwordHashes: Map<string, string> = new Map();

  constructor(config?: Partial<PasswordRetryConfig>) {
    if (config) {
      Object.assign(this.retryConfig, config);
    }
  }

  storePassword(serverKey: string, password: string, consoleUuid?: string): void {
    this.clearExpiredEntries();

    if (Object.keys(this.passwordCache).length >= this.maxCacheEntries) {
      const oldestKey = Object.keys(this.passwordCache).reduce((a, b) =>
        this.passwordCache[a]!.timestamp < this.passwordCache[b]!.timestamp ? a : b
      );
      delete this.passwordCache[oldestKey];
    }

    const existingEntry = this.passwordCache[serverKey];

    if (existingEntry) {
      const oldHash = this.hashPassword(existingEntry.password);
      const newHash = this.hashPassword(password);

      if (oldHash !== newHash) {
        this.recordPasswordChange(serverKey, oldHash, newHash);
      }

      existingEntry.password = password;
      existingEntry.lastUsed = Date.now();
      existingEntry.useCount++;
      existingEntry.failedAttempts = 0;
      existingEntry.lockUntil = undefined;

      if (consoleUuid) {
        existingEntry.consoleUuid = consoleUuid;
      }
    } else {
      this.passwordCache[serverKey] = {
        password,
        timestamp: Date.now(),
        lastUsed: Date.now(),
        useCount: 1,
        failedAttempts: 0,
        maxAttempts: this.retryConfig.maxAttempts,
        lockUntil: undefined,
        consoleUuid
      };
    }

    this.passwordHashes.set(serverKey, this.hashPassword(password));
  }

  getPassword(serverKey: string): string | null {
    this.clearExpiredEntries();

    const entry = this.passwordCache[serverKey];
    if (!entry) {
      return null;
    }

    if (Date.now() - entry.timestamp > this.CACHE_DURATION) {
      delete this.passwordCache[serverKey];
      this.passwordHashes.delete(serverKey);
      return null;
    }

    if (this.isLocked(serverKey)) {
      return null;
    }

    entry.lastUsed = Date.now();
    return entry.password;
  }

  validatePassword(serverKey: string, password: string): boolean {
    const entry = this.passwordCache[serverKey];
    if (!entry) {
      return false;
    }

    if (this.isLocked(serverKey)) {
      return false;
    }

    const storedHash = this.passwordHashes.get(serverKey);
    const providedHash = this.hashPassword(password);

    if (storedHash === providedHash) {
      entry.failedAttempts = 0;
      entry.lockUntil = undefined;
      entry.lastUsed = Date.now();
      return true;
    } else {
      entry.failedAttempts++;

      if (this.retryConfig.enableLockout && entry.failedAttempts >= entry.maxAttempts) {
        entry.lockUntil = Date.now() + this.retryConfig.lockoutDuration;
      }

      return false;
    }
  }

  recordFailedAttempt(serverKey: string): void {
    const entry = this.passwordCache[serverKey];
    if (!entry) {
      return;
    }

    entry.failedAttempts++;

    if (this.retryConfig.enableLockout && entry.failedAttempts >= entry.maxAttempts) {
      entry.lockUntil = Date.now() + this.retryConfig.lockoutDuration;
    }
  }

  isLocked(serverKey: string): boolean {
    const entry = this.passwordCache[serverKey];
    if (!entry || !entry.lockUntil) {
      return false;
    }

    if (Date.now() > entry.lockUntil) {
      entry.lockUntil = undefined;
      return false;
    }

    return true;
  }

  getLockoutTime(serverKey: string): number | undefined {
    const entry = this.passwordCache[serverKey];
    return entry?.lockUntil;
  }

  getRemainingAttempts(serverKey: string): number {
    const entry = this.passwordCache[serverKey];
    if (!entry) {
      return this.retryConfig.maxAttempts;
    }

    return Math.max(0, entry.maxAttempts - entry.failedAttempts);
  }

  getFailedAttemptCount(serverKey: string): number {
    const entry = this.passwordCache[serverKey];
    return entry?.failedAttempts || 0;
  }

  clearFailedAttempts(serverKey: string): void {
    const entry = this.passwordCache[serverKey];
    if (entry) {
      entry.failedAttempts = 0;
      entry.lockUntil = undefined;
    }
  }

  unlock(serverKey: string): void {
    this.clearFailedAttempts(serverKey);
  }

  removePassword(serverKey: string): void {
    delete this.passwordCache[serverKey];
    this.passwordHashes.delete(serverKey);
  }

  clearAllPasswords(): void {
    this.passwordCache = {};
    this.passwordHashes.clear();
  }

  clearExpiredEntries(): void {
    const now = Date.now();

    for (const [key, entry] of Object.entries(this.passwordCache)) {
      if (now - entry.timestamp > this.CACHE_DURATION) {
        delete this.passwordCache[key];
        this.passwordHashes.delete(key);
      }
    }
  }

  getServerKey(host: string, port: number, uuid?: string): string {
    if (uuid) {
      return `${uuid}@${host}:${port}`;
    }
    return `${host}:${port}`;
  }

  private hashPassword(password: string): string {
    const crypto = require('crypto');
    return crypto.createHash('sha256').update(password).digest('hex');
  }

  private recordPasswordChange(serverKey: string, oldHash: string, newHash: string): void {
    const event: PasswordChangeEvent = {
      serverKey,
      oldPasswordHash: oldHash,
      newPasswordHash: newHash,
      timestamp: Date.now()
    };

    this.passwordChangeHistory.push(event);

    if (this.passwordChangeHistory.length > this.maxHistoryEntries) {
      this.passwordChangeHistory.shift();
    }
  }

  getPasswordChangeHistory(serverKey?: string): PasswordChangeEvent[] {
    if (serverKey) {
      return this.passwordChangeHistory.filter(e => e.serverKey === serverKey);
    }
    return [...this.passwordChangeHistory];
  }

  getPasswordEntry(serverKey: string): PasswordEntry | undefined {
    return this.passwordCache[serverKey];
  }

  getAllPasswordEntries(): { [serverKey: string]: PasswordEntry } {
    return { ...this.passwordCache };
  }

  getCacheSize(): number {
    return Object.keys(this.passwordCache).length;
  }

  updatePassword(serverKey: string, oldPassword: string, newPassword: string): boolean {
    const entry = this.passwordCache[serverKey];
    if (!entry) {
      return false;
    }

    const oldHash = this.hashPassword(oldPassword);
    const storedHash = this.passwordHashes.get(serverKey);

    if (oldHash !== storedHash) {
      return false;
    }

    const newHash = this.hashPassword(newPassword);

    if (oldHash === newHash) {
      return true;
    }

    entry.password = newPassword;
    entry.lastUsed = Date.now();
    entry.useCount++;
    entry.failedAttempts = 0;
    entry.lockUntil = undefined;

    this.passwordHashes.set(serverKey, newHash);
    this.recordPasswordChange(serverKey, oldHash, newHash);

    return true;
  }

  hasPasswordChanged(serverKey: string, withinMs: number = 60000): boolean {
    const changes = this.getPasswordChangeHistory(serverKey);
    const now = Date.now();

    return changes.some(change => now - change.timestamp <= withinMs);
  }

  getLastPasswordChange(serverKey: string): PasswordChangeEvent | undefined {
    const changes = this.getPasswordChangeHistory(serverKey);
    return changes.length > 0 ? changes[changes.length - 1] : undefined;
  }

  getPasswordAge(serverKey: string): number | undefined {
    const entry = this.passwordCache[serverKey];
    if (!entry) {
      return undefined;
    }

    return Date.now() - entry.timestamp;
  }

  getPasswordUseCount(serverKey: string): number {
    const entry = this.passwordCache[serverKey];
    return entry?.useCount || 0;
  }

  getLastUsedTime(serverKey: string): number | undefined {
    const entry = this.passwordCache[serverKey];
    return entry?.lastUsed;
  }

  setRetryConfig(config: Partial<PasswordRetryConfig>): void {
    Object.assign(this.retryConfig, config);

    for (const entry of Object.values(this.passwordCache)) {
      entry.maxAttempts = this.retryConfig.maxAttempts;
    }
  }

  getRetryConfig(): PasswordRetryConfig {
    return { ...this.retryConfig };
  }

  setCacheDuration(duration: number): void {
    this.CACHE_DURATION = duration;
  }

  getCacheDuration(): number {
    return this.CACHE_DURATION;
  }

  exportCache(): string {
    const exportData = {
      passwords: this.passwordCache,
      hashes: Array.from(this.passwordHashes.entries()),
      changes: this.passwordChangeHistory,
      config: this.retryConfig,
      exportedAt: Date.now()
    };

    return JSON.stringify(exportData);
  }

  importCache(data: string): boolean {
    try {
      const importData = JSON.parse(data);

      if (!importData.passwords || !importData.hashes || !importData.changes) {
        return false;
      }

      this.passwordCache = importData.passwords;
      this.passwordHashes = new Map(importData.hashes);
      this.passwordChangeHistory = importData.changes;

      if (importData.config) {
        this.retryConfig = importData.config;
      }

      this.clearExpiredEntries();
      return true;
    } catch (error) {
      console.error('Failed to import password cache:', error);
      return false;
    }
  }

  generateSecurePassword(length: number = 16): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*';
    const array = new Uint32Array(length);
    crypto.getRandomValues(array);

    let password = '';
    for (let i = 0; i < length; i++) {
      password += chars[array[i] % chars.length];
    }

    return password;
  }

  validatePasswordStrength(password: string): {
    isValid: boolean;
    strength: 'weak' | 'medium' | 'strong';
    issues: string[];
  } {
    const issues: string[] = [];
    let score = 0;

    if (password.length < 8) {
      issues.push('Password must be at least 8 characters long');
    } else {
      score += 1;
    }

    if (password.length >= 12) {
      score += 1;
    }

    if (!/[a-z]/.test(password)) {
      issues.push('Password must contain lowercase letters');
    } else {
      score += 1;
    }

    if (!/[A-Z]/.test(password)) {
      issues.push('Password must contain uppercase letters');
    } else {
      score += 1;
    }

    if (!/[0-9]/.test(password)) {
      issues.push('Password must contain numbers');
    } else {
      score += 1;
    }

    if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)) {
      issues.push('Password must contain special characters');
    } else {
      score += 1;
    }

    let strength: 'weak' | 'medium' | 'strong' = 'weak';
    if (score >= 4) {
      strength = 'strong';
    } else if (score >= 2) {
      strength = 'medium';
    }

    return {
      isValid: issues.length === 0,
      strength,
      issues
    };
  }
}
