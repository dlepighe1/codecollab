import { useEffect, useState } from 'react';
import { apiFetch, ApiError } from '../../lib/api';
import { MOCK_NEWS, MOCK_DASHBOARD_STATS } from './devMocks';

export interface DashboardNewsItem {
    id: number;
    title: string;
    desc: string;
}

export interface DashboardStats {
    timeCodedLabel: string;
    streakLabel: string;
    weeklyGoalCurrent: number;
    weeklyGoalTarget: number;
    weeklyGoalPercent: number;
    news: DashboardNewsItem[];
}

interface UsageRow {
    date: string;
    runs: number;
    aiCalls: number;
    activeMinutes: number;
}

const WEEKLY_GOAL_TARGET = 20;

// A real user must never see mock numbers — this is the fallback for the
// loading state and for any ApiError while fetching live usage.
const ZERO_STATS: DashboardStats = {
    timeCodedLabel: '0h 0m',
    streakLabel: '0 Days',
    weeklyGoalCurrent: 0,
    weeklyGoalTarget: WEEKLY_GOAL_TARGET,
    weeklyGoalPercent: 0,
    news: [],
};

const DEV_STATS: DashboardStats = {
    ...MOCK_DASHBOARD_STATS,
    news: MOCK_NEWS,
};

function formatMinutes(totalMinutes: number): string {
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return `${hours}h ${minutes}m`;
}

function daysAgo(dateStr: string): number {
    return Math.floor((Date.now() - new Date(`${dateStr}T00:00:00Z`).getTime()) / 86400000);
}

function computeStreak(rows: UsageRow[]): number {
    const activeDates = new Set(
        rows.filter((r) => r.runs > 0 || r.aiCalls > 0 || r.activeMinutes > 0).map((r) => r.date)
    );
    let streak = 0;
    // Walk backward from today until the first day with no activity.
    for (let i = 0; ; i++) {
        const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
        if (activeDates.has(d)) streak++;
        else break;
    }
    return streak;
}

function toStats(rows: UsageRow[]): DashboardStats {
    const totalMinutes = rows.reduce((sum, r) => sum + r.activeMinutes, 0);
    const weekRuns = rows.filter((r) => daysAgo(r.date) < 7).reduce((sum, r) => sum + r.runs, 0);
    const streak = computeStreak(rows);
    return {
        timeCodedLabel: formatMinutes(totalMinutes),
        streakLabel: `${streak} Day${streak === 1 ? '' : 's'}`,
        weeklyGoalCurrent: weekRuns,
        weeklyGoalTarget: WEEKLY_GOAL_TARGET,
        weeklyGoalPercent: Math.min(100, Math.round((weekRuns / WEEKLY_GOAL_TARGET) * 100)),
        news: [], // no live community-news source yet — never show mock news to a real user
    };
}

// Dev mode (no live Clerk session): renders devMocks, visually identical to
// the previous hardcoded Dashboard.tsx numbers. Live mode: fetches
// /api/usage and computes real stats, falling back to zeros (never mocks)
// while loading or on ApiError.
export function useDashboardData(live: boolean): DashboardStats {
    const [stats, setStats] = useState<DashboardStats>(live ? ZERO_STATS : DEV_STATS);

    useEffect(() => {
        if (!live) {
            setStats(DEV_STATS);
            return;
        }
        let cancelled = false;
        setStats(ZERO_STATS);
        (async () => {
            try {
                const rows = await apiFetch<UsageRow[]>('/api/usage?days=30');
                if (!cancelled) setStats(toStats(rows));
            } catch (err) {
                if (!cancelled) setStats(ZERO_STATS);
                if (!(err instanceof ApiError)) {
                    // Unexpected (non-HTTP) failure — surface it for diagnosis, but still degrade gracefully above.
                    console.warn('[Dashboard] usage fetch failed', err);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [live]);

    return stats;
}
