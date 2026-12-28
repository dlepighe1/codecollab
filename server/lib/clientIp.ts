import type { IncomingMessage } from 'node:http';

// How many reverse proxies sit in front of this process. Each one appends the address
// it saw to X-Forwarded-For, so only the last N entries are trustworthy; anything
// further left was supplied by the client and can be forged.
export const trustedProxyHops = (): number => {
    const hops = Number(process.env.TRUST_PROXY_HOPS ?? 1);
    return Number.isInteger(hops) && hops >= 0 ? hops : 1;
};

// Same rule Express applies for `trust proxy = N`. Socket.IO has no equivalent: its
// handshake.address is the TCP peer, which behind a proxy is the proxy itself.
export function clientIp(req: Pick<IncomingMessage, 'headers' | 'socket'>, hops = trustedProxyHops()): string {
    const header = req.headers['x-forwarded-for'];
    const forwarded = (Array.isArray(header) ? header.join(',') : header ?? '')
        .split(',').map((part) => part.trim()).filter(Boolean);
    const chain = [req.socket?.remoteAddress ?? 'unknown', ...forwarded.reverse()];
    return chain[Math.min(hops, chain.length - 1)];
}
