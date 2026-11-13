import { Injectable } from '@nestjs/common';
import { HttpException } from '@nestjs/common';
import OpenAI from 'openai';
import { z } from 'zod';
import { AiRuntime } from './ai-runtime.js';

export type ProviderCall = {
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number | null;
  maxOutputTokens: number;
  timeoutMs: number;
  system: string;
  input: string;
  /** Opt into supported provider settings for a structured JSON response. */
  outputMode?: 'json';
  signal: AbortSignal;
};
export type ProviderResult = {
  content: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number } | null;
  httpStatus: number;
};
export class AiProviderError extends Error {
  constructor(
    readonly code: string,
    readonly retryable: boolean,
    readonly httpStatus: number | null = null,
  ) {
    super(code);
  }
}
const tokenSchema = z.number().int().min(0).max(4294967295);
const responseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().nullable() }),
        finish_reason: z.string().nullable(),
      }),
    )
    .min(1),
  usage: z
    .object({
      prompt_tokens: tokenSchema,
      completion_tokens: tokenSchema,
      total_tokens: tokenSchema,
    })
    .nullish(),
});
const streamChunkSchema = z.object({
  choices: z.array(
    z.object({
      index: z.number().int(),
      delta: z.object({ content: z.string().nullish() }),
      finish_reason: z.string().nullish(),
    }),
  ),
  usage: responseSchema.shape.usage,
});

@Injectable()
export class AiProvider {
  constructor(private readonly runtime: AiRuntime) {}

  async complete(
    call: ProviderCall,
    onContent?: (content: string) => Promise<void>,
  ): Promise<ProviderResult> {
    this.runtime.assertOrigin(call.baseUrl);
    // Never follow redirects to another origin. Bound response bytes before SDK JSON parsing.
    let responseTooLarge = false;
    const boundedFetch: typeof fetch = async (input, init) => {
      const response = await fetch(input, { ...init, redirect: 'error' });
      if (!response.body) return response;
      let received = 0;
      const body = response.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            received += chunk.byteLength;
            if (received > 2 * 1024 * 1024) {
              responseTooLarge = true;
              controller.error(new AiProviderError('AI_RESPONSE_TOO_LARGE', false));
              return;
            }
            controller.enqueue(chunk);
          },
        }),
      );
      return new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    };
    const client = new OpenAI({
      apiKey: call.apiKey || 'unused',
      baseURL: call.baseUrl,
      timeout: call.timeoutMs,
      maxRetries: 0,
      fetch: boundedFetch,
    });
    // DeepSeek dual-mode models otherwise spend a small JSON output budget on
    // default reasoning before producing any content. Keep this opt-in and
    // restricted to the documented official API/model combination.
    // https://api-docs.deepseek.com/guides/thinking_mode/
    const directJson =
      call.outputMode === 'json' &&
      new URL(call.baseUrl).hostname === 'api.deepseek.com' &&
      ['deepseek-flash', 'deepseek-v4-flash', 'deepseek-v4-pro'].includes(call.model);
    const outputOptions = directJson
      ? { thinking: { type: 'disabled' }, response_format: { type: 'json_object' as const } }
      : {};
    try {
      if (onContent) {
        const stream = await client.chat.completions.create(
          {
            model: call.model,
            messages: [
              { role: 'system', content: call.system },
              { role: 'user', content: call.input },
            ],
            max_tokens: call.maxOutputTokens,
            ...(call.temperature === null ? {} : { temperature: call.temperature }),
            stream: true,
            stream_options: { include_usage: true },
            ...outputOptions,
          },
          { signal: call.signal },
        );
        let content = '';
        let finish: string | null = null;
        let usage: ProviderResult['usage'] = null;
        try {
          for await (const chunk of stream) {
            const parsed = streamChunkSchema.safeParse(chunk);
            if (!parsed.success) throw new AiProviderError('AI_OUTPUT_INVALID', false);
            const first = parsed.data.choices.find((choice) => choice.index === 0);
            if (parsed.data.usage) {
              usage = {
                promptTokens: parsed.data.usage.prompt_tokens,
                completionTokens: parsed.data.usage.completion_tokens,
                totalTokens: parsed.data.usage.total_tokens,
              };
            }
            if (first?.finish_reason) finish = first.finish_reason;
            if (first?.delta.content) {
              content += first.delta.content;
              await onContent(content);
            }
          }
        } finally {
          stream.controller.abort();
        }
        call.signal.throwIfAborted();
        return { content: finish === 'stop' ? content : '', usage, httpStatus: 200 };
      }
      const raw: unknown = await client.chat.completions.create(
        {
          model: call.model,
          messages: [
            { role: 'system', content: call.system },
            { role: 'user', content: call.input },
          ],
          max_tokens: call.maxOutputTokens,
          ...(call.temperature === null ? {} : { temperature: call.temperature }),
          stream: false,
          ...outputOptions,
        },
        { signal: call.signal },
      );
      const parsed = responseSchema.safeParse(raw);
      if (!parsed.success) throw new AiProviderError('AI_OUTPUT_INVALID', false);
      const first = parsed.data.choices[0];
      const usage = parsed.data.usage;
      return {
        content:
          first?.finish_reason === 'length' || first?.finish_reason === 'tool_calls'
            ? ''
            : (first?.message.content ?? ''),
        usage: usage
          ? {
              promptTokens: usage.prompt_tokens,
              completionTokens: usage.completion_tokens,
              totalTokens: usage.total_tokens,
            }
          : null,
        httpStatus: 200,
      };
    } catch (error) {
      // The business callback may reject access/source changes; do not recast it as an upstream fault.
      if (error instanceof HttpException) throw error;
      if (responseTooLarge) throw new AiProviderError('AI_RESPONSE_TOO_LARGE', false);
      if (error instanceof AiProviderError) throw error;
      if (error instanceof OpenAI.APIConnectionTimeoutError || call.signal.aborted)
        throw new AiProviderError('AI_TIMEOUT', true);
      if (error instanceof OpenAI.APIError) {
        const parsedStatus = z.number().int().min(100).max(599).safeParse(error.status);
        const status = parsedStatus.success ? parsedStatus.data : null;
        const retryable = status === null || status === 408 || status === 429 || status >= 500;
        throw new AiProviderError(
          status === 401 || status === 403
            ? 'AI_PROVIDER_AUTH_FAILED'
            : status === 400 || status === 422
              ? 'AI_PROVIDER_PARAMETERS_INVALID'
              : 'UPSTREAM_ERROR',
          retryable,
          status,
        );
      }
      throw new AiProviderError('UPSTREAM_ERROR', true);
    }
  }
}
