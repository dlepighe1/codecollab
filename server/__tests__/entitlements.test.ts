import { describe, it, expect } from 'vitest';
import { entitlementsFor, PLANS, type Plan } from '../lib/entitlements';

describe('entitlementsFor', () => {
    it('free plan has MVP limits', () => {
        expect(entitlementsFor('free')).toEqual({
            execDailyLimit: 50, aiDailyLimit: 20,
            aiReview: true, aiCompletions: false, maxActiveRooms: 2,
        });
    });
    it('pro plan has raised limits and completions', () => {
        expect(entitlementsFor('pro')).toEqual({
            execDailyLimit: 500, aiDailyLimit: 200,
            aiReview: true, aiCompletions: true, maxActiveRooms: 10,
        });
    });
    it('unknown input falls back to free', () => {
        expect(entitlementsFor('enterprise' as Plan)).toEqual(entitlementsFor('free'));
    });
    it('PLANS lists exactly free and pro', () => {
        expect(PLANS).toEqual(['free', 'pro']);
    });
});
