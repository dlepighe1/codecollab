import { Check } from 'lucide-react';
import { WorkspaceTheme } from '../../../types';
import { WORKSPACE_THEME_CONFIG } from '../../../constants';

export const EditorThemePreview = ({ theme, isActive }: { theme: WorkspaceTheme; isActive: boolean; themeConfig?: Record<string, string> }) => {
    const config = WORKSPACE_THEME_CONFIG[theme as WorkspaceTheme].ui;

    return (
        <div className={`relative flex h-32 w-full flex-col overflow-hidden rounded-xl border transition-opacity ${isActive ? 'border-[#1763ee] ring-1 ring-[#1763ee]' : 'border-transparent opacity-80 ring-1 ring-[var(--app-line)] hover:opacity-100 hover:ring-[var(--app-line-strong)]'}`}>
            <div className="flex h-full text-[4px]" style={{ background: config.bg, color: config.text }}>
                {/* Mini Sidebar */}
                <div className="w-[15%] h-full border-r flex flex-col pt-2 items-center gap-1" style={{ background: config.sidebar, borderColor: config.border }}>
                    <div className="w-3 h-3 rounded opacity-20 bg-current"></div>
                    <div className="w-2 h-0.5 rounded opacity-20 bg-current"></div>
                    <div className="w-2 h-0.5 rounded opacity-20 bg-current"></div>
                </div>

                {/* Mini Editor */}
                <div className="flex-1 flex flex-col min-w-0">
                    {/* Header */}
                    <div className="h-[15%] border-b flex items-center px-2 gap-1" style={{ background: config.header, borderColor: config.border }}>
                        <div className="w-10 h-1.5 rounded-sm opacity-20 bg-current"></div>
                    </div>
                    {/* Code Area */}
                    <div className="flex-1 p-2 space-y-1">
                        <div className="flex gap-1"><div className="w-3 h-1 rounded-sm" style={{ background: config.accent }}></div><div className="w-10 h-1 rounded-sm opacity-40 bg-current"></div></div>
                        <div className="flex gap-1 pl-2"><div className="w-2 h-1 rounded-sm" style={{ background: config.secondaryAccent }}></div><div className="w-6 h-1 rounded-sm opacity-40 bg-current"></div></div>
                        <div className="flex gap-1"><div className="w-2 h-1 rounded-sm opacity-30 bg-current"></div></div>
                    </div>
                    {/* Terminal */}
                    <div className="h-[25%] border-t p-1" style={{ background: config.panelBg, borderColor: config.border }}>
                        <div className="flex gap-1 mb-0.5"><span className="opacity-50 text-[3px]">OUT</span> <span className="opacity-80">Hello World</span></div>
                    </div>
                </div>
            </div>
            <div className="absolute inset-x-0 bottom-0 border-t border-white/10 bg-black/80 p-1.5 text-center text-[10px] font-bold text-white">
                {WORKSPACE_THEME_CONFIG[theme as WorkspaceTheme].name}
            </div>
            {isActive && <div className="absolute right-1 top-1 z-10 grid h-6 w-6 place-items-center rounded-lg bg-[#1763ee] text-white"><Check className="h-3.5 w-3.5" /></div>}
        </div>
    );
};
