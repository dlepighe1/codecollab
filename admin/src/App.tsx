import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, apiFetch } from '../../src/lib/api';
import { signOutOfProvider } from '../../src/features/auth/tokenBridge';
import { isClerkConfigured } from '../../src/lib/clerk';

interface Check { ok: boolean; detail?: string }
interface Overview {
    health: { ok: boolean; dependencies: Record<string, Check>; capacity: { active: number; waiting: number; max: number } | null; capabilities: { ai: string; execution: string; profiles: string }; deployment: { release: string } };
    redis: { usedBytes: number; maxBytes: number; queue: { waiting: number; running: number; failed: number } } | null;
    online: number | null; liveRooms: number | null; rooms: number; users: number;
    process: { uptimeSeconds: number; memoryBytes: number };
}
interface UserRow { userId: string; displayName: string; plan: 'free' | 'pro'; email: string; online: boolean | null; admin: boolean }
interface Room { id: string; name: string; type: string; language: string; hostId: string; hostName: string; lastActive: number; members: number; online: number | null }
interface UserDetail extends UserRow { lastSignInAt: number | null; usage: { date: string; runs: number; aiCalls: number; activeMinutes: number }[]; rooms: Room[] }
interface AuditEntry { at: number; adminId: string; action: string; target: string; detail?: string; outcome: string }

const CHECK_NAMES: Record<string, string> = {
    store: 'Redis', executor: 'Code runner', execWorkers: 'Run workers', profiles: 'User profiles', durability: 'Data kept on disk', persistence: 'Saving edits',
};
const ACTIONS: Record<string, string> = { 'plan.change': 'Changed plan', 'room.end': 'Ended room', 'account.delete': 'Deleted account' };
const TABS = { overview: 'Overview', users: 'Users', rooms: 'Rooms', activity: 'Activity log' } as const;
type Tab = keyof typeof TABS;

