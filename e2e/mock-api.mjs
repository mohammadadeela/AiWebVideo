// Mock Linklest API for end-to-end UI tests: scripted and deterministic, serves the built page (dist/public).
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
export function startMock({ root, port = 0, signedIn = false, credits = 2450, pro = false, admin = false, delay = 40, connected: apps = '', showcase = false, logos = false, guestLeft = 10, noPhotos = false }) {
const env = { CREDITS: String(credits), PRO: pro ? '1' : '', DELAY: String(delay), CONNECTED: apps, SHOWCASE: showcase ? '1' : '', LOGOS: logos ? '1' : '', GUEST_LEFT: String(guestLeft), NO_PHOTOS: noPhotos ? '1' : '' };
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff': 'font/woff', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const prices = { fast: 10, pro: 40, image: 80, voice: 20, linkRead: 10, freeDaily: 0, siteBuild: 800, siteEdit: 500, linkVideo: 250, linkVideoBy: { 8: 250, 15: 250, 30: 250, 60: 500, 90: 750 }, video: { 8: 1100, 15: 1800, 30: 3300 } };
const now = Date.now();
const chats = signedIn ? [
  { id: '11111111-1111-4111-8111-111111111111', title: 'Sneaker TikTok ad', pinned: false, thumbnail_url: null, updated_at: new Date(now - 3600e3).toISOString() },
  { id: '22222222-2222-4222-8222-222222222222', title: 'Café Reel ideas', pinned: false, thumbnail_url: null, updated_at: new Date(now - 26 * 3600e3).toISOString() },
  { id: '33333333-3333-4333-8333-333333333333', title: 'Listing video for Villa 12', pinned: true, thumbnail_url: null, updated_at: new Date(now - 5 * 86400e3).toISOString() },
  { id: '44444444-4444-4444-8444-444444444444', title: 'Ramadan offer captions', pinned: false, thumbnail_url: null, updated_at: new Date(now - 20 * 86400e3).toISOString() },
] : [];
const img = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#f4d6c4"/><stop offset="1" stop-color="#c9d7f2"/></linearGradient></defs><rect width="200" height="200" fill="url(#g)"/><ellipse cx="100" cy="120" rx="70" ry="26" fill="#222" opacity=".85"/><rect x="40" y="96" width="120" height="30" rx="14" fill="#fff"/></svg>');
const cards = {
  link: { id: 'c1', type: 'link', url: 'https://www.allbirds.com/products/mens-tree-runners', host: 'allbirds.com', title: "Men's Tree Runners", description: 'Breathable, light and easy on the planet. Made from eucalyptus tree fiber.', price: 'USD 98', siteName: 'Allbirds', images: [img, img, img, img] },
  hooks: { id: 'c2', type: 'hooks', best: 1, hooks: [ { text: 'Your feet called. They want to breathe.', angle: 'Problem' }, { text: 'I walked 20,000 steps in these and forgot I had shoes on.', angle: 'Proof' }, { text: 'Sneakers made from trees? Watch this.', angle: 'Curiosity' } ] },
  storyboard: { id: 'c3', type: 'storyboard', title: 'Tree Runners · 15s TikTok', format: '9:16', seconds: 15, voice: true, language: 'en', sourceUrl: 'https://www.allbirds.com', credits: 1800, state: 'draft', scenes: [
    { seconds: 3, visual: 'Close-up: feet slipping into white Tree Runners on a sunny sidewalk.', onScreen: 'Forgot I had shoes on', voice: 'I walked twenty thousand steps in these.' },
    { seconds: 5, visual: 'Quick cuts: walking, coffee run, subway stairs, all in one take.', onScreen: '20,000 steps', voice: 'Light, breathable, and made from trees.' },
    { seconds: 4, visual: 'Macro of the eucalyptus knit with soft daylight.', onScreen: 'Made from trees', voice: '' },
    { seconds: 3, visual: 'Product hero on a clean background, logo end card.', onScreen: 'Tap to try', voice: 'Your feet will thank you.' } ] },
};
const thread = [
  { id: 'm1', role: 'user', text: 'Make a 15-second TikTok ad for https://www.allbirds.com/products/mens-tree-runners', thinking: '', thinkingMs: null, cards: [], attachments: [], status: 'done' },
  { id: 'm2', role: 'assistant', text: 'Read it: lightweight eucalyptus sneakers at $98. Here are three hooks; #2 is the strongest for TikTok because it leads with proof.', thinking: 'The page is a product page for Tree Runners. Price is $98. Key benefits: breathable, light, sustainable. TikTok viewers respond to proof and personal experience, so a first-person hook will likely win.', thinkingMs: 6000, cards: [cards.link, cards.hooks], attachments: [], status: 'done', feedback: 1 },
  { id: 'm3', role: 'user', text: 'Use hook 2: "I walked 20,000 steps in these and forgot I had shoes on."', thinking: '', thinkingMs: null, cards: [], attachments: [], status: 'done' },
  { id: 'm4', role: 'assistant', text: 'Here is a 15-second vertical plan with voiceover. It costs 1,800 credits; edit any scene or press Create.', thinking: 'Plan four beats: hook, montage, material close-up, product end card.', thinkingMs: 4000, cards: [cards.storyboard], attachments: [], status: 'done' },
];
thread.push(
  { id: 'm5', role: 'user', text: 'Also make a product photo and a short Arabic voiceover', thinking: '', thinkingMs: null, cards: [], attachments: [], status: 'done' },
  { id: 'm6', role: 'assistant', text: 'Here are both. Edit the words if you like, then press Create.', thinking: '', thinkingMs: 1200, cards: [
    { id: 'md1', type: 'media', kind: 'image', title: 'Tree Runners hero shot', prompt: 'The white Tree Runner on wet city asphalt at golden hour, low angle, soft reflections, shallow depth of field.', format: '1:1', style: '', language: 'en', credits: 80, state: 'ready', outputs: [{ type: 'image', url: img }] },
    { id: 'md2', type: 'media', kind: 'voice', title: 'Voiceover', prompt: 'Light as air, made from trees. Try them today.', format: '1:1', style: 'warm and upbeat', language: 'en', credits: 20, state: 'draft', outputs: [] },
  ], attachments: [], status: 'done' },
  { id: 'm8', role: 'assistant', text: 'Here is the plan for your store website.', thinking: '', thinkingMs: null, cards: [
    { id: 'site-draft', type: 'site', mode: 'build', kind: 'website', title: 'Lucerne Shoes', brief: 'An online store for a shoe boutique in Jerusalem: new arrivals, men and women, product pages with sizes, cart and checkout, store hours and WhatsApp contact.', style: 'warm editorial, cream and deep olive, big product photography', pages: ['Home', 'Shop', 'Product', 'Cart', 'Checkout', 'About'], features: ['Cart and checkout', 'Size picker', 'Search and filters', 'Dark mode', 'WhatsApp button'], language: 'en', credits: 800, state: 'draft' },
  ], attachments: [], status: 'done' },
  { id: 'm9', role: 'assistant', text: 'Your website is ready.', thinking: '', thinkingMs: null, cards: [
    { id: 'site-ready', type: 'site', mode: 'build', kind: 'website', title: 'Lucerne Shoes', brief: 'x', style: '', pages: [], features: [], language: 'en', credits: 800, state: 'ready', siteId: '33333333-3333-4333-8333-333333333333', version: 2, files: ['index.html', 'styles.css', 'app.js'], notes: 'A warm editorial store with a cart that works. Try asking for a lookbook page next.' },
  ], attachments: [], status: 'done' },
  { id: 'm7', role: 'assistant', text: 'Your video is ready.', thinking: '', thinkingMs: null, cards: [
    { id: 'video-j1', type: 'video', jobId: '77777777-7777-4777-8777-777777777777', url: '/api/assets/77777777-7777-4777-8777-777777777777/final.mp4', downloadUrl: '/api/assets/77777777-7777-4777-8777-777777777777/final.mp4', poster: '', format: '9:16', seconds: 15, title: 'Tree Runners ad' },
  ], attachments: [], status: 'done' },
);
let renderProgress = 0;

const FAKE_PAYPAL = `(function () {
  var ns = document.currentScript && document.currentScript.getAttribute('data-namespace') || 'paypal';
  function field(placeholder) {
    return { render: function (target) {
      var el = typeof target === 'string' ? document.querySelector(target) : target;
      var input = document.createElement('input');
      input.placeholder = placeholder; input.setAttribute('data-fake-field', placeholder);
      input.style.cssText = 'width:100%;height:48px;border:0;background:transparent;padding:0 14px;font:16px Inter,sans-serif;color:inherit;outline:none';
      el.appendChild(input); return Promise.resolve();
    } };
  }
  window[ns] = {
    FUNDING: { PAYPAL: 'paypal', CARD: 'card' },
    CardFields: function (opts) { return {
      isEligible: function () { return true; },
      NumberField: function (o) { return field(o.placeholder); }, ExpiryField: function (o) { return field(o.placeholder); },
      CVVField: function (o) { return field(o.placeholder); }, NameField: function (o) { return field(o.placeholder); },
      submit: function () { return opts.createOrder().then(function (id) { return opts.onApprove({ orderID: id }); }); }
    }; },
    Buttons: function (opts) { return {
      isEligible: function () { return true; },
      render: function (el) { var b = document.createElement('button'); b.type = 'button'; b.className = 'fake-paypal';
        b.textContent = opts.fundingSource === 'card' ? 'Debit or Credit Card' : 'PayPal';
        b.style.cssText = 'width:100%;height:48px;border:0;border-radius:6px;background:#ffc439;color:#111;font:600 15px Inter,sans-serif';
        b.onclick = function () { (opts.createSubscription ? opts.createSubscription().then(function (id) { return opts.onApprove({ subscriptionID: id }); }) : opts.createOrder().then(function (id) { return opts.onApprove({ orderID: id }); })); };
        el.appendChild(b); return Promise.resolve(); }
    }; }
  };
})();`;
function json(res, status, body) { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); }
const SITE_HTML = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Lucerne Shoes</title><style>body{margin:0;font-family:Georgia,serif;background:#f6f1e7;color:#2f3a22}header{display:flex;justify-content:space-between;padding:22px 48px;font:600 15px system-ui}h1{font-size:64px;line-height:1;margin:80px 48px 16px;letter-spacing:-.03em}p{margin:0 48px;font:18px/1.6 system-ui;max-width:520px;color:#5a6450}a.cta{display:inline-block;margin:28px 48px;padding:14px 26px;border-radius:999px;background:#2f3a22;color:#f6f1e7;font:600 15px system-ui;text-decoration:none}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin:40px 48px}.grid div{aspect-ratio:4/5;border-radius:18px;background:linear-gradient(135deg,#d9cdb4,#b8a988)}</style></head><body><header><span>LUCERNE</span><span>Shop · About · Cart (0)</span></header><h1>Walk in quiet luxury.</h1><p>Handmade leather shoes from our Jerusalem boutique. Free delivery over 300 ₪.</p><a class="cta" href="#">Shop new arrivals</a><div class="grid"><div></div><div></div><div></div></div></body></html>';
const connected = new Set(env.CONNECTED ? String(env.CONNECTED).split(',') : []);
const adminApps = { logos: {}, keys: {} };
const memory = { enabled: true, notes: [{ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', note: 'Shop: Lucerne Boutique, sells sneakers in Jerusalem', createdAt: new Date().toISOString() }, { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', note: 'Likes short vertical videos with a warm voice', createdAt: new Date().toISOString() }] };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (p.startsWith('/api/admin/') && !admin) return json(res, 403, { error: 'Admins only' });
  if (p === '/api/me') return json(res, 200, signedIn ? { user: { id: 'u1', email: 'mohammad@example.com', plan: env.PRO ? 'lk_plus' : 'free', isAdmin: false }, credits: Number(env.CREDITS || 2450), freeMessagesLeft: 7, subscription: env.PRO ? { id: 'lk_plus', name: 'Plus', credits: 2500, autoRenew: true, periodEnd: '2026-12-30T00:00:00Z' } : null, prices } : { user: null, credits: 0, guest: { messagesLeft: Number(env.GUEST_LEFT ?? 10), linkReadsLeft: 3 }, starterCredits: 250, prices });
  if (p === '/api/auth/code/request') return json(res, 200, { sent: true, expiresInSeconds: 600 });
  if (p === '/api/auth/code/verify') { signedIn = true; return json(res, 200, { ok: true, created: false }); }
  if (p === '/api/projects' && req.method === 'POST') return json(res, 201, { project: { id: '99999999-9999-4999-8999-999999999999', name: 'New brand', instructions: '', updatedAt: new Date().toISOString(), chats: 0 } });
  if (p === '/api/projects') return json(res, 200, { projects: signedIn ? [{ id: '55555555-5555-4555-8555-555555555555', name: 'Lucerne Boutique', instructions: 'Shoe store. Young, sporty tone. End with the SPRING code.', updatedAt: new Date().toISOString(), chats: 3 }] : [] });
  if (p.startsWith('/api/projects/')) return json(res, 200, { project: { id: p.split('/')[3], name: 'Lucerne Boutique', instructions: 'Shoe store. Young, sporty tone. End with the SPRING code.', updatedAt: new Date().toISOString() }, chats: chats.slice(0, 2) });
  if (p === '/api/account/files') return json(res, 200, { files: [
    { name: 'tree-runner.png', type: 'image/png', url: '/og-image.png', kind: 'upload', chatId: 'c1', chatTitle: 'Sneaker TikTok ad', at: new Date().toISOString() },
    { name: 'menu.pdf', type: 'application/pdf', url: '/og-image.png?pdf', kind: 'upload', chatId: 'c2', chatTitle: 'Café Reel ideas', at: new Date().toISOString() },
    { name: 'Hero shot.png', type: 'image/png', url: '/og-image.png?made', kind: 'made', chatId: 'c1', chatTitle: 'Sneaker TikTok ad', at: new Date().toISOString() },
  ] });
  if (p.startsWith('/api/sites/') && p.endsWith('/zip')) { res.writeHead(200, { 'Content-Type': 'application/zip' }); res.end('PK'); return; }
  if (p.startsWith('/api/sites/preview/')) { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(SITE_HTML); return; }
  if (/^\/api\/sites\/[0-9a-f-]{36}$/.test(p)) return json(res, 200, { site: { id: p.split('/')[3], title: 'Lucerne Shoes', kind: 'website', version: 2, published: null, publishedVersion: null }, version: 2, files: { 'index.html': SITE_HTML, 'styles.css': 'body { font-family: Georgia, serif; }', 'app.js': 'console.log("cart");' }, assets: [], notes: '', preview: '/api/sites/preview/token/', versions: [{ version: 2, request: 'Add a lookbook', at: new Date().toISOString() }, { version: 1, request: 'Store', at: new Date().toISOString() }] });
  if (p.endsWith('/publish') && p.startsWith('/api/sites/')) return json(res, 200, { ok: true, url: 'https://linklest.com/s/abc123/' });
  if (p === '/api/sites/run' && req.method === 'POST') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const events = [['card', { id: 'site-draft', type: 'site', mode: 'build', kind: 'website', title: 'Lucerne Shoes', brief: 'x', style: '', pages: [], features: [], language: 'en', credits: 800, state: 'building' }], ['thinking', { text: 'Warm editorial look for a shoe boutique: cream, olive, serif headings.' }], ['file', { path: 'index.html' }], ['chunk', { path: 'index.html', text: SITE_HTML.slice(0, 400) }], ['chunk', { path: 'index.html', text: SITE_HTML.slice(400) }], ['filedone', { path: 'index.html', bytes: SITE_HTML.length }], ['file', { path: 'styles.css' }]];
    let i = 0;
    const timer = setInterval(() => {
      if (i < events.length) { res.write(`event: ${events[i][0]}\ndata: ${JSON.stringify(events[i][1])}\n\n`); i += 1; return; }
      if (i === events.length + 6) { res.write(`event: done\ndata: ${JSON.stringify({ card: { id: 'site-draft', type: 'site', mode: 'build', kind: 'website', title: 'Lucerne Shoes', brief: 'x', style: '', pages: [], features: [], language: 'en', credits: 800, state: 'ready', siteId: '33333333-3333-4333-8333-333333333333', version: 1, files: ['index.html'], notes: 'Done.' }, credits: 1650 })}\n\n`); clearInterval(timer); res.end(); return; }
      i += 1;
    }, Number(env.SITE_DELAY || 120));
    return;
  }
  if (p === '/api/marketing') return json(res, 200, { heading: 'Made with Linklest', description: '', videos: { examples: [], showcase: [
    { id: 'g1', url: '/og-image.png', posterUrl: null, caption: 'Sneaker ad for TikTok', overlayText: null, kind: 'image', feature: 'video' },
    { id: 'g2', url: '/og-image.png?2', posterUrl: null, caption: 'Japandi living room', overlayText: null, kind: 'image', feature: 'interior' },
    { id: 'g3', url: '/og-image.png?3', posterUrl: null, caption: 'Villa render from a plan', overlayText: null, kind: 'image', feature: 'architecture' },
    { id: 'g4', url: null, posterUrl: null, caption: null, overlayText: null, kind: 'video', feature: null },
  ] } });
  if (p === '/api/showcase') return json(res, 200, { images: env.SHOWCASE ? Object.fromEntries(['video-frame', 'product-photo', 'product-ad', 'product-lifestyle', 'room-before', 'room-after', 'floor-plan', 'plan-render', 'estate-front', 'estate-living', 'estate-bedroom'].map((id) => [id, '/og-image.png'])) : {} });
  if (p === '/api/connectors/requests') return json(res, 200, { requested: ['instagram'] });
  if (p === '/api/connectors/catalog') {
    const ids = ['shopify', 'woocommerce', 'zapier', 'make', 'webhook', 'google_drive', 'youtube', 'instagram', 'facebook', 'tiktok', 'canva', 'github'];
    return json(res, 200, { providers: ids.map((id) => ({ id, state: ['instagram', 'facebook', 'tiktok', 'canva'].includes(id) ? 'needs_setup' : 'ready', logo: id === 'shopify' && env.LOGOS ? '/icon-192.png' : null })) });
  }
  if (p === '/api/connectors' && req.method === 'GET') {
    const ids = ['shopify', 'woocommerce', 'zapier', 'make', 'webhook', 'google_drive', 'youtube', 'instagram', 'facebook', 'tiktok', 'canva', 'github'];
    return json(res, 200, { providers: ids.map((id) => ({ id, state: ['instagram', 'facebook', 'tiktok', 'canva'].includes(id) ? 'needs_setup' : 'ready', connected: connected.has(id), label: id === 'shopify' ? 'Lucerne Boutique' : connected.has(id) ? 'hooks.zapier.com' : '', error: null, logo: id === 'shopify' && env.LOGOS ? '/icon-192.png' : null })), requested: ['instagram'] });
  }
  if (p === '/api/connectors/products') return json(res, 200, connected.has('shopify') ? { connected: true, errors: [], products: [
    { id: '1', title: 'Air Runner sneakers', url: 'https://lucerne.example/products/air-runner', image: null, price: '89.00', store: 'Lucerne Boutique' },
    { id: '2', title: 'Leather loafers', url: 'https://lucerne.example/products/loafers', image: null, price: '120.00', store: 'Lucerne Boutique' },
  ] } : { connected: false, errors: [], products: [] });
  if (p === '/api/connectors/shopify' && req.method === 'POST') { connected.add('shopify'); return json(res, 200, { ok: true, label: 'Lucerne Boutique' }); }
  if (p.startsWith('/api/connectors/hook/') && req.method === 'POST' && !p.endsWith('/send')) { connected.add(p.split('/')[4]); return json(res, 200, { ok: true, label: 'hooks.zapier.com' }); }
  if (req.method === 'DELETE' && p.startsWith('/api/connectors/')) { connected.delete(p.split('/')[3]); return json(res, 200, { ok: true }); }
  if (p.startsWith('/api/connectors/')) return json(res, 200, { ok: true });
  if (p === '/api/account/usage') return json(res, 200, { days: 30, total: 5400, groups: [{ label: 'Videos', spent: 3600, count: 2 }, { label: 'Chat', spent: 1240, count: 118 }, { label: 'Images and voice', spent: 400, count: 5 }, { label: 'Reading links', spent: 160, count: 16 }], daily: Array.from({ length: 14 }, (_, n) => ({ day: new Date(Date.now() - (13 - n) * 864e5).toISOString().slice(0, 10), spent: [0, 120, 40, 1800, 60, 0, 220, 90, 1800, 30, 0, 640, 300, 140][n] })), recent: [{ units: -1800, label: 'Videos', refund: false, at: new Date().toISOString() }, { units: -10, label: 'Chat', refund: false, at: new Date().toISOString() }, { units: 80, label: 'Images and voice', refund: true, at: new Date().toISOString() }] });
  if (p === '/api/account/delete-chats') return json(res, 200, { ok: true, deleted: 4 });
  if (p === '/api/chats') return json(res, 200, { chats });
  if (p.startsWith('/api/chats/')) return json(res, 200, { chat: { id: p.split('/')[3], title: 'Sneaker TikTok ad', pinned: false, shareId: null }, messages: thread });
  if (p === '/api/health') return json(res, 200, { commit: 'abc1234', builtAt: '' });
  if (p === '/api/code' && req.method === 'POST') {
    let body = ''; for await (const c of req) body += c;
    const sent = JSON.parse(body);
    server.lastCode = sent;
    if (sent.repo && /private/.test(sent.repo)) return json(res, 404, { error: 'That repository was not found, or it is private. For a private project, upload a .zip of it instead.', code: 'CODE_NOT_FOUND' });
    return json(res, 200, { id: '11111111-1111-4111-8111-111111111111', name: sent.repo ? 'acme/shop' : String(sent.name || 'project').replace(/\.zip$/, ''), files: 42, pages: 5 });
  }
  if (p === '/api/memory' || p.startsWith('/api/memory/')) {
    if (req.method === 'PUT') { let body = ''; for await (const c of req) body += c; memory.enabled = JSON.parse(body).enabled; }
    if (req.method === 'DELETE') memory.notes = p === '/api/memory' ? [] : memory.notes.filter((item) => item.id !== p.split('/')[3]);
    return json(res, 200, memory);
  }
  if (p === '/api/plans') {
    const pro = Boolean(env.PRO);
    const plan = (id, name, tagline, price, credits, popular, points) => ({ id, name, tagline, price, credits, popular, usageVsFree: Math.round(credits / 250), current: pro && id === 'lk_plus', available: !pro || id !== 'lk_plus', points });
    return json(res, 200, { plans: [
      plan('lk_plus', 'Plus', 'For trying ideas every week', 9.99, 2500, false, ['Videos, images and voiceovers', 'LinkFast and LinkPro AI', 'Projects for each brand', 'Credits renew every month']),
      plan('lk_pro', 'Pro', 'For brands that post often', 24.99, 7000, true, ['Everything in Plus', '2.8× the credits of Plus', 'Lower price per credit', 'Extra credits when you run out']),
      plan('lk_max', 'Max', 'For agencies and teams', 49.99, 15000, false, ['Everything in Pro', '6× the credits of Plus', 'Lowest price per credit', 'Extra credits when you run out']),
    ], topups: [ { id: 'lk_topup_s', price: 4.99, credits: 900 }, { id: 'lk_topup_m', price: 9.99, credits: 2000 }, { id: 'lk_topup_l', price: 19.99, credits: 4500 } ], member: pro,
      currentPlan: pro ? { id: 'lk_plus', name: 'Plus', price: 9.99, credits: 2500, autoRenew: true, periodEnd: '2026-12-30T00:00:00Z', legacy: false } : null });
  }
  // A stand-in PayPal: same-origin script with the same API shape, so the checkout can be tested end to end offline.
  if (p === '/api/paypal-card/config') return json(res, 200, { configured: true, clientId: 'test', environment: 'sandbox', sdkBase: '', advancedCardsEnabled: true, vaultEnabled: true, googlePayEnabled: false, userIdToken: null });
  if (p === '/sdk/js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(FAKE_PAYPAL); }
  if (p === '/api/paypal-card/methods') return json(res, 200, { methods: env.PRO ? [{ id: 'pm1', brand: 'VISA', lastDigits: '4242', expiry: '2028-08' }] : [] });
  if (p === '/api/paypal-card/orders' || p === '/api/paypal-card/subscription-orders') return json(res, 200, { orderId: 'ORDER123456', amountUsd: 24.99, creditsGranted: 140 });
  if (/^\/api\/paypal-card\/(subscription-)?orders\/[^/]+\/capture$/.test(p)) return json(res, 200, { ok: true, orderId: 'ORDER123456', amountUsd: 24.99, creditsGranted: 140 });
  if (p === '/api/paypal/checkout') return json(res, 200, { subscriptionId: 'I-TEST123456' });
  if (p === '/api/paypal/subscriptions/confirm') return json(res, 200, { ok: true, active: true, plan: 'lk_pro' });
  if (p === '/api/paypal/subscriptions') return json(res, 200, { subscriptions: env.PRO ? [{ id: 's1', plan: 'lk_plus', status: 'active', source: 'card', card: { brand: 'VISA', lastDigits: '4242' }, autoRenew: true, currentPeriodEnd: '2026-12-29T00:00:00Z' }] : [] });
  if (p === '/api/paypal/billing-history') return json(res, 200, { payments: [{ id: 'p1', kind: 'subscription_initial', amountUsd: 24.99, creditsGranted: 7000, status: 'paid', createdAt: '2026-11-29T10:00:00Z' }, { id: 'p2', kind: 'one_time', amountUsd: 4.99, creditsGranted: 900, status: 'paid', createdAt: '2026-11-20T10:00:00Z' }] });
  if (p === '/api/admin/cockpit/connectors') {
    if (req.method === 'PUT') { let body = ''; for await (const c of req) body += c; server.lastApps = JSON.parse(body); Object.assign(adminApps.logos, server.lastApps.logos || {}); for (const [id, value] of Object.entries(server.lastApps.keys || {})) adminApps.keys[id] = { id: value.id ?? adminApps.keys[id]?.id ?? '', secret: Boolean(value.secret) || (value.secret === undefined && Boolean(adminApps.keys[id]?.secret)) }; }
    const ids = ['shopify', 'woocommerce', 'zapier', 'make', 'webhook', 'google_drive', 'youtube', 'instagram', 'facebook', 'tiktok', 'canva', 'github'];
    const groups = [['google', 'Google', 'Client ID', 'Client secret', ['google_drive', 'youtube'], 'https://console.cloud.google.com/apis/credentials', ['/api/connectors/google/callback']], ['meta', 'Meta', 'App ID', 'App secret', ['instagram', 'facebook'], 'https://developers.facebook.com/apps', ['/api/connectors/oauth/instagram/callback', '/api/connectors/oauth/facebook/callback']], ['tiktok', 'TikTok', 'Client key', 'Client secret', ['tiktok'], 'https://developers.tiktok.com/apps', ['/api/connectors/oauth/tiktok/callback']], ['canva', 'Canva', 'Client ID', 'Client secret', ['canva'], 'https://www.canva.com/developers/integrations', ['/api/connectors/oauth/canva/callback']]];
    const ready = (id) => Boolean(adminApps.keys[id]?.id && adminApps.keys[id]?.secret);
    return json(res, 200, {
      providers: ids.map((id) => ({ id, state: groups.some((g) => g[4].includes(id) && !ready(g[0])) ? 'needs_setup' : 'ready', logo: adminApps.logos[id] || null })),
      groups: groups.map(([id, name, idLabel, secretLabel, providers, consoleUrl, callbacks]) => ({ id, name, idLabel, secretLabel, providers, console: consoleUrl, callbacks: callbacks.map((c) => `https://linklest.com${c}`), clientId: adminApps.keys[id]?.id || '', idSet: Boolean(adminApps.keys[id]?.id), secretSet: Boolean(adminApps.keys[id]?.secret), fromServer: false, ready: ready(id) })),
    });
  }
  if (p === '/api/admin/marketing/upload' && req.method === 'POST') { for await (const _ of req) { /* drain */ } return json(res, 201, { url: '/icon-192.png', kind: 'image', posterUrl: null }); }
  if (p === '/api/admin/cockpit/overview') return json(res, 200, { days: 7, people: { visitors: 1840, guestChats: 960, signups: 212, activeUsers: 340 }, money: { revenueUsd: 1289.4, refundsUsd: 15.99, payingUsers: 41, payments: 52, activeSubscriptions: 18, creditsSold: 219000, geminiSpendUsd: 301.25, grossMargin: 0.766, paypalFeesUsd: 69.9, netRevenueUsd: 1203.51, profitUsd: 902.26, profitMargin: 0.7, mrrUsd: 449.82, aiCostPerUserUsd: 0.89 }, traffic: { visitors: 1840, newVisitors: 1510, pageviews: 3920, mobileShare: 0.71, signupRate: 0.115, referrers: [{ name: '(direct)', count: 820 }, { name: 'google.com', count: 540 }, { name: 'tiktok.com', count: 310 }], pages: [{ name: '/', count: 1210 }, { name: '/features', count: 300 }, { name: '/pricing', count: 210 }] }, series: Array.from({ length: 7 }, (_, n) => ({ day: new Date(Date.now() - (6 - n) * 864e5).toISOString().slice(0, 10), visitors: [210, 240, 260, 230, 300, 280, 320][n], signups: [20, 28, 31, 25, 40, 33, 35][n], revenueUsd: [120, 210, 160, 90, 300, 180, 229.4][n], aiCostUsd: [30, 41, 44, 38, 52, 47, 49.25][n] })), plans: [{ plan: 'lk_pro', count: 11 }, { plan: 'lk_plus', count: 5 }, { plan: 'lk_max', count: 2 }], spendByModel: [{ model: 'gemini-omni-1.1-flash', costUsd: 248.1 }, { model: 'gemini-3.8-flash', costUsd: 39.7 }, { model: 'gemini-4-argon', costUsd: 12.9 }, { model: 'gemini-3.5-flash-lite', costUsd: 0.55 }], actions: [{ action: 'chat_extras', count: 2400, credits: 0, costUsd: 0.55, margin: null, alert: false }, { action: 'chat_fast', count: 5120, credits: 6900, costUsd: 61.2, margin: 0.819, alert: false }, { action: 'chat_pro', count: 310, credits: 1240, costUsd: 19.4, margin: 0.68, alert: true }, { action: 'video', count: 96, credits: 17280, costUsd: 226.4, margin: 0.733, alert: false }], videos: { done: 96, failed: 3 }, love: { up: 410, down: 38, upRate: 0.915, reasons: [{ reason: 'reasonUnhelpful', count: 21 }, { reason: 'reasonLong', count: 12 }] }, funnel: { chatted: 1300, readLink: 820, storyboard: 390, video: 96, signups: 212, paid: 41 } });
  if (p === '/api/admin/cockpit/users') return json(res, 200, { total: 212, onPlan: 18, users: [{ id: 'u1', email: 'mohammad@example.com', plan: 'lk_pro', admin: true, createdAt: '2026-11-01T10:00:00Z', lastActive: new Date().toISOString(), messages: 420, credits: 6200, paidUsd: 49.98, aiCostUsd: 6.12, profitUsd: 41.86 }, { id: 'u2', email: 'sara@example.com', plan: 'free', admin: false, createdAt: '2026-11-28T10:00:00Z', lastActive: null, messages: 6, credits: 190, paidUsd: 0, aiCostUsd: 0.08, profitUsd: -0.08 }] });
  if (p === '/api/admin/cockpit/settings') return json(res, 200, { pricing: { chatFast: 10, chatPro: 40, linkRead: 10, freeDailyMessages: 10, guestMessages: 6, guestLinkReads: 2, image: 80, voice: 20, firstPurchaseBonus: 0, referralReward: 0 }, pricingDefaults: { chatFast: 10, chatPro: 40, linkRead: 10, freeDailyMessages: 10, guestMessages: 6, guestLinkReads: 2, image: 80, voice: 20, firstPurchaseBonus: 0, referralReward: 0 }, models: { fast: 'gemini-3.5-flash-lite', chat: 'gemini-3.8-flash', pro: 'gemini-4-argon', video: 'gemini-omni-1.1-flash', tts: 'gemini-3.8-flash-tts' }, modelOverrides: {}, modelDefaults: { fast: 'gemini-3.5-flash-lite', chat: 'gemini-3.8-flash', pro: 'gemini-4-argon', video: 'gemini-omni-1.1-flash', tts: 'gemini-3.8-flash-tts' }, flags: { aiEnabled: true, campaign: '' } });
  if (p === '/api/referral') return json(res, 200, { code: 'K7Q2M9XA', link: 'https://aiwebvideo.com/?ref=K7Q2M9XA', reward: 50, joined: 2, rewarded: 1 });
  if (p === '/api/link-preview') return json(res, 200, { host: 'allbirds.com', title: "Men's Tree Runners", image: img, kind: 'product' });
  // A page tool starts a chat with its card already drawn; the card is then made by the usual Create call.
  if (p === '/api/chat/start' && req.method === 'POST') {
    if (!signedIn) return json(res, 401, { error: 'Sign in first.', code: 'UNAUTHORIZED' });
    let body = ''; for await (const c of req) body += c;
    const input = JSON.parse(body);
    server.lastStart = input;
    if ((input.tool === 'room' || input.tool === 'render') && !(input.attachments || []).length) return json(res, 400, { error: 'Add a photo first.', code: 'PHOTO_NEEDED' });
    const card = input.tool === 'site'
      ? { id: 'site-draft', type: 'site', mode: 'build', kind: input.kind || 'website', title: 'Lucerne Shoes', brief: input.prompt, style: input.style || '', pages: [], features: [], language: 'en', credits: prices.siteBuild, state: 'draft' }
      : { id: 'start-card', type: 'media', kind: input.tool === 'voice' ? 'voice' : input.tool === 'room' ? 'room' : 'image', title: input.tool === 'voice' ? 'Voiceover' : input.tool === 'room' ? 'Room redesign' : input.tool === 'render' ? '3D render' : 'Image', prompt: input.prompt, format: input.format || '1:1', style: input.style || '', language: 'en', credits: input.tool === 'voice' ? prices.voice : prices.image, state: 'draft', outputs: [] };
    const text = `${input.tool}: ${input.prompt || input.style}`;
    // In the open chat when one is named, otherwise a new chat.
    return json(res, 200, { chat: { id: input.chatId || '66666666-6666-4666-8666-666666666666', title: text.slice(0, 60) }, messages: [
      { id: 'start-user', role: 'user', text, thinking: '', thinkingMs: null, cards: [], attachments: (input.attachments || []).map((file) => ({ name: file.name, type: file.type, url: '/og-image.png' })), status: 'done' },
      { id: 'start-assistant', role: 'assistant', text: '', thinking: '', thinkingMs: null, cards: [card], attachments: [], status: 'done' },
    ] });
  }
  if (p === '/api/chat/media' && req.method === 'POST') {
    let body = ''; for await (const c of req) body += c;
    const input = JSON.parse(body);
    const kind = server.lastStart?.tool === 'voice' ? 'voice' : server.lastStart?.tool === 'room' ? 'room' : 'image';
    await new Promise((r) => setTimeout(r, Number(env.DELAY || 40) * 4));
    return json(res, 200, { card: { id: input.cardId, type: 'media', kind, title: kind === 'voice' ? 'Voiceover' : 'Image', prompt: server.lastStart?.prompt || 'x', format: server.lastStart?.format || '1:1', style: server.lastStart?.style || '', language: 'en', credits: kind === 'voice' ? prices.voice : prices.image, state: 'ready', outputs: [kind === 'voice' ? { type: 'audio', url: '/voice.m4a' } : kind === 'room' ? { type: 'image', url: '/og-image.png', before: '/og-image.png' } : { type: 'image', url: '/og-image.png' }] }, credits: Number(env.CREDITS || 2450) - (kind === 'voice' ? prices.voice : prices.image) });
  }
  if (p === '/api/chat/render') { renderProgress = 10; return json(res, 200, { card: { ...cards.storyboard, state: 'rendering', progress: 10, stage: 'read', jobId: 'j1' }, credits: 650 }); }
  if (p.startsWith('/api/chat/render/')) { renderProgress = Math.min(100, renderProgress + 30); const card = { ...cards.storyboard, state: renderProgress >= 100 ? 'ready' : 'rendering', progress: renderProgress, stage: renderProgress < 30 ? 'read' : renderProgress < 50 ? 'plan' : 'render', jobId: 'j1' }; return json(res, 200, { card }); }
  if (p === '/api/chat' && req.method === 'POST') {
    let body = ''; for await (const c of req) body += c;
    const text = JSON.parse(body).text || '';
    server.lastChat = JSON.parse(body);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const send = (e, d) => res.write(`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const delay = Number(env.DELAY || 120);
    send('chat', { chatId: '55555555-5555-4555-8555-555555555555', title: text.slice(0, 40), userMessageId: 'u-new', messageId: 'a-new', isNew: true });
    if (env.MODE === 'limit') { send('card', { id: 'n1', type: 'notice', kind: 'signup', code: 'guest_messages' }); send('done', { messageId: 'a-new', status: 'done' }); return res.end(); }
    // A map link: the place is found and its street photos come back in a card of their own.
    if (/google\.com\/maps/.test(text)) {
      send('status_step', { id: 'p1', text: 'place:find', done: false }); await wait(delay);
      send('status_step', { id: 'p1', text: 'place:Lucerne Boutique, Ramallah', done: true });
      send('card', { id: 'pl1', type: 'link', url: 'https://www.google.com/maps?q=Lucerne+Boutique', host: 'maps', siteName: 'Map', price: '', title: 'Lucerne Boutique, Ramallah', description: env.NO_PHOTOS ? 'No street photo was found for this place.' : '3 street photos of this place (Mapillary, photo by someone, June 2021).', images: env.NO_PHOTOS ? [] : [img, img + '#2', img + '#3'] });
      send('text_delta', { text: 'Found the shop and three street photos of it.' });
      send('done', { messageId: 'a-new', status: 'done' });
      return res.end();
    }
    // A shop that refuses to be read: the photos are asked for.
    if (/closed-shop\.example/.test(text)) {
      send('status_step', { id: 'u1', text: 'unreadable:closed-shop.example', done: true });
      send('card', { id: 'n2', type: 'notice', kind: 'photos', code: 'need_photos' });
      send('text_delta', { text: 'That shop does not let its pages be read. Add the product photos and I will carry on.' });
      send('done', { messageId: 'a-new', status: 'done' });
      return res.end();
    }
    for (const piece of ['The user wants a TikTok ad for a sneaker product page. ', 'First I should read the page to get the product name, price and photos. ', 'Then propose hooks from different angles.']) { send('thinking_delta', { text: piece }); await wait(delay * 3); }
    send('thinking_done', { ms: 3200 });
    send('status_step', { id: 's1', text: 'read:allbirds.com', done: false }); await wait(delay * 4);
    if (env.STOP_AT === 'reading') { await wait(600000); }
    send('status_step', { id: 's1', text: 'read:allbirds.com', done: true });
    send('card', cards.link); await wait(delay * 2);
    for (const word of 'Read it: lightweight eucalyptus sneakers at $98. Here are three hooks; **#2** is the strongest for TikTok because it leads with proof.'.split(' ')) { send('text_delta', { text: word + ' ' }); await wait(delay / 2); }
    if (env.STOP_AT === 'text') { await wait(600000); }
    send('card', cards.hooks);
    send('cost', { charged: 10, credits: 2440, free: false });
    send('suggestions', { items: ['Make it 15 s', 'Arabic voiceover', '3 more hooks'] });
    send('title', { chatId: '55555555-5555-4555-8555-555555555555', title: 'Tree Runners TikTok ad' });
    send('done', { messageId: 'a-new', status: 'done' });
    return res.end();
  }
  if (p.startsWith('/api/')) return json(res, 404, { error: 'not mocked' });
  let file = path.join(root, p === '/' ? 'index.html' : p);
  if (!existsSync(file) || statSync(file).isDirectory()) file = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
});
return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}
