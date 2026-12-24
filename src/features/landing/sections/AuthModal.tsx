import { useEffect, useState } from 'react';
import { SignIn, SignUp } from '@clerk/clerk-react';
import { Modal } from '../../../components/ui/Modal';
import { AuthModalContent } from '../../auth/components/AuthModalContent';
import { isClerkConfigured, isDevMode } from '../../../lib/clerk';

interface AuthModalProps {
    isOpen: boolean;
    onClose: () => void;
    onLogin: (username: string, password?: string) => Promise<void>;
    initialView?: 'sign-in' | 'sign-up';
}

export const AuthModal = ({ isOpen, onClose, onLogin, initialView = 'sign-up' }: AuthModalProps) => {
    const [view, setView] = useState(initialView);

    useEffect(() => {
        if (isOpen) setView(initialView);
    }, [initialView, isOpen]);

    return (
        <Modal isOpen={isOpen} onClose={onClose} maxWidth="max-w-md" ariaLabel={isClerkConfigured ? 'Access CodeCollab' : 'Local development access'}>
            {isClerkConfigured ? (
                <div className="overflow-hidden rounded-2xl border border-[#d9e4f1] bg-[#f8fbff] p-3 shadow-[0_26px_80px_rgba(20,33,59,0.2)] sm:p-5">
                    <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-[#e8f1ff] p-1" aria-label="Authentication options">
                        <button type="button" onClick={() => setView('sign-in')} aria-pressed={view === 'sign-in'} className={`min-h-11 rounded-lg text-sm font-semibold ${view === 'sign-in' ? 'bg-white text-[#14213b] shadow-sm' : 'text-[#52617d]'}`}>
                            Sign in
                        </button>
                        <button type="button" onClick={() => setView('sign-up')} aria-pressed={view === 'sign-up'} className={`min-h-11 rounded-lg text-sm font-semibold ${view === 'sign-up' ? 'bg-white text-[#14213b] shadow-sm' : 'text-[#52617d]'}`}>
                            Create account
                        </button>
                    </div>
                    <div className="flex justify-center">
                        {view === 'sign-in'
                            ? <SignIn routing="virtual" appearance={{ variables: { colorPrimary: '#1763ee', colorBackground: '#f8fbff', colorText: '#14213b', borderRadius: '12px' } }} />
                            : <SignUp routing="virtual" appearance={{ variables: { colorPrimary: '#1763ee', colorBackground: '#f8fbff', colorText: '#14213b', borderRadius: '12px' } }} />}
                    </div>
                </div>
            ) : (
                <AuthModalContent onClose={onClose} onLogin={onLogin} isDevMode={isDevMode} />
            )}
        </Modal>
    );
};
