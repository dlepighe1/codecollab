import { describe, it, expect } from 'vitest';
import { clientIp } from '../lib/clientIp';

const req = (xff?: string, remoteAddress = '10.0.0.1') =>
    ({ headers: xff ? { 'x-forwarded-for': xff } : {}, socket: { remoteAddress } }) as never;

describe('clientIp', () => {
    it('separates users who share one proxy', () => {
        expect(clientIp(req('203.0.113.1'), 1)).toBe('203.0.113.1');
        expect(clientIp(req('203.0.113.2'), 1)).toBe('203.0.113.2');
    });
    it('ignores entries a client forged to the left of the proxy entry', () => {
        expect(clientIp(req('1.1.1.1, 203.0.113.1'), 1)).toBe('203.0.113.1');
    });
    it('walks back one entry per trusted proxy', () => {
        expect(clientIp(req('203.0.113.1, 172.16.0.1'), 2)).toBe('203.0.113.1');
    });
    it('ignores the header entirely when no proxy is trusted', () => {
        expect(clientIp(req('203.0.113.1'), 0)).toBe('10.0.0.1');
    });
    it('falls back to the socket address without the header', () => {
        expect(clientIp(req(), 1)).toBe('10.0.0.1');
    });
});
