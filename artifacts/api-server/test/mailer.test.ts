import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mailRoute } from '../src/lib/mailer.js';

const source = readFileSync(new URL('../src/lib/mailer.ts', import.meta.url).pathname.replace('/dist-test/../', '/'), 'utf8');

test('mail goes out through our own mail service when there is one, and the mailbox until then', () => {
  // A transactional service (Resend, Brevo, Hostinger…): host, user, key. Port 465 is the wrapped-TLS one.
  assert.deepEqual(mailRoute({ SMTP_HOST: 'smtp.resend.com', SMTP_USER: 'resend', SMTP_PASS: 're_abc 123' } as never), { host: 'smtp.resend.com', port: 587, user: 'resend', pass: 're_abc123' });
  assert.deepEqual(mailRoute({ SMTP_HOST: 'smtp.hostinger.com', SMTP_PORT: '465', SMTP_USER: 'hello@aiwebvideo.com', SMTP_PASS: 'x' } as never)?.port, 465);
  // Until one is set up: the Gmail mailbox, its app password with or without the spaces Google shows.
  assert.deepEqual(mailRoute({ EMAIL_USER: 'me@gmail.com', EMAIL_PASS: 'abcd efgh ijkl mnop' } as never), { host: 'smtp.gmail.com', port: 587, user: 'me@gmail.com', pass: 'abcdefghijklmnop' });
  // Half a configuration sends nothing, rather than failing on every email at the worst moment.
  assert.equal(mailRoute({ SMTP_HOST: 'smtp.resend.com', SMTP_PASS: 'x' } as never), null);
  assert.equal(mailRoute({} as never), null);
});

test('no email carries a picture, an attachment or a tracking pixel', () => {
  assert.doesNotMatch(source, /<img/i, 'a remote picture is fetched from our server when the email is opened: that is a tracking pixel to a filter');
  assert.doesNotMatch(source, /attachments\s*:/, 'nothing is ever attached to an email');
  assert.doesNotMatch(source, /background-image|url\(/i);
});

test('every email says who it is from, where a reply goes, and how to stop the ones nobody asked for', () => {
  // One way out for all of them, so none can be sent with the wrong From or without a plain-text part.
  assert.equal((source.match(/await t\.sendMail\(/g) ?? []).length, 1, 'only the one shared path sends');
  assert.match(source, /from: fromLine\(\)/);
  assert.match(source, /replyTo: replyTo\(\)/);
  assert.match(source, /envelope: \{ from, to: message\.to \}/, 'the envelope and the From agree, which is what SPF and DKIM are checked against');
  assert.match(source, /'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'/);
  // A code or a receipt must never trigger an out-of-office reply loop.
  assert.match(source, /'Auto-Submitted': 'auto-generated'/);
  // The two emails nobody asked for one by one carry the unsubscribe; codes and receipts do not need it.
  for (const fn of ['sendWelcomeEmail', 'sendProductionReadyEmail']) {
    const body = source.slice(source.indexOf(`export async function ${fn}`), source.indexOf(`export async function ${fn}`) + 700);
    assert.match(body, /kind: 'notice'/, `${fn} is a notice`);
  }
  assert.doesNotMatch(source, /Action needed/i, 'a subject line that reads like spam is filtered like spam');
  // MAIL_FROM is an address of our own; the mailbox that signs in is not necessarily the one people see.
  assert.match(source, /process\.env\.MAIL_FROM/);
});
