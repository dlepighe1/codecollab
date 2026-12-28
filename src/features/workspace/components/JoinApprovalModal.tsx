import React from 'react';
import { UserPlus } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import type { JoinRequest } from '../hooks/useJoinApproval';

interface JoinApprovalModalProps {
    request: JoinRequest;
    onRespond: (userId: string, approve: boolean) => void;
}

// src/components/ui/Modal.tsx only supplies the backdrop/positioning shell (isOpen,
// onClose, maxWidth, children) — no title/footer slots — so the panel chrome below
// mirrors the dark-glass card style other workspace modals (InviteModal) already use.
export function JoinApprovalModal({ request, onRespond }: JoinApprovalModalProps) {
    return (
        // Escape/backdrop-dismiss is a no-op — only the explicit Deny button below denies
        // a request. Dismissing the modal without a decision leaves the request queued.
        <Modal isOpen onClose={() => {}} maxWidth="max-w-sm">
            <div className="bg-[#0f172a]/95 backdrop-blur-2xl rounded-2xl border border-white/10 shadow-2xl p-6">
                <div className="flex items-center gap-3 mb-4">
                    <div className="w-9 h-9 rounded-full bg-blue-500/15 flex items-center justify-center shrink-0">
                        <UserPlus className="w-4 h-4 text-blue-400" />
                    </div>
                    <div>
                        <h3 className="text-sm font-bold text-white">Join request</h3>
                        <p className="text-xs text-white/60">Someone wants to join this room</p>
                    </div>
                </div>
                <p className="text-sm mb-5 text-white/90">
                    Let <span className="font-semibold">{request.userName}</span> into this room?
                </p>
                <div className="flex gap-2 justify-end">
                    <button
                        onClick={() => onRespond(request.userId, false)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/20 text-white transition"
                    >
                        Deny
                    </button>
                    <button
                        onClick={() => onRespond(request.userId, true)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition"
                    >
                        Let them in
                    </button>
                </div>
            </div>
        </Modal>
    );
}
