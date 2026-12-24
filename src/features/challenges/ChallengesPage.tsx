import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppLayout } from '../../components/ui/Layout';
import { apiFetch } from '../../lib/api';
import type { Challenge, ChallengeResult } from './types';

export const ChallengesPage = () => {
    const navigate = useNavigate();
    const [data, setData] = useState<{ challenges: Challenge[]; progress: ChallengeResult | null } | null>(null);
    const [error, setError] = useState('');
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        setError('');
        apiFetch<typeof data>('/api/challenges', { signal: controller.signal }).then(setData).catch(e => { if (!controller.signal.aborted) setError(e.message); });
        return () => controller.abort();
    }, [retry]);
    return <AppLayout><div className="challenge-page flex-1 overflow-y-auto"><div className="challenge-shell">
        <header className="challenge-header"><button className="quiet-back" onClick={() => navigate('/dashboard')}>← Dashboard</button><div><p className="challenge-kicker">Practice workbench</p><h1>Challenges</h1><p>Practice with server-checked submissions and saved progress.</p></div></header>
        {error ? <p role="alert">{error} <button className="secondary-action" onClick={() => setRetry(n => n + 1)}>Retry</button></p> : !data ? <p role="status">Loading challenges…</p> : data.challenges.map(challenge => <section key={challenge.id} className="current-challenge">
            <div className="current-challenge-copy"><p>{challenge.difficulty} · {challenge.language}</p><h2>{challenge.title}</h2><p>{challenge.description}</p><p>{data.progress ? `Best score: ${data.progress.score}% · ${data.progress.passed}/${data.progress.total} checks passed${data.progress.completed ? ' · Completed' : ''}` : 'No submissions yet'}</p></div>
            <button className="primary-action" onClick={() => navigate(`/challenges/${challenge.id}`)}>Continue →</button>
        </section>)}
        <p className="mt-6 text-sm">One complete practice problem is available. AI-generated challenges and rankings are not available.</p>
    </div></div></AppLayout>;
};
