import { useEffect, useMemo, useState } from 'react';
import { Bell, Check, ChevronRight, Clock3, Code2, CreditCard, Gauge, LogOut, Mail, Moon, Save, ShieldCheck, Sun, UserRound } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AppLayout } from '../../components/ui/Layout';
import { ApiError, apiFetch } from '../../lib/api';
import type { DashboardTheme } from '../../types';
import { useAuth } from '../auth/hooks/useAuth';
import { useServerSettings } from '../settings/useServerSettings';

type AccountTab = 'profile' | 'usage' | 'billing';
interface UsageRow { date: string; runs: number; aiCalls: number; activeMinutes: number }

const navItems: Array<{ id: AccountTab; label: string; icon: typeof UserRound }> = [
    { id: 'profile', label: 'Profile', icon: UserRound },
    { id: 'usage', label: 'Usage', icon: Gauge },
    { id: 'billing', label: 'Billing', icon: CreditCard },
];

const formatMinutes = (minutes: number) => `${Math.floor(minutes / 60)}h ${minutes % 60}m`;

export const AccountPage = () => {
    const { user, updateProfile, logout } = useAuth();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const requestedTab = searchParams.get('tab');
    const activeTab: AccountTab = requestedTab === 'usage' || requestedTab === 'billing' ? requestedTab : 'profile';
    const { settings, loading: settingsLoading, save } = useServerSettings();
    const [name, setName] = useState(user?.name || '');
    const [avatar, setAvatar] = useState(user?.avatar || '');
    const [profileStatus, setProfileStatus] = useState<string | null>(null);
    const [savingProfile, setSavingProfile] = useState(false);
    const [settingsError, setSettingsError] = useState<string | null>(null);
    const [usage, setUsage] = useState<UsageRow[]>([]);
    const [usageState, setUsageState] = useState<'loading' | 'ready' | 'error'>('loading');

    useEffect(() => { setName(user?.name || ''); setAvatar(user?.avatar || ''); }, [user?.avatar, user?.name]);
    useEffect(() => {
        let cancelled = false;
        apiFetch<UsageRow[]>('/api/usage?days=30').then((rows) => { if (!cancelled) { setUsage(rows); setUsageState('ready'); } }).catch(() => { if (!cancelled) setUsageState('error'); });
        return () => { cancelled = true; };
    }, []);

    const usageTotals = useMemo(() => usage.reduce((total, row) => ({ runs: total.runs + row.runs, aiCalls: total.aiCalls + row.aiCalls, activeMinutes: total.activeMinutes + row.activeMinutes }), { runs: 0, aiCalls: 0, activeMinutes: 0 }), [usage]);
    const initials = user?.name?.split(' ').filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'U';

    const selectTab = (tab: AccountTab) => setSearchParams(tab === 'profile' ? {} : { tab });

    const saveProfile = async () => {
        if (!name.trim()) return;
        setSavingProfile(true);
        setProfileStatus(null);
        try {
            await apiFetch('/api/profile', { method: 'PUT', body: JSON.stringify({ displayName: name.trim(), avatar: avatar.trim() }) });
            updateProfile({ name: name.trim(), avatar: avatar.trim() });
            setProfileStatus('Saved');
        } catch (error) { setProfileStatus(error instanceof ApiError && error.status === 400 ? error.message : 'Could not save. Try again.'); }
        finally { setSavingProfile(false); }
    };

    const updateTheme = async (dashboardTheme: DashboardTheme) => {
        const previous = user?.dashboardTheme || 'Light';
        updateProfile({ dashboardTheme });
        const ok = await save({ ...settings, appearance: { ...settings.appearance, appTheme: dashboardTheme } });
        if (!ok) { updateProfile({ dashboardTheme: previous }); setSettingsError('Theme could not be saved. Refresh and try again.'); }
        else setSettingsError(null);
    };

    const updateRoomSetting = async (next: typeof settings) => {
        if (!(await save(next))) setSettingsError('Preference could not be saved. Refresh and try again.');
        else setSettingsError(null);
    };

    return (
        <AppLayout>
            <div className="account-page flex-1 overflow-y-auto">
                <div className="account-aura" aria-hidden="true" />
                <div className="account-shell">
                    <div className="account-console">
                        <aside className="account-rail" aria-label="Account settings">
                            <h2 className="account-rail-title">Account</h2>
                            <nav>
                                {navItems.map((item) => { const Icon = item.icon; return <button type="button" key={item.id} className={activeTab === item.id ? 'is-active' : ''} onClick={() => selectTab(item.id)}><Icon aria-hidden="true" />{item.label}<ChevronRight aria-hidden="true" /></button>; })}
                            </nav>
                            <button type="button" className="account-logout" onClick={() => { logout(); navigate('/'); }}><LogOut aria-hidden="true" /> Log out</button>
                        </aside>

                        <main className="account-content" id="account-content">
                            {activeTab === 'profile' && (
                                <div className="account-section-stack">
                                    <header className="account-page-heading"><p>Account console</p><h1>Profile</h1><span>Manage your identity and signed-in workspace preferences.</span></header>

                                    <section className="account-card identity-card" aria-labelledby="identity-heading">
                                        <div className="account-card-heading"><div><h2 id="identity-heading">Identity</h2><p>This is how teammates see you in a room.</p></div>{profileStatus && <span role="status">{profileStatus}</span>}</div>
                                        <div className="profile-avatar-row">
                                            {avatar ? <img src={avatar} alt="Profile preview" /> : <span>{initials}</span>}
                                            <div><strong>{user?.name}</strong><small>@{user?.username}</small></div>
                                        </div>
                                        <div className="account-form-grid">
                                            <label><span>Display name</span><input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} /></label>
                                            <label><span>Avatar URL <small>Optional</small></span><input value={avatar} onChange={(event) => setAvatar(event.target.value)} placeholder="https://…" /></label>
                                            <label className="full"><span>Email</span><div className="readonly-field"><Mail aria-hidden="true" />{user?.email || 'Not available'}</div></label>
                                        </div>
                                        <div className="account-card-actions"><button type="button" onClick={saveProfile} disabled={savingProfile || !name.trim()} className="primary-action"><Save aria-hidden="true" />{savingProfile ? 'Saving…' : 'Save profile'}</button></div>
                                    </section>

                                    <section className="account-card" aria-labelledby="preferences-heading">
                                        <div className="account-card-heading"><div><h2 id="preferences-heading">Workspace preferences</h2><p>These settings apply after sign-in. The landing page stays neutral.</p></div></div>
                                        {settingsError && <p className="account-error" role="alert">{settingsError}</p>}
                                        {settingsLoading ? <p className="account-loading">Loading preferences…</p> : <>
                                            <div className="theme-choice-row">
                                                {(['Light', 'Dark'] as DashboardTheme[]).map((theme) => <button type="button" key={theme} aria-pressed={(user?.dashboardTheme || 'Light') === theme} onClick={() => { void updateTheme(theme); }} className={(user?.dashboardTheme || 'Light') === theme ? 'is-active' : ''}>{theme === 'Light' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}<span><strong>{theme}</strong><small>{theme === 'Light' ? 'Crisp and airy' : 'Low-glare navy'}</small></span>{(user?.dashboardTheme || 'Light') === theme && <Check aria-label="Selected" />}</button>)}
                                            </div>
                                            <div className="setting-rows">
                                                <SettingToggle label="Notify when someone joins" description="Show a room alert for new participants." checked={settings.notifications.notifyOnJoin} onChange={() => { void updateRoomSetting({ ...settings, notifications: { notifyOnJoin: !settings.notifications.notifyOnJoin } }); }} icon={Bell} />
                                                <SettingToggle label="Require join approval" description="Let the room host approve participants before entry." checked={settings.privacy.requireJoinApproval} onChange={() => { void updateRoomSetting({ ...settings, privacy: { requireJoinApproval: !settings.privacy.requireJoinApproval } }); }} icon={ShieldCheck} />
                                            </div>
                                        </>}
                                    </section>

                                    <section className="account-card security-card"><div className="account-card-heading"><div><h2>Security</h2><p>Authentication and account access.</p></div><ShieldCheck aria-hidden="true" /></div><div className="security-row"><span>Password and sign-in</span><strong>Managed by your authentication provider</strong></div></section>
                                    <section className="account-card danger-card"><div className="account-card-heading"><div><h2>Danger zone</h2><p>Permanent account actions require an administrator in this release.</p></div></div><div className="danger-row"><div><strong>Delete account</strong><p>Self-service deletion is not connected yet. No data will be removed from this screen.</p></div><button type="button" disabled>Unavailable</button></div></section>
                                </div>
                            )}

                            {activeTab === 'usage' && (
                                <div className="account-section-stack">
                                    <header className="account-page-heading"><p>Account console</p><h1>Usage</h1><span>Your real activity from the last 30 days.</span></header>
                                    <section className="account-card usage-card">
                                        {usageState === 'loading' ? <p className="account-loading">Loading usage…</p> : usageState === 'error' ? <div className="usage-empty"><Gauge aria-hidden="true" /><h2>Usage is unavailable</h2><p>The server could not load your activity right now.</p></div> : <>
                                            <UsageRow icon={Code2} label="Code executions" value={String(usageTotals.runs)} detail="Runs recorded by your workspace" />
                                            <UsageRow icon={Clock3} label="Active workspace minutes" value={formatMinutes(usageTotals.activeMinutes)} detail="Minutes with foreground activity; sampled, not a timesheet" />
                                            <UsageRow icon={Gauge} label="AI requests" value={String(usageTotals.aiCalls)} detail="Provider-backed requests" />
                                        </>}
                                    </section>
                                    <section className="account-card"><div className="account-card-heading"><div><h2>Challenge activity</h2><p>Challenge completion will be summarized here as you solve problems.</p></div></div><p className="progress-empty">No challenge completion has been recorded yet.</p></section>
                                </div>
                            )}

                            {activeTab === 'billing' && (
                                <div className="account-section-stack">
                                    <header className="account-page-heading"><p>Account console</p><h1>Billing</h1><span>Plan and payment status for this workspace.</span></header>
                                    <section className="account-card billing-card">
                                        <div className="billing-mark"><CreditCard aria-hidden="true" /></div><div><p>Current plan</p><h2>{user?.tier || 'Free'}</h2><span>Billing is not connected in this release. There is no saved payment method, invoice, or pending charge.</span></div>
                                    </section>
                                    <section className="account-card"><div className="account-card-heading"><div><h2>Payments</h2><p>Payment management will appear here after a billing provider is configured.</p></div></div><div className="billing-empty"><ShieldCheck aria-hidden="true" /><div><strong>No billing data stored</strong><p>CodeCollab does not currently collect payment information.</p></div></div></section>
                                </div>
                            )}
                        </main>
                    </div>
                </div>
            </div>
        </AppLayout>
    );
};

const SettingToggle = ({ label, description, checked, onChange, icon: Icon }: { label: string; description: string; checked: boolean; onChange: () => void; icon: typeof Bell }) => (
    <div className="account-setting-row"><span className="setting-row-icon"><Icon aria-hidden="true" /></span><span><strong>{label}</strong><small>{description}</small></span><button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={onChange} className={`account-switch ${checked ? 'is-on' : ''}`}><i /></button></div>
);

const UsageRow = ({ icon: Icon, label, value, detail }: { icon: typeof Code2; label: string; value: string; detail: string }) => (
    <div className="usage-row"><span><Icon aria-hidden="true" /></span><div><strong>{label}</strong><small>{detail}</small></div><b>{value}</b></div>
);
