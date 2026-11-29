import { CREDIT_DISPLAY_MULTIPLIER } from './growth-offers.js';

/**
 * The database counts internal credits; people see internal x5. Every JSON answer outside /admin and /growth passes
 * through customerCreditPayload (routes/index.ts), and streamed answers (the assistant) call it themselves.
 */
const CUSTOMER_CREDIT_FIELDS = new Set([
  'creditsBalance',
  'creditsSpent',
  'creditsRemaining',
  'creditsGranted',
  'totalCredits',
  'perSecondCredits',
  'videoCredits',
  'photoCredits',
  'narrationCredits',
  'balance',
  'reservedCredits',
  'costCredits',
  'additionalRequired',
  'shortfall',
  'requiredCredits',
  'refundedCredits',
  'chargedCredits',
  'creditsLost',
  'creditsUsed',
  'creditsAdded',
  'delta',
]);

function scaleCreditTextNumber(rawNumber: string): string {
  const numeric = Number(rawNumber.replace(/,/g, ''));
  return Number.isFinite(numeric)
    ? Math.round(numeric * CREDIT_DISPLAY_MULTIPLIER).toLocaleString('en-US')
    : rawNumber;
}

function customerCreditText(value: string): string {
  if (!/\bcredits?\b/i.test(value)) return value;
  return value
    .replace(/(\d[\d,]*)\s+credits\b/gi, (_match, rawNumber: string) => `${scaleCreditTextNumber(rawNumber)} credits`)
    .replace(/\b(You have)\s+(\d[\d,]*)\b/gi, (_match, prefix: string, rawNumber: string) => `${prefix} ${scaleCreditTextNumber(rawNumber)}`)
    .replace(/\b(add)\s+(\d[\d,]*)\s+more\b/gi, (_match, prefix: string, rawNumber: string) => `${prefix} ${scaleCreditTextNumber(rawNumber)} more`)
    .replace(/\b(you need)\s+(\d[\d,]*)\s+more\b/gi, (_match, prefix: string, rawNumber: string) => `${prefix} ${scaleCreditTextNumber(rawNumber)} more`);
}

export function customerCreditPayload(value: unknown, key?: string): unknown {
  if (typeof value === 'number' && key && CUSTOMER_CREDIT_FIELDS.has(key)) {
    return Math.round(value * CREDIT_DISPLAY_MULTIPLIER);
  }
  if (typeof value === 'string') return customerCreditText(value);
  if (Array.isArray(value)) return value.map((item) => customerCreditPayload(item));
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([childKey, childValue]) => [
        childKey,
        customerCreditPayload(childValue, childKey),
      ]),
    );
  }
  return value;
}

