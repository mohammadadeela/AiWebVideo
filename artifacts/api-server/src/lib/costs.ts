import { query } from './pool.js';
import { OMNI_COST_PER_SECOND_USD } from './omni-video.js';
import { tokenPrice, ttsCostPerSecondUsd } from '../config/ai-models.js';

export interface CostEvent {
  jobId: string;
  provider: string;
  model: string;
  operation: string;
  quantity: number;
  unit: string;
  unitCostUsd: number;
  metadata?: Record<string, unknown>;
}

/**
 * Records an itemized provider expense and updates the job total together.
 * Cost tracking is intentionally best-effort so a temporary analytics-table
 * issue can never turn a successful customer generation into a failed job.
 */
export async function recordGenerationCost(event: CostEvent): Promise<void> {
  const quantity = Math.max(0, Number(event.quantity) || 0);
  const unitCost = Math.max(0, Number(event.unitCostUsd) || 0);
  const total = quantity * unitCost;
  await query(
    `WITH inserted AS (
       INSERT INTO generation_cost_events
         (job_id,provider,model,operation,quantity,unit,unit_cost_usd,total_cost_usd,metadata)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING total_cost_usd
     )
     UPDATE jobs SET generation_provider=$2,
       generation_cost_usd=COALESCE(generation_cost_usd,0)+(SELECT total_cost_usd FROM inserted),
       updated_at=NOW() WHERE id=$1`,
    [event.jobId, `${event.provider}:${event.model}`, event.model, event.operation, quantity, event.unit, unitCost, total, event.metadata ? JSON.stringify(event.metadata) : null],
  ).catch((error) => console.warn(`[costs] could not record ${event.operation}: ${(error as Error).message}`));
}

export const GEMINI_COST_CATALOG = {
  text: {
    inputToken: Number(process.env.GEMINI_TEXT_INPUT_COST_PER_MILLION_USD ?? 0.50) / 1_000_000,
    outputToken: Number(process.env.GEMINI_TEXT_OUTPUT_COST_PER_MILLION_USD ?? 3.00) / 1_000_000,
  },
  // Gemini Omni Flash (gemini-omni-1.1-flash) per generated second. The older tier keys are kept so existing
  // reports keep working; all of them now price the one video model the product uses.
  video: {
    omni720: OMNI_COST_PER_SECOND_USD['720p'],
    omni1080: OMNI_COST_PER_SECOND_USD['1080p'],
    omni4k: OMNI_COST_PER_SECOND_USD['4k'],
    lite720: OMNI_COST_PER_SECOND_USD['720p'],
    lite1080: OMNI_COST_PER_SECOND_USD['1080p'],
    fast720: OMNI_COST_PER_SECOND_USD['720p'],
    fast1080: OMNI_COST_PER_SECOND_USD['1080p'],
    fast4k: OMNI_COST_PER_SECOND_USD['4k'],
    standard1080: OMNI_COST_PER_SECOND_USD['1080p'],
    standard4k: OMNI_COST_PER_SECOND_USD['4k'],
  },
  // Gemini 3.1 Flash Image, per generated image (ai.google.dev pricing, Nov 2026); input images are 1,120 tokens each.
  image: { twoK: 0.101, fourK: 0.151, inputImageTokens: 1120 },
  /** @deprecated use ttsCostPerSecondUsd(model): the TTS rate changes on 1 Jan 2027. Kept for old reports. */
  ttsAudioSecond: 0.000225,
} as const;

/** Cost of one 2K image with its reference pictures and prompt (input billed at the image model's input rate). */
export function imageCostUsd(model: string, referenceImages: number, promptChars: number, at: Date = new Date()): number {
  const inputTokens = referenceImages * GEMINI_COST_CATALOG.image.inputImageTokens + Math.ceil(promptChars / 4);
  return GEMINI_COST_CATALOG.image.twoK + (inputTokens * tokenPrice(model, at).input) / 1_000_000;
}

export { ttsCostPerSecondUsd };

/** Records a text call at the model's own published rate; thinking tokens are billed as output. */
export async function recordGeminiTextUsage(jobId: string, model: string, operation: string, usage: { promptTokenCount?: number | null; candidatesTokenCount?: number | null; thoughtsTokenCount?: number | null } | null | undefined): Promise<void> {
  const inputTokens = Math.max(0, Number(usage?.promptTokenCount ?? 0));
  const outputTokens = Math.max(0, Number(usage?.candidatesTokenCount ?? 0)) + Math.max(0, Number(usage?.thoughtsTokenCount ?? 0));
  const price = tokenPrice(model);
  await Promise.all([
    inputTokens ? recordGenerationCost({ jobId, provider: 'gemini', model, operation: `${operation}_input`, quantity: inputTokens, unit: 'token', unitCostUsd: price.input / 1_000_000 }) : Promise.resolve(),
    outputTokens ? recordGenerationCost({ jobId, provider: 'gemini', model, operation: `${operation}_output`, quantity: outputTokens, unit: 'token', unitCostUsd: price.output / 1_000_000 }) : Promise.resolve(),
  ]);
}
