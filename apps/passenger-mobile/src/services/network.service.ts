/**
 * Kings Taxi — Network Connectivity & Automatic Switching Service
 *
 * Optimizations:
 * - Single shared singleton instance with in-flight reachability probe deduplication.
 * - Sensible 60s heartbeat interval with exponential backoff (up to 5m) when offline.
 * - AppState & Web visibility-aware: pauses periodic probing when backgrounded/hidden.
 * - HTTP 429 & 401 aware: never treats 429/401 as offline; honors Retry-After cooldowns.
 */

import { AppState, AppStateStatus, Platform } from 'react-native';
import { buildApiUrl } from '../config/api';

export type NetworkType = 'wifi' | 'cellular_3g' | 'cellular_4g' | 'cellular_5g' | 'none' | 'unknown';

export interface NetworkState {
  isConnected: boolean;
  isInternetReachable: boolean;
  networkType: NetworkType;
  carrierName?: string;
  displayName: string;
  lastChangedAt: number;
}

export type NetworkListener = (state: NetworkState) => void;

const BASE_PROBE_INTERVAL_MS = 60_000;
const MAX_BACKOFF_INTERVAL_MS = 300_000;
const MIN_FOREGROUND_REPROBE_GAP_MS = 15_000;
const DEFAULT_429_COOLDOWN_MS = 60_000;

function parseRetryAfterMs(headerValue: string | null): number {
  if (!headerValue) return DEFAULT_429_COOLDOWN_MS;
  const seconds = Number(headerValue);
  if (!Number.isNaN(seconds) && seconds > 0) {
    return Math.min(Math.max(seconds * 1000, 5_000), MAX_BACKOFF_INTERVAL_MS);
  }
  const dateMs = Date.parse(headerValue);
  if (!Number.isNaN(dateMs)) {
    const diff = dateMs - Date.now();
    if (diff > 0) return Math.min(Math.max(diff, 5_000), MAX_BACKOFF_INTERVAL_MS);
  }
  return DEFAULT_429_COOLDOWN_MS;
}

class NetworkService {
  private static instance: NetworkService;

  private currentState: NetworkState = {
    isConnected: true,
    isInternetReachable: true,
    networkType: 'wifi',
    displayName: 'Wi-Fi Active',
    lastChangedAt: Date.now(),
  };

  private listeners: Set<NetworkListener> = new Set();
  private isMonitoring: boolean = false;
  private probeTimer: ReturnType<typeof setTimeout> | null = null;
  private consecutiveFailures: number = 0;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlightProbe: Promise<boolean> | null = null;
  private lastProbeAtMs: number = 0;
  private rateLimitCooldownUntil: number = 0;
  private isAppActive: boolean = true;
  private appStateSubscription: { remove: () => void } | null = null;

  private constructor() {
    this.initNetworkMonitoring();
  }

  public static getInstance(): NetworkService {
    if (!NetworkService.instance) {
      NetworkService.instance = new NetworkService();
    }
    return NetworkService.instance;
  }

  private initNetworkMonitoring() {
    if (this.isMonitoring) return;
    this.isMonitoring = true;

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.addEventListener('online', () => this.handleSystemConnectivityChange(true));
      window.addEventListener('offline', () => this.handleSystemConnectivityChange(false));

      if (typeof document !== 'undefined') {
        this.isAppActive = !document.hidden;
        document.addEventListener('visibilitychange', () => {
          this.handleAppActiveChange(!document.hidden);
        });
      }

      const nav: any = navigator;
      if (nav.connection) {
        nav.connection.addEventListener('change', () => {
          this.updateFromNavigatorConnection(nav.connection);
        });
        this.updateFromNavigatorConnection(nav.connection);
      }
    }

