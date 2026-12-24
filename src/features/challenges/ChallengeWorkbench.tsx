import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AppLayout } from '../../components/ui/Layout';
import { apiFetch } from '../../lib/api';
import CodeMirrorEditor from '../workspace/editor/CodeMirrorEditor';
import { useReadiness } from '../workspace/hooks/useReadiness';
import type { Challenge, ChallengeResult } from './types';

type Draft = { challenge: Challenge; code: string; revision: number; result: ChallengeResult | null };
export const ChallengeWorkbench = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const runtime = useReadiness();
    const [draft, setDraft] = useState<Draft | null>(null);
    const [code, setCode] = useState('');
    const [savedCode, setSavedCode] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [result, setResult] = useState<ChallengeResult | null>(null);
    const busyRef = useRef(false);
    const dirty = !!draft && code !== savedCode;
    useEffect(() => {
        const controller = new AbortController();
        apiFetch<Draft>(`/api/challenges/${id}`, { signal: controller.signal }).then(value => {
            setDraft(value); setCode(value.code); setSavedCode(value.code); setResult(value.result);
        }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
        return () => controller.abort();
    }, [id]);
    useEffect(() => {
        const warn = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [dirty]);
    const persist = async (snapshot: string) => {
        const saved = await apiFetch<{ revision: number }>(`/api/challenges/${id}/draft`, { method: 'PUT', body: JSON.stringify({ code: snapshot, revision: draft!.revision }) });
        setDraft(d => d && { ...d, revision: saved.revision });
        setSavedCode(snapshot);
    };
    const act = async (submit: boolean) => {
        if (!draft || busyRef.current) return;
        busyRef.current = true; setBusy(true); setError('');
        const snapshot = code;
        try {
            if (snapshot !== savedCode) await persist(snapshot);
            if (submit) setResult(await apiFetch<ChallengeResult>(`/api/challenges/${id}/submit`, { method: 'POST', body: JSON.stringify({ code: snapshot }) }));
        } catch (e) { setError(e instanceof Error ? e.message : 'Request failed. Keep this page open and retry.'); }
        finally { busyRef.current = false; setBusy(false); }
    };
    return <AppLayout><div className="challenge-workbench">
        <header className="flex flex-wrap items-center gap-4"><button className="quiet-back" onClick={() => { if (!dirty || window.confirm('Leave with unsaved changes? Save your draft first to keep them.')) navigate('/challenges'); }}>← Challenges</button><h1>{draft?.challenge.title || 'Challenge'}</h1></header>
        {error && <p role="alert">{error} {!draft && <button className="secondary-action" onClick={() => window.location.reload()}>Retry</button>}</p>}
        {!draft ? <p role="status">{error ? 'Challenge could not be loaded.' : 'Loading draft…'}</p> : <>
            <div className="challenge-workbench-grid"><section aria-label="Problem statement"><p>{draft.challenge.description}</p><h2>Input and output</h2><p>{draft.challenge.contract}</p><h2>Example</h2><pre>{JSON.stringify(draft.challenge.example.input)}{'\n→ '}{JSON.stringify(draft.challenge.example.output)}</pre><p>{draft.challenge.tests} checks, including hidden edge cases. Scores reflect correctness, not complexity. Each check runs with a time limit.</p></section>
            <section aria-label="Solution editor" className="challenge-solution"><CodeMirrorEditor language={draft.challenge.language} content={code} onChange={setCode} /></section></div>
            <div className="flex flex-wrap items-center gap-3"><button className="secondary-action" disabled={busy || !dirty} onClick={() => void act(false)}>Save draft</button><button className="primary-action" disabled={busy || !runtime.available || runtime.status?.capabilities?.execution === 'mock'} onClick={() => void act(true)}>{busy ? 'Working…' : 'Submit solution'}</button><span role="status">{dirty ? 'Unsaved changes' : 'Draft saved on server'}</span></div>
            <p role="status">{runtime.message} {!runtime.available && <button className="secondary-action" onClick={runtime.refresh}>Check again</button>}</p>
            {result && <p role="status">{result.completed ? 'Completed' : 'Keep going'} · {result.passed}/{result.total} checks passed · Score {result.score}%</p>}
        </>}
    </div></AppLayout>;
};
