export interface TimeoutEvent {
  type: 'local' | 'remote';
  timestamp: number;
  latency: number;
  threshold: number;
  severity: 'warning' | 'error' | 'critical';
}

export interface TimeoutConfig {
  localThreshold: number;
  remoteThreshold: number;
  warningThreshold: number;
  warningCount: number;
  adaptiveInterval: boolean;
}

export interface TimeoutStatistics {
  totalLocalTimeouts: number;
  totalRemoteTimeouts: number;
  totalWarnings: number;
  averageLatency: number;
  maxLatency: number;
  minLatency: number;
  recentEvents: TimeoutEvent[];
}

export class TimeoutManager {
  private lastLocalPing: number = 0;
  private lastRemotePing: number = 0;
  private lastLocalPingReceived: number = 0;
  private lastRemotePingReceived: number = 0;
  private localPingTimers: Map<number, NodeJS.Timeout> = new Map();
  private remotePingTimers: Map<number, NodeJS.Timeout> = new Map();
  private warningCount: number = 0;
  private warningThreshold: number = 5000;
  private localThreshold: number = 30000;
  private remoteThreshold: number = 30000;
  private latencyHistory: number[] = [];
  private maxLatencyHistory: number = 100;
  private timeoutEvents: TimeoutEvent[] = [];
  private maxEventHistory: number = 50;
  private adaptiveInterval: boolean = true;
  private adaptiveIntervalMs: number = 30000;
  private pingInterval: NodeJS.Timeout | null = null;
  private localPingId: number = 0;
  private remotePingId: number = 0;

  private onLocalTimeoutCallback?: (latency: number) => void;
  private onRemoteTimeoutCallback?: (latency: number) => void;
  private onTimeoutWarningCallback?: (latency: number) => void;
  private onLatencyUpdateCallback?: (latency: number) => void;
  private onTimeoutRecoveredCallback?: () => void;

  constructor(config?: Partial<TimeoutConfig>) {
    if (config) {
      this.localThreshold = config.localThreshold ?? 30000;
      this.remoteThreshold = config.remoteThreshold ?? 30000;
      this.warningThreshold = config.warningThreshold ?? 5000;
      this.adaptiveInterval = config.adaptiveInterval ?? true;
    }

    this.startPingInterval();
  }

  sendLocalPing(): void {
    const pingId = ++this.localPingId;
    this.lastLocalPing = Date.now();

    const timer = setTimeout(() => {
      this.handleLocalTimeout(pingId);
    }, this.localThreshold);

    this.localPingTimers.set(pingId, timer);
  }

  receiveLocalPong(pingId: number): void {
    const timer = this.localPingTimers.get(pingId);
    if (timer) {
      clearTimeout(timer);
      this.localPingTimers.delete(pingId);

      this.lastLocalPingReceived = Date.now();
      const latency = this.lastLocalPingReceived - this.lastLocalPing;

      this.recordLatency(latency);
      this.clearWarnings();
    }
  }

  sendRemotePing(): void {
    const pingId = ++this.remotePingId;
    this.lastRemotePing = Date.now();

    const timer = setTimeout(() => {
      this.handleRemoteTimeout(pingId);
    }, this.remoteThreshold);

    this.remotePingTimers.set(pingId, timer);
  }

  receiveRemotePong(pingId: number): void {
    const timer = this.remotePingTimers.get(pingId);
    if (timer) {
      clearTimeout(timer);
      this.remotePingTimers.delete(pingId);

      this.lastRemotePingReceived = Date.now();
      const latency = this.lastRemotePingReceived - this.lastRemotePing;

      this.recordLatency(latency);
      this.clearWarnings();
    }
  }

