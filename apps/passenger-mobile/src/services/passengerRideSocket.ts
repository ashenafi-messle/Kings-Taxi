import { io, Socket } from 'socket.io-client';
import { API_CONFIG } from '../config/api';
import { useAuthStore } from '../stores/auth.store';

export interface PassengerRideSocketCallbacks {
  onConnect?: () => void;
  onDisconnect?: (reason: string) => void;
  onRequestAccepted?: (payload: any) => void;
  onRequestRejected?: (payload: any) => void;
  onRequestCancelled?: (payload: any) => void;
  onRequestExpired?: (payload: any) => void;
  onDriverAvailabilityChanged?: (payload: {
    driverId: string;
    availabilityStatus: string;
    subcities?: Array<{ id: string; name: string }>;
  }) => void;
  onTripStarted?: (payload: any) => void;
  onTripStateUpdated?: (payload: any) => void;
  onTripLocationUpdate?: (payload: any) => void;
  onTripCompleted?: (payload: any) => void;
  onTripFareUpdated?: (payload: any) => void;
  onTripTrackingSync?: (payload: any) => void;
  onRideJoined?: (payload: { rideId: string; room: string }) => void;
}

function resolvePassengerSocketUrl(): string {
  const explicit = process.env.EXPO_PUBLIC_SOCKET_URL?.trim();
  if (explicit) {
    return explicit.replace(/\/+$/, '');
  }
  return API_CONFIG.baseUrl.replace(/\/api\/v1\/?$/, '');
}

class PassengerRideSocketService {
  private socket: Socket | null = null;
  private subscribers = new Set<PassengerRideSocketCallbacks>();

  connect(callbacks: PassengerRideSocketCallbacks): () => void {
    this.subscribers.add(callbacks);

    const token = useAuthStore.getState().token;
    if (!token) {
      return () => {
        this.subscribers.delete(callbacks);
      };
    }

    if (!this.socket) {
      const socketUrl = resolvePassengerSocketUrl();
      this.socket = io(socketUrl, {
        path: '/socket.io',
        auth: (cb) => {
          cb({ token: useAuthStore.getState().token || '' });
        },
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionDelay: 1500,
        reconnectionDelayMax: 10000,
      });

      this.socket.on('connect', () => {
        this.subscribers.forEach((cb) => cb.onConnect?.());
      });

      this.socket.on('disconnect', (reason) => {
        this.subscribers.forEach((cb) => cb.onDisconnect?.(reason));
      });

      this.socket.on('ride:request:accepted', (payload) => {
        this.subscribers.forEach((cb) => cb.onRequestAccepted?.(payload));
      });

      this.socket.on('ride:request:rejected', (payload) => {
        this.subscribers.forEach((cb) => cb.onRequestRejected?.(payload));
      });

      this.socket.on('ride:request:cancelled', (payload) => {
        this.subscribers.forEach((cb) => cb.onRequestCancelled?.(payload));
      });

      this.socket.on('ride:request:expired', (payload) => {
        this.subscribers.forEach((cb) => cb.onRequestExpired?.(payload));
      });

      this.socket.on('driver:availability:changed', (payload) => {
        this.subscribers.forEach((cb) => cb.onDriverAvailabilityChanged?.(payload));
      });

      this.socket.on('trip:started', (payload) => {
        this.subscribers.forEach((cb) => cb.onTripStarted?.(payload));
      });

      this.socket.on('trip:state:updated', (payload) => {
        this.subscribers.forEach((cb) => cb.onTripStateUpdated?.(payload));
      });

      this.socket.on('trip:location:update', (payload) => {
        this.subscribers.forEach((cb) => cb.onTripLocationUpdate?.(payload));
      });

      this.socket.on('trip:completed', (payload) => {
        this.subscribers.forEach((cb) => cb.onTripCompleted?.(payload));
      });

      this.socket.on('trip:fare:updated', (payload) => {
        this.subscribers.forEach((cb) => cb.onTripFareUpdated?.(payload));
      });

      this.socket.on('trip:tracking:sync', (payload) => {
        this.subscribers.forEach((cb) => cb.onTripTrackingSync?.(payload));
      });

      this.socket.on('ride:joined', (payload) => {
        this.subscribers.forEach((cb) => cb.onRideJoined?.(payload));
      });
    } else if (!this.socket.connected) {
      this.socket.auth = { token };
      this.socket.connect();
    } else {
      // Socket is already connected: trigger onConnect for the newly mounted subscriber
      Promise.resolve().then(() => {
        if (this.subscribers.has(callbacks) && this.socket?.connected) {
          callbacks.onConnect?.();
        }
      });
    }

    return () => {
      this.subscribers.delete(callbacks);
      if (this.subscribers.size === 0) {
        this.disconnect();
      }
    };
  }

  isConnected(): boolean {
    return Boolean(this.socket?.connected);
  }

  joinRideRoom(rideId: string): void {
    if (this.socket?.connected && rideId) {
      this.socket.emit('ride:join', { rideId });
    }
  }

  leaveRideRoom(rideId: string): void {
    if (this.socket?.connected && rideId) {
      this.socket.emit('ride:leave', { rideId });
    }
  }

  requestTripSync(rideId: string): void {
    if (this.socket?.connected && rideId) {
      this.socket.emit('trip:tracking:sync', { rideId });
    }
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
  }
}

export const passengerRideSocket = new PassengerRideSocketService();
