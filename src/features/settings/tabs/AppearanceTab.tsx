import React, { useEffect, useState } from 'react';
import { Palette, Code2, MousePointer2, Bell, Check } from 'lucide-react';
import { WorkspaceTheme } from '../../../types';
import { WORKSPACE_THEME_CONFIG } from '../../../constants';
import { THEME_STYLES } from '../constants/themeStyles';
import { RoleCursorPicker } from '../components/RoleCursorPicker';
import { EditorThemePreview } from '../components/EditorThemePreview';
import { useServerSettings } from '../useServerSettings';

export const AppearanceTab = ({ user, updateProfile, theme, themeName }: any) => {
    const prefs = user?.preferences;
    const dashboardThemes = Object.keys(THEME_STYLES);
    const workspaceThemes = Object.keys(WORKSPACE_THEME_CONFIG) as WorkspaceTheme[];
    const isVector = themeName === 'Vector';

    const { settings, save } = useServerSettings();
    const [saveError, setSaveError] = useState<string | null>(null);

    // Transient error banner — clears itself so it doesn't linger indefinitely.
    useEffect(() => {
        if (!saveError) return;
        const t = setTimeout(() => setSaveError(null), 4000);
        return () => clearTimeout(t);
    }, [saveError]);

    const persistAppearance = async (partial: Partial<typeof settings.appearance>) => {
        const ok = await save({ ...settings, appearance: { ...settings.appearance, ...partial } });
        if (!ok) setSaveError('Could not save appearance settings. Please try again.');
    };

    const persistNotifications = async (partial: Partial<typeof settings.notifications>) => {
        const ok = await save({ ...settings, notifications: { ...settings.notifications, ...partial } });
        if (!ok) setSaveError('Could not save notification settings. Please try again.');
    };

    const persistPrivacy = async (partial: Partial<typeof settings.privacy>) => {
        const ok = await save({ ...settings, privacy: { ...settings.privacy, ...partial } });
        if (!ok) setSaveError('Could not save privacy settings. Please try again.');
    };

    // Dashboard chrome theme is still read app-wide (Layout, Dashboard, this
    // page) from AuthContext's user.dashboardTheme via localStorage — keep
    // writing it there for that live visual effect, while also persisting the
    // choice through /api/settings so it round-trips across reloads/devices.
    const handleAppThemeSelect = (t: string) => {
        updateProfile({ dashboardTheme: t });
        void persistAppearance({ appTheme: t });
    };

    const handleEditorThemeSelect = (t: WorkspaceTheme) => {
        void persistAppearance({ editorTheme: t });
    };

    const handleMyCursorColorChange = (color: string) => {
        void persistAppearance({ myCursorColor: color });
    };

    const handleParticipantColorChange = (index: number, color: string) => {
        const next = [...settings.appearance.participantColors];
        next[index] = color;
        void persistAppearance({ participantColors: next });
    };

    const toggleNotification = (key: string) => {
        if (key === 'joinRoom') {
            void persistNotifications({ notifyOnJoin: !settings.notifications.notifyOnJoin });
            return;
        }
        if (key === 'hostAccept') {
            void persistPrivacy({ requireJoinApproval: !settings.privacy.requireJoinApproval });
            return;
        }
        // runCode / typingIndicators stay local-only (not part of the server settings shape yet).
        updateProfile({
            preferences: {
                ...prefs,
                notifications: {
                    ...prefs.notifications,
                    [key]: !prefs.notifications[key]
                }
            }
        });
    };

    // Full set of colors currently in play across host + participants, used by
    // RoleCursorPicker to grey out colors already assigned elsewhere.
    const cursorMapping: Record<string, string> = {
        host: settings.appearance.myCursorColor,
        ...Object.fromEntries(settings.appearance.participantColors.map((c, i) => [`participant${i}`, c])),
    };

    const notificationToggles = [
        { key: 'joinRoom', label: 'Notify when someone joins my room', checked: settings.notifications.notifyOnJoin },
        { key: 'runCode', label: 'Notify on code execution', checked: !!prefs?.notifications?.runCode },
        { key: 'typingIndicators', label: 'Show typing indicators', checked: !!prefs?.notifications?.typingIndicators },
        { key: 'hostAccept', label: 'Wait for host to accept (Security)', checked: settings.privacy.requireJoinApproval },
    ];

    return (
        <div className="space-y-8 animate-fade-in pb-12">
            <div>
                <h3 className={`text-2xl font-bold mb-2 ${theme.textPrimary}`}>Appearance</h3>
                <p className={`text-sm ${theme.textSecondary}`}>Customize the look and feel of your dashboard.</p>
            </div>

            {saveError && (
                <div className="text-xs font-medium text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                    {saveError}
                </div>
            )}

            {/* Dashboard Theme */}
            <div className="space-y-4">
                <h4 className={`text-sm font-bold flex items-center gap-2 ${theme.textPrimary}`}><Palette className="w-4 h-4"/> Dashboard Theme</h4>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {dashboardThemes.map((t) => {
                        let gradient = 'from-slate-700 to-slate-900';
                        if (t === 'BlueSky') gradient = 'from-sky-400 via-cyan-200 to-white';
                        else if (t === 'Galaxy') gradient = 'from-purple-900 to-black';
                        else if (t === 'Ocean') gradient = 'from-cyan-900 to-slate-900';
                        else if (t === 'Nebula') gradient = 'from-fuchsia-900 to-purple-900';
                        else if (t === 'Vector') gradient = 'from-zinc-800 to-zinc-950';

                        const isActive = user?.dashboardTheme === t;

                        return (
                            <button
                                key={t}
                                onClick={() => handleAppThemeSelect(t)}
                                className={`relative h-28 rounded-xl border-2 transition-all overflow-hidden group text-left ${isActive ? 'border-blue-500 ring-2 ring-blue-500/20 shadow-xl' : `${theme.cardBorder} hover:border-white/20 opacity-80 hover:opacity-100`}`}
                            >
                                <div className={`absolute inset-0 bg-gradient-to-br ${gradient}`} />
                                {isActive && (
                                    <div className="absolute top-2 right-2 bg-blue-500 text-white p-1 rounded-full shadow-lg z-10">
                                        <Check className="w-3 h-3" />
                                    </div>
                                )}
                                <div className="absolute bottom-0 left-0 right-0 p-3 bg-black/20 backdrop-blur-sm z-10">
                                    <span className={`text-xs font-bold ${t === 'BlueSky' ? 'text-slate-900' : 'text-white'}`}>{t}</span>
                                </div>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Editor Theme */}
            <div className={`space-y-4 pt-6 border-t ${theme.panelBorder}`}>
                <label className={`text-sm font-bold flex items-center gap-2 ${theme.textPrimary}`}><Code2 className="w-4 h-4"/> Editor & Workspace Theme</label>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {workspaceThemes.map(t => (
                        <button key={t} onClick={() => handleEditorThemeSelect(t)} className="block w-full text-left">
                            <EditorThemePreview theme={t} isActive={settings.appearance.editorTheme === t} themeConfig={theme} />
                        </button>
                    ))}
                </div>
            </div>

            {/* Cursor Mapping */}
            <div className={`space-y-4 pt-6 border-t ${theme.panelBorder}`}>
                <label className={`text-sm font-bold flex items-center gap-2 ${theme.textPrimary}`}><MousePointer2 className="w-4 h-4"/> Collaboration Cursors</label>
                <p className={`text-xs mb-4 ${theme.textSecondary}`}>Assign unique colors to identify roles in your collaborative sessions.</p>

                <div className="grid lg:grid-cols-2 gap-4">
                    <RoleCursorPicker
                        label="Host (You)"
                        role="host"
                        currentColor={settings.appearance.myCursorColor}
                        mapping={cursorMapping}
                        onUpdate={(_role: string, color: string) => handleMyCursorColorChange(color)}
                        theme={theme}
                    />
                    {settings.appearance.participantColors.map((color, index) => (
                        <RoleCursorPicker
                            key={index}
                            label={`Participant ${index + 1}`}
                            role={`participant${index}`}
                            currentColor={color}
                            mapping={cursorMapping}
                            onUpdate={(_role: string, newColor: string) => handleParticipantColorChange(index, newColor)}
                            theme={theme}
                        />
                    ))}
                </div>
            </div>

            {/* Toggles */}
            <div className={`space-y-4 pt-6 border-t ${theme.panelBorder}`}>
                <label className={`text-sm font-bold flex items-center gap-2 ${theme.textPrimary}`}><Bell className="w-4 h-4"/> Notifications & Privacy</label>
                <div className="grid md:grid-cols-2 gap-4">
                    {notificationToggles.map(item => (
                        <div key={item.key} className={`flex items-center justify-between p-4 rounded-xl border ${theme.cardBg} ${theme.cardBorder}`}>
                            <span className={`text-sm ${theme.textSecondary}`}>{item.label}</span>
                            <button
                                onClick={() => toggleNotification(item.key)}
                                className={`w-11 h-6 rounded-full p-1 transition-colors ${item.checked ? theme.accentBg : 'bg-slate-500/30'}`}
                            >
                                <div className={`w-4 h-4 rounded-full shadow-sm transition-transform ${item.checked ? 'translate-x-5' : ''} ${isVector && item.checked ? 'bg-black' : 'bg-white'}`} />
                            </button>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
};
