import nodemailer, { type Transporter } from 'nodemailer';
import { logger } from './logger.js';

import { BRAND } from './brand.js';
let transporter: Transporter | null | undefined;

// Never log a full address to stdout/pino — only the first two characters
// of the local part plus the domain, e.g. "jo***@gmail.com".
function redactEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  return `${local.slice(0, 2)}***@${domain}`;
}

/**
 * Who the email is from. A product whose links point at one domain but whose mail comes from a personal mailbox at
 * another is the shape of a phishing attempt, and filters treat it that way: MAIL_FROM is an address at our own
 * domain (set once the domain's mail records are in place), and the mailbox that actually sends is the fallback.
 */
function getSenderEmail(): string {
  const chosen = (process.env.MAIL_FROM || '').trim();
  const address = /<([^>]+)>/.exec(chosen)?.[1] ?? chosen;
  return (address || process.env.EMAIL_USER || '').trim();
}

/** The "From" line, name included. */
function fromLine(): string {
  const chosen = (process.env.MAIL_FROM || '').trim();
  if (chosen.includes('<')) return chosen;
  return `"${BRAND_NAME}" <${getSenderEmail()}>`;
}

/** Where a person's reply goes. A real mailbox someone reads, never a black hole. */
function replyTo(): string | undefined {
  const address = (process.env.MAIL_REPLY_TO || process.env.SUPPORT_EMAIL || process.env.EMAIL_USER || '').trim();
  return address && address !== getSenderEmail() ? address : undefined;
}

/** Where the mail actually goes out: a mail service of our own when set (SMTP_HOST), otherwise the Gmail mailbox. */
export function mailRoute(env: NodeJS.ProcessEnv = process.env): { host: string; port: number; user: string; pass: string } | null {
  const pass = (env.SMTP_PASS || env.EMAIL_PASS || '').replace(/\s+/g, '');
  const host = (env.SMTP_HOST || '').trim();
  if (host) {
    const user = (env.SMTP_USER || '').trim();
    return user && pass ? { host, port: Number(env.SMTP_PORT) || 587, user, pass } : null;
  }
  const user = (env.EMAIL_USER || '').trim();
  return user && (env.EMAIL_PASS || '').trim() ? { host: 'smtp.gmail.com', port: 587, user, pass: (env.EMAIL_PASS || '').replace(/\s+/g, '') } : null;
}

/**
 * One transporter for the whole server, kept signed in between emails. It speaks to whatever mail service is
 * configured — a transactional service of our own (SMTP_HOST, SMTP_USER, SMTP_PASS: Resend, Brevo, Hostinger…) or,
 * until one is set up, the Gmail mailbox in EMAIL_USER / EMAIL_PASS (an App Password, with or without its spaces).
 */
function getTransporter(): Transporter | null {
  if (transporter !== undefined) return transporter;

  const route = mailRoute();
  if (!route) {
    logger.warn('[email] No mail service configured (SMTP_HOST/SMTP_USER/SMTP_PASS or EMAIL_USER/EMAIL_PASS) — email delivery is unavailable.');
    transporter = null;
    return null;
  }

  logger.info(`[email] Sending through ${route.host} as ${redactEmail(route.user)}, from ${redactEmail(getSenderEmail())}`);

  transporter = nodemailer.createTransport({
    host: route.host,
    port: route.port,
    secure: route.port === 465,
    requireTLS: route.port !== 465,
    auth: { user: route.user, pass: route.pass },
    tls: { rejectUnauthorized: true },
    // Keep the signed-in SMTP connection open between emails: a sign-in code then goes out in a fraction of a
    // second instead of paying the TLS + login handshake every time.
    pool: true,
    maxConnections: 2,
    maxMessages: 200,
  });

  return transporter;
}

export const isMailerConfigured = () => getTransporter() !== null;

/**
 * Verifies the SMTP connection once at server startup so a bad app password
 * or a typo'd address shows up immediately in the logs, instead of silently
 * failing the first time someone tries to sign up. Call this from index.ts.
 */
export async function verifyEmailConnection(): Promise<void> {
  if (!mailRoute()) {
    logger.info('[email] Skipping SMTP verify — credentials not set');
    return;
  }
  const t = getTransporter();
  if (!t) return;
  try {
    await t.verify();
    logger.info('[email] SMTP connection verified successfully');
  } catch (err) {
    logger.error({ err }, '[email] SMTP connection FAILED');
    transporter = null;
  }
}

