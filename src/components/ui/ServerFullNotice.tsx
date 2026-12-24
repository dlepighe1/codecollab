import React from 'react';

interface ServerFullNoticeProps {
    position: number;
    /** Banner only, for someone who was already working: never cover unsaved edits. */
    compact: boolean;
}

export function ServerFullNotice({ position, compact }: ServerFullNoticeProps) {
    const place = position === 1 ? "You're next in line." : `You're number ${position} in line.`;

    if (compact) {
        return (
            <div role="status" className="fixed inset-x-0 top-0 z-[1000] bg-[#1f2a44] px-4 py-2 text-center text-sm text-white">
                Connection lost and the server is full. {place} Keep this tab open and we'll reconnect you.
            </div>
        );
    }

    return (
        <main className="fixed inset-0 z-[1000] grid place-items-center bg-[#edf1f7] p-6 text-center text-[#1f2a44]">
            <div className="max-w-md">
                <h1 className="text-2xl font-semibold">CodeCollab is full right now</h1>
                <p role="status" className="mt-4 text-lg font-semibold">{place}</p>
                <p className="mt-2 text-[#52617d]">
                    Keep this tab open and we'll let you in when a spot opens. You can also come back later, but you'll lose your place.
                </p>
            </div>
        </main>
    );
}
