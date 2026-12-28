import express from 'express';
import { cachedProbe } from './lib/probe';
import { createChallengeRouter } from './challenges/routes';
import http from 'http';
import { Server } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import cors from 'cors';
import { WebSocketServer } from 'ws';
import { createStore, RedisStore } from './services/redis';
import { createExecutor, MockExecutor, DisabledExecutor } from './services/executor';
import { validateDeployment } from '../scripts/deployment-config.mjs';
import { createExecQueue } from './services/execQueue';
import { WORKERS_KEY } from './services/execQueue';
import { createAIProvider } from './ai/provider';
import { createAIRouter } from './ai/routes';
import { authenticateSocket, setPlanResolver } from './auth';
import { registerRoomHandlers } from './rooms';
import { createAdminRouter } from './admin/routes';
import { createDirectory } from './admin/directory';
import { createCollabServer, flushAllDocuments, persistenceHealth, INSTANCE_ID, revokeCollabConnections } from './collab';
import { createProfileRepo } from './services/profileRepo';
import { createProfileRouter } from './profile/routes';
import { createRateLimiter } from './lib/rateLimit';
import { waitForLocks } from './lib/locks';
import { clientIp, trustedProxyHops } from './lib/clientIp';
import { createCapacityGate } from './lib/capacity';
import { logger } from './lib/logger';

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

const isDevMode = process.env.DEV_MODE === 'true';
if (process.env.NODE_ENV === 'production' && isDevMode) throw new Error('Development authentication is forbidden in production');
if (!isDevMode) {
    const errors = validateDeployment(process.env, 'server');
    if (errors.length) throw new Error(`Invalid production configuration: ${errors.join('; ')}`);
}
let shuttingDown = false;
const release = process.env.RENDER_GIT_COMMIT || process.env.RELEASE_SHA || 'local';
const isMultiInstance = process.env.MULTI_INSTANCE === 'true';
const LOCALHOST_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

if (!isDevMode) {
    if (!process.env.ALLOWED_ORIGINS) throw new Error('ALLOWED_ORIGINS is required when DEV_MODE is not true.');
    if (!process.env.CLERK_SECRET_KEY) throw new Error('CLERK_SECRET_KEY is required when DEV_MODE is not true.');
    if (ALLOWED_ORIGINS.some((origin) => LOCALHOST_ORIGIN.test(origin))) {
        throw new Error('Production ALLOWED_ORIGINS must not include localhost.');
    }
}
// Fail at boot rather than at 2am: without Redis, a second instance shares no room
// state, no Yjs documents, no locks and no broadcasts. It looks fine until two users
// land on different nodes.
if (isMultiInstance && !process.env.REDIS_URL) {
    throw new Error('MULTI_INSTANCE=true requires REDIS_URL. Running more than one instance without shared state corrupts rooms.');
}

// In dev, accept any localhost origin regardless of port: Vite is configured for
// :3000 but silently falls back (3001, 3002, …) when that port is taken, and a
// hardcoded single-origin allowlist would then CORS-block the Socket.IO handshake
// while the page still loads — the app looks up but never actually joins a room.
// Production keeps the explicit ALLOWED_ORIGINS allowlist.
const originAllowed = (origin: string | undefined): boolean => {
    if (!origin) return true; // same-origin, curl, server-to-server
    if (isDevMode && LOCALHOST_ORIGIN.test(origin)) return true;
    return ALLOWED_ORIGINS.includes(origin);
};

const corsOrigin = (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
    if (originAllowed(origin)) return cb(null, true);
    logger.warn({ origin }, 'CORS: origin not allowed');
    return cb(new Error('Not allowed by CORS'));
};

const store = await createStore();
const executor = createExecutor();
const aiProvider = createAIProvider();
// Execution runs through a queue: in-process by default, or handed to a separate
// worker over Redis when EXEC_WORKER=true (npm run worker). Gating on the live store
// (not just REDIS_URL) keeps execution and state on the same backend.
const execQueue = createExecQueue(executor, store instanceof RedisStore);
const hocuspocus = createCollabServer(store);
const profileRepo = createProfileRepo(store);
setPlanResolver((userId) => profileRepo.getPlan(userId));

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', trustedProxyHops()); // Render/Fly/Cloudflare terminate TLS; req.ip must be the client
app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=()');
    next();
});
app.use(cors({ origin: corsOrigin }));
app.use((req, res, next) => {
    res.setHeader('X-CodeCollab-Release', release.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64));
    if (shuttingDown && req.path !== '/live') {
        res.setHeader('Connection', 'close');
        res.status(503).json({ error: 'Server restarting. Reconnect shortly.' }); return;
    }
    next();
});

