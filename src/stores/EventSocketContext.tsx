
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from '../features/auth/hooks/useAuth';
import { getAuthToken } from '../features/auth/tokenBridge';
import { isClerkConfigured } from '../lib/clerk';
import { ServerFullNotice } from '../components/ui/ServerFullNotice';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:3001';

interface SocketContextType {
  socket: Socket | null;
  isConnected: boolean;
  joinRoom: (roomId: string, config?: any) => void;
  leaveRoom: (roomId: string) => void;
  pauseRoom: (roomId: string) => void;
  getUserSessions: () => void;
  deleteSession: (roomId: string) => void;
  checkRoomExists: (roomId: string) => Promise<boolean>;
  updateUserStatus: (roomId: string, status: 'active' | 'away') => void;
}

const SocketContext = createContext<SocketContextType | undefined>(undefined);

export const SocketProvider = ({ children }: { children?: React.ReactNode }) => {
  const { user } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  // Place in line while the server is full; null when not waiting.
  const [waitingPosition, setWaitingPosition] = useState<number | null>(null);
  // Someone already working keeps their screen and gets a banner instead of a full page.
  const [hasConnected, setHasConnected] = useState(false);

  // Refs so every emitter below can be a zero-dependency useCallback. Previously these
  // were plain inline functions, so each SocketProvider render (every connect/disconnect)
  // handed consumers brand-new identities. Consumer effects list them as deps, so the
  // workspace tore down and re-ran its whole room effect on each render — re-emitting
  // join-room and firing pause-room from the cleanup every time. Stable identities cut
  // that redundant socket chatter and remove the pause-before-join ordering hazard.
  const socketRef = useRef<Socket | null>(null);
  const userRef = useRef(user);
  useEffect(() => { userRef.current = user; }, [user]);

  useEffect(() => {
    if (!user) return; // no socket until authenticated
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const newSocket = io(SOCKET_URL, {
      autoConnect: false,
      transports: ['websocket', 'polling'],
      withCredentials: true,
      // Called on every (re)connect attempt — token stays fresh.
      auth: (cb) => {
        if (isClerkConfigured) {
          getAuthToken().then((token) => cb({ token }));
        } else {
          const plan = localStorage.getItem('codecollab_dev_plan') || 'pro';
          cb({ devUser: { id: user.id, name: user.name, plan } });
        }
      },
    });

    newSocket.on('connect', () => {
      setIsConnected(true);
      setHasConnected(true);
      setWaitingPosition(null);
    });

    newSocket.on('disconnect', () => {
      setIsConnected(false);
    });

    newSocket.on('connect_error', (err: Error & { data?: { code?: string; position?: number; retryAfterMs?: number } }) => {
      const full = err.data?.code === 'capacity';
      if (full) setWaitingPosition(err.data?.position ?? 1);
      else console.warn('Socket connection failed:', err.message);
      // socket.io retries network failures itself, but never a refusal by the server.
      // Waiting in line, rate limiting and outages all pass, so ask again; a rejected
      // login will not fix itself.
      if (newSocket.active || err.message === 'unauthorized') return;
      const delay = (err.data?.retryAfterMs ?? 5000) + Math.random() * 3000;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => newSocket.connect(), delay);
    });

    socketRef.current = newSocket;
    setSocket(newSocket);
    newSocket.connect();

    return () => {
      clearTimeout(retryTimer);
      setWaitingPosition(null);
      setHasConnected(false);
      socketRef.current = null;
      newSocket.close();
    };
  }, [user]);

  // Every emitter goes through this. It deliberately does NOT gate on isConnected:
  // socket.io buffers packets emitted while disconnected and flushes them on connect,
  // so a join-room fired during the handshake still arrives. The old isConnected gate
  // silently dropped exactly that emit, leaving the workspace mounted in a room the
  // server had never registered.
  const emit = useCallback((event: string, ...args: unknown[]) => {
    socketRef.current?.emit(event, ...args);
  }, []);

  const checkRoomExists = useCallback((roomId: string): Promise<boolean> => {
    return new Promise((resolve) => {
      const s = socketRef.current;
      if (!s) { resolve(false); return; }
      // Don't hang the caller's await if the ack never comes (server down mid-handshake).
      const timer = setTimeout(() => resolve(false), 5000);
      s.emit('check-room', { roomId }, (exists: boolean) => { clearTimeout(timer); resolve(exists); });
    });
  }, []);

  const joinRoom = useCallback((roomId: string, config?: any) => {
    emit('join-room', { roomId, user: userRef.current, config });
  }, [emit]);

  const leaveRoom = useCallback((roomId: string) => { emit('leave-room', { roomId }); }, [emit]);

  // Identity is taken from the verified socket handshake server-side —
  // none of these emits carry a userId anymore.
  const pauseRoom = useCallback((roomId: string) => { emit('pause-room', { roomId }); }, [emit]);
  const getUserSessions = useCallback(() => { emit('get-user-rooms'); }, [emit]);
  const deleteSession = useCallback((roomId: string) => { emit('delete-room', { roomId }); }, [emit]);
  const updateUserStatus = useCallback((roomId: string, status: 'active' | 'away') => {
    // Volatile: mouse movement triggers these, and buffering them while offline or in
    // line would replay hundreds of stale updates on connect.
    socketRef.current?.volatile.emit('user:status-change', { roomId, status });
  }, []);

  const value = useMemo(
    () => ({ socket, isConnected, joinRoom, leaveRoom, pauseRoom, getUserSessions, deleteSession, checkRoomExists, updateUserStatus }),
    [socket, isConnected, joinRoom, leaveRoom, pauseRoom, getUserSessions, deleteSession, checkRoomExists, updateUserStatus],
  );

  return (
    <SocketContext.Provider value={value}>
      {children}
      {waitingPosition !== null && <ServerFullNotice position={waitingPosition} compact={hasConnected} />}
    </SocketContext.Provider>
  );
};

export const useSocket = () => {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error('useSocket must be used within a SocketProvider');
  }
  return context;
};
