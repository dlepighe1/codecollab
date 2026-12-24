import React from 'react';
import { Terminal as TerminalIcon, Trash2, ChevronDown } from 'lucide-react';

interface TerminalLine {
    type: 'stdout' | 'stderr' | 'info' | 'system';
    text: string;
}

interface TerminalPanelProps {
    themeConfig: any;
    isObsidian: boolean;
    isLightMode: boolean;
    isSeparated: boolean;
    isConsoleOpen: boolean;
    consoleHeight: number;
    terminalOutput: TerminalLine[];
    terminalFontSize: number;
    onClearTerminal: () => void;
    onCloseConsole: () => void;
    onStartResizing: () => void;
}

const TerminalPanel = ({
    themeConfig,
    isObsidian,
    isLightMode,
    isSeparated,
    isConsoleOpen,
    consoleHeight,
    terminalOutput,
    terminalFontSize,
    onClearTerminal,
    onCloseConsole,
    onStartResizing
}: TerminalPanelProps) => {
    return (
        <div
            className="focus-terminal relative flex min-h-0 shrink-0 flex-col overflow-hidden transition-[height,opacity] duration-200"
            style={{
                height: isConsoleOpen ? `${consoleHeight}px` : '0px',
                opacity: isConsoleOpen ? 1 : 0,
                background: isObsidian ? '#0b1424' : themeConfig.ui.panelBg,
                borderColor: themeConfig.ui.border
            }}
        >
            <div className="focus-resize-handle focus-resize-handle-y" onMouseDown={(e) => { e.stopPropagation(); onStartResizing(); }} />
            <div
                className="focus-terminal-header flex shrink-0 select-none items-center justify-between border-b px-4"
                style={{ borderColor: themeConfig.ui.border }}
            >
                <div className="flex items-center gap-2">
                    <TerminalIcon className="w-3.5 h-3.5 opacity-55" />
                    <span className="text-[11px] font-semibold">Output</span>
                    <span className="focus-terminal-tab">Terminal</span>
                </div>
                <div className="flex gap-2">
                    <button onClick={onClearTerminal} className="focus-terminal-action hover:text-red-300" title="Clear Console">
                        <Trash2 className="w-4 h-4" />
                    </button>
                    <button onClick={onCloseConsole} className="focus-terminal-action" title="Minimize Console">
                        <ChevronDown className="w-4 h-4" />
                    </button>
                </div>
            </div>
            <div
                className={`focus-terminal-output custom-scrollbar flex-1 overflow-auto font-mono ${isObsidian ? 'text-white' : (isLightMode ? 'bg-white text-slate-800' : '')}`}
                style={{ fontSize: `${terminalFontSize}px` }}
            >
                {terminalOutput.map((line, i) => (
                    <div key={i} className={`focus-terminal-line ${line.type}`}>
                        <span className="focus-terminal-kind">
                            {line.type === 'info' ? 'INF' : line.type === 'stderr' ? 'ERR' : line.type === 'system' ? 'SYS' : 'OUT'}
                        </span>
                        <span className="select-text whitespace-pre-wrap leading-relaxed">{line.text}</span>
                    </div>
                ))}
                {terminalOutput.length === 0 && (
                    <div className="h-full flex flex-col items-center justify-center opacity-30 gap-1">
                        <TerminalIcon className="w-6 h-6" />
                        <span className="text-[10px]">Ready to execute code...</span>
                    </div>
                )}
            </div>
        </div>
    );
};

export default TerminalPanel;
