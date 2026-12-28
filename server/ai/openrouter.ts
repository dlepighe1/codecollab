import { logger } from '../lib/logger';
import type { AIProvider, ChatMessage, CompleteOpts } from './provider';

const API_URL = 'https://openrouter.ai/api/v1/chat/completions';

// Parses one OpenRouter SSE line; returns the text delta, or null for non-delta lines.
export function parseSSELine(line: string): string | null {
    if (!line.startsWith('data: ')) return null;
    const data = line.slice(6).trim();
    if (data === '[DONE]') return null;
    try {
        const json = JSON.parse(data);
        return json.choices?.[0]?.delta?.content ?? json.choices?.[0]?.message?.content ?? null;
    } catch { return null; }
}

export interface OpenRouterConfig { apiKey: string; models: string[]; }

export class OpenRouterProvider implements AIProvider {
    constructor(private config: OpenRouterConfig) {}

    private headers(): Record<string, string> {
        return {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.config.apiKey}`,
            'HTTP-Referer': 'https://codecollab.dev',
            'X-Title': 'CodeCollab',
        };
    }

    // Tries each model in the chain until one accepts the request.
    // The 60s abort also caps total stream duration by design.
    private async request(messages: ChatMessage[], opts: CompleteOpts, stream: boolean): Promise<Response> {
        const models = opts.model ? [opts.model] : this.config.models;
        let lastStatus = 0;
        for (const model of models) {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 60_000);
            try {
                const response = await fetch(API_URL, {
                    method: 'POST',
                    headers: this.headers(),
                    body: JSON.stringify({ model, messages, stream, max_tokens: opts.maxTokens ?? 1024 }),
                    signal: controller.signal,
                });
                if (response.ok) {
                    if (!stream) clearTimeout(timeout);
                    return response;
                }
                clearTimeout(timeout);
                lastStatus = response.status;
                logger.warn({ model, status: response.status }, 'openrouter model failed, trying next');
            } catch (err) {
                clearTimeout(timeout);
                logger.warn({ model, err: (err as Error).message }, 'openrouter request error, trying next');
            }
        }
        throw new Error(`All AI models unavailable (last status ${lastStatus})`);
    }

    async complete(messages: ChatMessage[], opts: CompleteOpts = {}): Promise<string> {
        const response = await this.request(messages, opts, false);
        const json = await response.json() as { choices?: { message?: { content?: string } }[] };
        return json.choices?.[0]?.message?.content ?? '';
    }

    async stream(messages: ChatMessage[], opts: CompleteOpts, onDelta: (text: string) => void): Promise<void> {
        const response = await this.request(messages, opts, true);
        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';
            for (const line of lines) {
                const delta = parseSSELine(line);
                if (delta) onDelta(delta);
            }
        }
    }
}
