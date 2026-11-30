import { createHash } from 'node:crypto';

/**
 * Content-Security-Policy for the Linklest page. Inline scripts of the HTML (the tiny theme/language boot script)
 * are allowed by their exact hash, computed from the built index.html at start, so nothing else inline can run.
 * Google sign-in (Firebase) and PayPal are the only third parties; pictures and media may come from any https site
 * (link previews show the page's own photos).
 */
export function inlineScriptHashes(html: string): string[] {
  const hashes: string[] = [];
  for (const match of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
    const attributes = match[1] ?? '';
    if (/\ssrc\s*=/i.test(attributes)) continue;
    const type = attributes.match(/\stype\s*=\s*["']?([^"'\s>]+)/i)?.[1]?.toLowerCase();
    if (type && !['module', 'text/javascript', 'application/javascript'].includes(type)) continue; // data, not code
    hashes.push(`'sha256-${createHash('sha256').update(match[2], 'utf8').digest('base64')}'`);
  }
  return [...new Set(hashes)];
}

export function buildCsp(html: string, options: { production: boolean }): string {
  const google = ['https://apis.google.com', 'https://www.gstatic.com', 'https://accounts.google.com'];
  const firebase = ['https://*.firebaseapp.com', 'https://*.web.app', 'https://*.googleapis.com'];
  // The in-page checkout: PayPal's script, its card-field and button frames, and the calls they make.
  const paypal = ['https://www.paypal.com', 'https://www.sandbox.paypal.com', 'https://*.paypal.com', 'https://*.paypalobjects.com'];
  // Google Pay for one-time credits: Google's pay.js, its sheet and the calls it makes.
  const googlePay = ['https://pay.google.com', 'https://payments.google.com'];
  const directives: Array<[string, string[]]> = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'", ...inlineScriptHashes(html), ...google, ...paypal, ...googlePay]],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'data:', 'blob:', 'https:']],
    ['media-src', ["'self'", 'blob:', 'https:']],
    ['font-src', ["'self'", 'data:']],
    ['connect-src', ["'self'", ...firebase, 'https://securetoken.googleapis.com', 'https://identitytoolkit.googleapis.com', ...paypal, ...googlePay]],
    ['frame-src', ["'self'", ...firebase, 'https://accounts.google.com', ...paypal, ...googlePay]],
    ['worker-src', ["'self'", 'blob:']],
    ['manifest-src', ["'self'"]],
    ['form-action', ["'self'", ...paypal]],
    ['frame-ancestors', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['object-src', ["'none'"]],
  ];
  const policy = directives.map(([name, values]) => `${name} ${values.join(' ')}`);
  if (options.production) policy.push('upgrade-insecure-requests');
  policy.push('report-uri /api/csp-report');
  return policy.join('; ');
}

/** The part that is always enforced: it cannot break the page's own scripts, sign-in or checkout. */
export const BASELINE_CSP = "frame-ancestors 'none'; base-uri 'self'; object-src 'none'";