/* ── Shared branded header ─────────────────────────────────────────── */
const BRAND_NAME = BRAND.name;
const BRAND_URL = (process.env.NEXT_PUBLIC_APP_URL || BRAND.siteUrl).replace(/\/$/, '');

function emailShell(bodyHtml: string): string {
  // Calm, and with no picture in it. A remote image in an email is fetched from our server when it is opened, which
  // is how a tracking pixel works and how filters read it; some mail apps even show it as an attachment. The name is
  // written in text instead, so the email looks the same with pictures turned off, as they are by default.
  const accent = BRAND.colors.accentText;
  return `
    <div style="font-family:-apple-system,'Segoe UI',Arial,sans-serif;max-width:480px;margin:0 auto;padding:0;background:#ffffff;border:1px solid #ececec;border-radius:14px;overflow:hidden;">
      <div style="padding:22px 30px;border-bottom:1px solid #ececec;text-align:left;background:#ffffff;">
        <a href="${BRAND_URL}" style="text-decoration:none;color:${BRAND.colors.ink};" target="_blank">
          <span style="font-size:20px;line-height:28px;font-weight:700;letter-spacing:-0.5px;color:${BRAND.colors.ink};">${escapeHtml(BRAND_NAME)}</span>
        </a>
      </div>
      <div style="padding:30px;background:#ffffff;">
        ${bodyHtml.replaceAll('#6d3fc0', accent)}
      </div>
      <div style="padding:14px 30px;background:#fafafa;border-top:1px solid #ececec;text-align:center;font-size:11px;color:#8a8a8a;">
        ${escapeHtml(BRAND_NAME)} · ${escapeHtml(BRAND.tagline)}
      </div>
    </div>`;
}

/**
 * Every email leaves through here: the same From, a reply that reaches a real mailbox, a plain-text part beside the
 * HTML, and never an attachment. `kind` says what it is. A code or a receipt is asked for and expected, so it carries
 * the headers that keep it out of an auto-reply loop; anything the person did not ask for one by one (a welcome, a
 * "your video is ready") carries the one-click unsubscribe that Gmail and Yahoo now require of such mail.
 */
