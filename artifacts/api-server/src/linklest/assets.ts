import * as fs from 'node:fs/promises';
import { ensureLocalAsset } from '../lib/r2-storage.js';

const LOCAL_ASSET = /^\/api\/assets\/([0-9a-f-]{36})\/([a-z0-9][a-z0-9._-]{0,180})(?:\?.*)?$/i;

/** The bytes of a stored chat file ("/api/assets/<chat>/<file>"), from local disk or durable storage; null if gone. */
export async function readAssetBuffer(url: string): Promise<Buffer | null> {
  const match = url.match(LOCAL_ASSET);
  if (!match) return null;
  try {
    const local = await ensureLocalAsset(match[1], match[2]);
    return local ? await fs.readFile(local) : null;
  } catch {
    return null;
  }
}