// Coarse per-IP ceiling in front of everything except the probes. The AI router has
// its own per-user quota, but the profile routes had no limit at all, and an
// unauthenticated flood previously reached Clerk verification on every request.
const httpLimiter = createRateLimiter(store, 'http', 120, 2); // 120 burst, 2 req/s sustained
app.use(async (req, res, next) => {
    if (req.path === '/health' || req.path === '/live' || req.path === '/ready') return next();
    if (await httpLimiter.take(req.ip || 'unknown')) return next();
    res.status(429).json({ error: 'Too many requests — slow down.' });
});

// Executor probes hit a third party, so the result is cached briefly: a readiness
// endpoint must never become a way to amplify load onto the execution provider.
const checkExecutor = cachedProbe(async () => executor.health
    ? executor.health().catch(() => ({ ok: false, detail: 'Execution provider unreachable' }))
    : { ok: false, detail: 'Execution readiness cannot be verified' });
const capacity = createCapacityGate(store);
const checkCapacity = cachedProbe(async () => capacity ? capacity.snapshot().catch(() => null) : null);
const checkProfiles = cachedProbe(async () => profileRepo.health?.() ?? checkStore());

const checkWorkers = async (): Promise<{ ok: boolean; detail: string }> => {
    if (process.env.EXEC_WORKER !== 'true') return { ok: true, detail: 'in-process execution' };
    if (!(store instanceof RedisStore)) return { ok: false, detail: 'EXEC_WORKER=true without Redis' };
    try {
        const live = await store.client().zcount(WORKERS_KEY, Date.now() - 60_000, '+inf');
        return live > 0
            ? { ok: true, detail: `${live} worker(s) alive` }
            : { ok: false, detail: 'no exec worker heartbeat — every run will time out' };
    } catch (err) {
        return { ok: false, detail: (err as Error).message };
    }
};

const checkStore = async (): Promise<{ ok: boolean; detail: string }> => {
    try {
        await store.ping();
        return { ok: true, detail: store instanceof RedisStore ? 'redis' : 'memory' };
    } catch (err) {
        return { ok: false, detail: (err as Error).message };
    }
};

// Three probes, three questions:
//   /live   is this process wedged? (never depends on anything external — a
//           dependency outage must not make the platform kill and restart us)
//   /health the platform's health check. Store only, matching the old contract.
//   /ready  should this instance take traffic? Every dependency, with detail.
app.get('/live', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, instance: INSTANCE_ID, uptimeSeconds: Math.round(process.uptime()) });
});

app.get('/health', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const storage = await checkStore();
    if (!storage.ok) {
        logger.error({ detail: storage.detail }, 'health check failed');
        res.status(503).json({ ok: false, storage: 'unavailable' });
        return;
    }
    res.json({ ok: true, storage: storage.detail });
});

const readiness = async () => {
    const [storage, exec, workers, profiles, load] = await Promise.all([checkStore(), checkExecutor(), checkWorkers(), checkProfiles(), checkCapacity()]);
    const persistence = persistenceHealth();
    const dependencies = {
        store: storage,
        executor: exec,
        execWorkers: workers,
        profiles,
        durability: { ok: isDevMode || store instanceof RedisStore, detail: store instanceof RedisStore ? 'redis; backups must be configured' : 'ephemeral development storage' },
        // Not fatal on its own, but it is the difference between "we are up" and "we
        // are accepting edits we cannot save".
        persistence: { ok: !persistence.degraded, detail: `${persistence.consecutiveStoreFailures} consecutive store failures` },
    };
    const ready = Object.values(dependencies).every((d) => d.ok);
    return {
        ok: ready,
        instance: INSTANCE_ID,
        multiInstance: isMultiInstance,
        // Being full is healthy, so this is reported but never fails readiness.
        capacity: load,
        dependencies,
        capabilities: {
            ai: aiProvider.mode ?? 'live',
            profiles: process.env.PROFILE_STORAGE !== 'redis' && process.env.SUPABASE_URL ? 'supabase' : storage.detail,
            execution: executor instanceof DisabledExecutor ? 'disabled' : executor instanceof MockExecutor ? 'mock' : (process.env.EXECUTOR || 'piston'),
        },
        deployment: { mode: process.env.DEPLOYMENT_MODE || 'full', release, authentication: isDevMode ? 'development' : 'clerk' },
    };
};
app.get('/ready', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const report = await readiness();
    res.status(report.ok ? 200 : 503).json(report);
});

