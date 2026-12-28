import React from 'react';
import { AlertTriangle, CheckCircle, Sparkles } from 'lucide-react';

interface StatusBarProps {
    themeConfig: any;
    language: string;
    cursorPosition: { lineNumber: number; column: number };
    errorCount: number;
    onToggleAI: () => void;
    isAiOpen: boolean;
}

const StatusBar = ({ themeConfig, language, cursorPosition, errorCount, onToggleAI, isAiOpen }: StatusBarProps) => {
    return (
        <div className="focus-status-bar flex h-7 w-full shrink-0 select-none items-center justify-between px-3 text-[10px] font-medium" style={{ backgroundColor: themeConfig.ui.panelBg, color: themeConfig.ui.text, borderColor: themeConfig.ui.border }}>
            <div className="flex items-center gap-3 opacity-90">
                <div className="focus-status-item">
                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-400"></div>
                    <span>main</span>
                </div>
                <div className="focus-status-item focus-status-optional">
                    <AlertTriangle className="w-3 h-3" />
                    <span>{errorCount} Errors</span>
                </div>
                <div className="focus-status-item focus-status-optional">
                    <CheckCircle className="w-3 h-3" />
                    <span>Prettier</span>
                </div>
            </div>

            <div className="flex items-center gap-2">
                <div className="focus-status-meta flex items-center gap-3 opacity-70">
                    <span>Ln {cursorPosition.lineNumber}, Col {cursorPosition.column}</span>
                    <span className="focus-status-optional">UTF-8</span>
                    <span className="capitalize">{language}</span>
                </div>
                <div className="mx-1 h-3 w-px opacity-20" style={{ background: themeConfig.ui.text }}></div>
                <button onClick={onToggleAI} className={`focus-status-action flex items-center gap-1.5 px-2.5 py-0.5 transition ${isAiOpen ? 'is-active font-bold' : ''}`} style={isAiOpen ? { color: themeConfig.ui.accent } : undefined}>
                    <Sparkles className="w-3 h-3" />
                    <span>AI Chat</span>
                </button>
            </div>
        </div>
    );
};

export default StatusBar;