async function deliver(message: { to: string; subject: string; html: string; text: string; kind: 'asked' | 'notice' }): Promise<boolean> {
  const t = getTransporter();
  if (!t) return false;
  const from = getSenderEmail();
  const headers: Record<string, string> = message.kind === 'asked'
    ? { 'Auto-Submitted': 'auto-generated', 'X-Auto-Response-Suppress': 'All' }
    : {
      'List-Unsubscribe': `<${BRAND_URL}/profile#notifications>, <mailto:${from}?subject=unsubscribe>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    };
  await t.sendMail({
    from: fromLine(),
    sender: from,
    replyTo: replyTo(),
    envelope: { from, to: message.to },
    to: message.to,
    subject: message.subject,
    html: message.html,
    text: message.text,
    headers,
  });
  return true;
}

/**
 * Sends a 6-digit sign-up verification code and returns true only after
 * Gmail accepts the message. In development the code may also be logged for
 * debugging, but callers still receive false when there was no real delivery.
 */
export async function sendVerificationCodeEmail(to: string, code: string): Promise<boolean> {
  const t = getTransporter();

  // Deliberately plain: no images, no links, no tracking, a real text part. Spam filters treat a short personal-looking
  // message from a mailbox very differently from a branded HTML newsletter with remote pictures and buttons.
  const html = `<div style="font-family:-apple-system,'Segoe UI',Arial,sans-serif;font-size:15px;line-height:1.5;color:#222;max-width:420px">
<p style="margin:0 0 12px">Your ${escapeHtml(BRAND_NAME)} sign-in code:</p>
<p style="margin:0 0 12px;font-size:30px;font-weight:700;letter-spacing:6px">${code}</p>
<p style="margin:0;color:#666;font-size:13px">It expires in 10 minutes. If you did not ask for it, ignore this email.</p>
</div>`;

  if (!t) {
    if (process.env.NODE_ENV !== 'production') {
      logger.warn(`[email] DEV FALLBACK — verification code for ${redactEmail(to)}: ${code}`);
    }
    return false;
  }

  try {
    await deliver({
      to,
      subject: `Your ${BRAND_NAME} code: ${code}`,
      html,
      text: `Your ${BRAND_NAME} sign-in code: ${code}\n\nIt expires in 10 minutes. If you did not ask for it, ignore this email.`,
      kind: 'asked',
    });
    logger.info(`[email] Verification email sent to ${redactEmail(to)}`);
    return true;
  } catch (err) {
    logger.error({ err }, '[email] Failed to send verification email');
    if (process.env.NODE_ENV !== 'production') {
      logger.warn(`[email] DEV FALLBACK — verification code for ${redactEmail(to)}: ${code}`);
    }
    return false;
  }
}


/** Sends the 6-digit code used to reset a local account password. */
export async function sendPasswordResetCodeEmail(to: string, code: string): Promise<boolean> {
  const t = getTransporter();

  const html = emailShell(`
    <p style="font-size:15px;color:#333;margin:0 0 4px;text-align:center;">Your password reset code is</p>
    <div style="text-align:center;margin:20px 0;">
      <span style="font-size:36px;letter-spacing:8px;font-weight:800;color:#111;">${code}</span>
    </div>
    <p style="font-size:13px;color:#888;text-align:center;margin:0;">This code expires in 10 minutes. If you did not request a password reset, you can safely ignore this email.</p>
  `);

  if (!t) {
    if (process.env.NODE_ENV !== 'production') {
      logger.warn(`[email] DEV FALLBACK — password reset code for ${redactEmail(to)}: ${code}`);
    }
    return false;
  }

  try {
    await deliver({
      to,
      subject: `${code} is your ${BRAND_NAME} password reset code`,
      html,
      text: `Your ${BRAND_NAME} password reset code is ${code}. It expires in 10 minutes. If you did not request this, you can ignore this email.`,
      kind: 'asked',
    });
    logger.info(`[email] Password reset email sent to ${redactEmail(to)}`);
    return true;
  } catch (err) {
    logger.error({ err }, '[email] Failed to send password reset email');
    if (process.env.NODE_ENV !== 'production') {
      logger.warn(`[email] DEV FALLBACK — password reset code for ${redactEmail(to)}: ${code}`);
    }
    return false;
  }
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

async function sendAccountEmail(input: { to: string; subject: string; title: string; intro: string; rows?: Array<[string, string]>; note?: string; ctaLabel?: string; ctaUrl?: string; kind?: 'asked' | 'notice' }) {
  const t = getTransporter();
  if (!t) return false;
  const rows = (input.rows ?? []).map(([label, value]) => `
    <tr>
      <td style="padding:9px 0;color:#777;font-size:12px;vertical-align:top;">${escapeHtml(label)}</td>
      <td style="padding:9px 0;color:#171717;font-size:12px;font-weight:700;text-align:right;vertical-align:top;">${escapeHtml(value)}</td>
    </tr>`).join('');
  const html = emailShell(`
    <h1 style="margin:0;color:#171717;font-size:22px;line-height:1.25;text-align:left;">${escapeHtml(input.title)}</h1>
    <p style="margin:12px 0 0;color:#666;font-size:13px;line-height:1.7;">${escapeHtml(input.intro)}</p>
    ${rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:22px;border-top:1px solid #e8e8e8;border-bottom:1px solid #e8e8e8;">${rows}</table>` : ''}
    ${input.note ? `<p style="margin:18px 0 0;color:#777;font-size:12px;line-height:1.65;">${escapeHtml(input.note)}</p>` : ''}
    ${input.ctaLabel && input.ctaUrl ? `<p style="margin:22px 0 0;"><a href="${escapeHtml(input.ctaUrl)}" target="_blank" style="display:inline-block;border-radius:10px;padding:11px 16px;background:${BRAND.colors.ink};color:#fff;text-decoration:none;font-size:12px;font-weight:700;">${escapeHtml(input.ctaLabel)}</a></p>` : ''}
  `);
  try {
    await deliver({
      to: input.to,
      subject: input.subject,
      html,
      text: [input.title, input.intro, ...(input.rows ?? []).map(([a, b]) => `${a}: ${b}`), input.note ?? '', input.ctaUrl ?? ''].filter(Boolean).join('\n'),
      // A receipt, an invoice or a security notice is part of the account; a welcome or a "it is ready" is not.
      kind: input.kind ?? 'asked',
    });
    logger.info(`[email] Account email sent to ${redactEmail(input.to)}: ${input.subject}`);
    return true;
  } catch (err) {
    logger.error({ err }, '[email] Failed to send account/billing email');
    return false;
  }
}

export async function sendCreditPurchaseEmail(input: { to: string; credits: number; amountUsd: number; reference: string; paidAt?: Date }) {
  return sendAccountEmail({
    to: input.to,
    subject: `Your ${BRAND_NAME} credit purchase receipt`,
    title: 'Credits added to your account',
    intro: 'Your payment was confirmed and your production credits are ready to use.',
    rows: [
      ['Credits added', `${input.credits} credits`],
      ['Amount paid', `$${input.amountUsd.toFixed(2)} USD`],
      ['Receipt', input.reference],
      ['Date', (input.paidAt ?? new Date()).toISOString().slice(0, 10)],
    ],
    note: `Keep this email as your payment receipt. Payment details are handled securely by PayPal; ${BRAND.name} does not store full card numbers.`,
    ctaLabel: 'View billing & usage', ctaUrl: `${BRAND_URL}/profile#billing`,
  });
}

