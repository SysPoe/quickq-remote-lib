export interface ConnectionMetrics {
  latency: number;
  packetLoss: number;
  errors: number;
  reconnects: number;
  uptime: number;
  lastConnectedAt: number;
}

export type ConnectionHealth = 'healthy' | 'degraded' | 'faulty' | 'disconnected';

export interface HealthCheckResult {
  health: ConnectionHealth;
  metrics: ConnectionMetrics;
  issues: string[];
  recommendations: string[];
}

export class ConnectionHealthMonitor {
  private connectionState: ConnectionHealth = 'disconnected';
  private connectedAt: number = 0;
  private disconnectedAt: number = 0;
  private lastLatencyUpdate: number = 0;
  private latencyHistory: number[] = [];
  private maxLatencyHistory: number = 100;
  private pingFailures: number = 0;
  private totalPings: number = 0;
  private errorCount: number = 0;
  private reconnectCount: number = 0;
  private packetLossHistory: number[] = [];
  private maxPacketLossHistory: number = 20;
  private checkInterval: NodeJS.Timeout | null = null;
  private checkIntervalMs: number = 5000;
  private monitoringEnabled: boolean = false;

  private thresholds = {
    latencyWarning: 500,
    latencyError: 2000,
    latencyCritical: 5000,
    packetLossWarning: 0.05,
    packetLossError: 0.10,
    packetLossCritical: 0.20,
    errorRateWarning: 0.01,
    errorRateError: 0.05
  };

  private onHealthChangeCallbacks: Set<(health: ConnectionHealth) => void> = new Set();
  private onDegradedCallbacks: Set<(result: HealthCheckResult) => void> = new Set();
  private onFaultyCallbacks: Set<(result: HealthCheckResult) => void> = new Set();
  private onRecoveredCallbacks: Set<(health: ConnectionHealth) => void> = new Set();

  constructor(checkIntervalMs: number = 5000) {
    this.checkIntervalMs = checkIntervalMs;
  }

  startMonitoring(): void {
    if (this.monitoringEnabled) return;

    this.monitoringEnabled = true;
    this.checkInterval = setInterval(() => {
      this.performHealthCheck();
    }, this.checkIntervalMs);
  }

