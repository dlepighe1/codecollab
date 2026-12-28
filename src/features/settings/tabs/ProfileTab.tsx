import { useEffect, useState } from 'react';
import { Edit2, Mail, Save, UserRound, X } from 'lucide-react';
import type { User } from '../../../types';
import { apiFetch } from '../../../lib/api';

interface ProfileTabProps {
    user: User | null;
    updateProfile: (data: Partial<User>) => void;
    theme: Record<string, string>;
}

export const ProfileTab = ({ user, updateProfile, theme }: ProfileTabProps) => {
    const [name, setName] = useState(user?.name || '');
    const [isEditing, setIsEditing] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [message, setMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

    useEffect(() => { setName(user?.name || ''); }, [user?.name]);

    const handleSave = async () => {
        const nextName = name.trim();
        if (!nextName) return;
        setIsSaving(true);
        setMessage(null);
        try {
            await apiFetch('/api/profile', { method: 'PUT', body: JSON.stringify({ displayName: nextName }) });
            updateProfile({ name: nextName });
            setIsEditing(false);
            setMessage({ type: 'success', text: 'Profile saved.' });
        } catch {
            setMessage({ type: 'error', text: 'Could not save your profile. Try again.' });
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div>
            <h3 className={`text-2xl font-extrabold tracking-[-0.025em] ${theme.textPrimary}`}>Profile</h3>
            <p className={`mt-2 text-sm ${theme.textSecondary}`}>Your display name appears in rooms and cursor labels.</p>

            {message && (
                <p role="status" className={`mt-5 border px-3 py-2 text-sm ${message.type === 'error' ? 'border-red-500/30 bg-red-500/10 text-red-300' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'}`}>
                    {message.text}
                </p>
            )}

            <div className="mt-8 grid gap-6">
                <div className={`flex items-center gap-4 border-b pb-6 ${theme.panelBorder}`}>
                    {user?.avatar ? (
                        <img src={user.avatar} alt="" className={`h-16 w-16 rounded-2xl border object-cover ${theme.panelBorder}`} />
                    ) : (
                        <span className={`flex h-16 w-16 items-center justify-center rounded-2xl border ${theme.cardBg} ${theme.panelBorder}`}>
                            <UserRound className={`h-6 w-6 ${theme.textSecondary}`} />
                        </span>
                    )}
                    <div className="min-w-0">
                        <p className={`truncate font-semibold ${theme.textPrimary}`}>{user?.name || 'Developer'}</p>
                        <p className={`code-font mt-1 truncate text-xs ${theme.textSecondary}`}>@{user?.username || 'user'}</p>
                    </div>
                </div>

                <div>
                    <label htmlFor="profile-display-name" className={`mb-2 block text-sm font-semibold ${theme.textPrimary}`}>Display name</label>
                    <input
                        id="profile-display-name"
                        type="text"
                        maxLength={60}
                        value={name}
                        disabled={!isEditing || isSaving}
                        onChange={(event) => setName(event.target.value)}
                        className={`min-h-12 w-full rounded-xl border px-3 outline-none disabled:cursor-not-allowed disabled:opacity-65 ${theme.inputBg} ${theme.inputBorder} ${theme.inputText}`}
                    />
                </div>

                <div>
                    <span className={`mb-2 block text-sm font-semibold ${theme.textPrimary}`}>Email</span>
                    <div className={`flex min-h-12 items-center gap-3 rounded-xl border px-3 ${theme.inputBg} ${theme.panelBorder} ${theme.textSecondary}`}>
                        <Mail className="h-4 w-4 shrink-0" />
                        <span className="truncate">{user?.email || 'Not available'}</span>
                    </div>
                </div>

                <div className={`flex justify-end border-t pt-5 ${theme.panelBorder}`}>
                    {isEditing ? (
                        <div className="flex w-full gap-2 sm:w-auto">
                            <button type="button" onClick={() => { setName(user?.name || ''); setIsEditing(false); }} className={`flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold ${theme.buttonSecondary}`}>
                                <X className="h-4 w-4" /> Cancel
                            </button>
                            <button type="button" onClick={handleSave} disabled={isSaving || !name.trim()} className={`flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold disabled:opacity-50 ${theme.buttonPrimary}`}>
                                <Save className="h-4 w-4" /> {isSaving ? 'Saving' : 'Save'}
                            </button>
                        </div>
                    ) : (
                        <button type="button" onClick={() => setIsEditing(true)} className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold sm:w-auto ${theme.buttonSecondary}`}>
                            <Edit2 className="h-4 w-4" /> Edit profile
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
};