export async function sendSubscriptionStartedEmail(input: { to: string; plan: string; credits: number; amountUsd: number; reference: string; nextBillingDate?: string | null }) {
  return sendAccountEmail({
    to: input.to,
    subject: `Your ${BRAND_NAME} ${input.plan} plan is active`,
    title: `${input.plan} plan activated`,
    intro: 'Your monthly plan is active. Credits are added after each successful billing cycle and renewal is automatic until you cancel it.',
    rows: [
      ['Plan', input.plan],
      ['Monthly credits', `${input.credits} credits`],
      ['Monthly price', `$${input.amountUsd.toFixed(2)} USD`],
      ['Subscription', input.reference],
      ...(input.nextBillingDate ? [['Next billing date', input.nextBillingDate] as [string, string]] : []),
    ],
    note: 'Your payment method remains with PayPal and is used for automatic renewals. You can stop renewal from Account → Billing.',
    ctaLabel: 'Manage subscription', ctaUrl: `${BRAND_URL}/profile#billing`,
  });
}

export async function sendSubscriptionRenewalEmail(input: { to: string; plan: string; credits: number; amountUsd: number; reference: string; nextBillingDate?: string | null }) {
  return sendAccountEmail({
    to: input.to,
    subject: `${BRAND_NAME} monthly invoice — ${input.plan}`,
    title: 'Monthly renewal confirmed',
    intro: 'Your subscription renewed successfully and this month’s credits were added to your account.',
    rows: [
      ['Plan', input.plan],
      ['Credits added', `${input.credits} credits`],
      ['Amount paid', `$${input.amountUsd.toFixed(2)} USD`],
      ['Invoice / payment reference', input.reference],
      ...(input.nextBillingDate ? [['Next billing date', input.nextBillingDate] as [string, string]] : []),
    ],
    note: 'This email is your renewal invoice/receipt. You can review your billing history and usage in your account.',
    ctaLabel: 'View billing history', ctaUrl: `${BRAND_URL}/profile#billing`,
  });
}

export async function sendSubscriptionCancelledEmail(input: { to: string; plan?: string | null; periodEnd?: string | null }) {
  return sendAccountEmail({
    to: input.to,
    subject: `${BRAND_NAME} automatic renewal cancelled`,
    title: 'Automatic renewal is off',
    intro: 'Your subscription will no longer renew automatically.',
    rows: [
      ...(input.plan ? [['Plan', input.plan] as [string, string]] : []),
      ...(input.periodEnd ? [['Access through', input.periodEnd] as [string, string]] : []),
    ],
    note: 'Your existing credits remain on your account. You can start a new plan any time from Pricing.',
    ctaLabel: 'Open account', ctaUrl: `${BRAND_URL}/profile#billing`,
  });
}

export async function sendSubscriptionPaymentFailedEmail(input: { to: string; plan?: string | null; reference?: string | null }) {
  return sendAccountEmail({
    to: input.to,
    subject: `Your ${BRAND_NAME} subscription did not renew`,
    title: 'We could not renew your plan',
    intro: 'PayPal reported that the latest subscription payment did not complete. No new monthly credits were added for the failed payment.',
    rows: [
      ...(input.plan ? [['Plan', input.plan] as [string, string]] : []),
      ...(input.reference ? [['Subscription', input.reference] as [string, string]] : []),
    ],
    note: `Please review your payment method in PayPal. Your existing ${BRAND.name} credits and projects are not removed by this notice.`,
    ctaLabel: 'View billing', ctaUrl: `${BRAND_URL}/profile#billing`,
  });
}


