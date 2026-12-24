import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';

interface UsageRow {
    date: string;
    runs: number;
    aiCalls: number;
    activeMinutes: number;
}

export interface DashboardStats {
    timeCodedLabel: string;
    streakLabel: string;
    weeklyGoalCurrent: number;
    error: boolean;
}

const ZERO_STATS: DashboardStats = {
    timeCodedLabel: '0h 0m',
    streakLabel: '0 days',
    weeklyGoalCurrent: 0,
    error: false,
};

const dateDaysAgo = (date: string) =>
    Math.floor((Date.now() - new Date(`${date}T00:00:00Z`).getTime()) / 86_400_000);

const computeStreak = (rows: UsageRow[]) => {
    const activeDates = new Set(rows.filter((row) => row.runs > 0 || row.aiCalls > 0 || row.activeMinutes > 0).map((row) => row.date));
    let streak = 0;
    while (activeDates.has(new Date(Date.now() - streak * 86_400_000).toISOString().slice(0, 10))) streak += 1;
    return streak;
};

const toStats = (rows: UsageRow[]): DashboardStats => {
    const totalMinutes = rows.reduce((sum, row) => sum + row.activeMinutes, 0);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    const streak = computeStreak(rows);
    return {
        timeCodedLabel: `${hours}h ${minutes}m`,
        streakLabel: `${streak} day${streak === 1 ? '' : 's'}`,
        weeklyGoalCurrent: rows.filter((row) => dateDaysAgo(row.date) < 7).reduce((sum, row) => sum + row.runs, 0),
        error: false,
    };
};

export function useDashboardData(): DashboardStats {
    const [stats, setStats] = useState<DashboardStats>(ZERO_STATS);

    useEffect(() => {
        let cancelled = false;
        apiFetch<UsageRow[]>('/api/usage?days=30')
            .then((rows) => { if (!cancelled) setStats(toStats(rows)); })
            .catch((error) => {
                if (!cancelled) setStats({ ...ZERO_STATS, error: true });
                console.warn('[Dashboard] usage fetch failed', error);
            });
        return () => { cancelled = true; };
    }, []);

    return stats;
}
