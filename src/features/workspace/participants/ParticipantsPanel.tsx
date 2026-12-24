import { useEffect, useRef, useState } from 'react';
import { Crown, Eye, Plus, UserMinus } from 'lucide-react';
import { WORKSPACE_THEME_CONFIG } from '../../../constants';
import type { User, WorkspaceTheme } from '../../../types';

type ThemeConfig = (typeof WORKSPACE_THEME_CONFIG)[WorkspaceTheme];

interface ParticipantsPanelProps {
    themeConfig: ThemeConfig;
    onInvite: () => void;
    participants: User[];
    currentUserId: string | undefined;
    hostId: string | null;
    onKick: (userId: string) => void;
    onFollow: (userId: string) => void;
}

function Avatar({ participant, size, borderColor }: { participant: User; size: 'small' | 'large'; borderColor: string }) {
    const dimensions = size === 'small' ? 'h-8 w-8' : 'h-10 w-10';
    return (
        <div className={`relative shrink-0 ${dimensions}`}>
            {participant.avatar ? (
                <img src={participant.avatar} alt="" className={`${dimensions} rounded-full border-2 object-cover`} style={{ borderColor }} />
            ) : (
                <span className={`grid ${dimensions} place-items-center rounded-full border-2 text-xs font-bold text-white`} style={{ background: participant.color ?? '#8b67e8', borderColor }}>
                    {participant.name?.trim().slice(0, 1).toUpperCase() || '?'}
                </span>
            )}
            <span
                className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 ${participant.status === 'away' || participant.status === 'paused' ? 'bg-slate-400' : 'bg-emerald-500'}`}
                style={{ borderColor }}
                aria-hidden="true"
            />
        </div>
    );
}

const ParticipantsPanel = ({ themeConfig, onInvite, participants, currentUserId, hostId, onKick, onFollow }: ParticipantsPanelProps) => {
    const [isOpen, setIsOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) setIsOpen(false);
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    return (
        <div className="relative" ref={dropdownRef}>
            <div className="flex items-center gap-2">
                <button
                    onClick={() => setIsOpen((open) => !open)}
                    className="flex min-h-11 -space-x-2 items-center rounded-xl px-1 transition hover:opacity-80"
                    aria-label={`Show ${participants.length} room ${participants.length === 1 ? 'participant' : 'participants'}`}
                    aria-expanded={isOpen}
                >
                    {participants.slice(0, 4).map((participant) => (
                        <div key={participant.id} title={`${participant.name}${participant.id === currentUserId ? ' (You)' : ''}`}>
                            <Avatar participant={participant} size="small" borderColor={themeConfig.ui.menuBg} />
                        </div>
                    ))}
                    {participants.length > 4 && (
                        <span className="grid h-8 w-8 place-items-center rounded-full border-2 bg-slate-700 text-xs font-bold text-white" style={{ borderColor: themeConfig.ui.menuBg }}>
                            +{participants.length - 4}
                        </span>
                    )}
                </button>
                <button
                    onClick={onInvite}
                    className="grid h-11 w-11 place-items-center rounded-full border-2 text-white shadow-lg transition hover:scale-105"
                    style={{ backgroundColor: themeConfig.ui.accent, borderColor: themeConfig.ui.menuBg }}
                    aria-label="Invite people"
                >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
            </div>

            {isOpen && (
                <div className="animate-fade-in absolute right-0 top-full z-50 mt-2 w-72 rounded-xl border p-2 shadow-2xl" style={{ backgroundColor: themeConfig.ui.menuBg, borderColor: themeConfig.ui.border, color: themeConfig.ui.text }}>
                    <div className="mb-1 border-b px-2 py-2" style={{ borderColor: themeConfig.ui.border }}>
                        <h2 className="text-xs font-bold uppercase tracking-wider opacity-60">Room participants</h2>
                        <p className="mt-1 text-xs opacity-45">Live location and availability</p>
                    </div>
                    <div className="custom-scrollbar mt-1 max-h-80 space-y-1 overflow-y-auto">
                        {participants.map((participant) => {
                            const isCurrent = participant.id === currentUserId;
                            const isHost = participant.id === hostId;
                            const isAway = participant.status === 'away' || participant.status === 'paused';
                            return (
                                <div key={participant.id} className={`group flex items-center justify-between rounded-lg p-2.5 hover:bg-white/5 ${isAway ? 'opacity-60' : ''}`}>
                                    <div className="flex min-w-0 items-center gap-3">
                                        <Avatar participant={participant} size="large" borderColor={isHost ? '#8b67e8' : themeConfig.ui.menuBg} />
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-1.5 text-sm font-bold leading-none">
                                                <span className="truncate">{participant.name}{isCurrent ? ' (You)' : ''}</span>
                                                {isHost && <Crown className="h-3.5 w-3.5 shrink-0 text-yellow-500" aria-label="Host" />}
                                                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: participant.color ?? '#8b67e8' }} aria-hidden="true" />
                                            </div>
                                            <div className="mt-1 flex items-center gap-1.5 truncate text-xs opacity-60">
                                                {isAway ? 'Away' : 'Active'} <span aria-hidden="true">·</span> <span className="capitalize">{participant.activeTab || 'editor'}</span>
                                            </div>
                                        </div>
                                    </div>
                                    {!isCurrent && (
                                        <div className="flex gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                                            {!isAway && (
                                                <button onClick={() => onFollow(participant.id)} className="rounded-lg p-2 text-blue-400 transition hover:bg-blue-500/20" aria-label={`Follow ${participant.name}`}>
                                                    <Eye className="h-4 w-4" aria-hidden="true" />
                                                </button>
                                            )}
                                            {currentUserId === hostId && (
                                                <button onClick={() => onKick(participant.id)} className="rounded-lg p-2 text-red-400 transition hover:bg-red-500/20" aria-label={`Remove ${participant.name}`}>
                                                    <UserMinus className="h-4 w-4" aria-hidden="true" />
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};

export default ParticipantsPanel;