const count = (n: number | null) => n === null ? 'Unknown' : n.toLocaleString();
const megabytes = (bytes: number) => `${(bytes / 1048576).toLocaleString(undefined, { maximumFractionDigits: 1 })} MB`;
const when = (at: number | null) => at ? new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Never';
const duration = (s: number) => s < 3600 ? `${Math.floor(s / 60)} min` : s < 86400 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 86400)} days`;
const message = (err: unknown) => err instanceof ApiError ? err.message : 'The server could not be reached.';

/** Loads `path`, again every `refreshMs` while the page is visible. Old data stays up if a refresh fails. */
function useApi<T>(path: string, refreshMs = 0) {
    const [state, setState] = useState<{ path: string; data?: T; error?: unknown }>({ path });
    const latest = useRef(0);
    const load = useCallback(async () => {
        const request = ++latest.current;
        try {
            const data = await apiFetch<T>(`/api/admin${path}`);
            if (request === latest.current) setState({ path, data });
        } catch (error) {
            if (request === latest.current) setState((old) => ({ path, data: old.path === path ? old.data : undefined, error }));
        }
    }, [path]);
    useEffect(() => {
        void load();
        const timer = refreshMs ? setInterval(() => { if (!document.hidden) void load(); }, refreshMs) : undefined;
        return () => { clearInterval(timer); latest.current++; };
    }, [load, refreshMs]);
    return { data: state.data, error: state.error, reload: load };
}

const Problem = ({ error, retry }: { error: unknown; retry: () => void }) =>
    <p className="problem" role="alert">{message(error)} <button onClick={retry}>Try again</button></p>;
const Dot = ({ tone }: { tone: 'good' | 'bad' | 'off' }) => <span className={`dot ${tone}`} aria-hidden="true" />;

function OverviewTab() {
    const { data, error, reload } = useApi<Overview>('/overview', 10_000);
    if (!data) return error ? <Problem error={error} retry={reload} /> : <p className="muted">Loading…</p>;
    const { health, redis } = data;
    const failing = Object.values(health.dependencies).filter((check) => !check.ok).length;
    return <>
        {!!error && <Problem error={error} retry={reload} />}
        <p className={`status ${health.ok ? 'good' : 'bad'}`}><Dot tone={health.ok ? 'good' : 'bad'} />{health.ok ? 'Everything is working' : `${failing} ${failing === 1 ? 'check is' : 'checks are'} failing`}</p>
        <dl className="stats">
            <div><dt>People online</dt><dd>{count(data.online)}</dd></div>
            <div><dt>Rooms in use</dt><dd>{count(data.liveRooms)}</dd></div>
            <div><dt>All rooms</dt><dd>{count(data.rooms)}</dd></div>
            <div><dt>All users</dt><dd>{count(data.users)}</dd></div>
        </dl>
        <div className="columns">
            <section><h2>Health checks</h2><ul className="checks">
                {Object.entries(health.dependencies).map(([name, check]) => <li key={name}>
                    <Dot tone={check.ok ? 'good' : 'bad'} /><strong>{CHECK_NAMES[name] ?? name}</strong><span className="muted">{check.ok ? 'OK' : 'Failing'}{check.detail && `: ${check.detail}`}</span>
                </li>)}
            </ul></section>
            <section><h2>Load</h2><dl className="facts">
                <dt>Seats</dt><dd>{health.capacity ? `${health.capacity.active} of ${health.capacity.max} taken, ${health.capacity.waiting} waiting` : 'No limit set'}</dd>
                <dt>Redis memory</dt><dd>{redis ? `${megabytes(redis.usedBytes)} of ${redis.maxBytes ? megabytes(redis.maxBytes) : 'no set limit'}` : 'Unknown'}</dd>
                <dt>Code runs</dt><dd>{health.capabilities.execution === 'disabled' ? 'Turned off' : redis ? `${redis.queue.running} running, ${redis.queue.waiting} waiting, ${redis.queue.failed} abandoned` : 'Unknown'}</dd>
                <dt>AI</dt><dd>{{ live: 'On', mock: 'Simulated replies', disabled: 'Turned off' }[health.capabilities.ai] ?? health.capabilities.ai}</dd>
                <dt>This server</dt><dd>Up {duration(data.process.uptimeSeconds)}, using {megabytes(data.process.memoryBytes)}</dd>
                <dt>Version</dt><dd className="id">{health.deployment.release.slice(0, 12)}</dd>
            </dl></section>
        </div>
    </>;
}

function Search({ label, onSearch }: { label: string; onSearch: (query: string) => void }) {
    const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); onSearch(String(new FormData(event.currentTarget).get('q')).trim()); };
    return <form className="search" role="search" onSubmit={submit}><input name="q" type="search" aria-label={label} placeholder={label} onChange={(e) => { if (!e.target.value) onSearch(''); }} /><button>Search</button></form>;
}

/** A confirmation that stays open, showing the reason, if the action fails. */
function Confirm({ title, action, word, children, onConfirm, onClose }: { title: string; action: string; word?: string; children: ReactNode; onConfirm: () => Promise<void>; onClose: () => void }) {
    const ref = useRef<HTMLDialogElement>(null);
    const [typed, setTyped] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<unknown>();
    useEffect(() => { ref.current?.showModal(); }, []);
    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setBusy(true); setError(undefined);
        try { await onConfirm(); onClose(); } catch (err) { setError(err); setBusy(false); }
    };
    return <dialog ref={ref} aria-labelledby="confirm-title" onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault(); }}>
        <form onSubmit={submit}>
            <h2 id="confirm-title">{title}</h2>{children}
            {word && <label>Type <strong>{word}</strong> to confirm<input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></label>}
            {!!error && <p className="problem" role="alert">{message(error)}</p>}
            <div className="actions"><button type="button" onClick={onClose} disabled={busy}>Cancel</button><button className="danger" disabled={busy || (!!word && typed !== word)}>{busy ? 'Working…' : action}</button></div>
        </form>
    </dialog>;
}

function RoomTable({ rooms, reload, showHost }: { rooms: Room[]; reload: () => void; showHost?: boolean }) {
    const [ending, setEnding] = useState<Room>();
    return <>
        <div className="scroll"><table><thead><tr><th>Room</th>{showHost && <th>Host</th>}<th>Language</th><th>In room now</th><th>Last active</th><th><span className="hidden">Actions</span></th></tr></thead><tbody>
            {rooms.map((room) => <tr key={room.id}>
                <td><strong>{room.name}</strong><span className="id">{room.id}</span></td>
                {showHost && <td>{room.hostName || 'Unnamed'}<span className="id">{room.hostId}</span></td>}
                <td>{room.language}</td><td>{room.online === null ? 'Unknown' : `${room.online} of ${room.members}`}</td><td>{when(room.lastActive)}</td>
                <td><button className="danger" onClick={() => setEnding(room)}>End room</button></td>
            </tr>)}
        </tbody></table></div>
        {ending && <Confirm title={`End "${ending.name}"?`} action="End room" onClose={() => setEnding(undefined)}
            onConfirm={async () => { await apiFetch(`/api/admin/rooms/${encodeURIComponent(ending.id)}`, { method: 'DELETE' }); reload(); }}>
            <p>Everyone is sent out and the room's code and drawings are erased. This cannot be undone.</p>
        </Confirm>}
    </>;
}

function RoomsTab() {
    const [query, setQuery] = useState('');
    const { data, error, reload } = useApi<{ total: number; rooms: Room[] }>(`/rooms?q=${encodeURIComponent(query)}`, 15_000);
    return <>
        <Search label="Room or host name, or ID" onSearch={setQuery} />
        {!!error && <Problem error={error} retry={reload} />}
        {data ? data.rooms.length ? <><p className="muted">Showing {data.rooms.length} of {count(data.total)}</p><RoomTable rooms={data.rooms} reload={reload} showHost /></> : <p className="muted">{query ? 'No rooms match.' : 'No rooms yet.'}</p> : !error && <p className="muted">Loading…</p>}
    </>;
}

function UserPage({ id, back }: { id: string; back: () => void }) {
    const path = `/users/${encodeURIComponent(id)}`;
    const { data: user, error, reload } = useApi<UserDetail>(path);
    const [asking, setAsking] = useState<'plan' | 'delete'>();
    if (!user) return <><button onClick={back}>Back to users</button>{error ? <Problem error={error} retry={reload} /> : <p className="muted">Loading…</p>}</>;
    const other = user.plan === 'pro' ? 'free' : 'pro';
    const total = (key: 'runs' | 'aiCalls' | 'activeMinutes') => user.usage.reduce((sum, day) => sum + day[key], 0);
    const name = user.displayName || 'Unnamed';
    return <>
        <button onClick={back}>Back to users</button>
        <h2 className="name">{name} {user.admin && <span className="tag">Admin</span>}</h2>
        {!!error && <Problem error={error} retry={reload} />}
        <dl className="facts">
            <dt>User ID</dt><dd className="id">{user.userId}</dd>
            <dt>Email</dt><dd>{user.email || 'Not available'}</dd>
            <dt>Last sign-in</dt><dd>{user.lastSignInAt ? when(user.lastSignInAt) : 'Not available'}</dd>
            <dt>Online</dt><dd>{user.online === null ? 'Unknown' : user.online ? 'Yes' : 'No'}</dd>
            <dt>Plan</dt><dd>{user.plan === 'pro' ? 'Pro' : 'Free'} <button onClick={() => setAsking('plan')}>Change to {other === 'pro' ? 'Pro' : 'Free'}</button></dd>
            <dt>Last 30 days</dt><dd>{count(total('runs'))} code runs, {count(total('aiCalls'))} AI requests, {duration(total('activeMinutes') * 60)} active</dd>
        </dl>
        <h2>Rooms</h2>
        {user.rooms.length ? <RoomTable rooms={user.rooms} reload={reload} showHost /> : <p className="muted">Not in any rooms.</p>}
        <h2>Delete account</h2>
        {user.admin ? <p className="muted">Admins cannot be deleted. Remove them from ADMIN_USER_IDS on the server first.</p>
            : <><p>Erases their sign-in, profile, settings, usage, challenge work and every room they host.</p><button className="danger" onClick={() => setAsking('delete')}>Delete account</button></>}
        {asking === 'plan' && <Confirm title={`Move ${name} to ${other === 'pro' ? 'Pro' : 'Free'}?`} action="Change plan" onClose={() => setAsking(undefined)}
            onConfirm={async () => { await apiFetch(`/api/admin${path}`, { method: 'PATCH', body: JSON.stringify({ plan: other }) }); await reload(); }}>
            <p>If they are online, the room and run limits change the next time they reload.</p>
        </Confirm>}
        {asking === 'delete' && <Confirm title={`Delete ${name}'s account?`} action="Delete account" word="delete" onClose={() => setAsking(undefined)}
            onConfirm={async () => { await apiFetch(`/api/admin${path}`, { method: 'DELETE' }); back(); }}>
            <p>They are signed out immediately and rooms they host close for everyone. This cannot be undone.</p>
        </Confirm>}
    </>;
}

