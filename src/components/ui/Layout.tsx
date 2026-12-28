import type { ReactNode } from 'react';
import { Code2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { DevPlanSwitcher } from '../../features/auth/DevPlanSwitcher';
import { useAuth } from '../../features/auth/hooks/useAuth';
import { isClerkConfigured, isDevMode } from '../../lib/clerk';
import { normalizeAppTheme } from '../../lib/appTheme';

type AuthView = 'sign-in' | 'sign-up';

export const MarketingLayout = ({ children, onOpenAuth }: { children?: ReactNode; onOpenAuth: (view: AuthView) => void }) => (
  <div className="marketing-page h-full min-h-[100dvh] overflow-x-hidden overflow-y-auto bg-[#f8fbff] text-[#101b34] selection:bg-[#1763ee]/20">
    <a href="#main-content" className="skip-link">Skip to content</a>
    <nav aria-label="Primary" className="sticky top-0 z-50 h-[72px] border-b border-[#dbe6f4] bg-[#fbfdff]/94 px-4 backdrop-blur-md sm:px-6 lg:px-10">
      <div className="mx-auto flex h-full max-w-[1480px] items-center justify-between">
        <a href="#top" className="flex min-h-11 items-center gap-2.5 rounded-xl text-[#14213b]">
          <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#1763ee] text-white shadow-[0_8px_20px_rgba(23,99,238,0.22)]">
            <Code2 className="h-4 w-4" strokeWidth={2.4} />
          </span>
          <span className="text-lg font-extrabold tracking-[-0.03em]">CodeCollab</span>
        </a>
        <div className="flex items-center gap-1 sm:gap-3">
          <a href="#workflow" className="hidden min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-[#526782] hover:bg-[#eaf2ff] hover:text-[#155de0] sm:flex">How it works</a>
          <a href="#workspace" className="hidden min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-[#526782] hover:bg-[#eaf2ff] hover:text-[#155de0] md:flex">Workspace</a>
          <button type="button" aria-label="Open sign in" onClick={() => onOpenAuth('sign-in')} className="hidden min-h-11 rounded-xl px-4 text-sm font-semibold text-[#263b5a] hover:bg-[#eaf2ff] sm:inline-flex sm:items-center">
            Sign in
          </button>
          <button type="button" aria-label="Open sign up" onClick={() => onOpenAuth('sign-up')} className="inline-flex min-h-11 items-center rounded-xl bg-[#1763ee] px-4 text-sm font-bold text-white shadow-[0_9px_24px_rgba(23,99,238,0.22)] transition-[background-color,transform,box-shadow] hover:bg-[#0f55d5] hover:shadow-[0_12px_30px_rgba(23,99,238,0.28)] active:translate-y-px sm:px-5">
            Get Started
          </button>
        </div>
      </div>
    </nav>
    <main id="main-content" className="w-full">{children}</main>
    <footer className="border-t border-[#dbe6f4] bg-[#fbfdff] px-4 py-9 text-sm text-[#526782] sm:px-6 lg:px-10">
      <div className="mx-auto flex max-w-[1480px] flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-extrabold tracking-[-0.02em] text-[#14213b]">CodeCollab</p>
        <p>A focused browser workspace for solving code together.</p>
      </div>
    </footer>
  </div>
);

export const AppLayout = ({ children }: { children?: ReactNode }) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const appTheme = normalizeAppTheme(user?.dashboardTheme);
  const initials = user?.name
    ?.split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase() || 'U';

  return (
    <div className="app-shell relative flex min-h-[100dvh] flex-col overflow-hidden" data-app-theme={appTheme.toLowerCase()}>
      <a href="#app-content" className="skip-link">Skip to content</a>
      <nav aria-label="Application" className="app-topbar z-50 flex h-16 shrink-0 items-center justify-between px-4 sm:px-6 lg:px-10">
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="app-brand flex min-h-11 items-center gap-2.5 rounded-xl px-1 font-semibold text-[var(--app-text)]"
          aria-label="Go to dashboard"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#1763ee] text-white shadow-[0_8px_20px_rgba(23,99,238,0.22)]">
            <Code2 className="h-4 w-4" strokeWidth={2.4} aria-hidden="true" />
          </span>
          <span className="font-extrabold tracking-[-0.03em]">CodeCollab</span>
        </button>
        <div className="flex items-center gap-2">
          {isDevMode && !isClerkConfigured && <DevPlanSwitcher />}
          <button
            type="button"
            onClick={() => navigate('/account')}
            className="app-avatar-button flex min-h-11 min-w-11 items-center justify-center rounded-full"
            aria-label="Open account"
          >
            {user?.avatar
              ? <img src={user.avatar} alt="" className="h-9 w-9 rounded-full object-cover" />
              : <span aria-hidden="true" className="grid h-9 w-9 place-items-center rounded-full bg-[#e1e9f5] text-xs font-extrabold text-[#29405e] dark:bg-[#20324d] dark:text-[#dce8fb]">{initials}</span>}
          </button>
        </div>
      </nav>
      <main id="app-content" className="relative z-10 flex min-h-0 flex-1 flex-col">{children}</main>
    </div>
  );
};
