import type { User } from '../../../types';

interface PresenceStripProps {
    participants: User[];
    currentUserId?: string;
    surface: 'editor' | 'whiteboard';
    panelColor: string;
}

export default function PresenceStrip({ participants, currentUserId, surface, panelColor }: PresenceStripProps) {
    if (participants.length === 0) return null;

    return (
        <div className="pointer-events-none absolute right-3 top-3 z-20 flex items-center -space-x-2" aria-label={`People in the ${surface}`}>
            {participants.map((participant) => {
                const isHere = (participant.activeTab ?? 'editor') === surface;
                return (
                    <div
                        key={participant.id}
                        className={`relative h-7 w-7 rounded-full transition ${isHere ? 'opacity-100' : 'opacity-40 grayscale'}`}
                        style={{ boxShadow: `0 0 0 2px ${panelColor}, 0 0 0 3px ${participant.color ?? '#8b67e8'}` }}
                        title={`${participant.name}${participant.id === currentUserId ? ' (You)' : ''} · ${isHere ? `In ${surface}` : `In ${participant.activeTab ?? 'editor'}`}`}
                    >
                        {participant.avatar ? (
                            <img src={participant.avatar} alt="" className="h-full w-full rounded-full object-cover" />
                        ) : (
                            <span className="grid h-full w-full place-items-center rounded-full text-xs font-bold text-white" style={{ background: participant.color ?? '#8b67e8' }}>
                                {participant.name?.trim().slice(0, 1).toUpperCase() || '?'}
                            </span>
                        )}
                        <span className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ${participant.status === 'away' || participant.status === 'paused' ? 'bg-slate-400' : 'bg-emerald-400'}`} style={{ border: `1.5px solid ${panelColor}` }} aria-hidden="true" />
                    </div>
                );
            })}
        </div>
    );
}
