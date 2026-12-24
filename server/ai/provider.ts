import { logger } from '../lib/logger';
import { OpenRouterProvider } from './openrouter';

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string; }
export interface CompleteOpts { maxTokens?: number; model?: string; }

export interface AIProvider {
    readonly mode?: "live" | "mock" | "disabled";
    complete(messages: ChatMessage[], opts?: CompleteOpts): Promise<string>;
    stream(messages: ChatMessage[], opts: CompleteOpts, onDelta: (text: string) => void): Promise<void>;
}

export class MockAIProvider implements AIProvider {
    readonly mode = "mock" as const;
    async complete(): Promise<string> {
        return '[Mock AI] Configure OPENROUTER_API_KEY for real responses. Meanwhile: have you tried turning it off and on again?';
    }
    async stream(_m: ChatMessage[], _o: CompleteOpts, onDelta: (text: string) => void): Promise<void> {
        const words = '[Mock AI] Configure OPENROUTER_API_KEY for real responses. This is a simulated streaming reply. '.split(' ');
        for (const w of words) { onDelta(w + ' '); await new Promise((r) => setTimeout(r, 40)); }
    }
}

class UnavailableAIProvider implements AIProvider {
    readonly mode = "disabled" as const;
    async complete(): Promise<string> { throw new Error('AI provider is not configured'); }
    async stream(): Promise<void> { throw new Error('AI provider is not configured'); }
}

export function createAIProvider(): AIProvider {
    if (process.env.OPENROUTER_API_KEY) {
        const models = (process.env.AI_MODELS || 'openrouter/free').split(',').map((m) => m.trim()).filter(Boolean);
        logger.info({ models }, 'using OpenRouter AI provider');
        return new OpenRouterProvider({ apiKey: process.env.OPENROUTER_API_KEY, models });
    }
    if (process.env.DEV_MODE === 'false' || process.env.NODE_ENV === 'production') {
        logger.warn('AI provider is disabled because OPENROUTER_API_KEY is not configured');
        return new UnavailableAIProvider();
    }
    logger.info('using Mock AI provider (no OPENROUTER_API_KEY)');
    return new MockAIProvider();
}