  private handleLocalTimeout(pingId: number): void {
    const timer = this.localPingTimers.get(pingId);
    if (timer) {
      clearTimeout(timer);
      this.localPingTimers.delete(pingId);
    }

    const latency = this.localThreshold;
    const event: TimeoutEvent = {
      type: 'local',
      timestamp: Date.now(),
      latency,
      threshold: this.localThreshold,
      severity: latency > this.warningThreshold * 3 ? 'critical' : 'error'
    };

    this.recordEvent(event);

    if (latency > this.warningThreshold) {
      this.warningCount++;
      if (this.warningCount >= 3) {
        if (this.onLocalTimeoutCallback) {
          this.onLocalTimeoutCallback(latency);
        }
      } else {
        if (this.onTimeoutWarningCallback) {
          this.onTimeoutWarningCallback(latency);
        }
      }
    }
  }

  private handleRemoteTimeout(pingId: number): void {
    const timer = this.remotePingTimers.get(pingId);
    if (timer) {
      clearTimeout(timer);
      this.remotePingTimers.delete(pingId);
    }

    const latency = this.remoteThreshold;
    const event: TimeoutEvent = {
      type: 'remote',
      timestamp: Date.now(),
      latency,
      threshold: this.remoteThreshold,
      severity: latency > this.warningThreshold * 3 ? 'critical' : 'error'
    };

    this.recordEvent(event);

    if (latency > this.warningThreshold) {
      this.warningCount++;
      if (this.warningCount >= 3) {
        if (this.onRemoteTimeoutCallback) {
          this.onRemoteTimeoutCallback(latency);
        }
      } else {
        if (this.onTimeoutWarningCallback) {
          this.onTimeoutWarningCallback(latency);
        }
      }
    }
  }

  private recordLatency(latency: number): void {
    this.latencyHistory.push(latency);

    if (this.latencyHistory.length > this.maxLatencyHistory) {
      this.latencyHistory.shift();
    }

    if (this.onLatencyUpdateCallback) {
      this.onLatencyUpdateCallback(latency);
    }

    if (this.adaptiveInterval) {
      this.adjustAdaptiveInterval();
    }

    const event: TimeoutEvent = {
      type: 'local',
      timestamp: Date.now(),
      latency,
      threshold: this.warningThreshold,
      severity: latency > this.warningThreshold ? 'warning' : (latency > this.localThreshold ? 'error' : (latency > this.localThreshold * 2 ? 'critical' : 'warning'))
    };

    if (latency > this.warningThreshold) {
      this.recordEvent(event);
    }
  }

  private recordEvent(event: TimeoutEvent): void {
    this.timeoutEvents.push(event);

    if (this.timeoutEvents.length > this.maxEventHistory) {
      this.timeoutEvents.shift();
    }
  }

  private clearWarnings(): void {
    if (this.warningCount > 0) {
      this.warningCount = 0;
      if (this.onTimeoutRecoveredCallback) {
        this.onTimeoutRecoveredCallback();
      }
    }
  }

  private adjustAdaptiveInterval(): void {
    if (!this.adaptiveInterval || this.latencyHistory.length === 0) {
      return;
    }

    const avgLatency = this.getAverageLatency();
    const newInterval = Math.max(5000, Math.min(60000, avgLatency * 3));

    if (Math.abs(newInterval - this.adaptiveIntervalMs) > 5000) {
      this.adaptiveIntervalMs = newInterval;
      this.restartPingInterval();
    }
  }

  private startPingInterval(): void {
    this.stopPingInterval();

    this.pingInterval = setInterval(() => {
      this.sendLocalPing();
    }, this.adaptiveIntervalMs);
  }