function UsersTab() {
    const [query, setQuery] = useState('');
    const { data, error, reload } = useApi<{ total: number; users: UserRow[] }>(`/users?q=${encodeURIComponent(query)}`);
    return <>
        <Search label={isClerkConfigured ? 'Name, email or user ID' : 'Name or user ID'} onSearch={setQuery} />
        {!!error && <Problem error={error} retry={reload} />}
        {data ? data.users.length ? <><p className="muted">Showing {data.users.length} of {count(data.total)}</p>
            <div className="scroll"><table><thead><tr><th>User</th><th>Email</th><th>Plan</th><th>Online</th></tr></thead><tbody>
                {data.users.map((user) => <tr key={user.userId}>
                    <td><a href={`#users/${encodeURIComponent(user.userId)}`}>{user.displayName || 'Unnamed'}</a> {user.admin && <span className="tag">Admin</span>}<span className="id">{user.userId}</span></td>
                    <td>{user.email || <span className="muted">Not available</span>}</td><td>{user.plan === 'pro' ? 'Pro' : 'Free'}</td>
                    <td><Dot tone={user.online ? 'good' : 'off'} />{user.online === null ? 'Unknown' : user.online ? 'Online' : 'Offline'}</td>
                </tr>)}
            </tbody></table></div></> : <p className="muted">{query ? 'No users match.' : 'No users yet.'}</p> : !error && <p className="muted">Loading…</p>}
    </>;
}

