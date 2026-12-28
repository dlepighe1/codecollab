import { useState } from 'react';
import { ArrowRight, Check, CirclePlay, Code2, PenLine, Play, Share2, Terminal, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { MarketingLayout } from '../../components/ui/Layout';
import { useAuth } from '../auth/hooks/useAuth';
import { AuthModal } from './sections/AuthModal';
import { useReadiness } from '../workspace/hooks/useReadiness';

const codeLines = [
    ['1', 'def is_prime(n: int) -> bool:'],
    ['2', '    if n < 2:'],
    ['3', '        return False'],
    ['4', '    for i in range(2, n):'],
    ['5', '        if n % i == 0:'],
    ['6', '            return False'],
    ['7', '    return True'],
];

const capabilities = [
    { icon: Users, title: 'Code in sync', copy: 'Edit together in real time with live cursors and shared files.', tone: 'cobalt' },
    { icon: Play, title: 'Run and see results', copy: 'Execute the active file and keep its output beside the code.', tone: 'teal' },
    { icon: PenLine, title: 'Sketch ideas together', copy: 'Move an explanation onto the shared whiteboard without leaving the room.', tone: 'lilac' },
];

type AuthView = 'sign-in' | 'sign-up';

export const LandingPage = () => {
    const runtime = useReadiness();
    const [showAuth, setShowAuth] = useState(false);
    const [authView, setAuthView] = useState<AuthView>('sign-up');
    const { login } = useAuth();
    const navigate = useNavigate();

    const openAuth = (view: AuthView) => {
        setAuthView(view);
        setShowAuth(true);
    };

    const handleLogin = async (username: string, password?: string) => {
        await login(username, password);
        navigate('/dashboard');
    };

    return (
        <MarketingLayout onOpenAuth={openAuth}>
            <section id="top" className="aura-hero relative overflow-hidden">
                <div className="aura-fold" aria-hidden="true"><span /></div>
                <div className="aura-hero-grid relative mx-auto max-w-[1480px] px-5 pb-16 pt-12 sm:px-8 lg:px-10 lg:pb-20 lg:pt-16 xl:px-14">
                    <div className="aura-copy relative z-20">
                        <h1 className="max-w-[9ch] text-[clamp(3.35rem,5.4vw,5.8rem)] font-extrabold leading-[0.94] tracking-[-0.035em] text-[#101b34]">
                            Code together.
                            <span className="mt-2 block text-[#1763ee]">{runtime.status?.capabilities?.execution === 'disabled' ? 'Build together.' : 'Run it here.'}</span>
                        </h1>
                        <p className="mt-7 max-w-[28rem] text-lg leading-8 text-[#445775]">
                            A shared coding room for practice, interviews, and quick problem solving.
                        </p>
                        <p className="mt-3 max-w-[28rem] text-sm leading-6 text-[#445775]" role="status">
                            {runtime.status?.capabilities?.execution === 'disabled' ? 'Project showcase: live shared editing and saved challenge drafts. Code execution and grading are disabled.' : 'Execution availability is checked when you open a room.'}
                            {import.meta.env.VITE_ENABLE_WHITEBOARD === 'false' && ' Whiteboard is disabled on this deployment.'}
                            {' Use sample code; do not enter secrets or personal data. The illustrated previews show the full product.'}
                        </p>
                        <div className="mt-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                            <button type="button" onClick={() => openAuth('sign-up')} className="aura-primary-button" aria-label="Get started with CodeCollab">
                                Get Started <ArrowRight className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <a href="#workflow" className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 font-semibold text-[#405474] transition-colors hover:bg-[#eaf2ff] hover:text-[#155de0]">
                                <CirclePlay className="h-4 w-4" aria-hidden="true" /> See how it works
                            </a>
                        </div>
                    </div>

                    <div className="aura-stage relative z-10" aria-label="Connected CodeCollab workspace preview">
                        <svg className="aura-route" viewBox="0 0 840 560" fill="none" aria-hidden="true">
                            <path className="aura-route-base" d="M78 168C195 90 292 108 356 215C409 303 431 382 552 342C665 305 616 173 783 182" />
                            <path className="aura-route-current" d="M78 168C195 90 292 108 356 215C409 303 431 382 552 342C665 305 616 173 783 182" />
                            <circle cx="356" cy="215" r="6" className="aura-route-node aura-route-node-blue" />
                            <circle cx="552" cy="342" r="6" className="aura-route-node aura-route-node-teal" />
                            <circle cx="783" cy="182" r="6" className="aura-route-node aura-route-node-lilac" />
                        </svg>

                        <article className="aura-tool aura-editor" aria-label="Shared Python editor preview">
                            <header className="aura-toolbar">
                                <div className="flex items-center gap-2.5">
                                    <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#1763ee] text-white"><Code2 className="h-3.5 w-3.5" /></span>
                                    <span className="font-mono text-xs font-semibold text-[#263b5f]">main.py</span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="flex -space-x-1.5" aria-label="Alex and Maya are in this example room">
                                        <span className="grid h-7 w-7 place-items-center rounded-full border-2 border-white bg-[#1763ee] text-xs font-bold text-white">A</span>
                                        <span className="grid h-7 w-7 place-items-center rounded-full border-2 border-white bg-[#12b8ae] text-xs font-bold text-white">M</span>
                                    </span>
                                    <span className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1763ee] px-3 text-xs font-bold text-white"><Play className="h-3 w-3" /> Run</span>
                                </div>
                            </header>
                            <div className="aura-code-area font-mono text-xs leading-[1.72]">
                                {codeLines.map(([number, line]) => (
                                    <div key={number} className="grid grid-cols-[26px_1fr]">
                                        <span className="select-none text-right text-[#526986]">{number}</span>
                                        <code className="whitespace-pre pl-3 text-[#27446e]">{line}</code>
                                    </div>
                                ))}
                                <p className="mt-3 pl-[38px] text-[#1763ee]">primes = [n for n in nums if is_prime(n)]</p>
                            </div>
                            <span className="aura-cursor aura-cursor-alex">Alex</span>
                            <span className="aura-cursor aura-cursor-maya">Maya</span>
                        </article>

                        <article className="aura-tool aura-output" aria-label="Execution output preview">
                            <header className="aura-toolbar"><span className="flex items-center gap-2 text-xs font-bold text-[#223653]"><Terminal className="h-3.5 w-3.5" /> Output</span></header>
                            <div className="p-4">
                                <p className="flex items-center gap-2 text-xs font-semibold text-[#198261]"><Check className="h-3.5 w-3.5" /> Success</p>
                                <pre className="mt-4 font-mono text-xs text-[#203959]">[2, 3, 5, 17, 19]</pre>
                                <p className="mt-3 text-xs text-[#5d718e]">Completed in 38ms</p>
                            </div>
                        </article>

                        <article className="aura-tool aura-whiteboard" aria-label="Shared whiteboard preview">
                            <header className="aura-toolbar"><span className="text-xs font-bold text-[#223653]">Whiteboard</span><PenLine className="h-3.5 w-3.5 text-[#1763ee]" /></header>
                            <div className="p-4 text-[#243b5d]">
                                <p className="font-mono text-xs">Prime numbers</p>
                                <div className="mt-4 flex items-center gap-2 font-mono text-xs">
                                    <span className="rounded-lg border border-[#1763ee] px-2 py-1">2</span>
                                    <span className="rounded-lg border border-[#1763ee] px-2 py-1">3</span>
                                    <span className="rounded-lg border border-[#1763ee] px-2 py-1">5</span>
                                    <ArrowRight className="h-3.5 w-3.5 text-[#12a99f]" />
                                    <span className="rounded-lg border border-[#12a99f] px-2 py-1">n</span>
                                </div>
                                <p className="mt-4 text-xs leading-5 text-[#536986]">Check divisibility together, then keep the explanation beside the code.</p>
                            </div>
                        </article>
                    </div>
                </div>
            </section>

            <section id="workflow" aria-labelledby="workflow-title" className="aura-capabilities px-5 py-16 sm:px-8 lg:px-10 lg:py-24">
                <div className="mx-auto max-w-[1320px]">
                    <div className="mx-auto max-w-2xl text-center">
                        <h2 id="workflow-title" className="text-4xl font-extrabold leading-[1.02] tracking-[-0.03em] text-[#101b34] sm:text-5xl">Everything stays connected.</h2>
                        <p className="mx-auto mt-5 max-w-xl text-base leading-7 text-[#536984]">One room carries the conversation from the first edit through execution and explanation.</p>
                    </div>
                    <div className="aura-capability-path relative mt-14">
                        <svg className="aura-capability-route" viewBox="0 0 1100 250" preserveAspectRatio="none" aria-hidden="true">
                            <path d="M128 65C260 65 287 150 453 150C618 150 655 80 758 80C871 80 897 142 1012 142" />
                            <circle cx="453" cy="150" r="6" />
                            <circle cx="758" cy="80" r="6" />
                        </svg>
                        {capabilities.map(({ icon: Icon, title, copy, tone }) => (
                            <article key={title} className="aura-capability" data-tone={tone}>
                                <span className="aura-capability-icon"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                                <h3 className="mt-6 text-lg font-bold text-[#162642]">{title}</h3>
                                <p className="mt-2 max-w-[31ch] text-sm leading-6 text-[#5b6f8b]">{copy}</p>
                            </article>
                        ))}
                    </div>
                </div>
            </section>

            <section id="workspace" className="aura-closing px-5 py-16 sm:px-8 lg:px-10 lg:py-24" aria-labelledby="workspace-title">
                <div className="mx-auto flex max-w-[1180px] flex-col items-start justify-between gap-8 md:flex-row md:items-center">
                    <div>
                        <h2 id="workspace-title" className="max-w-[16ch] text-4xl font-extrabold leading-[1.04] tracking-[-0.03em] text-[#101b34]">Bring the problem. Keep the whole thought in one room.</h2>
                        <p className="mt-5 max-w-xl text-base leading-7 text-[#536984]">Sign in first, then choose a private playground or invite someone into a collaboration room.</p>
                    </div>
                    <button type="button" onClick={() => openAuth('sign-up')} className="aura-primary-button shrink-0">Get Started <Share2 className="h-4 w-4" /></button>
                </div>
            </section>

            <AuthModal isOpen={showAuth} onClose={() => setShowAuth(false)} onLogin={handleLogin} initialView={authView} />
        </MarketingLayout>
    );
};
