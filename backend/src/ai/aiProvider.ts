import { z } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export interface AIProvider {
  readonly name: string;
  readonly model: string;
  generateStructured<T>(
    systemPrompt: string,
    userPrompt: string,
    schema: z.ZodType<T, z.ZodTypeDef, unknown>,
    externalSignal?: AbortSignal
  ): Promise<T>;
}

function combineSignals(timeoutMs: number, externalSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('AI request timed out')), timeoutMs);

  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

function parseJsonAndValidate<T>(
  rawText: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>
): T {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new AppError('AI provider returned malformed JSON', 502, 'AI_MALFORMED_RESPONSE');
  }

  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw new AppError(
      `AI response failed schema validation: ${result.error.issues[0]?.message || 'Invalid structure'}`,
      422,
      'AI_INVALID_OUTPUT'
    );
  }
  return result.data;
}

class GeminiAIProvider implements AIProvider {
  readonly name = 'gemini';
  readonly model: string;
  private readonly apiKey: string;

  constructor(apiKey: string, model: string) {
    this.apiKey = apiKey;
    this.model = model;
  }

  async generateStructured<T>(
    systemPrompt: string,
    userPrompt: string,
    schema: z.ZodType<T, z.ZodTypeDef, unknown>,
    externalSignal?: AbortSignal
  ): Promise<T> {
    const { signal, cleanup } = combineSignals(env.aiTimeoutMs, externalSignal);
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2,
          },
        }),
      });

      if (res.status === 429) {
        throw new AppError('AI provider rate limit exceeded. Please try again shortly.', 429, 'AI_RATE_LIMITED');
      }
      if (!res.ok) {
        throw new AppError(`AI provider request failed (${res.status})`, 502, 'AI_PROVIDER_ERROR');
      }

      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        throw new AppError('AI provider returned an empty response', 502, 'AI_EMPTY_RESPONSE');
      }

      return parseJsonAndValidate(text, schema);
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new AppError('AI request timed out or was cancelled', 504, 'AI_TIMEOUT');
      }
      throw new AppError('AI provider request failed', 502, 'AI_PROVIDER_ERROR');
    } finally {
      cleanup();
    }
  }
}

class OpenAIProvider implements AIProvider {
  readonly name = 'openai';
  readonly model: string;
  private readonly apiKey: string;

  constructor(apiKey: string, model: string) {
    this.apiKey = apiKey;
    this.model = model;
  }

  async generateStructured<T>(
    systemPrompt: string,
    userPrompt: string,
    schema: z.ZodType<T, z.ZodTypeDef, unknown>,
    externalSignal?: AbortSignal
  ): Promise<T> {
    const { signal, cleanup } = combineSignals(env.aiTimeoutMs, externalSignal);
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        signal,
        body: JSON.stringify({
          model: this.model,
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });

      if (res.status === 429) {
        throw new AppError('AI provider rate limit exceeded. Please try again shortly.', 429, 'AI_RATE_LIMITED');
      }
      if (!res.ok) {
        throw new AppError(`AI provider request failed (${res.status})`, 502, 'AI_PROVIDER_ERROR');
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = json?.choices?.[0]?.message?.content;
      if (!text) {
        throw new AppError('AI provider returned an empty response', 502, 'AI_EMPTY_RESPONSE');
      }

      return parseJsonAndValidate(text, schema);
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new AppError('AI request timed out or was cancelled', 504, 'AI_TIMEOUT');
      }
      throw new AppError('AI provider request failed', 502, 'AI_PROVIDER_ERROR');
    } finally {
      cleanup();
    }
  }
}

let testOverrideProvider: AIProvider | null = null;

export function setAIProviderForTesting(provider: AIProvider | null): void {
  testOverrideProvider = provider;
}

export function getAIProvider(): AIProvider {
  if (testOverrideProvider) {
    return testOverrideProvider;
  }

  if (!env.aiApiKey) {
    throw new AppError(
      'AI Facilitator is not configured. Please set AI_API_KEY in backend/.env.',
      503,
      'AI_NOT_CONFIGURED'
    );
  }

  if (env.aiProvider === 'openai') {
    return new OpenAIProvider(env.aiApiKey, env.aiModel || 'gpt-4o-mini');
  }

  return new GeminiAIProvider(env.aiApiKey, env.aiModel || 'gemini-3.5-flash-lite');
}
