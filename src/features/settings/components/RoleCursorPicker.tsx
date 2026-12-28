import React, { useState, useEffect, useRef } from 'react';
import { MousePointer2, ChevronDown, Check } from 'lucide-react';

export const RoleCursorPicker = ({ label, role, currentColor, mapping, onUpdate, theme }: any) => {
    const [isOpen, setIsOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

    // Available colors — superset of the server DEFAULT_SETTINGS palette
    // (see server/services/profileRepo.ts) so every default row color is
    // selectable/restorable here.
    const ALL_COLORS = [
        { name: 'Blue', hex: '#3b82f6' },
        { name: 'Red', hex: '#ef4444' },
        { name: 'Green', hex: '#10b981' },
        { name: 'Orange', hex: '#f59e0b' },
        { name: 'Pink', hex: '#ec4899' },
        { name: 'Purple', hex: '#a855f7' },
        { name: 'Cyan', hex: '#06b6d4' },
        { name: 'Tangerine', hex: '#f97316' }
    ];

    // Filter used colors (except current)
    const usedColors = Object.values(mapping || {}).filter(c => c !== currentColor);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    return (
        <div className={`flex items-center justify-between gap-4 border px-4 py-3 ${theme.cardBg} ${theme.cardBorder}`}>
            <div className="flex items-center gap-3">
                <div className="border border-white/10 p-2">
                    <MousePointer2 className="w-4 h-4" style={{ fill: currentColor, color: currentColor }} />
                </div>
                <div className={`text-sm font-bold ${theme.textPrimary}`}>{label}</div>
            </div>

            <div className="relative" ref={dropdownRef}>
                <button
                    onClick={() => setIsOpen(!isOpen)}
                    className={`flex min-h-11 items-center gap-2 border px-3 text-sm font-medium transition-[border-color,background-color] ${theme.inputBg} ${theme.panelBorder} ${theme.textPrimary}`}
                >
                    <div className="w-3 h-3 rounded-full shadow-sm" style={{ backgroundColor: currentColor }} />
                    <ChevronDown className="w-3 h-3 opacity-50" />
                </button>

                {isOpen && (
                    <div className="absolute right-0 top-full z-50 mt-2 flex gap-2 border border-white/15 bg-[#171714] p-2">
                        {ALL_COLORS.map(c => {
                            const isTaken = usedColors.includes(c.hex);
                            return (
                                <button
                                    key={c.hex}
                                    onClick={() => { if(!isTaken) { onUpdate(role, c.hex); setIsOpen(false); } }}
                                    disabled={isTaken}
                                    className={`relative flex h-11 w-11 items-center justify-center rounded-full border-2 transition-transform ${
                                        isTaken
                                            ? 'opacity-30 cursor-not-allowed border-transparent'
                                            : currentColor === c.hex
                                                ? 'scale-105 border-white'
                                                : 'border-transparent hover:scale-105'
                                    }`}
                                    style={{ backgroundColor: c.hex }}
                                    title={isTaken ? `${c.name} (Taken)` : c.name}
                                >
                                    {currentColor === c.hex && <Check className="h-4 w-4 text-white" />}
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
};
