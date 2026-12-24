import { useState, type FormEvent } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { LANGUAGE_MAP } from '../../../constants/languages';

interface SessionSetupModalProps {
    type: string;
    onClose: () => void;
    onConfirm: (name: string, language: string) => void;
    onBack?: () => void;
    styles: Record<string, string>;
}

export const SessionSetupModal = ({ type, onClose, onConfirm, onBack, styles }: SessionSetupModalProps) => {
    const [name, setName] = useState('');
    const [language, setLanguage] = useState('javascript');

    const handleSubmit = (event: FormEvent) => {
        event.preventDefault();
        onConfirm(name.trim() || `${type} room`, language);
    };

    return (
        <Modal isOpen onClose={onClose} maxWidth="max-w-md" ariaLabelledBy="setup-room-title">
            <div className={`w-full rounded-2xl border p-6 shadow-[var(--app-card-shadow)] ${styles.modalBg} ${styles.cardBorder}`}>
                <div className="mb-6 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2">
                        {onBack && (
                            <button type="button" onClick={onBack} aria-label="Back" className={`flex min-h-11 min-w-11 items-center justify-center hover:bg-white/10 ${styles.subtext}`}>
                                <ArrowLeft className="h-4 w-4" />
                            </button>
                        )}
                        <h2 id="setup-room-title" className={`text-xl font-extrabold tracking-[-0.02em] ${styles.heading}`}>Set up {type.toLowerCase()}</h2>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Close" className={`flex min-h-11 min-w-11 items-center justify-center hover:bg-white/10 ${styles.subtext}`}>
                        <X className="h-4 w-4" />
                    </button>
                </div>
                <form onSubmit={handleSubmit} className="space-y-5">
                    <div>
                        <label htmlFor="session-name" className={`mb-2 block text-sm font-semibold ${styles.heading}`}>Room name</label>
                        <input
                            id="session-name"
                            type="text"
                            maxLength={128}
                            className={`min-h-12 w-full rounded-xl border px-3 outline-none ${styles.inputBg} ${styles.inputBorder} ${styles.inputText}`}
                            placeholder="Algorithm practice"
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            autoFocus
                        />
                        <p className={`mt-2 text-xs ${styles.subtext}`}>Used in the dashboard and invite screen.</p>
                    </div>
                    <div>
                        <label htmlFor="session-language" className={`mb-2 block text-sm font-semibold ${styles.heading}`}>Language</label>
                        <select
                            id="session-language"
                            value={language}
                            onChange={(event) => setLanguage(event.target.value)}
                            className={`min-h-12 w-full rounded-xl border px-3 outline-none ${styles.inputBg} ${styles.inputBorder} ${styles.inputText}`}
                        >
                            {Object.keys(LANGUAGE_MAP).map((option) => (
                                <option key={option} value={option}>{option === 'cpp' ? 'C++' : option[0].toUpperCase() + option.slice(1)}</option>
                            ))}
                        </select>
                    </div>
                    <button type="submit" aria-label={`Create ${type.toLowerCase()} room`} className={`min-h-12 w-full rounded-xl px-4 font-bold active:translate-y-px ${styles.buttonPrimary}`}>
                        Create room
                    </button>
                </form>
            </div>
        </Modal>
    );
};
