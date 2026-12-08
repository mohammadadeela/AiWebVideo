import { IconCode } from '../icons';
import { useEffect, useState } from 'react';
import { Mark } from '../components/Logo';

/**
 * The owner's cockpit (/admin): is Linklest making money, do people love it, and the few settings the owner changes
 * without a deploy. Phone friendly, plain words. Classic admin pages stay one tap away.
 */

const L = {
  en: {
    title: 'Admin', today: 'Today', d7: '7 days', d30: '30 days', loading: 'Loading…', signIn: 'Sign in with your admin account on the main page, then come back.', open: 'Open Linklest',
    visitors: 'Visitors', signups: 'Sign-ups', active: 'Active users', paying: 'Paying users', revenue: 'Revenue', refunds: 'Refunds', spend: 'AI cost (Gemini)', margin: 'Gross margin', subs: 'Subscribers', videos: 'Videos made', failed: 'failed', love: 'Liked answers',
    tabOverview: 'Overview', tabMoney: 'Money', tabVisitors: 'Visitors', tabAcquisition: 'Acquisition', tabUsers: 'Users', tabSettings: 'Settings',
    acqNote: 'A visitor’s source is the first way they ever reached Linklest. Your own admin visits are left out. Google does not send search words to websites, so that list stays short.',
    acqChannels: 'Where they came from', acqFeatures: 'What they came for', acqSources: 'Top sources', acqLandings: 'Pages they landed on', acqCampaigns: 'Campaign tags', acqQueries: 'Search words',
    acqPeople: 'Each visitor', acqName: 'Name', acqSent: 'Sent a message', acqRead: 'Read a link', acqPlanned: 'Result card', acqSigned: 'Signed up', acqPaid: 'Paid', acqRevenue: 'Paid (all time)',
    acqWhen: 'Last seen', acqFrom: 'Came from', acqLanded: 'Landed on', acqWanted: 'Wanted', acqFirst: 'First message', acqStep: 'Got to', acqWhere: 'Where', acqAll: 'All channels', acqNoAccount: 'No account only', foundVia: 'Found via', acqFailed: 'This report could not be loaded. Try again in a moment.', acqMore: 'Show more',
    fees: 'PayPal fees (est.)', net: 'Net revenue', profit: 'Profit', profitMargin: 'Profit margin', mrr: 'Monthly recurring', costPerUser: 'AI cost per active user',
    newVisitors: 'New visitors', pageviews: 'Page views', mobile: 'On phones', signupRate: 'Visitor → sign-up', referrers: 'Where visitors come from', pagesTop: 'Pages they land on',
    daily: 'Day by day', day: 'Day', aiCost: 'AI cost', plans: 'Active plans', moneyNote: 'Revenue is what customers paid (fee included). Profit = revenue − refunds − PayPal fees − AI cost. AI cost is metered per call at Google\'s published rates.',
    search: 'Search email', sort: 'Sort', s_recent: 'Newest', s_paid: 'Paid most', s_cost: 'Cost most', s_active: 'Last active', email: 'Email', plan: 'Plan', joined: 'Joined', lastActive: 'Last active', msgs: 'Messages', paidCol: 'Paid', costCol: 'AI cost', profitCol: 'Profit', total: 'accounts', onPlan: 'on a plan',
    funnel: 'Funnel', chatted: 'Chatted', readLink: 'Read a link', storyboard: 'Storyboard', video: 'Video', paid: 'Paid',
    perAction: 'Money per action', action: 'Action', count: 'Count', credits: 'Credits', cost: 'Cost', below: 'under 2×', ok: 'OK',
    byModel: 'Spend by model', reasons: 'Why answers were disliked',
    prices: 'Prices & offers', save: 'Save', saved: 'Saved', default: 'default', models: 'AI models', role: 'Role', aiOn: 'AI answers', on: 'On', off: 'Paused', classic: 'Classic admin',
    users: 'Users', productions: 'Productions', reports: 'Reports', controls: 'Providers', audit: 'Audit log', landing: 'Examples & homepage media',
    err: 'Could not save. Check the value.', none: 'No data yet',
    tabApps: 'Connected apps',
    appsLogos: 'App pictures', appsLogosNote: 'Each logo belongs to its company, so it is added here by you: open "Official logo" (the company’s own brand page, with its rules), download the icon as PNG, JPG or WebP and upload it. It shows everywhere at once. Until then a letter on a colored tile stands in.',
    appsGet: 'Official logo',
    appsUpload: 'Upload picture', appsReplace: 'Replace', appsRemove: 'Remove', appsOn: 'Can be connected', appsOff: 'Not switched on',
    appsKeys: 'Switch on sign-in apps', appsKeysNote: 'Google Drive, YouTube, Instagram, Facebook, TikTok and Canva let people connect by signing in on that company’s own page. Each company first gives you two values for your app. Paste them here and the Connect button starts working, with no server change.',
    appsStep1: '1. Create your app here:', appsStep2: '2. In that app, allow these return addresses:', appsStep3: '3. Paste the two values it gives you:',
    appsReady: 'Ready', appsNotSet: 'Not set', appsFromServer: 'Set on the server', appsSecretSaved: 'Saved. Type a new one to replace it.', appsCopy: 'Copy', appsCopied: 'Copied',
    appsFor: 'Switches on', appsUploadErr: 'That picture could not be uploaded. Use PNG, JPG or WebP.',
    aiBilling: 'The AI is not answering: the Gemini balance is empty.', aiBillingDo: 'Add credit in Google AI Studio (Billing), then send one message on the site to check. Visitors see “could not answer” until then.',
    aiFailing: 'The AI is failing to answer.', aiFailingDo: 'The newest answers all ended in an error. Check the server log and the AI models in Settings.', aiFailed24: 'failed answers in the last 24 hours', aiLastError: 'What the AI provider said', aiLastOk: 'Last good answer',
    k_chatFast: 'Fast message', k_chatPro: 'Pro message', k_linkRead: 'Reading a link (per message)', k_freeDailyMessages: 'Free Fast messages a day (accounts)', k_guestMessages: 'Free messages a day (visitors)', k_guestLinkReads: 'Free link reads a day (visitors)', k_guestBudgetCents: 'Visitors: most AI spend a day, all together (US cents)', k_image: 'Image', k_voice: 'Voiceover', k_siteVideo: 'Video of a link (filmed from the real page)', k_firstPurchaseBonus: 'First purchase bonus (%)', k_referralReward: 'Invite reward (credits each)',
    a_chat_fast: 'Fast messages', a_chat_pro: 'Pro messages', a_chat_extras: 'Titles & suggestions', a_video: 'Videos',
  },
} as const;
type Word = keyof typeof L.en;

