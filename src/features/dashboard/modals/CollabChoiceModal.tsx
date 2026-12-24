import { LogIn, Plus, X } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';

interface CollabChoiceModalProps {
    onClose: () => void;
    onCreate: () => void;
    onJoin: () => void;
    styles: Record<string, string>;
}

export const CollabChoiceModal = ({ onClose, onCreate, onJoin, styles }: CollabChoiceModalProps) => (
    <Modal isOpen onClose={onClose} maxWidth="max-w-sm" ariaLabelledBy="collab-choice-title">
        <div className={`w-full rounded-2xl border p-6 shadow-[var(--app-card-shadow)] ${styles.modalBg} ${styles.cardBorder}`}>
            <div className="mb-6 flex items-center justify-between">
                <h2 id="collab-choice-title" className={`text-xl font-extrabold tracking-[-0.02em] ${styles.heading}`}>Collaboration room</h2>
                <button type="button" onClick={onClose} aria-label="Close" className={`flex min-h-11 min-w-11 items-center justify-center hover:bg-white/10 ${styles.subtext}`}>
                    <X className="h-4 w-4" />
                </button>
            </div>
            <div className="grid divide-y divide-[var(--app-line)] border-y border-[var(--app-line)]">
                <button type="button" onClick={onCreate} className="group flex min-h-24 items-center gap-4 rounded-xl px-2 text-left hover:bg-[var(--app-hover)]">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--app-indigo)] text-white"><Plus className="h-4 w-4" /></span>
                    <span>
                        <span className={`block font-bold ${styles.heading}`}>Create a room</span>
                        <span className={`mt-1 block text-xs ${styles.subtext}`}>Host and share an invite code.</span>
                    </span>
                </button>
                <button type="button" onClick={onJoin} className="group flex min-h-24 items-center gap-4 rounded-xl px-2 text-left hover:bg-[var(--app-hover)]">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0a7b74] text-white"><LogIn className="h-4 w-4" /></span>
                    <span>
                        <span className={`block font-bold ${styles.heading}`}>Join a room</span>
                        <span className={`mt-1 block text-xs ${styles.subtext}`}>Enter the code from a host.</span>
                    </span>
                </button>
            </div>
        </div>
    </Modal>
);
