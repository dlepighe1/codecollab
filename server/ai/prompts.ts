import type { ChatMessage } from './provider';

const SYSTEM = 'You are CodeCollab AI, a concise pair-programming assistant inside a collaborative code editor. Prefer short, direct answers with code blocks when useful.';

export function chatMessages(history: ChatMessage[], context?: { language: string; code: string }): ChatMessage[] {
    const sys = context?.code
        ? `${SYSTEM}\n\nThe user is editing this ${context.language} file:\n\`\`\`${context.language}\n${context.code.slice(0, 8000)}\n\`\`\``
        : SYSTEM;
    return [{ role: 'system', content: sys }, ...history.slice(-12)];
}

export function actionMessages(action: 'explain' | 'fix', code: string, language: string): ChatMessage[] {
    const task = action === 'explain'
        ? 'Explain what this code does, briefly and clearly.'
        : 'Find and fix any bugs in this code. Show the corrected code and a one-line summary of each fix.';
    return [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: `${task}\n\`\`\`${language}\n${code.slice(0, 8000)}\n\`\`\`` },
    ];
}

export function errorMessages(code: string, stderr: string, language: string): ChatMessage[] {
    return [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: `This ${language} code failed. Explain the error in plain terms and how to fix it.\n\nCode:\n\`\`\`${language}\n${code.slice(0, 6000)}\n\`\`\`\n\nError output:\n\`\`\`\n${stderr.slice(0, 2000)}\n\`\`\`` },
    ];
}

export function completionMessages(prefix: string, suffix: string, language: string): ChatMessage[] {
    return [
        { role: 'system', content: `Complete the ${language} code at the cursor. Reply with ONLY the inserted text — no explanation, no markdown fences, no repetition of existing code.` },
        { role: 'user', content: `${prefix.slice(-2000)}<CURSOR>${suffix.slice(0, 500)}` },
    ];
}
