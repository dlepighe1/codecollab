import { useState } from 'react';
import { LogOut, Palette, User, X } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { useAuth } from '../auth/hooks/useAuth';
import { THEME_STYLES } from './constants/themeStyles';
import { AppearanceTab } from './tabs/AppearanceTab';
import { ProfileTab } from './tabs/ProfileTab';
import { normalizeAppTheme } from '../../lib/appTheme';

interface SettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
}

const MENU_ITEMS = [
    { id: 'profile', label: 'Profile', icon: User },
    { id: 'appearance', label: 'Appearance', icon: Palette },
] as const;

type TabId = typeof MENU_ITEMS[number]['id'];

export const SettingsModal = ({ isOpen, onClose }: SettingsModalProps) => {
    const { user, updateProfile, logout } = useAuth();
    const [activeTab, setActiveTab] = useState<TabId>('profile');
    const themeName = normalizeAppTheme(user?.dashboardTheme);
    const theme = THEME_STYLES[themeName];

    const handleLogout = () => {
        logout();
        onClose();
    };

    return (
        <Modal isOpen={isOpen} onClose={onClose} maxWidth="max-w-4xl" ariaLabelledBy="settings-title">
            <div className={`flex max-h-[min(760px,88dvh)] flex-col overflow-hidden rounded-2xl border shadow-[var(--app-card-shadow)] ${theme.panelBg} ${theme.panelBorder} sm:flex-row`}>
                <aside className={`shrink-0 border-b ${theme.panelBorder} ${theme.cardBg} sm:w-52 sm:border-b-0 sm:border-r`}>
                    <div className="flex items-center justify-between px-4 pt-4 sm:block sm:pt-5">
                        <h2 id="settings-title" className={`text-base font-semibold ${theme.textPrimary}`}>Settings</h2>
                        <button type="button" onClick={onClose} aria-label="Close settings" className="min-h-11 min-w-11 p-2 sm:hidden">
                            <X className="h-4 w-4" />
                        </button>
                    </div>
                    <nav aria-label="Settings sections" className="flex gap-1 overflow-x-auto px-2 pb-3 pt-3 sm:block sm:space-y-1 sm:overflow-visible">
                        {MENU_ITEMS.map((item) => {
                            const Icon = item.icon;
                            const isActive = activeTab === item.id;
                            return (
                                <button
                                    type="button"
                                    key={item.id}
                                    aria-label={`${item.label} settings`}
                                    aria-current={isActive ? 'page' : undefined}
                                    onClick={() => setActiveTab(item.id)}
                                    className={`flex min-h-11 shrink-0 items-center gap-2.5 px-3 text-sm font-medium transition-[background-color,color] active:translate-y-px sm:w-full ${isActive ? theme.activeItem : theme.inactiveItem}`}
                                >
                                    <Icon className="h-4 w-4" aria-hidden="true" />
                                    {item.label}
                                </button>
                            );
                        })}
                    </nav>
                    <div className={`hidden border-t p-2 ${theme.panelBorder} sm:block`}>
                        <button type="button" onClick={handleLogout} className="flex min-h-11 w-full items-center gap-2.5 px-3 text-sm font-medium text-red-400 hover:bg-red-500/10">
                            <LogOut className="h-4 w-4" aria-hidden="true" />
                            Sign out
                        </button>
                    </div>
                </aside>

                <div className="relative min-h-0 flex-1 overflow-y-auto">
                    <button type="button" onClick={onClose} aria-label="Close settings" className={`absolute right-3 top-3 z-10 hidden min-h-11 min-w-11 items-center justify-center ${theme.inactiveItem} sm:flex`}>
                        <X className="h-4 w-4" />
                    </button>
                    <div className="min-h-full p-5 sm:p-7">
                        {activeTab === 'profile'
                            ? <ProfileTab user={user} updateProfile={updateProfile} theme={theme} />
                            : <AppearanceTab user={user} updateProfile={updateProfile} theme={theme} />}
                    </div>
                    <div className={`border-t p-3 ${theme.panelBorder} sm:hidden`}>
                        <button type="button" onClick={handleLogout} className="flex min-h-11 w-full items-center justify-center gap-2 text-sm font-medium text-red-400">
                            <LogOut className="h-4 w-4" aria-hidden="true" />
                            Sign out
                        </button>
                    </div>
                </div>
            </div>
        </Modal>
    );
};
