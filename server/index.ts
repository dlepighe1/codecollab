import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import { WebSocketServer } from 'ws';
import { createStore } from './services/redis';
import { createExecutor } from './services/executor';
import { createAIProvider } from './ai/provider';
import { createAIRouter } from './ai/routes';
import { authenticateSocket, setPlanResolver } from './auth';
import { registerRoomHandlers } from './rooms';
import { createCollabServer } from './collab';
import { createProfileRepo } from './services/profileRepo';
import { createProfileRouter } from './profile/routes';
import { logger } from './lib/logger';

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

const app = express();
app.use(cors({ origin: ALLOWED_ORIGINS }));

app.get('/health', (_req, res) => { res.json({ ok: true }); });

const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: ALLOWED_ORIGINS, methods: ['GET', 'POST'] },
});

const store = await createStore();
const executor = createExecutor();
const hocuspocus = createCollabServer(store);
const profileRepo = createProfileRepo(store);
setPlanResolver((userId) => profileRepo.getPlan(userId));

app.use('/api/ai', createAIRouter(store, createAIProvider(), profileRepo));
app.use('/api', createProfileRouter(profileRepo));

// Hocuspocus shares the HTTP server: /collaboration upgrades go to it,
// Socket.IO handles its own default-path upgrades.
const collabWss = new WebSocketServer({ noServer: true });
collabWss.on('connection', (ws, request) => { hocuspocus.handleConnection(ws, request); });
server.on('upgrade', (request, socket, head) => {
    if (request.url?.startsWith('/collaboration')) {
        collabWss.handleUpgrade(request, socket, head, (ws) => {
            collabWss.emit('connection', ws, request);
        });
    }
});

io.use(authenticateSocket);
io.on('connection', (socket) => {
    logger.info({ userId: socket.data.userId, socketId: socket.id }, 'socket connected');
    registerRoomHandlers(io, socket, store, executor, profileRepo);
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => { logger.info(`Server running on http://localhost:${PORT}`); });
