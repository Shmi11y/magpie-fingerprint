import { buildRequest, type DetectConfig } from '../vendor/lmfpd-sdk/index.js';
import type { Sample } from './types';
import { boundedText } from './http';

// Use the same one-shot Magpie transport as fingerprinting, but do not run
// the SDK's numeric-output validator against prose or SVG.
export async function requestProbe(
  config: DetectConfig,
  prompt: string,
  signal: AbortSignal,
): Promise<Sample> {
  const req = buildRequest({ ...config, count: 1, strict: false }, prompt);
  if ('error' in req) throw new Error(req.error);
  const response = await fetch(req.url, {
    method: 'POST',
    headers: req.headers,
    body: JSON.stringify(req.body),
    signal,
    redirect: 'error',
    timeout: false,
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('HTTP ' + response.status);
  }
  const raw = await boundedText(response, 2 * 1024 * 1024);
  let text = '',
    done = false;
  const stream =
    response.headers.get('content-type')?.includes('text/event-stream') ||
    /^(?:event:|data:)/.test(raw.trimStart());
  const frames = stream
    ? raw
        .split(/\r?\n\r?\n/)
        .map((f) =>
          f
            .split(/\r?\n/)
            .filter((line) => line.startsWith('data:'))
            .map((l) => l.slice(5).trimStart())
            .join('\n'),
        )
        .filter(Boolean)
    : [raw];
  for (const frame of frames) {
    if (frame.trim() === '[DONE]') continue;
    let e;
    try {
      e = JSON.parse(frame);
    } catch {
      throw new Error('Invalid model response');
    }
    const r = e.response ?? e;
    if (
      e.error ||
      r.error ||
      e.type === 'error' ||
      e.type === 'response.failed' ||
      e.type === 'response.incomplete' ||
      ['failed', 'incomplete', 'cancelled'].includes(r.status)
    )
      throw new Error('Probe request failed or incomplete');
    const choice = e.choices?.[0];
    const finish = choice?.finish_reason ?? e.delta?.stop_reason ?? e.stop_reason;
    if (
      choice?.delta?.refusal ||
      choice?.message?.refusal ||
      e.type?.startsWith('response.refusal') ||
      r.output?.some((o: any) => o.content?.some((c: any) => c.type === 'refusal')) ||
      ['refusal', 'content_filter'].includes(finish)
    )
      throw new Error('Request blocked by content policy');
    if (finish && !['end_turn', 'stop', 'stop_sequence'].includes(finish))
      throw new Error('Probe response truncated or incomplete');
    const delta =
      choice?.delta?.content ??
      choice?.message?.content ??
      (e.type === 'response.output_text.delta'
        ? e.delta
        : e.type === 'content_block_delta' && e.delta?.type === 'text_delta'
          ? e.delta.text
          : e.type === 'content_block_start' && e.content_block?.type === 'text'
            ? e.content_block.text
            : undefined);
    if (typeof delta === 'string') text += delta;
    if (!text && e.type === 'response.output_text.done' && typeof e.text === 'string')
      text = e.text;
    if (e.type === 'response.completed' || !stream) {
      const content = r.output?.flatMap((item: any) => item.content ?? []) ?? r.content;
      if (Array.isArray(content))
        text =
          content
            .filter((c) => ['text', 'output_text'].includes(c.type))
            .map((c) => c.text)
            .join('') || text;
    }
    if (finish || e.type === 'response.completed' || (r.status === 'completed' && !stream))
      done = true;
    if (text.length > 100000) throw new Error('Probe response too large');
  }
  if (!done || !text.trim()) throw new Error('No complete text reply');
  return {
    state: 'complete',
    text,
    raw_text: text,
    count: 0,
    expected_count: 0,
    first_byte_ms: null,
    response_id: null,
    response_model: null,
    error: null,
  };
}
