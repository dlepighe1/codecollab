import { afterEach, describe, it, expect } from 'vitest';
import { defaultPlan, entitlementsFor, PLANS, type Plan } from '../lib/entitlements';

describe('entitlementsFor', () => {
    afterEach(() => { delete process.env.DEFAULT_PLAN; });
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
    it('uses a validated configured default plan', () => {
        process.env.DEFAULT_PLAN = 'pro';
        expect(defaultPlan()).toBe('pro');
        expect(entitlementsFor('enterprise' as Plan)).toEqual(entitlementsFor('pro'));
        process.env.DEFAULT_PLAN = 'enterprise';
        expect(defaultPlan()).toBe('free');
    });
});
