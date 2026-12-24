import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';

export type JoinPhase = 'joining' | 'waiting' | 'admitted' | 'denied';
export interface JoinRequest { userId: string; userName: string; }

// How long an approved joiner's name is suppressed from the host's join-notification
// toast after the host approves them (the host just interacted with the modal for
// this person — a toast for the same name right after is noise). Keyed by userName
// because 'join-notification' carries only { roomId, userName }, not userId; a same-name
// collision within this window would incorrectly suppress a different person's toast,
// which is an acceptable MVP tradeoff (documented, not fixed).
const RECENTLY_APPROVED_WINDOW_MS = 5_000;

// Host-side request expiry: matches the server's pending-request TTL. Requests older
// than this are pruned client-side so the host never tries to approve/deny a request
// the server has already silently dropped (which would otherwise produce zero feedback).
const REQUEST_TTL_MS = 90_000;
const REQUEST_PRUNE_INTERVAL_MS = 10_000;

// Joiner side: tracks pending/approved/denied. Host side: queues incoming requests.
export function useJoinApproval(socket: Socket | null, roomId: string) {
    const [phase, setPhase] = useState<JoinPhase>('joining');
    const [denyReason, setDenyReason] = useState('');
    const [requests, setRequests] = useState<(JoinRequest & { receivedAt: number })[]>([]);

    // userName -> approval timestamp; consulted by wasRecentlyApproved.
    const recentlyApprovedRef = useRef<Map<string, number>>(new Map());
    // Joiner-side timeout id, so it can be cleared as soon as we get a real resolution.
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        if (!socket) return;
        const onPending = () => setPhase('waiting');
        const onApproved = () => {
            if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
            setPhase('admitted');
        };
        const onDenied = ({ reason }: { reason: string }) => {
            if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
            setDenyReason(reason);
            setPhase('denied');
        };
        const onRequest = (req: JoinRequest & { roomId: string }) => {
            if (req.roomId !== roomId) return;
            setRequests(prev => prev.some(r => r.userId === req.userId) ? prev : [...prev, { ...req, receivedAt: Date.now() }]);
        };
        socket.on('join-pending', onPending);
        socket.on('join-approved', onApproved);
        socket.on('join-denied', onDenied);
        socket.on('join-request', onRequest);
        // Joiner-side timeout: intentionally TIGHTER than the server's 90s pending TTL — the
        // UI gives up first; a late approval still flips denied→admitted via join-approved.
        timerRef.current = setTimeout(() => {
            setPhase(p => p === 'waiting' ? 'denied' : p);
            setDenyReason(r => r || 'No response from the host — try again later.');
        }, 60_000);
        // Host-side: prune requests the server has already expired (90s pending TTL) so
        // the host never approves/denies a request the server silently dropped.
        const pruneInterval = setInterval(() => {
            const cutoff = Date.now() - REQUEST_TTL_MS;
            setRequests(prev => prev.filter(r => r.receivedAt >= cutoff));
        }, REQUEST_PRUNE_INTERVAL_MS);
        return () => {
            socket.off('join-pending', onPending); socket.off('join-approved', onApproved);
            socket.off('join-denied', onDenied); socket.off('join-request', onRequest);
            if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
            clearInterval(pruneInterval);
        };
    }, [socket, roomId]);

    const respond = useCallback((userId: string, approve: boolean) => {
        socket?.emit(approve ? 'join-approve' : 'join-deny', { roomId, targetUserId: userId });
        setRequests(prev => {
            if (approve) {
                const req = prev.find(r => r.userId === userId);
                if (req) recentlyApprovedRef.current.set(req.userName, Date.now());
            }
            return prev.filter(r => r.userId !== userId);
        });
    }, [socket, roomId]);

    // Consulted by the host's 'join-notification' listener to skip the redundant toast
    // for someone the host just approved. Stable identity (ref-backed, no external deps)
    // so it's safe to depend on from other effects without causing re-subscription churn.
    const wasRecentlyApproved = useCallback((userName: string) => {
        const ts = recentlyApprovedRef.current.get(userName);
        if (ts === undefined) return false;
        const fresh = Date.now() - ts < RECENTLY_APPROVED_WINDOW_MS;
        if (!fresh) recentlyApprovedRef.current.delete(userName);
        return fresh;
    }, []);

    const markAdmitted = useCallback(() => setPhase('admitted'), []);

    return { phase, denyReason, requests, respond, markAdmitted, wasRecentlyApproved };
}
