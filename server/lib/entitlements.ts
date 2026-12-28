export type Plan = 'free' | 'pro';
export const PLANS: readonly Plan[] = ['free', 'pro'] as const;

export interface Entitlements {
    execDailyLimit: number;
    aiDailyLimit: number;
    aiReview: boolean;
    aiCompletions: boolean;
    maxActiveRooms: number;
}

const MAP: Record<Plan, Entitlements> = {
    free: { execDailyLimit: 50, aiDailyLimit: 20, aiReview: true, aiCompletions: false, maxActiveRooms: 2 },
    pro:  { execDailyLimit: 500, aiDailyLimit: 200, aiReview: true, aiCompletions: true, maxActiveRooms: 10 },
};

export const isPlan = (v: unknown): v is Plan => v === 'free' || v === 'pro';
export const defaultPlan = (): Plan => isPlan(process.env.DEFAULT_PLAN) ? process.env.DEFAULT_PLAN : 'free';
export const entitlementsFor = (plan: Plan): Entitlements => MAP[isPlan(plan) ? plan : defaultPlan()];
