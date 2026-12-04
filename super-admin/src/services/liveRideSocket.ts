'use client';

import { io, Socket } from 'socket.io-client';
import { executeSingleFlightRefresh, getApiBaseUrl } from './apiClient';

function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('kt_admin_token');
}

export interface LiveRideSocketCallbacks {
  onConnect?: () => void;
  onDisconnect?: (reason: string) => void;
  onError?: (message: string) => void;
  onRoomJoined?: (payload: { ok: boolean; room?: string; error?: string; syncedAt?: string }) => void;
  onLiveRideStarted?: (payload: any) => void;
  onLiveRideLocationUpdated?: (payload: any) => void;
  onLiveRideCompleted?: (payload: any) => void;
  onLiveRideCancelled?: (payload: any) => void;
  onLiveRideStatusChanged?: (payload: any) => void;
}

export function resolveAdminSocketUrl(): string {
  const explicit = (process.env.NEXT_PUBLIC_SOCKET_URL || '').trim();
  if (explicit) {
    return explicit.replace(/\/+$/, '');
  }
  return getApiBaseUrl();
}

class LiveRideSocketService {
  private socket: Socket | null = null;
  private subscribers = new Set<LiveRideSocketCallbacks>();
  private isRefreshingAuth = false;

  connect(callbacks: LiveRideSocketCallbacks): () => void {
    this.subscribers.add(callbacks);

    const token = getAuthToken();
    if (!token) {
      return () => {
        this.subscribers.delete(callbacks);
      };
    }

    if (!this.socket) {
      const socketUrl = resolveAdminSocketUrl();
      this.socket = io(socketUrl, {
        path: '/socket.io',
        auth: (cb) => {
          cb({ token: getAuthToken() || '' });
        },
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionDelay: 1500,
        reconnectionDelayMax: 10000,
      });

      this.socket.on('connect', () => {
        this.joinMonitoringRoom();
        this.subscribers.forEach((cb) => cb.onConnect?.());
      });

      this.socket.on('disconnect', (reason) => {
        this.subscribers.forEach((cb) => cb.onDisconnect?.(reason));
      });

      this.socket.on('connect_error', async (err) => {
        const msg = err?.message || 'Socket connection failed';
        if ((msg === 'TOKEN_EXPIRED' || msg === 'UNAUTHORIZED') && !this.isRefreshingAuth) {
          this.isRefreshingAuth = true;
          try {
            const refreshed = await executeSingleFlightRefresh();
            if (refreshed && this.socket) {
              this.socket.connect();
              return;
            }
          } finally {
            this.isRefreshingAuth = false;
          }
        }
        this.subscribers.forEach((cb) => cb.onError?.(msg));
      });

      this.socket.on('admin:live-rides:error', (payload: { code?: string }) => {
        this.subscribers.forEach((cb) => cb.onError?.(payload?.code || 'FORBIDDEN'));
      });

      this.socket.on('liveRide:started', (payload) => {
        this.subscribers.forEach((cb) => cb.onLiveRideStarted?.(payload));
      });

      this.socket.on('liveRide:locationUpdated', (payload) => {
        this.subscribers.forEach((cb) => cb.onLiveRideLocationUpdated?.(payload));
      });

      this.socket.on('liveRide:completed', (payload) => {
        this.subscribers.forEach((cb) => cb.onLiveRideCompleted?.(payload));
      });

      this.socket.on('liveRide:cancelled', (payload) => {
        this.subscribers.forEach((cb) => cb.onLiveRideCancelled?.(payload));
      });

      this.socket.on('liveRide:statusChanged', (payload) => {
        this.subscribers.forEach((cb) => cb.onLiveRideStatusChanged?.(payload));
      });
    } else if (!this.socket.connected) {
      this.socket.connect();
    } else {
      Promise.resolve().then(() => {
        if (this.subscribers.has(callbacks) && this.socket?.connected) {
          this.joinMonitoringRoom();
          callbacks.onConnect?.();
        }
      });
    }

    return () => {
      this.subscribers.delete(callbacks);
      if (this.subscribers.size === 0) {
        this.leaveMonitoringRoom();
        this.disconnect();
      }
    };
  }

  joinMonitoringRoom(): void {
    if (!this.socket?.connected) return;
    this.socket.emit(
      'admin:live-rides:join',
      (ack: { ok: boolean; room?: string; error?: string; syncedAt?: string }) => {
        this.subscribers.forEach((cb) => cb.onRoomJoined?.(ack));
      }
    );
  }

  leaveMonitoringRoom(): void {
    if (this.socket?.connected) {
      this.socket.emit('admin:live-rides:leave');
    }
  }

  isConnected(): boolean {
    return Boolean(this.socket?.connected);
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
  }
}

export const liveRideSocket = new LiveRideSocketService();
