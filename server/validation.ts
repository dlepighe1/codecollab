import { z } from 'zod';
import { logger } from './lib/logger';

const roomId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/);
const nodeId = z.string().min(1).max(128);
const shortString = z.string().min(1).max(256);
const language = z.enum(['javascript', 'typescript', 'python', 'java', 'cpp', 'go']);
// Must stay in sync with RoomType in src/types/index.ts. withValidation drops the
// WHOLE event on a schema miss, so a room type the client can reach but this enum
// omits does not degrade -- it makes joining that room silently impossible.
const roomType = z.enum(['Playground', 'Collab', 'Interview', 'Challenge']);
// Cosmetic profile fields the joiner may supply. Identity (id/plan) is taken from
// the verified handshake and never from the payload. The avatar is rendered as an
// <img src> in every other participant's browser, so it is restricted to https
// URLs (or empty) rather than accepting an arbitrary string.
const avatarUrl = z.union([z.literal(''), z.url({ protocol: /^https$/ }).max(512)]);

// File-tree nodes are metadata only — content is never accepted over tree events.
// The client creates one node at a time, so children must be empty: a recursive schema
// would let a single deeply nested payload overflow the stack.
const fileNode = z.object({
    id: nodeId,
    name: shortString,
    type: z.enum(['file', 'folder']),
    language: language.optional(),
    isOpen: z.boolean().optional(),
    children: z.array(z.never()).max(0).optional(),
});

export const schemas = {
    'check-room': z.object({ roomId }),
    'delete-room': z.object({ roomId }),
    'join-room': z.object({
        roomId,
        user: z.object({
            name: z.string().max(64).optional(),
            avatar: avatarUrl.optional(),
        }).optional(),
        config: z.object({
            language: language.optional(),
            name: z.string().max(128).optional(),
            type: roomType.optional(),
        }).optional(),
    }),
    'user:presence-update': z.object({ roomId, activeTab: z.enum(['editor', 'whiteboard']) }),
    'user:status-change': z.object({ roomId, status: z.enum(['active', 'away']) }),
    'pause-room': z.object({ roomId }),
    'leave-room': z.object({ roomId }),
    'kick-user': z.object({ roomId, targetUserId: shortString }),
    'join-approve': z.object({ roomId, targetUserId: shortString }),
    'join-deny': z.object({ roomId, targetUserId: shortString }),
    'terminal:output': z.object({
        roomId,
        line: z.object({ type: z.enum(['stdout', 'stderr', 'info', 'system']), text: z.string().max(10_000) }),
    }),
    'execute-code': z.object({ roomId, fileId: nodeId }),
    'file:create': z.object({ roomId, file: fileNode, parentId: nodeId.nullish() }),
    'file:rename': z.object({ roomId, fileId: nodeId, name: shortString }),
    'file:delete': z.object({ roomId, fileId: nodeId }),
    'file:move': z.object({ roomId, fileId: nodeId, targetFolderId: nodeId.nullable() }),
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
