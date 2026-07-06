// Dev-only dashboard data. Rendered when there is no live Clerk session
// (see useDashboardData / Dashboard.tsx) so the full dashboard stays visually
// testable without a backend. A real (live) user must never see these values.

export const MOCK_NEWS = [
  { id: 1, title: 'CodeCollab 2.0 Released', desc: 'New whiteboard features and improved latency.' },
  { id: 2, title: 'Community Challenge', desc: 'Build a snake game in < 100 lines of code.' },
];

// Dashboard hero stats — previously hardcoded directly in Dashboard.tsx JSX.
// Kept here as the dev-mode data source now that live mode computes these
// from /api/usage (see useDashboardData.ts).
export const MOCK_DASHBOARD_STATS = {
    timeCodedLabel: '12h 4m',
    streakLabel: '5 Days',
    weeklyGoalCurrent: 12,
    weeklyGoalTarget: 20,
    weeklyGoalPercent: 60,
};