app.use('/api/challenges', createChallengeRouter(store, execQueue, async () => !(executor instanceof MockExecutor) && !(executor instanceof DisabledExecutor) && (await checkExecutor()).ok && (await checkWorkers()).ok));

app.use('/api/ai', createAIRouter(store, aiProvider, profileRepo));
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: corsOrigin, methods: ['GET', 'POST'] },
    maxHttpBufferSize: 128_000,
    allowRequest: (req, callback) => callback(null, !shuttingDown && originAllowed(req.headers.origin)),
});
// Here because admin actions reach live connections. The error handler stays last.
app.use('/api/admin', createAdminRouter({ store, repo: profileRepo, io, hocuspocus, readiness, directory: createDirectory() }));
app.use('/api', createProfileRouter(profileRepo));
app.use((err: { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    logger.error({ err }, 'HTTP request failed');
    if (res.headersSent) return _next(err);
    const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 503;
    res.status(status).json({ error: status === 413 ? 'Request is too large.' : 'Request could not be completed. Please retry.' });
});

io.on('collab:revoke', (roomId: string, userId?: string) => revokeCollabConnections(hocuspocus, roomId, userId));

// Cross-instance broadcasting. Without it, io.to(room).emit() only ever reaches the
// sockets attached to THIS process, so two users in the same room on different
// instances never see each other's presence, kicks, or session-ended events.
if (store instanceof RedisStore) {
    const pubClient = store.createConnection();
    const subClient = store.createConnection({ maxRetriesPerRequest: null });
    io.adapter(createAdapter(pubClient, subClient, { publishOnSpecificResponseChannel: true }));
    logger.info({ instanceId: INSTANCE_ID }, 'socket.io: Redis adapter attached');
} else if (isMultiInstance) {
    throw new Error('MULTI_INSTANCE=true but the store is not Redis — refusing to start.');
}

// Hocuspocus shares the HTTP server: /collaboration upgrades go to it,
// Socket.IO handles its own default-path upgrades.
const collabWss = new WebSocketServer({ noServer: true, maxPayload: 2_000_000 });
collabWss.on('connection', (ws, request) => { hocuspocus.handleConnection(ws, request); });
server.on('upgrade', (request, socket, head) => {
    if (shuttingDown) { socket.destroy(); return; }
    if (!request.url?.startsWith('/collaboration')) {
        // Socket.IO installs its own upgrade listener for its path. Anything matching
        // neither is left here; without an explicit destroy the connection just sits
        // open holding a file descriptor until the client gives up.
        if (!request.url?.startsWith('/socket.io')) socket.destroy();
        return;
    }
    // The CORS middleware does NOT protect WebSockets — browsers send no preflight
    // for them and the handshake is not subject to the same-origin policy. Token +
    // room-membership checks in onAuthenticate are the real authorisation, but an
    // origin check keeps a hostile page from even opening the socket.
    if (!originAllowed(request.headers.origin)) {
        logger.warn({ origin: request.headers.origin }, 'collaboration upgrade rejected: origin not allowed');
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
    }
    collabWss.handleUpgrade(request, socket, head, (ws) => {
        collabWss.emit('connection', ws, request);
    });
});

// Handshake flood guard, ahead of authentication: every connection attempt
// otherwise costs a Clerk token verification before it can be rejected.
const handshakeLimiter = createRateLimiter(store, 'handshake', 30, 1);
io.use((socket, next) => {
    // Not handshake.address: behind a proxy that is the proxy, which would put every
    // user in the world into one bucket.
    const ip = clientIp(socket.request);
    void handshakeLimiter.take(ip).then((allowed) => {
        if (allowed) return next();
        logger.warn({ ip }, 'socket handshake rate limited');
        next(new Error('rate limited'));
    }).catch(() => next(new Error('Connection service temporarily unavailable')));
});
io.use(authenticateSocket);

// Server-wide seat limit, after authentication so only real users can hold a place in
// line. A waiting client is refused with its position and simply asks again.
const localUsers = new Map<string, number>(); // user -> open connections on this instance
if (capacity) {
    io.use((socket, next) => {
        const { userId } = socket.data;
        capacity.enter(userId).then(({ admitted, position }) => {
            if (admitted) return next();
            next(Object.assign(new Error('server full'), { data: { code: 'capacity', position, retryAfterMs: 10_000 } }));
        }).catch((err) => {
            logger.error({ err, userId }, 'capacity check failed');
            next(new Error('Connection service temporarily unavailable'));
        });
    });
    setInterval(() => {
        capacity.renew([...localUsers.keys()]).catch((err) => logger.warn({ err }, 'capacity heartbeat failed'));
    }, 30_000).unref();
}
io.on('connection', (socket) => {
    if (capacity) {
        const { userId } = socket.data;
        localUsers.set(userId, (localUsers.get(userId) ?? 0) + 1);
        socket.on('disconnect', () => {
            const remaining = (localUsers.get(userId) ?? 1) - 1;
            if (remaining > 0) { localUsers.set(userId, remaining); return; }
            localUsers.delete(userId);
            capacity.release(userId).catch((err) => logger.warn({ err, userId }, 'seat release failed; it will expire'));
        });
    }
    logger.info({ userId: socket.data.userId, socketId: socket.id }, 'socket connected');
    registerRoomHandlers(io, socket, store, execQueue, profileRepo, hocuspocus);
});

const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    // Bound the entire shutdown, including stalled Redis writes, inside the host's
    // termination window. Keep Redis open until final document stores have finished.
    const deadline = setTimeout(() => process.exit(1), 25_000);
    deadline.unref();
    // Stop taking new work first, so nothing arrives after the flush.
    io.close();
    hocuspocus.closeConnections();
    collabWss.close();
    // THEN flush. Hocuspocus batches document writes up to maxDebounce (10s), so
    // without this every restart drops the last few seconds of edits in every open
    // room — and the old shutdown closed Redis before any write could have landed.
    try {
        for (const [name, document] of hocuspocus.documents) {
            await hocuspocus.debouncer.executeNow(`onStoreDocument-${name}`);
            await document.saveMutex.waitForUnlock();
        }
        const flushed = await flushAllDocuments(hocuspocus, store);
        logger.info({ flushed }, 'flushed collaborative documents');
    } catch (err) {
        logger.error({ err }, 'document flush failed during shutdown');
    }
    await execQueue.close().catch(() => { /* best effort */ });
    await hocuspocus.hooks('onDestroy', { instance: hocuspocus }).catch((err: unknown) => logger.warn({ err }, 'collaboration shutdown failed'));
    // Someone who disconnected just before the shutdown may still be being marked absent.
    if (!(await waitForLocks(6_000))) logger.warn('locked tasks still running at shutdown');
    if (store instanceof RedisStore) await store.close().catch(() => { /* best effort */ });
    // closeConnections() detaches documents but leaves the WebSockets open, and one open
    // socket would hold server.close() until the deadline above. Edits are saved by now.
    for (const ws of collabWss.clients) ws.terminate();
    server.close(() => process.exit(persistenceHealth().degraded ? 1 : 0));
};
process.on('SIGINT', () => { void shutdown('SIGINT'); });
process.on('SIGTERM', () => { void shutdown('SIGTERM'); });

const PORT = process.env.PORT || 3001;
server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
        logger.error(`Port ${PORT} is already in use — another server instance is running. Stop it (or set PORT=<other>) and retry.`);
        process.exit(1);
    }
    throw err;
});
server.listen(PORT, () => { logger.info({ instanceId: INSTANCE_ID, multiInstance: isMultiInstance }, `Server running on http://localhost:${PORT}`); });
