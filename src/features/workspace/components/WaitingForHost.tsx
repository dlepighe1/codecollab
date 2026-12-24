import React from 'react';
import { useNavigate } from 'react-router-dom';

interface WaitingForHostProps {
    denied?: boolean;
    reason?: string;
}

// Rendered in place of the entire workspace body while a joiner is pending/denied —
// no editor/file-tree chrome should be visible before the host admits them.
export function WaitingForHost({ denied, reason }: WaitingForHostProps) {
    const navigate = useNavigate();
    return (
        <div className="fixed inset-0 flex flex-col items-center justify-center gap-3 text-center bg-[#0b1120] text-white">
            {denied ? (
                <>
                    <p className="text-lg font-semibold">You weren't let in</p>
                    <p className="text-sm opacity-70">{reason}</p>
                    <button
                        onClick={() => navigate('/dashboard')}
                        className="mt-2 px-4 py-2 rounded-lg text-sm font-semibold bg-white/10 hover:bg-white/20 transition"
                    >
                        Back to dashboard
                    </button>
                </>
            ) : (
                <>
                    <div className="animate-spin h-6 w-6 border-2 border-current border-t-transparent rounded-full" />
                    <p className="text-lg font-semibold">Waiting for the host to let you in…</p>
                    <p className="text-sm opacity-70">This times out after a minute.</p>
                </>
            )}
        </div>
    );
}
