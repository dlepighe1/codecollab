import { useState } from 'react';
import { invalidateEntitlements } from '../../hooks/useEntitlements';
import { useAuth } from './hooks/useAuth';

export function DevPlanSwitcher() {
    const { updateTier } = useAuth();
    const [plan, setPlan] = useState(localStorage.getItem('codecollab_dev_plan') || 'pro');

    const toggle = (next: 'free' | 'pro') => {
        localStorage.setItem('codecollab_dev_plan', next);
        setPlan(next);
        updateTier(next === 'free' ? 'Free' : 'Pro');
        invalidateEntitlements();
    };

    return (
        <div className="flex min-h-11 items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 text-xs">
            <span className="text-amber-400 font-semibold">DEV</span>
            {(['free', 'pro'] as const).map((p) => (
                <button
                    key={p}
                    onClick={() => toggle(p)}
                    className={`min-h-11 rounded px-2 ${plan === p ? 'bg-amber-500 text-black' : 'text-amber-300 hover:bg-amber-500/20'}`}
                >
                    {p}
                </button>
            ))}
        </div>
    );
}
