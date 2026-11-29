import type { Content, Part } from './agent.js';

/**
 * Keeps what the model re-reads on every message small, so a long chat never costs more per message than a short
 * one (each message has one fixed price). The newest turns stay exactly as they were; older tool results are cut to a
 * short excerpt (still inside a DATA block, so it stays untrusted); the oldest turns go when the budget is still
 * exceeded, always cutting at a plain user message so the conversation keeps a valid shape.
 */
export const KEEP_RECENT = 6;
export const HISTORY_BUDGET_CHARS = 40_000;

const size = (content: Content) => JSON.stringify(content).length;

function isPlainUser(content: Content): boolean {
  return content.role === 'user'
    && content.parts.some((part) => typeof part.text === 'string')
    && !content.parts.some((part) => part.functionResponse);
}

function shortResponse(response: unknown): Record<string, unknown> {
  const raw = JSON.stringify(response ?? {});
  if (raw.length <= 600) return (response ?? {}) as Record<string, unknown>;
  const excerpt = raw.replace(/<<<DATA|DATA>>>/g, '').slice(0, 400);
  return { note: 'Earlier result, shortened.', excerpt: `<<<DATA\n${excerpt}\nDATA>>>` };
}

function shrink(content: Content): Content {
  return {
    ...content,
    parts: content.parts.map((part): Part => {
      if (part.functionResponse) {
        return { ...part, functionResponse: { ...part.functionResponse, response: shortResponse(part.functionResponse.response) } };
      }
      if (part.inlineData) return { text: '[earlier attachment]' };
      return part;
    }),
  };
}

export function compactHistory(history: Content[], budget = HISTORY_BUDGET_CHARS): Content[] {
  const out = history.map((content, index) => (index >= history.length - KEEP_RECENT ? content : shrink(content)));
  let total = out.reduce((sum, content) => sum + size(content), 0);
  let start = 0;
  const lastDroppable = out.length - KEEP_RECENT;
  while (total > budget && start < lastDroppable) {
    total -= size(out[start]);
    start += 1;
    while (start < out.length && !isPlainUser(out[start])) {
      total -= size(out[start]);
      start += 1;
    }
  }
  const kept = out.slice(start);
  // No safe place to cut inside the budget: keep everything (shortened) rather than break the conversation.
  return kept.length && isPlainUser(kept[0]) ? kept : out;
}