export async function sendPaymentRefundedEmail(input: { to: string; amountUsd?: number | null; reference: string; reversed?: boolean }) {
  return sendAccountEmail({
    to: input.to,
    subject: `${BRAND_NAME} payment ${input.reversed ? 'reversal' : 'refund'} notice`,
    title: input.reversed ? 'A payment was reversed' : 'Your refund was recorded',
    intro: input.reversed
      ? 'PayPal reported that a previous payment was reversed. Your billing history has been updated.'
      : 'PayPal reported a refund for a previous payment. Your billing history has been updated.',
    rows: [
      ...(typeof input.amountUsd === 'number' ? [['Amount', `$${input.amountUsd.toFixed(2)} USD`] as [string, string]] : []),
      ['Payment reference', input.reference],
    ],
    note: `If you have questions about this payment, review the transaction in PayPal and your ${BRAND.name} billing history.`,
    ctaLabel: 'View billing history', ctaUrl: `${BRAND_URL}/profile#billing`,
  });
}


/** To the owner: the AI provider refused calls for billing reasons, so no visitor is getting an answer. */
export async function sendAiBillingAlertEmail(input: { to: string; since: Date }) {
  return sendAccountEmail({
    to: input.to,
    subject: `${BRAND_NAME} is not answering: the AI balance is empty`,
    title: 'The AI balance is empty',
    intro: 'Google refused the last AI call because the prepaid balance of the Gemini API key is used up. Until it is topped up, every visitor who sends a message sees "could not answer".',
    rows: [
      ['Since', input.since.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'],
      ['What to do', 'Add credit in Google AI Studio (Billing)'],
      ['Then', 'Send one message on the site to check'],
    ],
    note: 'This alert is sent at most once every six hours while the balance stays empty. Failed messages are not charged and do not use up a visitor\'s free messages.',
    ctaLabel: 'Open the cockpit', ctaUrl: `${BRAND_URL}/admin`,
  });
}

export async function sendWelcomeEmail(input: { to: string }) {
  return sendAccountEmail({
    kind: 'notice',
    to: input.to,
    subject: `Welcome to ${BRAND_NAME}`,
    title: `Your ${BRAND.name} account is ready`,
    intro: 'You can now keep projects, credits, billing and completed media connected to one account.',
    rows: [
      ['Website preview', 'Free before paid generation'],
      ['Workspace', 'Saved projects and live progress'],
      ['Usage', 'Credits, productions and billing history'],
    ],
    note: 'Start with a website URL, an idea, or a product reference. Paid generation always shows/checks the required credits before provider work begins.',
    ctaLabel: 'Start creating', ctaUrl: `${BRAND_URL}/#generate`,
  });
}

export async function sendPasswordChangedEmail(input: { to: string }) {
  return sendAccountEmail({
    to: input.to,
    subject: `${BRAND_NAME} password changed`,
    title: 'Your password was changed',
    intro: `The password for your ${BRAND.name} account was updated successfully.`,
    note: 'If you made this change, no action is needed. If you did not, reset your password immediately and review your account access.',
    ctaLabel: 'Open account security', ctaUrl: `${BRAND_URL}/profile#security`,
  });
}

/**
 * "Your video is ready": productions take minutes, and most people leave the tab. Sent only when a production ran long
 * enough that the person has probably gone (the caller decides), once per job, best effort.
 */
export async function sendProductionReadyEmail(input: { to: string; jobId: string; title?: string | null; note?: string | null }) {
  const name = (input.title ?? '').trim().slice(0, 80);
  return sendAccountEmail({
    kind: 'notice',
    to: input.to,
    subject: `Your ${BRAND_NAME} production is ready`,
    title: 'Your production is ready',
    intro: name
      ? `"${name}" has finished. Open it to watch, download, or ask for changes in the same conversation.`
      : 'Your production has finished. Open it to watch, download, or ask for changes in the same conversation.',
    note: input.note ?? undefined,
    ctaLabel: 'Open your production',
    ctaUrl: `${BRAND_URL}/dashboard?job=${encodeURIComponent(input.jobId)}`,
  });
}
