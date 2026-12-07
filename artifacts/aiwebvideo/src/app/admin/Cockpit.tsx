import { useEffect, useState } from 'react';
import { Mark } from '../components/Logo';

/**
 * The owner's cockpit (/admin): is Linklest making money, do people love it, and the few settings the owner changes
 * without a deploy. Phone friendly, plain words. Classic admin pages stay one tap away.
 */

const L = {
  en: {
    title: 'Cockpit', today: 'Today', d7: '7 days', d30: '30 days', loading: 'Loading…', signIn: 'Sign in with your admin account on the main page, then come back.', open: 'Open Linklest',
    visitors: 'Visitors', signups: 'Sign-ups', active: 'Active users', paying: 'Paying users', revenue: 'Revenue', refunds: 'Refunds', spend: 'AI cost (Gemini)', margin: 'Gross margin', subs: 'Subscribers', videos: 'Videos made', failed: 'failed', love: 'Liked answers',
    tabOverview: 'Overview', tabMoney: 'Money', tabVisitors: 'Visitors', tabUsers: 'Users', tabSettings: 'Settings',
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
    k_chatFast: 'Fast message', k_chatPro: 'Pro message', k_linkRead: 'Reading a link (per message)', k_freeDailyMessages: 'Free Fast messages a day (accounts)', k_guestMessages: 'Free messages a day (visitors)', k_guestLinkReads: 'Free link reads a day (visitors)', k_image: 'Image', k_voice: 'Voiceover', k_siteVideo: 'Video of a link (filmed from the real page)', k_firstPurchaseBonus: 'First purchase bonus (%)', k_referralReward: 'Invite reward (credits each)',
    a_chat_fast: 'Fast messages', a_chat_pro: 'Pro messages', a_chat_extras: 'Titles & suggestions', a_video: 'Videos',
  },
} as const;
type Word = keyof typeof L.en;

interface Overview {
  days: number;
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
  const [tab, setTab] = useState<'overview' | 'money' | 'visitors' | 'users' | 'settings'>('overview');

  useEffect(() => { document.title = 'Linklest · Cockpit'; }, []);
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
        {(['overview', 'money', 'visitors', 'users', 'settings'] as const).map((id) => (
          <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{w(`tab${id[0].toUpperCase()}${id.slice(1)}` as Word)}</button>
        ))}
      </nav>
      {note && <div className="toast" role="status">{note}</div>}

      {tab !== 'settings' && tab !== 'users' && !data ? <p className="cockpit__muted">{w('loading')}</p> : null}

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

      {tab === 'users' && <UsersTab w={w} />}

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

interface AdminUser { id: string; email: string; plan: string; admin: boolean; createdAt: string; lastActive: string | null; messages: number; credits: number; paidUsd: number; aiCostUsd: number; profitUsd: number }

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
          <thead><tr><th>{w('email')}</th><th>{w('plan')}</th><th>{w('credits')}</th><th>{w('msgs')}</th><th>{w('paidCol')}</th><th>{w('costCol')}</th><th>{w('profitCol')}</th><th>{w('joined')}</th><th>{w('lastActive')}</th></tr></thead>
          <tbody>
            {!data && <tr><td colSpan={9} className="cockpit__muted">{w('loading')}</td></tr>}
            {data?.users.map((user) => (
              <tr key={user.id}>
                <td>{user.email}{user.admin ? ' · admin' : ''}</td>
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