  private stopPingInterval(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  private restartPingInterval(): void {
    this.stopPingInterval();
    this.startPingInterval();
  }

  getAverageLatency(): number {
    if (this.latencyHistory.length === 0) return 0;

    const sum = this.latencyHistory.reduce((acc, val) => acc + val, 0);
    return sum / this.latencyHistory.length;
  }

  getMaxLatency(): number {
    if (this.latencyHistory.length === 0) return 0;
    return Math.max(...this.latencyHistory);
  }

  getMinLatency(): number {
    if (this.latencyHistory.length === 0) return 0;
    return Math.min(...this.latencyHistory);
  }

  getCurrentLatency(): number {
    if (this.latencyHistory.length === 0) return 0;
    return this.latencyHistory[this.latencyHistory.length - 1];
  }

  getWarningCount(): number {
    return this.warningCount;
  }

  isWarning(): boolean {
    return this.warningCount > 0 && this.warningCount < 3;
  }

  isTimeout(): boolean {
    return this.warningCount >= 3;
  }

  getTimeoutEvents(): TimeoutEvent[] {
    return [...this.timeoutEvents];
  }

  getRecentEvents(limit: number = 10): TimeoutEvent[] {
    return this.timeoutEvents.slice(-limit);
  }

  getStatistics(): TimeoutStatistics {
    const localTimeouts = this.timeoutEvents.filter(e => e.type === 'local' && e.severity !== 'warning').length;
    const remoteTimeouts = this.timeoutEvents.filter(e => e.type === 'remote' && e.severity !== 'warning').length;
    const warnings = this.timeoutEvents.filter(e => e.severity === 'warning').length;

    return {
      totalLocalTimeouts: localTimeouts,
      totalRemoteTimeouts: remoteTimeouts,
      totalWarnings: warnings,
      averageLatency: this.getAverageLatency(),
      maxLatency: this.getMaxLatency(),
      minLatency: this.getMinLatency(),
      recentEvents: this.getRecentEvents(20)
    };
  }

  onLocalTimeout(callback: (latency: number) => void): void {
    this.onLocalTimeoutCallback = callback;
  }

  onRemoteTimeout(callback: (latency: number) => void): void {
    this.onRemoteTimeoutCallback = callback;
  }

  onTimeoutWarning(callback: (latency: number) => void): void {
    this.onTimeoutWarningCallback = callback;
  }

  onLatencyUpdate(callback: (latency: number) => void): void {
    this.onLatencyUpdateCallback = callback;
  }

  onTimeoutRecovered(callback: () => void): void {
    this.onTimeoutRecoveredCallback = callback;
  }

  setLocalThreshold(threshold: number): void {
    this.localThreshold = Math.max(1000, threshold);
    if (this.adaptiveInterval) {
      this.adjustAdaptiveInterval();
    }
  }

  setRemoteThreshold(threshold: number): void {
    this.remoteThreshold = Math.max(1000, threshold);
  }

  setWarningThreshold(threshold: number): void {
    this.warningThreshold = Math.max(1000, threshold);
  }

  setAdaptiveInterval(enabled: boolean): void {
    this.adaptiveInterval = enabled;
  }

  setAdaptiveIntervalMs(interval: number): void {
    this.adaptiveIntervalMs = Math.max(1000, interval);
    this.restartPingInterval();
  }

  getLocalThreshold(): number {
    return this.localThreshold;
  }

  getRemoteThreshold(): number {
    return this.remoteThreshold;
  }

  getWarningThreshold(): number {
    return this.warningThreshold;
  }

  isAdaptiveInterval(): boolean {
    return this.adaptiveInterval;
  }

  getAdaptiveIntervalMs(): number {
    return this.adaptiveIntervalMs;
  }

  reset(): void {
    this.stopPingInterval();

    for (const timer of this.localPingTimers.values()) {
      clearTimeout(timer);
    }
    this.localPingTimers.clear();

    for (const timer of this.remotePingTimers.values()) {
      clearTimeout(timer);
    }
    this.remotePingTimers.clear();

    this.warningCount = 0;
    this.latencyHistory = [];
    this.timeoutEvents = [];

    this.startPingInterval();
  }

  destroy(): void {
    this.reset();
    this.onLocalTimeoutCallback = undefined;
    this.onRemoteTimeoutCallback = undefined;
    this.onTimeoutWarningCallback = undefined;
    this.onLatencyUpdateCallback = undefined;
    this.onTimeoutRecoveredCallback = undefined;
  }
}
