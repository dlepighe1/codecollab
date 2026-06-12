import { logger } from '../lib/logger';
import { OpenRouterProvider } from './openrouter';

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string; }
export interface CompleteOpts { maxTokens?: number; model?: string; }

export interface AIProvider {
    complete(messages: ChatMessage[], opts?: CompleteOpts): Promise<string>;
    stream(messages: ChatMessage[], opts: CompleteOpts, onDelta: (text: string) => void): Promise<void>;
}

export class MockAIProvider implements AIProvider {
    async complete(): Promise<string> {
        return '[Mock AI] Configure OPENROUTER_API_KEY for real responses. Meanwhile: have you tried turning it off and on again?';
    }
    async stream(_m: ChatMessage[], _o: CompleteOpts, onDelta: (text: string) => void): Promise<void> {
        const words = '[Mock AI] Configure OPENROUTER_API_KEY for real responses. This is a simulated streaming reply. '.split(' ');
        for (const w of words) { onDelta(w + ' '); await new Promise((r) => setTimeout(r, 40)); }
    }
}

export function createAIProvider(): AIProvider {
    if (process.env.OPENROUTER_API_KEY) {
        const models = (process.env.AI_MODELS || 'openrouter/free').split(',').map((m) => m.trim()).filter(Boolean);
        logger.info({ models }, 'using OpenRouter AI provider');
        return new OpenRouterProvider({ apiKey: process.env.OPENROUTER_API_KEY, models });
    }
    logger.info('using Mock AI provider (no OPENROUTER_API_KEY)');
    return new MockAIProvider();
}
