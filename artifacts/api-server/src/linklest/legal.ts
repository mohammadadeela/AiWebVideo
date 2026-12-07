import { BRAND } from '../lib/brand.js';

/**
 * Legal texts in one place: the server renders them into /terms, /privacy and /refund (real URLs PayPal and Google
 * sign-in require), and the web app shows the same text in a modal over the chat. Plain sections, short sentences.
 * Drafts describing what the code actually does; the owner reviews them with a lawyer (DECISIONS_FOR_OWNER.md).
 */
export type LegalId = 'terms' | 'privacy' | 'refund';

export interface LegalDoc {
  id: LegalId;
  path: string;
  title: string;
  description: string;
  updated: string;
  sections: Array<[string, string]>;
}

export function legalDocs(supportEmail: string = BRAND.supportEmail): Record<LegalId, LegalDoc> {
  return {
    terms: {
      id: 'terms',
      path: '/terms',
      title: 'Terms of service',
      description: `${BRAND.name} terms of service: your account, your links and files, acceptable use, credits and payment, and the AI.`,
      updated: '2026-11-29',
      sections: [
        ['Your account', 'Give accurate details, keep your sign-in safe and use the service for lawful business or creative work. You are responsible for what happens in your account.'],
        ['Your links and files', 'Only share links, brands, photos and other material you own or may use. Review every result before you publish it.'],
        ['Acceptable use', 'Do not impersonate real people, make false health, money or earnings claims, promote illegal products, harass anyone, or try to get around limits, security or billing. We may refuse requests, remove results and suspend accounts that break these rules.'],
        ['Credits and payment', 'Every action shows its fixed credit price before it runs. Credits are taken when an action starts and returned automatically when it fails. Plans renew each period until you cancel; you can cancel in one click from Billing.'],
        ['The AI', `${BRAND.name} uses AI. Results can be wrong or imperfect, so check facts, prices and claims before you post. Free results may carry a small "Made with ${BRAND.name}" mark.`],
        ['Availability', 'We work to keep the service fast and available, but some pages cannot be read and generation time varies. Features may change as the product improves.'],
        ['Contact', `Questions: ${supportEmail}.`],
      ],
    },
    privacy: {
      id: 'privacy',
      path: '/privacy',
      title: 'Privacy notice',
      description: `What ${BRAND.name} keeps and why: your chats, links and files, AI processing, visitor cookies and your choices.`,
      updated: '2026-11-30',
      sections: [
        ['What we keep', 'Your email, your chats, the links and files you share, the results we make and your billing history. Card details are handled by the payment provider and never reach us.'],
        ['Why', 'To run your requests, keep your chats and results, prevent abuse, handle payments and improve quality.'],
        ['AI processing', 'Your messages, links and files are sent to our AI provider to produce answers and media. They are not used to advertise to you.'],
        ['Visitors', 'Before you sign up, a cookie lets you chat and keeps your conversation; network addresses are stored only as one-way codes to limit free use.'],
        ['How you found us', 'When you first open the site we note which site, search engine or AI assistant sent you (its address without any search words in it), any campaign tag on the link, the page you landed on, your browser language and device type, and later the first request you typed. We use it to see which features people come for. It stays on our servers, is never sold or used for advertising, and is deleted after 13 months for visitors without an account.'],
        ['Cookies', 'Only what is needed: the sign-in session, the visitor cookie, a first-party visit counter (it counts visits to this site and nothing else) and the payment provider during checkout. No advertising or cross-site tracking cookies.'],
        ['Your choices', `You can delete chats, export your data or delete your account from Settings, or write to ${supportEmail}.`],
      ],
    },
    refund: {
      id: 'refund',
      path: '/refund',
      title: 'Refund policy',
      description: `${BRAND.name} refunds: automatic credit returns for failed work, refunds of unused purchases, plans and chargebacks.`,
      updated: '2026-11-29',
      sections: [
        ['Failed or stopped work', 'If an answer or a generation fails, or you stop it before anything is produced, its credits come back automatically.'],
        ['Unused purchases', `If you bought credits and used none of them, write to ${supportEmail} within 7 days and we refund the payment.`],
        ['Used credits', 'Credits spent on delivered results are not refundable. If a result is clearly broken, send us the chat link and we will look at it.'],
        ['Plans', 'Cancel any time from Billing. Your plan stays active until the end of the paid period and does not renew.'],
        ['Chargebacks', 'When a payment is refunded or reversed, the credits it bought are removed from the balance.'],
      ],
    },
  };
}

export function legalIdForPath(pathname: string): LegalId | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/terms') return 'terms';
  if (path === '/privacy') return 'privacy';
  if (path === '/refund' || path === '/refund-policy') return 'refund';
  return null;
}
