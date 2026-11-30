import { Router } from 'express';
import { requireAdmin } from '../lib/auth.js';
import { sendError } from '../lib/errors.js';
import { availableShowcase, ensureShowcase, showcaseFile } from '../linklest/showcase.js';

/** The Features page pictures: public, cached, and remade on the owner's request. */
const router = Router();

router.get('/showcase', async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({ images: await availableShowcase() });
  } catch (error) { sendError(res, error); }
});

router.get('/showcase/:name', async (req, res) => {
  const match = String(req.params.name).match(/^([a-z0-9-]{1,40})\.png$/);
  const file = match ? await showcaseFile(match[1]) : null;
  if (!file) { res.status(404).end(); return; }
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.type('png').sendFile(file);
});

router.post('/showcase/remake', requireAdmin, async (_req, res) => {
  void ensureShowcase({ force: true });
  res.json({ ok: true, started: true });
});

export default router;