  stopMonitoring(): void {
    this.monitoringEnabled = false;
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
    }
  }

  isMonitoring(): boolean {
    return this.monitoringEnabled;
  }

  recordConnection(): void {
    const now = Date.now();

    if (this.connectedAt === 0) {
      this.connectedAt = now;
    } else if (this.disconnectedAt > 0) {
      const downtime = now - this.disconnectedAt;
      this.updateConnectionState('healthy');
      this.connectedAt = now;
      this.disconnectedAt = 0;
    }
  }

  recordDisconnection(): void {
    const now = Date.now();

    if (this.connectedAt > 0) {
      this.disconnectedAt = now;
      this.reconnectCount++;
      this.updateConnectionState('disconnected');
    }
  }

  recordLatency(latency: number): void {
    this.lastLatencyUpdate = Date.now();
    this.latencyHistory.push(latency);
    this.totalPings++;

    if (this.latencyHistory.length > this.maxLatencyHistory) {
      this.latencyHistory.shift();
    }

    this.packetLossHistory.push(0);

    if (this.packetLossHistory.length > this.maxPacketLossHistory) {
      this.packetLossHistory.shift();
    }
  }

  recordPingFailure(): void {
    this.totalPings++;
    this.pingFailures++;

    this.packetLossHistory.push(1);

    if (this.packetLossHistory.length > this.maxPacketLossHistory) {
      this.packetLossHistory.shift();
    }
  }

  recordError(): void {
    this.errorCount++;
  }

  private updateConnectionState(state: ConnectionHealth): void {
    const previousState = this.connectionState;
    this.connectionState = state;

    if (previousState !== state) {
      if (state === 'degraded') {
        const result = this.checkHealth();
        for (const callback of this.onDegradedCallbacks) {
          callback(result);
        }
      } else if (state === 'faulty') {
        const result = this.checkHealth();
        for (const callback of this.onFaultyCallbacks) {
          callback(result);
        }
      } else if (state === 'healthy' && previousState !== 'healthy') {
        for (const callback of this.onRecoveredCallbacks) {
          callback(state);
        }
      }

      for (const callback of this.onHealthChangeCallbacks) {
        callback(state);
      }
    }
  }

  private performHealthCheck(): void {
    const result = this.checkHealth();
    this.updateConnectionState(result.health);
  }

  checkHealth(): HealthCheckResult {
    const metrics = this.getMetrics();
    const issues: string[] = [];
    const recommendations: string[] = [];

    let health: ConnectionHealth = 'healthy';

    if (this.connectionState === 'disconnected') {
      health = 'disconnected';
      issues.push('No connection established');
      recommendations.push('Check network connectivity and desk availability');
      return { health, metrics, issues, recommendations };
    }

    const avgLatency = metrics.latency;
    const packetLoss = metrics.packetLoss;
    const errorRate = this.totalPings > 0 ? this.errorCount / this.totalPings : 0;

    if (avgLatency > this.thresholds.latencyCritical) {
      health = 'faulty';
      issues.push(`Critical latency: ${avgLatency.toFixed(0)}ms (threshold: ${this.thresholds.latencyCritical}ms)`);
      recommendations.push('Check network congestion and reduce network load');
    } else if (avgLatency > this.thresholds.latencyError) {
      health = 'degraded';
      issues.push(`High latency: ${avgLatency.toFixed(0)}ms (threshold: ${this.thresholds.latencyError}ms)`);
      recommendations.push('Consider using wired connection instead of WiFi');
    } else if (avgLatency > this.thresholds.latencyWarning) {
      recommendations.push('Latency is elevated, monitor connection quality');
    }

    if (packetLoss > this.thresholds.packetLossCritical) {
      health = 'faulty';
      issues.push(`Critical packet loss: ${(packetLoss * 100).toFixed(1)}% (threshold: ${(this.thresholds.packetLossCritical * 100).toFixed(1)}%)`);
      recommendations.push('Replace or reset network equipment');
    } else if (packetLoss > this.thresholds.packetLossError) {
      if (health === 'healthy') {
        health = 'degraded';
      }
      issues.push(`High packet loss: ${(packetLoss * 100).toFixed(1)}% (threshold: ${(this.thresholds.packetLossError * 100).toFixed(1)}%)`);
      recommendations.push('Check network signal strength and interference');
    } else if (packetLoss > this.thresholds.packetLossWarning) {
      recommendations.push('Packet loss is elevated, investigate network stability');
    }

    if (errorRate > this.thresholds.errorRateError) {
      if (health === 'healthy') {
        health = 'degraded';
      }
      issues.push(`High error rate: ${(errorRate * 100).toFixed(1)}% (threshold: ${(this.thresholds.errorRateError * 100).toFixed(1)}%)`);
      recommendations.push('Review error logs for patterns');
    } else if (errorRate > this.thresholds.errorRateWarning) {
      recommendations.push('Error rate is elevated, monitor for issues');
    }

    if (metrics.reconnects > 5) {
      if (health === 'healthy') {
        health = 'degraded';
      }
      issues.push(`Frequent reconnections: ${metrics.reconnects} in current session`);
      recommendations.push('Check for network instability or power issues');
    }

    return {
      health,
      metrics,
      issues,
      recommendations
    };
  }

  getMetrics(): ConnectionMetrics {
    const now = Date.now();
    const avgLatency = this.getAverageLatency();
    const packetLoss = this.getPacketLossRate();
    const uptime = this.connectedAt > 0 ? (this.disconnectedAt > 0 ? this.disconnectedAt - this.connectedAt : now - this.connectedAt) : 0;

    return {
      latency: avgLatency,
      packetLoss,
      errors: this.errorCount,
      reconnects: this.reconnectCount,
      uptime,
      lastConnectedAt: this.connectedAt
    };
  }

  getAverageLatency(): number {
    if (this.latencyHistory.length === 0) return 0;

    const successfulPings = this.latencyHistory.filter(latency => latency > 0);
    if (successfulPings.length === 0) return 0;

    const sum = successfulPings.reduce((acc, val) => acc + val, 0);
    return sum / successfulPings.length;
  }

  getMedianLatency(): number {
    if (this.latencyHistory.length === 0) return 0;

    const sorted = [...this.latencyHistory].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);

    return sorted.length % 2 === 0
      ? (sorted[mid - 1] + sorted[mid]) / 2
      : sorted[mid];
  }

  getLatencyPercentile(percentile: number): number {
    if (this.latencyHistory.length === 0 || percentile < 0 || percentile > 1) return 0;

    const sorted = [...this.latencyHistory].sort((a, b) => a - b);
    const index = Math.floor(percentile * sorted.length);

    return sorted[Math.min(index, sorted.length - 1)];
  }

  getPacketLossRate(): number {
    if (this.packetLossHistory.length === 0) return 0;

    const sum = this.packetLossHistory.reduce((acc, val) => acc + val, 0);
    return sum / this.packetLossHistory.length;
  }

  getErrorCount(): number {
    return this.errorCount;
  }

  getReconnectCount(): number {
    return this.reconnectCount;
  }

  getConnectionHealth(): ConnectionHealth {
    return this.connectionState;
  }

  getUptime(): number {
    const now = Date.now();
    if (this.connectedAt === 0) return 0;
    return this.disconnectedAt > 0 ? this.disconnectedAt - this.connectedAt : now - this.connectedAt;
  }

  getLatencyHistory(): number[] {
    return [...this.latencyHistory];
  }

  getPacketLossHistory(): number[] {
    return [...this.packetLossHistory];
  }

  onHealthChange(callback: (health: ConnectionHealth) => void): void {
    this.onHealthChangeCallbacks.add(callback);
  }

  offHealthChange(callback: (health: ConnectionHealth) => void): void {
    this.onHealthChangeCallbacks.delete(callback);
  }

  onDegraded(callback: (result: HealthCheckResult) => void): void {
    this.onDegradedCallbacks.add(callback);
  }

  offDegraded(callback: (result: HealthCheckResult) => void): void {
    this.onDegradedCallbacks.delete(callback);
  }

  onFaulty(callback: (result: HealthCheckResult) => void): void {
    this.onFaultyCallbacks.add(callback);
  }

  offFaulty(callback: (result: HealthCheckResult) => void): void {
    this.onFaultyCallbacks.delete(callback);
  }

  onRecovered(callback: (health: ConnectionHealth) => void): void {
    this.onRecoveredCallbacks.add(callback);
  }

  offRecovered(callback: (health: ConnectionHealth) => void): void {
    this.onRecoveredCallbacks.delete(callback);
  }

  setThresholds(thresholds: Partial<typeof ConnectionHealthMonitor.prototype.thresholds>): void {
    Object.assign(this.thresholds, thresholds);
  }

  getThresholds(): typeof ConnectionHealthMonitor.prototype.thresholds {
    return { ...this.thresholds };
  }

  setCheckInterval(intervalMs: number): void {
    this.checkIntervalMs = intervalMs;
    if (this.monitoringEnabled) {
      this.stopMonitoring();
      this.startMonitoring();
    }
  }

  getCheckInterval(): number {
    return this.checkIntervalMs;
  }

  reset(): void {
    this.stopMonitoring();

    this.connectedAt = 0;
    this.disconnectedAt = 0;
    this.lastLatencyUpdate = 0;
    this.latencyHistory = [];
    this.pingFailures = 0;
    this.totalPings = 0;
    this.errorCount = 0;
    this.reconnectCount = 0;
    this.packetLossHistory = [];
    this.connectionState = 'disconnected';

    this.onHealthChangeCallbacks.clear();
    this.onDegradedCallbacks.clear();
    this.onFaultyCallbacks.clear();
    this.onRecoveredCallbacks.clear();
  }

  destroy(): void {
    this.reset();
  }
}
