import { Router } from 'express';
import captureRouter from './capture.js';
import assistantRouter from './assistant.js';
import uploadsRouter from './uploads.js';
import jobsRouter from './jobs.js';
import userRouter from './user.js';
import paypalRouter from './paypal.js';
import paypalCardSettlementRouter from './paypal-card-settlement.js';
import paypalCardRouter from './paypal-card.js';
import { paypalCardSubscriptionRouter, paypalManagedSubscriptionRouter } from './paypal-card-subscriptions.js';
import growthRouter, { settleGrowthCredits } from './growth.js';
import adminRouter from './admin.js';
import studioRouter from './studio.js';
import studioUploadRouter from './studio-upload.js';
import architectureRouter from './architecture.js';
import productReferenceRouter from './product-reference.js';
import * as path from 'path';
import * as fs from 'fs';
import { Readable } from 'node:stream';
import { ASSETS_DIR } from '../lib/capture.js';
import { getMarketingSettings } from '../lib/marketing.js';
import { verifyPrivateAssetSignature } from '../lib/asset-access.js';
import { getR2Object } from '../lib/r2-storage.js';
import { ensureImageVariant, ensureVideoPoster, parseVariantWidth, sendVariantFile } from '../lib/media-variants.js';
import { requireAuth } from '../lib/auth.js';
import { CREDIT_DISPLAY_MULTIPLIER } from '../lib/growth-offers.js';

import { BRAND } from '../lib/brand.js';
const router = Router();

router.get('/health', (_req, res) => {
  res.json({ status: 'ok', ts: new Date().toISOString() });
});

router.get('/marketing', async (_req, res) => {
  try {
    const settings = await getMarketingSettings();
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.removeHeader('Pragma');
    res.json(settings);
  } catch {
    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
    res.removeHeader('Pragma');
    res.json({ heading: `Made with ${BRAND.name}`, description: 'See short examples created by people using the studio.', videos: { showcase: [], examples: [] } });
  }
});

router.get('/assets/:jobId/:filename', async (req, res) => {
  const { jobId, filename } = req.params;
  if (!/^(?:[0-9a-f-]{36}|marketing)$/i.test(jobId) || !/^[a-z0-9][a-z0-9._-]{0,180}$/i.test(filename)) {
    res.status(400).json({ error: 'Invalid path.' });
    return;
  }
  if (jobId.toLowerCase() !== 'marketing' && !verifyPrivateAssetSignature(jobId, filename, req.query.expires, req.query.sig)) {
    res.status(403).json({ error: 'This media link is invalid or expired.', code: 'ASSET_LINK_EXPIRED' });
    return;
  }
  // Small copies for fast first paint: ?w=32|480|960 for a picture, ?poster=1 for a video's first frame. Same signature as the original.
  const wantsPoster = req.query.poster === '1';
  const variantWidth = parseVariantWidth(req.query.w);
  if ((wantsPoster || variantWidth) && req.query.download !== '1') {
    const variant = wantsPoster ? await ensureVideoPoster(jobId, filename) : await ensureImageVariant(jobId, filename, variantWidth!);
    if (variant && await sendVariantFile(res, variant, jobId.toLowerCase() === 'marketing' ? 'public, max-age=86400, stale-while-revalidate=604800' : 'private, max-age=3600')) return;
    // A tiny preview or poster is never worth downloading the whole original for: say so and let the page fall back.
    if (wantsPoster || (variantWidth !== null && variantWidth <= 64)) {
      res.status(404).setHeader('Cache-Control', 'private, max-age=60');
      res.json({ error: 'No preview for this file.' });
      return;
    }
  }
  const filePath = path.join(ASSETS_DIR, jobId, filename);
  const cacheControl = jobId.toLowerCase() === 'marketing'
    ? 'public, max-age=3600, stale-while-revalidate=86400'
    : 'private, max-age=300, no-transform';

  if (fs.existsSync(filePath)) {
    res.setHeader('Accept-Ranges', 'bytes');
    if (req.query.download === '1') {
      res.setHeader('Cache-Control', 'private, no-store');
      res.download(filePath, filename, (error) => {
        if (error && !res.headersSent) res.status(500).json({ error: 'Download failed.' });
      });
      return;
    }
    res.setHeader('Cache-Control', cacheControl);
    res.removeHeader('Pragma');
    res.sendFile(filePath);
    return;
  }

  try {
    const range = typeof req.headers.range === 'string' ? req.headers.range : null;
    const object = await getR2Object(jobId, filename, range);
    if (!object || object.status === 404) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }
    if (!object.ok || !object.body) {
      console.error(`[r2] asset read failed job=${jobId} file=${filename} status=${object.status}`);
      res.status(502).json({ error: 'Asset storage is temporarily unavailable.' });
      return;
    }

    for (const header of ['content-type', 'content-length', 'content-range', 'etag', 'last-modified']) {
      const value = object.headers.get(header);
      if (value) res.setHeader(header, value);
    }
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', req.query.download === '1' ? 'private, no-store' : cacheControl);
    res.removeHeader('Pragma');
    if (req.query.download === '1') {
      res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/["\r\n]/g, '_')}"`);
    }
    res.status(object.status);
    Readable.fromWeb(object.body as never).pipe(res);
  } catch (error) {
    console.error(`[r2] asset read error job=${jobId} file=${filename}: ${(error as Error).message}`);
    if (!res.headersSent) res.status(502).json({ error: 'Asset storage is temporarily unavailable.' });
  }
});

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

function customerCreditPayload(value: unknown, key?: string): unknown {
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

router.use((req, res, next) => {
  if (req.path.startsWith('/admin') || req.path.startsWith('/growth')) {
    next();
    return;
  }
  const sendJson = res.json.bind(res);
  res.json = ((body: unknown) => sendJson(customerCreditPayload(body))) as typeof res.json;
  next();
});

router.get('/user/me', requireAuth, async (req, _res, next) => {
  await settleGrowthCredits(req.user!.id)
    .then((growth) => {
      if (growth) req.user!.creditsBalance = growth.balanceInternal;
    })
    .catch((error) => {
      console.warn(`[growth] could not settle account ${req.user!.id}: ${(error as Error).message}`);
    });
  next();
});

router.use('/capture', captureRouter);
router.use('/uploads', uploadsRouter);
router.use('/jobs', jobsRouter);
router.use('/user', userRouter);
router.use('/auth', userRouter);
router.use('/studio/upload', studioUploadRouter);
router.use('/studio', studioRouter);
router.use('/architecture', architectureRouter);
router.use('/product-reference', productReferenceRouter);
router.use('/paypal', paypalManagedSubscriptionRouter);
router.use('/paypal', paypalRouter);
router.use('/paypal-card', paypalCardSubscriptionRouter);
router.use('/paypal-card', paypalCardSettlementRouter);
router.use('/paypal-card', paypalCardRouter);
router.use('/growth', growthRouter);
router.use('/assistant', assistantRouter);
router.use('/admin', adminRouter);

export default router;