import { useState } from 'react';
import { Bell, Check, Code2, Moon, MousePointer2, Palette, Sun } from 'lucide-react';
import type { DashboardTheme, User, WorkspaceTheme } from '../../../types';
import { WORKSPACE_THEME_CONFIG } from '../../../constants';
import { EditorThemePreview } from '../components/EditorThemePreview';
import { RoleCursorPicker } from '../components/RoleCursorPicker';
import { useServerSettings } from '../useServerSettings';

interface AppearanceTabProps {
    user: User | null;
    updateProfile: (data: Partial<User>) => void;
    theme: Record<string, string>;
}

const DASHBOARD_THEMES: Array<{ id: DashboardTheme; label: string; description: string; icon: typeof Sun }> = [
    { id: 'Light', label: 'Light', description: 'Airy ice-blue surfaces with crisp cobalt focus.', icon: Sun },
    { id: 'Dark', label: 'Dark', description: 'Deep navy surfaces with a lower-glare Aura Fold.', icon: Moon },
];

const WORKSPACE_THEMES: WorkspaceTheme[] = ['Default', 'Obsidian Black', 'Snow White', 'Ocean'];

export const AppearanceTab = ({ user, updateProfile, theme }: AppearanceTabProps) => {
    const { settings, loading, save } = useServerSettings();
    const [saveError, setSaveError] = useState<string | null>(null);

    const persist = async (next: typeof settings) => {
        if (!(await save(next))) setSaveError('Could not save settings. Refresh and try again.');
        else setSaveError(null);
    };

    const handleAppTheme = async (dashboardTheme: DashboardTheme) => {
        const previous = user?.dashboardTheme;
        updateProfile({ dashboardTheme });
        const ok = await save({ ...settings, appearance: { ...settings.appearance, appTheme: dashboardTheme } });
        if (!ok) {
            updateProfile({ dashboardTheme: previous });
            setSaveError('Could not save settings. Refresh and try again.');
        }
    };

    const cursorMapping: Record<string, string> = {
        host: settings.appearance.myCursorColor,
        ...Object.fromEntries(settings.appearance.participantColors.map((color, index) => [`participant${index}`, color])),
    };

    if (loading) return <p className={`code-font animate-pulse text-sm ${theme.textSecondary}`}>Loading settings...</p>;

    return (
        <div className="space-y-9 pb-6">
            <div>
                <h3 className={`text-2xl font-extrabold tracking-[-0.025em] ${theme.textPrimary}`}>Appearance and room behavior</h3>
                <p className={`mt-2 text-sm ${theme.textSecondary}`}>Set the signed-in workspace to light or dark. The public landing page stays neutral.</p>
            </div>

            {saveError && <p role="alert" className="border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{saveError}</p>}

            <section aria-labelledby="app-theme-heading">
                <h4 id="app-theme-heading" className={`flex items-center gap-2 text-sm font-bold ${theme.textPrimary}`}><Palette className="h-4 w-4" /> App surface</h4>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {DASHBOARD_THEMES.map((option) => {
                        const active = (user?.dashboardTheme || 'Light') === option.id;
                        const Icon = option.icon;
                        return (
                            <button
                                type="button"
                                key={option.id}
                                aria-label={`Use ${option.label} app theme`}
                                aria-pressed={active}
                                onClick={() => { void handleAppTheme(option.id); }}
                                className={`relative min-h-36 overflow-hidden rounded-2xl border p-4 text-left transition-[border-color,transform] active:translate-y-px ${active ? theme.accentBorder : theme.cardBorder}`}
                            >
                                <span className={`mb-5 flex h-9 w-9 items-center justify-center rounded-xl ${option.id === 'Light' ? 'bg-[#e7e7ff] text-[#4e50ce]' : 'bg-[#263754] text-[#d9dcff]'}`}>
                                    <Icon className="h-4 w-4" aria-hidden="true" />
                                </span>
                                <span className={`block text-sm font-semibold ${theme.textPrimary}`}>{option.label}</span>
                                <span className={`mt-1 block max-w-[30ch] text-xs leading-5 ${theme.textSecondary}`}>{option.description}</span>
                                {active && <Check className={`absolute right-4 top-4 h-4 w-4 ${theme.accent}`} aria-label="Selected" />}
                            </button>
                        );
                    })}
                </div>
            </section>

            <section aria-labelledby="editor-theme-heading" className={`border-t pt-7 ${theme.panelBorder}`}>
                <h4 id="editor-theme-heading" className={`flex items-center gap-2 text-sm font-bold ${theme.textPrimary}`}><Code2 className="h-4 w-4" /> Editor and workspace</h4>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {WORKSPACE_THEMES.filter((option) => option in WORKSPACE_THEME_CONFIG).map((option) => (
                        <button
                            type="button"
                            key={option}
                            onClick={() => { void persist({ ...settings, appearance: { ...settings.appearance, editorTheme: option } }); }}
                            className="text-left"
                            aria-pressed={settings.appearance.editorTheme === option}
                        >
                            <EditorThemePreview theme={option} isActive={settings.appearance.editorTheme === option} themeConfig={theme} />
                        </button>
                    ))}
                </div>
            </section>

            <section aria-labelledby="cursor-heading" className={`border-t pt-7 ${theme.panelBorder}`}>
                <h4 id="cursor-heading" className={`flex items-center gap-2 text-sm font-bold ${theme.textPrimary}`}><MousePointer2 className="h-4 w-4" /> Collaboration cursors</h4>
                <p className={`mt-2 text-xs ${theme.textSecondary}`}>Each participant receives a distinct room color.</p>
                <div className="mt-4 grid gap-3 lg:grid-cols-2">
                    <RoleCursorPicker
                        label="Host"
                        role="host"
                        currentColor={settings.appearance.myCursorColor}
                        mapping={cursorMapping}
                        onUpdate={(_role: string, color: string) => { void persist({ ...settings, appearance: { ...settings.appearance, myCursorColor: color } }); }}
                        theme={theme}
                    />
                    {settings.appearance.participantColors.slice(0, 3).map((color, index) => (
                        <RoleCursorPicker
                            key={index}
                            label={`Participant ${index + 1}`}
                            role={`participant${index}`}
                            currentColor={color}
                            mapping={cursorMapping}
                            onUpdate={(_role: string, nextColor: string) => {
                                const participantColors = [...settings.appearance.participantColors];
                                participantColors[index] = nextColor;
                                void persist({ ...settings, appearance: { ...settings.appearance, participantColors } });
                            }}
                            theme={theme}
                        />
                    ))}
                </div>
            </section>

            <section aria-labelledby="room-behavior-heading" className={`border-t pt-7 ${theme.panelBorder}`}>
                <h4 id="room-behavior-heading" className={`flex items-center gap-2 text-sm font-bold ${theme.textPrimary}`}><Bell className="h-4 w-4" /> Room behavior</h4>
                <div className={`mt-4 divide-y border-y ${theme.panelBorder}`}>
                    <SettingSwitch
                        label="Notify when someone joins"
                        checked={settings.notifications.notifyOnJoin}
                        onChange={() => { void persist({ ...settings, notifications: { notifyOnJoin: !settings.notifications.notifyOnJoin } }); }}
                    />
                    <SettingSwitch
                        label="Require host approval before joining"
                        checked={settings.privacy.requireJoinApproval}
                        onChange={() => { void persist({ ...settings, privacy: { requireJoinApproval: !settings.privacy.requireJoinApproval } }); }}
                    />
                </div>
            </section>
        </div>
    );
};

const SettingSwitch = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) => (
    <div className="flex min-h-16 items-center justify-between gap-4 py-3">
        <span className="text-sm text-[var(--app-text)]">{label}</span>
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={label}
            onClick={onChange}
            className={`relative h-7 w-12 rounded-full border ${checked ? 'border-[var(--app-indigo)] bg-[var(--app-indigo)]' : 'border-[var(--app-line-strong)] bg-[var(--app-surface-raised)]'}`}
        >
            <span className={`absolute left-1 top-1 h-[18px] w-[18px] rounded-full bg-white transition-transform ${checked ? 'translate-x-5' : 'translate-x-0'}`} />
        </button>
    </div>
);