interface Overview {
  days: number;
  /** Are answers working right now (absent on an older server). */
  health?: { state: 'ok' | 'failing' | 'billing'; answers24h: number; failed24h: number; lastFailedAt: string | null; lastOkAt: string | null; lastError?: string | null };
  people: { visitors: number; guestChats: number; signups: number; activeUsers: number };
  money: { revenueUsd: number; refundsUsd: number; payingUsers: number; payments: number; activeSubscriptions: number; creditsSold: number; geminiSpendUsd: number; grossMargin: number | null; paypalFeesUsd: number; netRevenueUsd: number; profitUsd: number; profitMargin: number | null; mrrUsd: number; aiCostPerUserUsd: number | null };
  traffic: { visitors: number; newVisitors: number; pageviews: number; mobileShare: number | null; signupRate: number | null; referrers: Array<{ name: string; count: number }>; pages: Array<{ name: string; count: number }> };
  series: Array<{ day: string; visitors: number; signups: number; revenueUsd: number; aiCostUsd: number }>;
  plans: Array<{ plan: string; count: number }>;
  spendByModel: Array<{ model: string; costUsd: number }>;
  actions: Array<{ action: string; count: number; credits: number; costUsd: number; margin: number | null; alert: boolean }>;
  videos: { done: number; failed: number };
  love: { up: number; down: number; upRate: number | null; reasons: Array<{ reason: string; count: number }> };
  funnel: { chatted: number; readLink: number; storyboard: number; video: number; signups: number; paid: number };
}
interface Settings {
  pricing: Record<string, number>;
  pricingDefaults: Record<string, number>;
  models: Record<string, string>;
  modelOverrides: Record<string, string>;
  modelDefaults: Record<string, string>;
  flags: { aiEnabled: boolean; campaign: string };
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/admin/cockpit${path}`, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...init });
  if (!response.ok) throw Object.assign(new Error(String(response.status)), { status: response.status });
  return response.json() as Promise<T>;
}

const usd = (value: number) => `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (value: number | null) => (value === null ? '—' : `${Math.round(value * 100)}%`);

export default function Cockpit() {
  const w = (key: Word) => L.en[key];
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Overview | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [denied, setDenied] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [models, setModels] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [tab, setTab] = useState<'overview' | 'money' | 'visitors' | 'acquisition' | 'users' | 'apps' | 'settings'>(() => (typeof window !== 'undefined' && window.location.hash === '#connectors' ? 'apps' : 'overview'));

  useEffect(() => { document.title = 'Linklest · Admin'; }, []);
  useEffect(() => {
    setData(null);
    call<Overview>(`/overview?days=${days}`).then(setData).catch((error) => { if ([401, 403].includes(error.status)) setDenied(true); });
  }, [days]);
  useEffect(() => {
    call<Settings>('/settings').then((value) => {
      setSettings(value);
      setDraft(Object.fromEntries(Object.entries(value.pricing).map(([key, n]) => [key, String(n)])));
      setModels(value.modelOverrides ?? {});
    }).catch(() => null);
  }, []);
  useEffect(() => { if (!note) return; const timer = setTimeout(() => setNote(''), 2500); return () => clearTimeout(timer); }, [note]);

  const savePricing = async () => {
    try {
      const body = Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, Number(value)]));
      const result = await call<{ pricing: Record<string, number> }>('/pricing', { method: 'PUT', body: JSON.stringify(body) });
      setSettings((current) => (current ? { ...current, pricing: result.pricing } : current));
      setNote(w('saved'));
    } catch { setNote(w('err')); }
  };
  const saveModels = async () => {
    try {
      const result = await call<{ models: Record<string, string>; modelOverrides: Record<string, string> }>('/models', { method: 'PUT', body: JSON.stringify(models) });
      setSettings((current) => (current ? { ...current, models: result.models, modelOverrides: result.modelOverrides } : current));
      setNote(w('saved'));
    } catch { setNote(w('err')); }
  };
  const toggleAi = async () => {
    if (!settings) return;
    try {
      const result = await call<{ flags: Settings['flags'] }>('/flags', { method: 'PUT', body: JSON.stringify({ ...settings.flags, aiEnabled: !settings.flags.aiEnabled }) });
      setSettings({ ...settings, flags: result.flags });
    } catch { setNote(w('err')); }
  };

  if (denied) {
    return (
      <main className="cockpit cockpit--center">
        <Mark size={40} tile />
        <p>{w('signIn')}</p>
        <a className="btn btn--primary" href="/">{w('open')}</a>
      </main>
    );
  }

  const tiles: Array<[Word, string, string?]> = data ? [
    ['revenue', usd(data.money.revenueUsd), data.money.refundsUsd ? `${w('refunds')} ${usd(data.money.refundsUsd)}` : undefined],
    ['profit', usd(data.money.profitUsd), pct(data.money.profitMargin)],
    ['spend', usd(data.money.geminiSpendUsd)],
    ['visitors', data.traffic.visitors.toLocaleString(), `${data.traffic.newVisitors.toLocaleString()} new`],
    ['signups', data.people.signups.toLocaleString(), data.traffic.signupRate !== null ? `${pct(data.traffic.signupRate)} of visitors` : undefined],
    ['paying', data.money.payingUsers.toLocaleString()],
    ['subs', data.money.activeSubscriptions.toLocaleString(), data.money.mrrUsd ? `${usd(data.money.mrrUsd)} / month` : undefined],
    ['active', data.people.activeUsers.toLocaleString()],
    ['videos', data.videos.done.toLocaleString(), data.videos.failed ? `${data.videos.failed} ${w('failed')}` : undefined],
    ['love', pct(data.love.upRate), data.love.up + data.love.down ? `+${data.love.up} · −${data.love.down}` : undefined],
  ] : [];
  const funnel: Array<[Word, number]> = data ? [['visitors', data.people.visitors], ['chatted', data.funnel.chatted], ['readLink', data.funnel.readLink], ['storyboard', data.funnel.storyboard], ['signups', data.funnel.signups], ['video', data.funnel.video], ['paid', data.funnel.paid]] : [];
  const top = Math.max(1, ...funnel.map(([, n]) => n));
  const seriesMax = (key: 'visitors' | 'signups' | 'revenueUsd' | 'aiCostUsd') => Math.max(1e-9, ...(data?.series ?? []).map((row) => row[key]));

  return (
    <main className="cockpit">
      <header className="cockpit__head">
        <a href="/" className="cockpit__brand"><Mark size={26} tile /> <strong>{w('title')}</strong></a>
        <div className="seg">
          {([1, 7, 30] as const).map((n) => <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>{n === 1 ? w('today') : n === 7 ? w('d7') : w('d30')}</button>)}
        </div>
      </header>
      <nav className="cockpit__tabs">
        {(['overview', 'money', 'visitors', 'acquisition', 'users', 'apps', 'settings'] as const).map((id) => (
          <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{w(`tab${id[0].toUpperCase()}${id.slice(1)}` as Word)}</button>
        ))}
      </nav>
      {note && <div className="toast" role="status">{note}</div>}
      {data?.health && data.health.state !== 'ok' && (
        <section className="cockpit__alert" role="alert">
          <strong>{w(data.health.state === 'billing' ? 'aiBilling' : 'aiFailing')}</strong>
          <span>{w(data.health.state === 'billing' ? 'aiBillingDo' : 'aiFailingDo')}</span>
          <span className="cockpit__alert-facts">
            {data.health.lastError ? <><b>{w('aiLastError')}:</b> <code>{data.health.lastError}</code><br /></> : null}
            {data.health.failed24h} / {data.health.answers24h} {w('aiFailed24')}
            {data.health.lastOkAt ? ` · ${w('aiLastOk')}: ${new Date(data.health.lastOkAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
          </span>
        </section>
      )}

      {tab !== 'settings' && tab !== 'users' && tab !== 'acquisition' && tab !== 'apps' && !data ? <p className="cockpit__muted">{w('loading')}</p> : null}

      {tab === 'overview' && data && (
        <>
          <section className="cockpit__tiles">
            {tiles.map(([key, value, sub]) => (
              <div key={key} className="tile"><span className="tile__label">{w(key)}</span><strong className="tile__value">{value}</strong>{sub && <span className="tile__sub">{sub}</span>}</div>
            ))}
          </section>
          <section className="cockpit__grid">
            <div className="cockpit__card">
              <h2>{w('funnel')}</h2>
              {funnel.map(([key, n]) => (
                <div key={key} className="bar"><span>{w(key)}</span><span className="bar__track"><span className="bar__fill" style={{ width: `${Math.max(2, (n / top) * 100)}%` }} /></span><strong>{n.toLocaleString()}</strong></div>
              ))}
            </div>
            <div className="cockpit__card">
              <h2>{w('daily')}</h2>
              <div className="spark">
                {data.series.map((row) => <i key={row.day} title={`${row.day}: ${row.visitors} visitors, ${row.signups} sign-ups, ${usd(row.revenueUsd)}`} style={{ height: `${Math.max(3, (row.visitors / seriesMax('visitors')) * 100)}%` }} />)}
              </div>
              <p className="cockpit__muted">{w('visitors')} · {data.series.length} {w('day').toLowerCase()}s</p>
            </div>
          </section>
        </>
      )}

      {tab === 'money' && data && (
        <>
          <section className="cockpit__tiles">
            {([
              ['revenue', usd(data.money.revenueUsd)], ['refunds', usd(data.money.refundsUsd)], ['fees', usd(data.money.paypalFeesUsd)],
              ['net', usd(data.money.netRevenueUsd)], ['spend', usd(data.money.geminiSpendUsd)], ['profit', usd(data.money.profitUsd)],
              ['profitMargin', pct(data.money.profitMargin)], ['mrr', usd(data.money.mrrUsd)], ['costPerUser', data.money.aiCostPerUserUsd === null ? '—' : usd(data.money.aiCostPerUserUsd)],
            ] as Array<[Word, string]>).map(([key, value]) => (
              <div key={key} className={`tile${key === 'profit' ? (data.money.profitUsd >= 0 ? ' tile--good' : ' tile--bad') : ''}`}><span className="tile__label">{w(key)}</span><strong className="tile__value">{value}</strong></div>
            ))}
          </section>
          <p className="cockpit__muted">{w('moneyNote')}</p>
          <section className="cockpit__card">
            <h2>{w('perAction')}</h2>
            <table className="cockpit__table">
              <thead><tr><th>{w('action')}</th><th>{w('count')}</th><th>{w('credits')}</th><th>{w('cost')}</th><th>{w('margin')}</th></tr></thead>
              <tbody>
                {data.actions.length === 0 && <tr><td colSpan={5} className="cockpit__muted">{w('none')}</td></tr>}
                {data.actions.map((row) => (
                  <tr key={row.action}>
                    <td>{(L.en as Record<string, string>)[`a_${row.action}`] ?? row.action}</td>
                    <td>{row.count.toLocaleString()}</td>
                    <td>{row.credits.toLocaleString()}</td>
                    <td>{usd(row.costUsd)}</td>
                    <td><span className={`badge ${row.alert ? 'badge--bad' : 'badge--ok'}`}>{pct(row.margin)} {row.alert ? `· ${w('below')}` : ''}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="cockpit__grid">
            <div className="cockpit__card">
              <h2>{w('daily')}</h2>
              <table className="cockpit__table">
                <thead><tr><th>{w('day')}</th><th>{w('revenue')}</th><th>{w('aiCost')}</th><th>{w('signups')}</th></tr></thead>
                <tbody>{[...data.series].reverse().map((row) => <tr key={row.day}><td>{row.day.slice(5)}</td><td>{usd(row.revenueUsd)}</td><td>{usd(row.aiCostUsd)}</td><td>{row.signups}</td></tr>)}</tbody>
              </table>
            </div>
            <div className="cockpit__card">
              <h2>{w('byModel')}</h2>
              {data.spendByModel.length === 0 ? <p className="cockpit__muted">{w('none')}</p> : data.spendByModel.map((row) => (
                <div key={row.model} className="kv"><code>{row.model}</code><strong>{usd(row.costUsd)}</strong></div>
              ))}
              <h2 style={{ marginTop: 18 }}>{w('plans')}</h2>
              {data.plans.length === 0 ? <p className="cockpit__muted">{w('none')}</p> : data.plans.map((row) => <div key={row.plan} className="kv"><span>{row.plan}</span><strong>{row.count}</strong></div>)}
            </div>
          </section>
        </>
      )}

      {tab === 'visitors' && data && (
        <>
          <section className="cockpit__tiles">
            {([
              ['visitors', data.traffic.visitors.toLocaleString()], ['newVisitors', data.traffic.newVisitors.toLocaleString()], ['pageviews', data.traffic.pageviews.toLocaleString()],
              ['mobile', pct(data.traffic.mobileShare)], ['signups', data.people.signups.toLocaleString()], ['signupRate', pct(data.traffic.signupRate)],
            ] as Array<[Word, string]>).map(([key, value]) => <div key={key} className="tile"><span className="tile__label">{w(key)}</span><strong className="tile__value">{value}</strong></div>)}
          </section>
          <section className="cockpit__card">
            <h2>{w('daily')}</h2>
            <div className="spark spark--tall">
              {data.series.map((row) => <i key={row.day} title={`${row.day}: ${row.visitors}`} style={{ height: `${Math.max(3, (row.visitors / seriesMax('visitors')) * 100)}%` }} />)}
            </div>
          </section>
          <section className="cockpit__grid">
            <div className="cockpit__card">
              <h2>{w('referrers')}</h2>
              {data.traffic.referrers.length === 0 ? <p className="cockpit__muted">{w('none')}</p> : data.traffic.referrers.map((row) => <div key={row.name} className="kv"><span>{row.name}</span><strong>{row.count}</strong></div>)}
            </div>
            <div className="cockpit__card">
              <h2>{w('pagesTop')}</h2>
              {data.traffic.pages.length === 0 ? <p className="cockpit__muted">{w('none')}</p> : data.traffic.pages.map((row) => <div key={row.name} className="kv"><code>{row.name}</code><strong>{row.count}</strong></div>)}
            </div>
          </section>
        </>
      )}

      {tab === 'acquisition' && <AcquisitionTab w={w} days={days} />}

      {tab === 'users' && <UsersTab w={w} />}

      {tab === 'apps' && <AppsTab w={w} say={setNote} />}

      {tab === 'settings' && settings && (
        <section className="cockpit__grid">
          <div className="cockpit__card">
            <h2>{w('prices')}</h2>
            {Object.keys(settings.pricingDefaults).map((key) => (
              <label key={key} className="kv kv--input">
                <span>{(L.en as Record<string, string>)[`k_${key}`] ?? key}</span>
                <input className="field" inputMode="numeric" value={draft[key] ?? ''} onChange={(e) => setDraft({ ...draft, [key]: e.target.value.replace(/[^\d]/g, '') })} />
                <small>{w('default')} {settings.pricingDefaults[key]}</small>
              </label>
            ))}
            <button className="btn btn--primary" onClick={() => void savePricing()}>{w('save')}</button>
          </div>
          <div className="cockpit__card">
            <h2>{w('models')}</h2>
            <div className="kv"><span>{w('aiOn')}</span><button className={`btn btn--sm ${settings.flags.aiEnabled ? 'btn--line' : 'btn--danger'}`} onClick={() => void toggleAi()}>{settings.flags.aiEnabled ? w('on') : w('off')}</button></div>
            {Object.keys(settings.modelDefaults).map((role) => (
              <label key={role} className="kv kv--input">
                <span>{role}</span>
                <input className="field" dir="ltr" placeholder={settings.modelDefaults[role]} value={models[role] ?? ''} onChange={(e) => setModels({ ...models, [role]: e.target.value.trim() })} />
                <small>{settings.models[role]}</small>
              </label>
            ))}
            <button className="btn btn--primary" onClick={() => void saveModels()}>{w('save')}</button>
            <h2 style={{ marginTop: 22 }}>{w('classic')}</h2>
            <div className="cockpit__links">
              {([['landing', '/admin/landing'], ['users', '/admin/users'], ['productions', '/admin/productions'], ['reports', '/admin/reports'], ['controls', '/admin/controls'], ['audit', '/admin/audit']] as const).map(([key, href]) => (
                <a key={key} className="btn btn--line btn--sm" href={href}>{w(key)}</a>
              ))}
            </div>
          </div>
        </section>
      )}
    </main>
  );
}

interface AppsData {
  providers: Array<{ id: string; state: 'ready' | 'needs_setup'; logo: string | null }>;
  groups: Array<{ id: string; name: string; idLabel: string; secretLabel: string; providers: string[]; console: string; callbacks: string[]; clientId: string; idSet: boolean; secretSet: boolean; fromServer: boolean; ready: boolean }>;
}

/** Where each company publishes its own logo files and the rules for showing them (checked 8 Dec 2026). */
const APP_BRAND_PAGES: Record<string, string> = {
  shopify: 'https://shopify.com/press/brand',
  woocommerce: 'https://woocommerce.com/brand-and-logo-guidelines/',
  zapier: 'https://zapier.com/press',
  make: 'https://www.make.com/en/affiliate-assets',
  google_drive: 'https://developers.google.com/drive/branding',
  youtube: 'https://developers.google.com/youtube/branding',
  instagram: 'https://about.meta.com/brand/resources/instagram',
  facebook: 'https://about.meta.com/brand/resources',
  tiktok: 'https://developers.tiktok.com/doc/getting-started-design-guidelines',
  canva: 'https://www.canva.dev/docs/connect/guidelines/brand/',
};

const APP_NAMES: Record<string, string> = {
  shopify: 'Shopify', woocommerce: 'WooCommerce', zapier: 'Zapier', make: 'Make', webhook: 'Webhook', google_drive: 'Google Drive', youtube: 'YouTube',
  instagram: 'Instagram', facebook: 'Facebook Page', tiktok: 'TikTok', canva: 'Canva',
};

/**
 * Connected apps, owner side: the picture people see for each app, and the app keys that switch on the apps people
 * connect by signing in. A secret is typed in once and never shown again (the server only says that one is saved).
 */
function AppsTab({ w, say }: { w: (key: Word) => string; say: (text: string) => void }) {
  const [data, setData] = useState<AppsData | null>(null);
  const [typed, setTyped] = useState<Record<string, { id?: string; secret?: string }>>({});
  const [busy, setBusy] = useState('');
  useEffect(() => { call<AppsData>('/connectors').then(setData).catch(() => null); }, []);

  const change = async (body: unknown, key: string) => {
    setBusy(key);
    try {
      setData(await call<AppsData>('/connectors', { method: 'PUT', body: JSON.stringify(body) }));
      say(w('saved'));
      return true;
    } catch { say(w('err')); return false; } finally { setBusy(''); }
  };
  const upload = async (provider: string, file: File | undefined) => {
    if (!file) return;
    setBusy(provider);
    try {
      const form = new FormData();
      form.append('file', file);
      const response = await fetch('/api/admin/marketing/upload', { method: 'POST', credentials: 'same-origin', body: form });
      const result = await response.json().catch(() => ({})) as { url?: string; kind?: string };
      if (!response.ok || !result.url || result.kind !== 'image') throw new Error('upload');
      await change({ logos: { [provider]: result.url } }, provider);
    } catch { say(w('appsUploadErr')); setBusy(''); }
  };
  const saveKeys = async (group: AppsData['groups'][number]) => {
    const entry = typed[group.id] ?? {};
    const keys: { id?: string; secret?: string } = {};
    if (entry.id !== undefined) keys.id = entry.id;
    if (entry.secret) keys.secret = entry.secret;
    if (await change({ keys: { [group.id]: keys } }, group.id)) setTyped((current) => ({ ...current, [group.id]: {} }));
  };

  if (!data) return <p className="cockpit__muted">{w('loading')}</p>;
  return (
    <>
      <section className="cockpit__card" id="connectors">
        <h2>{w('appsLogos')}</h2>
        <p className="cockpit__muted">{w('appsLogosNote')}</p>
        <div className="apps-admin">
          {data.providers.map((provider) => (
            <div key={provider.id} className="apps-admin__row">
              {provider.logo ? <img className="apps-admin__logo" src={provider.logo} alt="" /> : <span className="apps-admin__logo apps-admin__logo--none">{provider.id === 'webhook' ? <IconCode size={18} /> : (APP_NAMES[provider.id] ?? provider.id).slice(0, 1)}</span>}
              <span className="apps-admin__name">
                <strong>{APP_NAMES[provider.id] ?? provider.id}</strong>
                <small>{provider.state === 'ready' ? w('appsOn') : w('appsOff')}</small>
                {APP_BRAND_PAGES[provider.id] && <small><a href={APP_BRAND_PAGES[provider.id]} target="_blank" rel="noreferrer">{w('appsGet')} ↗</a></small>}
              </span>
              <label className={`btn btn--line btn--sm ${busy === provider.id ? 'is-busy' : ''}`}>
                {provider.logo ? w('appsReplace') : w('appsUpload')}
                <input type="file" hidden accept="image/png,image/jpeg,image/webp" disabled={Boolean(busy)} onChange={(event) => { void upload(provider.id, event.target.files?.[0]); event.target.value = ''; }} />
              </label>
              {provider.logo && <button className="btn btn--ghost btn--sm" disabled={Boolean(busy)} onClick={() => void change({ logos: { [provider.id]: null } }, provider.id)}>{w('appsRemove')}</button>}
            </div>
          ))}
        </div>
      </section>

      <section className="cockpit__card">
        <h2>{w('appsKeys')}</h2>
        <p className="cockpit__muted">{w('appsKeysNote')}</p>
        <div className="apps-keys">
          {data.groups.map((group) => {
            const entry = typed[group.id] ?? {};
            const dirty = entry.id !== undefined || Boolean(entry.secret);
            return (
              <div key={group.id} className="apps-keys__group">
                <div className="apps-keys__head">
                  <strong>{group.name}</strong>
                  <span className={`pill ${group.ready ? 'pill--on' : ''}`}>{group.fromServer ? w('appsFromServer') : group.ready ? w('appsReady') : w('appsNotSet')}</span>
                </div>
                <p className="cockpit__muted">{w('appsFor')}: {group.providers.map((id) => APP_NAMES[id] ?? id).join(', ')}</p>
                {!group.fromServer && (
                  <>
                    <p className="apps-keys__step">{w('appsStep1')} <a href={group.console} target="_blank" rel="noreferrer">{group.console.replace(/^https:\/\//, '')}</a></p>
                    <p className="apps-keys__step">{w('appsStep2')}</p>
                    {group.callbacks.map((address) => (
                      <div key={address} className="apps-keys__address">
                        <code>{address}</code>
                        <button className="btn btn--ghost btn--sm" onClick={() => { void navigator.clipboard?.writeText(address).then(() => say(w('appsCopied'))).catch(() => null); }}>{w('appsCopy')}</button>
                      </div>
                    ))}
                    <p className="apps-keys__step">{w('appsStep3')}</p>
                    <label className="apps-keys__field"><span>{group.idLabel}</span>
                      <input className="field" dir="ltr" autoComplete="off" spellCheck={false} value={entry.id ?? group.clientId} onChange={(event) => setTyped({ ...typed, [group.id]: { ...entry, id: event.target.value } })} />
                    </label>
                    <label className="apps-keys__field"><span>{group.secretLabel}</span>
                      <input className="field" dir="ltr" type="password" autoComplete="new-password" spellCheck={false} placeholder={group.secretSet ? w('appsSecretSaved') : ''} value={entry.secret ?? ''} onChange={(event) => setTyped({ ...typed, [group.id]: { ...entry, secret: event.target.value } })} />
                    </label>
                    <div className="apps-keys__actions">
                      <button className="btn btn--primary btn--sm" disabled={!dirty || Boolean(busy)} onClick={() => void saveKeys(group)}>{w('save')}</button>
                      {(group.idSet || group.secretSet) && <button className="btn btn--ghost btn--sm" disabled={Boolean(busy)} onClick={() => void change({ keys: { [group.id]: { id: '', secret: '' } } }, group.id)}>{w('appsRemove')}</button>}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}

interface AdminUser { id: string; email: string; plan: string; admin: boolean; createdAt: string; lastActive: string | null; foundVia: string | null; messages: number; credits: number; paidUsd: number; aiCostUsd: number; profitUsd: number }

function UsersTab({ w }: { w: (key: Word) => string }) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'recent' | 'paid' | 'cost' | 'active'>('recent');
  const [data, setData] = useState<{ total: number; onPlan: number; users: AdminUser[] } | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      call<{ total: number; onPlan: number; users: AdminUser[] }>(`/users?sort=${sort}&q=${encodeURIComponent(q)}`).then(setData).catch(() => setData({ total: 0, onPlan: 0, users: [] }));
    }, 250);
    return () => clearTimeout(timer);
  }, [q, sort]);
  const date = (value: string | null) => (value ? new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' }) : '—');
  return (
    <section className="cockpit__card">
      <div className="cockpit__toolbar">
        <h2>{w('tabUsers')} {data && <small className="cockpit__muted">{data.total.toLocaleString()} {w('total')} · {data.onPlan.toLocaleString()} {w('onPlan')}</small>}</h2>
        <input className="field" placeholder={w('search')} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="seg">{(['recent', 'paid', 'cost', 'active'] as const).map((value) => <button key={value} aria-pressed={sort === value} onClick={() => setSort(value)}>{w(`s_${value}` as Word)}</button>)}</div>
      </div>
      <div className="cockpit__scroll">
        <table className="cockpit__table">
          <thead><tr><th>{w('email')}</th><th>{w('foundVia')}</th><th>{w('plan')}</th><th>{w('credits')}</th><th>{w('msgs')}</th><th>{w('paidCol')}</th><th>{w('costCol')}</th><th>{w('profitCol')}</th><th>{w('joined')}</th><th>{w('lastActive')}</th></tr></thead>
          <tbody>
            {!data && <tr><td colSpan={10} className="cockpit__muted">{w('loading')}</td></tr>}
            {data?.users.map((user) => (
              <tr key={user.id}>
                <td>{user.email}{user.admin ? ' · admin' : ''}</td>
                <td>{user.foundVia ? sourceLabel(user.foundVia) : '—'}</td>
                <td>{user.plan}</td>
                <td>{user.credits.toLocaleString()}</td>
                <td>{user.messages.toLocaleString()}</td>
                <td>{usd(user.paidUsd)}</td>
                <td>{usd(user.aiCostUsd)}</td>
                <td><span className={`badge ${user.profitUsd < 0 ? 'badge--bad' : 'badge--ok'}`}>{usd(user.profitUsd)}</span></td>
                <td>{date(user.createdAt)}</td>
                <td>{date(user.lastActive)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

interface AcqFunnel { visitors: number; messaged: number; readLink: number; planned: number; signedUp: number; paid: number; revenueUsd: number }
interface AcqVisitor { id: string; firstSeen: string; lastSeen: string; channel: string; source: string | null; referrer: string | null; landing: string; feature: string; firstPrompt: string | null; step: string; country: string | null; device: string | null; language: string | null; email: string | null }
interface Acquisition {
  days: number;
  total: AcqFunnel;
  leak: string | null;
  channels: Array<AcqFunnel & { name: string }>;
  features: Array<AcqFunnel & { name: string }>;
  landings: Array<AcqFunnel & { name: string }>;
  campaigns: Array<AcqFunnel & { name: string }>;
  sources: Array<AcqFunnel & { name: string; channel: string }>;
  queries: Array<{ name: string; count: number }>;
  visitors: AcqVisitor[];
}

const CHANNELS: Record<string, string> = {
  organic_search: 'Search', ai_engine: 'AI assistant', social: 'Social', paid: 'Paid ads', email: 'Email', referral: 'Another site', invite: 'Invite link', share: 'Shared result', direct: 'Direct', unclassified: 'Earlier visit',
};
const FEATURES: Record<string, string> = {
  video: 'Video from a link', product: 'Product ads', interior: 'Interior design', architecture: 'Architecture', realestate: 'Real estate', voice: 'Voiceover', sites: 'Websites and apps',
};
const STEPS: Record<string, string> = { visited: 'Only visited', messaged: 'Sent a message', read_link: 'Read a link', planned: 'Saw a result card', signed_up: 'Signed up', paid: 'Paid' };
const channelLabel = (name: string) => CHANNELS[name] ?? name;
/** "social · tiktok" as stored → "Social · tiktok". */
const sourceLabel = (value: string) => { const [channel, ...rest] = value.split(' · '); return [channelLabel(channel), ...rest].join(' · '); };

function FunnelTable({ w, rows, label }: { w: (key: Word) => string; rows: Array<AcqFunnel & { name: string }>; label: (name: string) => string }) {
  if (rows.length === 0) return <p className="cockpit__muted">{w('none')}</p>;
  return (
    <div className="cockpit__scroll">
      <table className="cockpit__table">
        <thead><tr><th>{w('acqName')}</th><th>{w('visitors')}</th><th>{w('acqSent')}</th><th>{w('acqRead')}</th><th>{w('acqPlanned')}</th><th>{w('acqSigned')}</th><th>{w('acqPaid')}</th><th>{w('acqRevenue')}</th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name}>
              <td>{label(row.name)}</td><td>{row.visitors.toLocaleString()}</td><td>{row.messaged.toLocaleString()}</td><td>{row.readLink.toLocaleString()}</td>
              <td>{row.planned.toLocaleString()}</td><td>{row.signedUp.toLocaleString()}</td><td>{row.paid.toLocaleString()}</td><td>{usd(row.revenueUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AcquisitionTab({ w, days }: { w: (key: Word) => string; days: number }) {
  const [data, setData] = useState<Acquisition | null>(null);
  const [failed, setFailed] = useState(false);
  const [channel, setChannel] = useState('');
  const [noAccount, setNoAccount] = useState(false);
  const [shown, setShown] = useState(50);
  useEffect(() => { setShown(50); }, [channel, noAccount, days]);
  useEffect(() => {
    setData(null);
    setFailed(false);
    // A failed load says so: showing zeros would look like "nobody came".
    call<Acquisition>(`/acquisition?days=${days}`).then(setData).catch(() => setFailed(true));
  }, [days]);
  if (failed) return <p className="msg__error">{w('acqFailed')}</p>;
  if (!data) return <p className="cockpit__muted">{w('loading')}</p>;
  const when = (value: string) => new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const people = data.visitors.filter((row) => (!channel || row.channel === channel) && (!noAccount || !row.email));
  const total = data.total;
  return (
    <>
      <section className="cockpit__tiles">
        {([
          ['visitors', total.visitors], ['acqSent', total.messaged], ['acqRead', total.readLink], ['acqPlanned', total.planned], ['acqSigned', total.signedUp], ['acqPaid', total.paid],
        ] as Array<[Word, number]>).map(([key, value]) => <div key={key} className="tile"><span className="tile__label">{w(key)}</span><strong className="tile__value">{value.toLocaleString()}</strong></div>)}
      </section>
      <section className="cockpit__card">
        {data.leak && <p><strong>{data.leak}</strong></p>}
        <p className="cockpit__muted">{w('acqNote')}</p>
      </section>
      <section className="cockpit__card"><h2>{w('acqChannels')}</h2><FunnelTable w={w} rows={data.channels} label={channelLabel} /></section>
      <section className="cockpit__card"><h2>{w('acqFeatures')}</h2><FunnelTable w={w} rows={data.features} label={(name) => FEATURES[name] ?? name} /></section>
      <section className="cockpit__grid">
        <div className="cockpit__card">
          <h2>{w('acqSources')}</h2>
          {data.sources.length === 0 ? <p className="cockpit__muted">{w('none')}</p> : data.sources.map((row) => (
            <div key={`${row.channel}|${row.name}`} className="kv"><span>{channelLabel(row.channel)} · {row.name}</span><strong>{row.visitors.toLocaleString()}{row.signedUp ? ` · ${row.signedUp} ${w('acqSigned').toLowerCase()}` : ''}</strong></div>
          ))}
        </div>
        <div className="cockpit__card">
          <h2>{w('acqLandings')}</h2>
          {data.landings.length === 0 ? <p className="cockpit__muted">{w('none')}</p> : data.landings.map((row) => <div key={row.name} className="kv"><code>{row.name}</code><strong>{row.visitors.toLocaleString()}{row.messaged ? ` · ${row.messaged} ${w('acqSent').toLowerCase()}` : ''}</strong></div>)}
        </div>
      </section>
      <section className="cockpit__grid">
        <div className="cockpit__card">
          <h2>{w('acqQueries')}</h2>
          {data.queries.length === 0 ? <p className="cockpit__muted">{w('none')}</p> : data.queries.map((row) => <div key={row.name} className="kv"><span dir="auto">{row.name}</span><strong>{row.count}</strong></div>)}
        </div>
        <div className="cockpit__card">
          <h2>{w('acqCampaigns')}</h2>
          {data.campaigns.length === 0 ? <p className="cockpit__muted">{w('none')}</p> : data.campaigns.map((row) => <div key={row.name} className="kv"><code>{row.name}</code><strong>{row.visitors.toLocaleString()}</strong></div>)}
        </div>
      </section>
      <section className="cockpit__card">
        <div className="cockpit__toolbar">
          <h2>{w('acqPeople')} <small className="cockpit__muted">{people.length.toLocaleString()}</small></h2>
          <select className="field" value={channel} onChange={(e) => setChannel(e.target.value)} aria-label={w('acqChannels')}>
            <option value="">{w('acqAll')}</option>
            {data.channels.map((row) => <option key={row.name} value={row.name}>{channelLabel(row.name)}</option>)}
          </select>
          <label className="cockpit__muted" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={noAccount} onChange={(e) => setNoAccount(e.target.checked)} />{w('acqNoAccount')}</label>
        </div>
        <div className="cockpit__scroll">
          <table className="cockpit__table">
            <thead><tr><th>{w('acqWhen')}</th><th>{w('acqFrom')}</th><th>{w('acqLanded')}</th><th>{w('acqWanted')}</th><th>{w('acqFirst')}</th><th>{w('acqStep')}</th><th>{w('acqWhere')}</th></tr></thead>
            <tbody>
              {people.length === 0 && <tr><td colSpan={7} className="cockpit__muted">{w('none')}</td></tr>}
              {people.slice(0, shown).map((row) => (
                <tr key={`${row.id}-${row.firstSeen}`}>
                  <td style={{ whiteSpace: 'nowrap' }}>{when(row.lastSeen)}</td>
                  <td>{channelLabel(row.channel)}{row.source ? ` · ${row.source}` : ''}{row.referrer && row.referrer !== row.source ? <><br /><small className="cockpit__muted">{row.referrer}</small></> : null}</td>
                  <td><code>{row.landing}</code></td>
                  <td>{FEATURES[row.feature] ?? row.feature}</td>
                  <td dir="auto" style={{ maxWidth: 320 }}>{row.firstPrompt ?? '—'}{row.email ? <><br /><small className="cockpit__muted">{row.email}</small></> : null}</td>
                  <td><span className={`badge ${row.step === 'paid' || row.step === 'signed_up' ? 'badge--ok' : ''}`}>{STEPS[row.step] ?? row.step}</span></td>
                  <td style={{ whiteSpace: 'nowrap' }}>{[row.country, row.device, row.language].filter(Boolean).join(' · ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {people.length > shown && <p style={{ marginTop: 12 }}><button className="btn btn--ghost" onClick={() => setShown(shown + 100)}>{w('acqMore')} ({(people.length - shown).toLocaleString()})</button></p>}
      </section>
    </>
  );
}
