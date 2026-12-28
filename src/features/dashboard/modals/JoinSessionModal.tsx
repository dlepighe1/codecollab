import { useState, type FormEvent } from 'react';
import { AlertCircle, ArrowLeft, Loader2, X } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';

interface JoinSessionModalProps {
    onClose: () => void;
    onJoin: (code: string) => Promise<void>;
    onBack?: () => void;
    styles: Record<string, string>;
}

export const JoinSessionModal = ({ onClose, onJoin, onBack, styles }: JoinSessionModalProps) => {
    const [code, setCode] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleJoin = async (event: FormEvent) => {
        event.preventDefault();
        if (!code.trim()) return;
        setError(null);
        setIsLoading(true);
        try {
            await onJoin(code.trim());
        } catch {
            setError('That room was not found. Check the code and try again.');
            setIsLoading(false);
        }
    };

    return (
        <Modal isOpen onClose={() => { if (!isLoading) onClose(); }} maxWidth="max-w-sm" ariaLabelledBy="join-room-title">
            <div className={`w-full rounded-2xl border p-6 shadow-[var(--app-card-shadow)] ${styles.modalBg} ${styles.cardBorder}`}>
                <div className="mb-6 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        {onBack && !isLoading && (
                            <button type="button" onClick={onBack} aria-label="Back" className={`flex min-h-11 min-w-11 items-center justify-center hover:bg-white/10 ${styles.subtext}`}>
                                <ArrowLeft className="h-4 w-4" />
                            </button>
                        )}
                        <h2 id="join-room-title" className={`text-xl font-extrabold tracking-[-0.02em] ${styles.heading}`}>Join a room</h2>
                    </div>
                    {!isLoading && (
                        <button type="button" onClick={onClose} aria-label="Close" className={`flex min-h-11 min-w-11 items-center justify-center hover:bg-white/10 ${styles.subtext}`}>
                            <X className="h-4 w-4" />
                        </button>
                    )}
                </div>
                <form onSubmit={handleJoin} className="space-y-4">
                    <div>
                        <label htmlFor="room-code" className={`mb-2 block text-sm font-semibold ${styles.heading}`}>Room code</label>
                        <input
                            id="room-code"
                            type="text"
                            autoComplete="off"
                            className={`code-font min-h-12 w-full rounded-xl border px-3 outline-none ${styles.inputBg} ${styles.inputBorder} ${styles.inputText}`}
                            placeholder="room-name-1a2b3c4d"
                            value={code}
                            onChange={(event) => { setCode(event.target.value); setError(null); }}
                            autoFocus
                            disabled={isLoading}
                            aria-describedby={error ? 'room-code-error' : undefined}
                            aria-invalid={Boolean(error)}
                        />
                    </div>
                    {error && (
                        <p id="room-code-error" role="alert" className="flex items-start gap-2 border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
                        </p>
                    )}
                    <button type="submit" disabled={!code.trim() || isLoading} className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 font-bold disabled:cursor-not-allowed disabled:opacity-50 ${styles.buttonPrimary}`}>
                        {isLoading ? <><Loader2 className="h-4 w-4 animate-spin" /> Joining room</> : 'Join room'}
                    </button>
                </form>
            </div>
        </Modal>
    );
};
