// ─────────────────────────────────────────────────────────────────────────────
// LLM Client - supports OpenAI-compatible, Anthropic, and Ollama endpoints
// ─────────────────────────────────────────────────────────────────────────────

import type { LLMProvider } from '../shared/schema';

export interface LLMMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface LLMResponse {
  content: string;
  inputTokens: number;
  outputTokens: number;
}

export interface LLMClient {
  complete(
    systemPrompt: string,
    messages: LLMMessage[],
    maxTokens?: number
  ): Promise<LLMResponse>;
}

// ─── Anthropic Client ─────────────────────────────────────────────────────────

class AnthropicClient implements LLMClient {
  constructor(private provider: LLMProvider) {}

  async complete(systemPrompt: string, messages: LLMMessage[], maxTokens?: number): Promise<LLMResponse> {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': this.provider.apiKey ?? '',
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: this.provider.model || 'claude-3-5-haiku-20241022',
        max_tokens: maxTokens ?? this.provider.maxTokens,
        system: systemPrompt,
        messages,
      }),
    });

    if (!response.ok) {
      const err = await response.text();
      throw new Error(`Anthropic API error ${response.status}: ${err}`);
    }

    const data = await response.json() as {
      content: Array<{ type: string; text: string }>;
      usage: { input_tokens: number; output_tokens: number };
    };

    const text = data.content.find((b) => b.type === 'text')?.text ?? '';
    return {
      content: text,
      inputTokens: data.usage.input_tokens,
      outputTokens: data.usage.output_tokens,
    };
  }
}

// ─── OpenAI-compatible Client ─────────────────────────────────────────────────

class OpenAICompatibleClient implements LLMClient {
  constructor(private provider: LLMProvider) {}

  async complete(systemPrompt: string, messages: LLMMessage[], maxTokens?: number): Promise<LLMResponse> {
    const baseUrl = this.provider.baseUrl ?? 'https://api.openai.com/v1';
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.provider.apiKey ?? ''}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: this.provider.model || 'gpt-4o',
        max_tokens: maxTokens ?? this.provider.maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages,
        ],
      }),
    });

    if (!response.ok) {
      const err = await response.text();
      throw new Error(`OpenAI API error ${response.status}: ${err}`);
    }

    const data = await response.json() as {
      choices: Array<{ message: { content: string } }>;
      usage: { prompt_tokens: number; completion_tokens: number };
    };

    return {
      content: data.choices[0]?.message.content ?? '',
      inputTokens: data.usage.prompt_tokens,
      outputTokens: data.usage.completion_tokens,
    };
  }
}

// ─── Ollama Client ────────────────────────────────────────────────────────────

class OllamaClient implements LLMClient {
  constructor(private provider: LLMProvider) {}

  async complete(systemPrompt: string, messages: LLMMessage[], maxTokens?: number): Promise<LLMResponse> {
    const baseUrl = this.provider.baseUrl ?? 'http://localhost:11434';
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.provider.model,
        stream: false,
        options: { num_predict: maxTokens ?? this.provider.maxTokens },
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages,
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`Ollama error ${response.status}`);
    }

    const data = await response.json() as {
      message: { content: string };
      prompt_eval_count?: number;
      eval_count?: number;
    };

    return {
      content: data.message.content,
      inputTokens: data.prompt_eval_count ?? 0,
      outputTokens: data.eval_count ?? 0,
    };
  }
}

// ─── Factory ──────────────────────────────────────────────────────────────────

export function createLLMClient(provider: LLMProvider): LLMClient {
  switch (provider.provider) {
    case 'openai':
    case 'custom':
      return new OpenAICompatibleClient(provider);
    case 'anthropic':
      return new AnthropicClient(provider);
    case 'ollama':
      return new OllamaClient(provider);
    default:
      return new OpenAICompatibleClient(provider);
  }
}
