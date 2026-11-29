import { Router } from 'express';
import { tryAuth } from '../lib/auth.js';
import { createTurnLimiter } from '../lib/assistant.js';
import { isFunnelEvent, recordFunnelEvent, visitorId } from '../lib/funnel.js';

const router = Router();
// Generous for a person, useless for flooding the table.
const allow = createTurnLimiter(120, 10 * 60 * 1000);

/** POST /api/events {event, path}: one funnel step from the page. Always answers 204, so it never shows an error. */
router.post('/', tryAuth, (req, res) => {
  const body = (req.body ?? {}) as { event?: unknown; path?: unknown };
  const address = req.ip ?? req.socket.remoteAddress ?? 'unknown';
  if (isFunnelEvent(body.event) && allow(`ip:${address}`)) {
    const path = typeof body.path === 'string' && body.path.startsWith('/') ? body.path : null;
    void recordFunnelEvent(body.event, visitorId(address, req.get('user-agent') ?? ''), req.user?.id ?? null, path);
  }
  res.status(204).end();
});

export default router;
