// A real Socket.IO server running the room handlers, for tests that need several people.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import { io as connectClient, type Socket as Client } from 'socket.io-client';
import { registerRoomHandlers } from '../rooms';
import { createCollabServer } from '../collab';
import { InMemoryStore } from '../services/redis';

export type { Client };

export const once = (client: Client, event: string) => new Promise<Record<string, unknown>>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event}`)), 2000);
    client.once(event, (data) => { clearTimeout(timer); resolve(data); });
});

export async function startRooms() {
    const store = new InMemoryStore();
    const collab = createCollabServer(store);
    const clients: Client[] = [];
    const http = createServer();
    const io = new Server(http);
    io.use((socket, next) => {
        const { id, plan } = socket.handshake.auth;
        socket.data = { userId: id, userName: id, plan };
        next();
    });
    const profiles = { // As slow as a real lookup, so races between two joins can show up.
        getSettings: () => new Promise((resolve) => { setTimeout(() => resolve(null), 20); }), incrementUsage: async () => {} };
    io.on('connection', (socket) => registerRoomHandlers(io, socket, store, {} as never, profiles as never, collab));
    await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));

    return {
        io, store, collab,
        connect: async (id: string, plan = 'pro') => {
            const client = connectClient(`http://127.0.0.1:${(http.address() as AddressInfo).port}`, { transports: ['websocket'], forceNew: true, auth: { id, plan } });
            clients.push(client);
            await once(client, 'connect');
            return client;
        },
        /** Resolves to the server's answer: room-state (in), join-pending or join-denied. */
        join: (client: Client, roomId: string) => new Promise<string>((resolve) => {
            const answers = ['room-state', 'join-pending', 'join-denied'];
            const listeners = answers.map((event) => [event, (data: { roomId?: string }) => {
                if (data.roomId && data.roomId !== roomId) return;
                listeners.forEach(([e, l]) => client.off(e, l));
                resolve(event);
            }] as const);
            listeners.forEach(([e, l]) => client.on(e, l));
            client.emit('join-room', { roomId, user: { name: 'x' } });
        }),
        close: async () => { clients.forEach((c) => c.close()); await io.close(); },
    };
}
