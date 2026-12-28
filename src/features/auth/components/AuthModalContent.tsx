import { useState, type FormEvent } from 'react';
import { Code2, Loader2, X } from 'lucide-react';

interface AuthModalContentProps {
    onClose: () => void;
    onLogin: (username: string) => Promise<void>;
    isDevMode: boolean;
}

export const AuthModalContent = ({ onClose, onLogin, isDevMode }: AuthModalContentProps) => {
    const [name, setName] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    const handleSubmit = async (event: FormEvent) => {
        event.preventDefault();
        if (!name.trim() || !isDevMode) return;
        setIsLoading(true);
        try {
            await onLogin(name.trim());
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="relative w-full rounded-2xl border border-[#d9e4f1] bg-[#f8fbff] p-6 text-[#14213b] shadow-[0_26px_80px_rgba(20,33,59,0.2)] sm:p-8">
            <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[#52617d] hover:bg-[#e7ebf4] hover:text-[#14213b]">
                <X className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="pr-10">
                <div className="mb-5 flex h-10 w-10 items-center justify-center rounded-xl bg-[#1763ee] text-white shadow-[0_8px_22px_rgba(23,99,238,0.22)]">
                    <Code2 className="h-4 w-4" aria-hidden="true" />
                </div>
                <h2 className="text-2xl font-extrabold tracking-[-0.025em]">Open your local workspace</h2>
                <p className="mt-2 text-sm leading-6 text-[#52617d]">Choose a display name. Production uses secure sign-in and account creation.</p>
            </div>
            <form onSubmit={handleSubmit} className="mt-7">
                <label htmlFor="dev-display-name" className="mb-2 block text-sm font-semibold text-[#283653]">Display name</label>
                <input
                    id="dev-display-name"
                    type="text"
                    autoComplete="nickname"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Ada"
                    required
                    autoFocus
                    className="min-h-12 w-full rounded-xl border border-[#bdcce0] bg-white px-3 text-[#14213b] placeholder:text-[#62718a] focus:border-[#1763ee]"
                />
                <button type="submit" disabled={!name.trim() || isLoading || !isDevMode} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1763ee] px-4 font-bold text-white shadow-[0_10px_24px_rgba(23,99,238,0.2)] hover:bg-[#0f55d5] disabled:cursor-not-allowed disabled:opacity-50">
                    {isLoading ? <><Loader2 className="h-4 w-4 animate-spin" /> Opening workspace</> : 'Open local workspace'}
                </button>
            </form>
        </div>
    );
};