function ActivityTab() {
    const { data, error, reload } = useApi<{ entries: AuditEntry[] }>('/audit');
    if (!data) return error ? <Problem error={error} retry={reload} /> : <p className="muted">Loading…</p>;
    if (!data.entries.length) return <p className="muted">Nothing yet. Every plan change, ended room and deleted account is recorded here.</p>;
    return <div className="scroll"><table><thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Target</th><th>Result</th></tr></thead><tbody>
        {data.entries.map((entry) => <tr key={`${entry.at}${entry.target}`}>
            <td>{when(entry.at)}</td><td className="id">{entry.adminId}</td><td>{ACTIONS[entry.action] ?? entry.action}{entry.detail && <span className="muted block">{entry.detail}</span>}</td>
            <td className="id">{entry.target}</td><td>{{ done: 'Done', failed: 'Failed', started: 'Not finished' }[entry.outcome] ?? entry.outcome}</td>
        </tr>)}
    </tbody></table></div>;
}

const readHash = (): { tab: Tab; id?: string } => {
    const [tab, id] = location.hash.slice(1).split('/');
    return { tab: tab in TABS ? tab as Tab : 'overview', id: id ? decodeURIComponent(id) : undefined };
};

export function App() {
    const me = useApi<{ userId: string }>('/me');
    const [route, setRoute] = useState(readHash);
    useEffect(() => {
        const update = () => setRoute(readHash());
        addEventListener('hashchange', update);
        return () => removeEventListener('hashchange', update);
    }, []);
    const signOut = isClerkConfigured && <button onClick={() => void signOutOfProvider()}>Sign out</button>;

    if (!me.data) {
        const refused = me.error instanceof ApiError && me.error.status === 403 ? (me.error.body as { userId?: string }).userId : undefined;
        return <main className="center"><h1>CodeCollab Admin</h1>
            {refused ? <><p>This account is not an administrator. To allow it, add this ID to <code>ADMIN_USER_IDS</code> on the server and restart:</p><p className="id">{refused}</p></>
                : me.error ? <Problem error={me.error} retry={me.reload} /> : <p className="muted">Loading…</p>}
            {signOut}</main>;
    }
    return <>
        <header><h1>CodeCollab <span>Admin</span></h1>
            <nav aria-label="Sections">{(Object.keys(TABS) as Tab[]).map((tab) => <a key={tab} href={`#${tab}`} aria-current={route.tab === tab ? 'page' : undefined}>{TABS[tab]}</a>)}</nav>
            {signOut}</header>
        <main>
            {route.tab === 'overview' && <OverviewTab />}
            {route.tab === 'users' && (route.id ? <UserPage key={route.id} id={route.id} back={() => { location.hash = 'users'; }} /> : <UsersTab />)}
            {route.tab === 'rooms' && <RoomsTab />}
            {route.tab === 'activity' && <ActivityTab />}
        </main>
    </>;
}
