import { z } from 'zod';
import { logger } from './lib/logger';

const roomId = z.string().min(1).max(64);
const nodeId = z.string().min(1).max(128);
const shortString = z.string().min(1).max(256);

// File-tree nodes are metadata only — content is never accepted over tree events.
const fileNode: z.ZodType<unknown> = z.lazy(() =>
    z.object({
        id: nodeId,
        name: shortString,
        type: z.enum(['file', 'folder']),
        language: z.string().max(32).optional(),
        isOpen: z.boolean().optional(),
        children: z.array(fileNode).optional(),
    })
);

export const schemas = {
    'check-room': z.object({ roomId }),
    'delete-room': z.object({ roomId }),
    'join-room': z.object({
        roomId,
        user: z.object({}).passthrough().optional(),
        config: z.object({
            language: z.string().max(32).optional(),
            name: z.string().max(128).optional(),
            type: z.string().max(32).optional(),
        }).optional(),
    }),
    'user:presence-update': z.object({ roomId, activeTab: z.enum(['editor', 'whiteboard']) }),
    'user:status-change': z.object({ roomId, status: z.enum(['active', 'away']) }),
    'pause-room': z.object({ roomId }),
    'leave-room': z.object({ roomId }),
    'kick-user': z.object({ roomId, targetUserId: shortString }),
    'terminal:output': z.object({
        roomId,
        line: z.object({ type: z.enum(['stdout', 'stderr', 'info', 'system']), text: z.string().max(10_000) }),
    }),
    'execute-code': z.object({ roomId, language: z.string().min(1).max(32), code: z.string().max(200_000) }),
    'file:create': z.object({ roomId, file: fileNode, parentId: nodeId.nullish() }),
    'file:rename': z.object({ roomId, fileId: nodeId, name: shortString }),
    'file:delete': z.object({ roomId, fileId: nodeId }),
    'file:move': z.object({ roomId, fileId: nodeId, targetFolderId: nodeId.nullable() }),
    'whiteboard:draw': z.object({ roomId, elements: z.array(z.unknown()).max(5000) }),
    'cursor:move-editor': z.object({ roomId, cursor: z.object({}).passthrough() }),
    'cursor:move-whiteboard': z.object({ roomId, cursor: z.object({}).passthrough() }),
} as const;

type Ack = (...args: unknown[]) => void;

export function withValidation<T>(
    event: string,
    schema: z.ZodType<T>,
    handler: (data: T, ack?: Ack) => void | Promise<void>
) {
    return (payload: unknown, maybeAck?: unknown) => {
        const ack = typeof maybeAck === 'function' ? (maybeAck as Ack) : undefined;
        const result = schema.safeParse(payload);
        if (!result.success) {
            logger.warn({ event, issues: result.error.issues.slice(0, 3) }, 'invalid payload dropped');
            return;
        }
        return handler(result.data, ack);
    };
}