    if (typeof AppState?.addEventListener === 'function') {
      this.isAppActive = AppState.currentState ? AppState.currentState === 'active' : true;
      this.appStateSubscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
        this.handleAppActiveChange(nextState === 'active');
      });
    }

    this.scheduleNextProbe(5_000);
  }

  private handleAppActiveChange(active: boolean) {
    const wasActive = this.isAppActive;
    this.isAppActive = active;
    if (!active) {
      if (this.probeTimer) {
        clearTimeout(this.probeTimer);
        this.probeTimer = null;
      }
      return;
    }

    if (!wasActive && active) {
      const now = Date.now();
      if (now >= this.rateLimitCooldownUntil && now - this.lastProbeAtMs >= MIN_FOREGROUND_REPROBE_GAP_MS) {
        this.runProbeAndSchedule();
      } else {
        this.scheduleNextProbe();
      }
    }
  }

  private updateFromNavigatorConnection(conn: any) {
    const effectiveType = conn.effectiveType;
    const type = conn.type;

    let netType: NetworkType = 'wifi';
    if (type === 'cellular') {
      if (effectiveType === '4g') netType = 'cellular_4g';
      else if (effectiveType === '3g') netType = 'cellular_3g';
      else netType = 'cellular_4g';
    } else if (type === 'wifi') {
      netType = 'wifi';
    }

    const isWebOnline =
      typeof navigator !== 'undefined' && 'onLine' in navigator
        ? (navigator as any).onLine !== false
        : true;

    this.updateState({
      isConnected: isWebOnline,
      isInternetReachable: isWebOnline,
      networkType: netType,
      displayName: this.formatDisplayName(netType, isWebOnline),
      lastChangedAt: Date.now(),
    });
  }

  private handleSystemConnectivityChange(isOnline: boolean) {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    this.debounceTimer = setTimeout(() => {
      if (!isOnline) {
        this.updateState({
          isConnected: false,
          isInternetReachable: false,
          networkType: 'none',
          displayName: 'Offline (No Connection)',
          lastChangedAt: Date.now(),
        });
      } else {
        this.checkReachability().then((reachable) => {
          const type: NetworkType =
            this.currentState.networkType === 'none' ? 'wifi' : this.currentState.networkType;
          this.updateState({
            isConnected: true,
            isInternetReachable: reachable,
            networkType: type,
            displayName: this.formatDisplayName(type, reachable),
            lastChangedAt: Date.now(),
          });
        });
      }
    }, 400);
  }

  /**
   * Deduplicated reachability probe against /health/live.
   * Honors 429 Retry-After cooldowns and never treats 401/429 as offline.
   */
  public async checkReachability(): Promise<boolean> {
    const now = Date.now();
    if (now < this.rateLimitCooldownUntil) {
      return this.currentState.isInternetReachable;
    }

    if (this.inFlightProbe) {
      return this.inFlightProbe;
    }

    this.inFlightProbe = (async () => {
      this.lastProbeAtMs = Date.now();
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);

      try {
        const probeUrl = buildApiUrl('/health/live');
        const res = await fetch(probeUrl, {
          method: 'GET',
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (res.status === 429) {
          const cooldownMs = parseRetryAfterMs(res.headers?.get?.('Retry-After') ?? null);
          this.rateLimitCooldownUntil = Date.now() + cooldownMs;
          this.consecutiveFailures = 0;
          return true;
        }

        const ok = res.status < 500;
        if (ok) {
          this.consecutiveFailures = 0;
        } else {
          this.consecutiveFailures++;
        }
        return ok;
      } catch {
        clearTimeout(timeoutId);
        this.consecutiveFailures++;
        return false;
      } finally {
        this.inFlightProbe = null;
      }
    })();

    return this.inFlightProbe;
  }

  private getNextProbeDelayMs(): number {
    const now = Date.now();
    if (now < this.rateLimitCooldownUntil) {
      return Math.max(this.rateLimitCooldownUntil - now, BASE_PROBE_INTERVAL_MS);
    }
    if (this.consecutiveFailures === 0) {
      return BASE_PROBE_INTERVAL_MS;
    }
    return Math.min(
      BASE_PROBE_INTERVAL_MS * Math.pow(2, Math.min(this.consecutiveFailures, 3)),
      MAX_BACKOFF_INTERVAL_MS
    );
  }

  private scheduleNextProbe(overrideDelayMs?: number) {
    if (this.probeTimer) {
      clearTimeout(this.probeTimer);
      this.probeTimer = null;
    }
    if (!this.isAppActive) return;

    const delayMs = overrideDelayMs ?? this.getNextProbeDelayMs();
    this.probeTimer = setTimeout(() => {
      this.runProbeAndSchedule();
    }, delayMs);
  }

  private async runProbeAndSchedule() {
    if (!this.isAppActive) return;

    const wasReachable = this.currentState.isInternetReachable;
    const reachable = await this.checkReachability();

    if (wasReachable !== reachable) {
      const netType = reachable
        ? this.currentState.networkType === 'none'
          ? 'wifi'
          : this.currentState.networkType
        : 'none';
      this.updateState({
        isConnected: reachable,
        isInternetReachable: reachable,
        networkType: netType,
        displayName: this.formatDisplayName(netType, reachable),
        lastChangedAt: Date.now(),
      });
    }

    this.scheduleNextProbe();
  }

  private updateState(partial: Partial<NetworkState>) {
    const prevState = { ...this.currentState };
    this.currentState = { ...this.currentState, ...partial };

    const changed =
      prevState.isConnected !== this.currentState.isConnected ||
      prevState.isInternetReachable !== this.currentState.isInternetReachable ||
      prevState.networkType !== this.currentState.networkType;

    if (changed) {
      this.notifyListeners();
    }
  }

  private notifyListeners() {
    for (const listener of this.listeners) {
      try {
        listener({ ...this.currentState });
      } catch (err) {
        console.warn('[NetworkService] Error in network listener:', err);
      }
    }
  }

  private formatDisplayName(type: NetworkType, reachable: boolean): string {
    if (!reachable || type === 'none') return 'Offline';
    switch (type) {
      case 'wifi':
        return 'Wi-Fi Connected';
      case 'cellular_5g':
        return '5G Mobile Data';
      case 'cellular_4g':
        return '4G LTE Mobile Data';
      case 'cellular_3g':
        return '3G Mobile Data';
      default:
        return 'Online';
    }
  }

  public getNetworkState(): NetworkState {
    return { ...this.currentState };
  }

  public isOnline(): boolean {
    return this.currentState.isConnected && this.currentState.isInternetReachable;
  }

  public isOffline(): boolean {
    return !this.isOnline();
  }

  public addListener(listener: NetworkListener): () => void {
    this.listeners.add(listener);
    listener({ ...this.currentState });
    return () => {
      this.listeners.delete(listener);
    };
  }

  public stopMonitoring() {
    if (this.probeTimer) {
      clearTimeout(this.probeTimer);
      this.probeTimer = null;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.appStateSubscription?.remove();
    this.appStateSubscription = null;
    this.isMonitoring = false;
  }

  public simulateNetworkState(type: NetworkType, reachable: boolean = true) {
    const isConnected = type !== 'none' && reachable;
    this.updateState({
      isConnected,
      isInternetReachable: isConnected,
      networkType: type,
      displayName: this.formatDisplayName(type, isConnected),
      lastChangedAt: Date.now(),
    });
  }
}

export const networkService = NetworkService.getInstance();
