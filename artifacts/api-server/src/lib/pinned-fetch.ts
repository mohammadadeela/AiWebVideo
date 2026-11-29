import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import type { LookupFunction } from 'node:net';
import { Readable } from 'node:stream';
import zlib from 'node:zlib';
import { isPublicAddress } from './ssrf.js';

/**
 * fetch() for addresses people give us, with the address checked at the moment of connecting (DNS pinning).
 * validateUrl() checks the name before the request, but a hostile DNS server can answer differently a millisecond
 * later ("DNS rebinding"); here the socket can only ever open to a public address, because the check runs inside the
 * connection's own lookup. Same shape as fetch for the subset the page reader uses (redirect: manual).
 */
export const publicOnlyLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true, verbatim: true }, (error, addresses) => {
    if (error) { callback(error, '', 4); return; }
    const list = (Array.isArray(addresses) ? addresses : [addresses]) as dns.LookupAddress[];
    if (!list.length || list.some((entry) => !isPublicAddress(entry.address))) {
      callback(Object.assign(new Error(`Blocked address for ${hostname}`), { code: 'EBLOCKED' }), '', 4);
      return;
    }
    if ((options as dns.LookupOptions).all) (callback as unknown as (error: null, list: dns.LookupAddress[]) => void)(null, list);
    else callback(null, list[0].address, list[0].family);
  });
};

export async function pinnedFetch(url: string, init: { headers?: Record<string, string>; signal?: AbortSignal; redirect?: string } = {}): Promise<Response> {
  const target = new URL(url);
  const client = target.protocol === 'https:' ? https : http;
  return new Promise<Response>((resolve, reject) => {
    const request = client.request(target, {
      method: 'GET',
      headers: { 'Accept-Encoding': 'gzip, deflate, br', ...init.headers },
      lookup: publicOnlyLookup,
      signal: init.signal,
    }, (incoming) => {
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (value === undefined || name === 'content-encoding') continue;
        for (const item of Array.isArray(value) ? value : [value]) headers.append(name, item);
      }
      const encoding = String(incoming.headers['content-encoding'] ?? '').toLowerCase();
      const decoded = encoding === 'gzip' || encoding === 'x-gzip' ? incoming.pipe(zlib.createGunzip())
        : encoding === 'deflate' ? incoming.pipe(zlib.createInflate())
        : encoding === 'br' ? incoming.pipe(zlib.createBrotliDecompress())
        : incoming;
      decoded.on('error', () => incoming.destroy());
      const status = incoming.statusCode ?? 502;
      const nullBody = status === 204 || status === 304 || (status >= 300 && status < 400);
      if (nullBody) incoming.resume();
      resolve(new Response(nullBody ? null : (Readable.toWeb(decoded as Readable) as unknown as ReadableStream), { status: Math.max(200, Math.min(599, status)), headers }));
    });
    request.on('error', reject);
    request.end();
  });
}
