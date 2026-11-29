import { useEffect, useState } from 'react';
import { Mark } from '../components/Logo';
import { getLang, setLang, useLang } from '../i18n';

/**
 * The owner's cockpit (/admin): is Linklest making money, do people love it, and the few settings the owner changes
 * without a deploy. Bilingual (EN/AR), phone friendly, plain words. Classic admin pages stay one tap away.
 */

type Lang = 'en' | 'ar';
const L = {
  en: {
    title: 'Cockpit', today: 'Today', d7: '7 days', d30: '30 days', loading: 'Loading…', signIn: 'Sign in with your admin account on the main page, then come back.', open: 'Open Linklest',
    visitors: 'Visitors', signups: 'Sign-ups', active: 'Active users', paying: 'Paying users', revenue: 'Revenue', refunds: 'Refunds', spend: 'Gemini spend', margin: 'Gross margin', subs: 'Pro subscribers', videos: 'Videos made', failed: 'failed', love: 'Liked answers',
    funnel: 'Funnel', chatted: 'Chatted', readLink: 'Read a link', storyboard: 'Storyboard', video: 'Video', paid: 'Paid',
    perAction: 'Money per action', action: 'Action', count: 'Count', credits: 'Credits', cost: 'Cost', below: 'below 70%', ok: 'OK',
    byModel: 'Spend by model', reasons: 'Why answers were disliked',
    prices: 'Prices & offers', save: 'Save', saved: 'Saved', default: 'default', models: 'AI models', role: 'Role', aiOn: 'AI answers', on: 'On', off: 'Paused', classic: 'Classic admin',
    users: 'Users', productions: 'Productions', reports: 'Reports', controls: 'Providers', audit: 'Audit log',
    err: 'Could not save. Check the value.', none: 'No data yet',
    k_chatFast: 'Fast message', k_chatPro: 'Pro message', k_linkRead: 'Reading a link (per message)', k_freeDailyMessages: 'Free Fast messages a day (accounts)', k_guestMessages: 'Free messages a day (visitors)', k_guestLinkReads: 'Free link reads a day (visitors)', k_image: 'Image', k_voice: 'Voiceover', k_firstPurchaseBonus: 'First purchase bonus (%)', k_referralReward: 'Invite reward (credits each)',
    a_chat_fast: 'Fast messages', a_chat_pro: 'Pro messages', a_chat_extras: 'Titles & suggestions', a_video: 'Videos',
  },
  ar: {
    title: 'لوحة القيادة', today: 'اليوم', d7: '٧ أيام', d30: '٣٠ يوماً', loading: 'جارٍ التحميل…', signIn: 'سجّل الدخول بحساب الأدمن من الصفحة الرئيسية ثم ارجع هنا.', open: 'افتح Linklest',
    visitors: 'الزوار', signups: 'التسجيلات', active: 'المستخدمون النشطون', paying: 'الدافعون', revenue: 'الإيرادات', refunds: 'المبالغ المستردة', spend: 'تكلفة Gemini', margin: 'هامش الربح', subs: 'مشتركو Pro', videos: 'الفيديوهات', failed: 'فشل', love: 'إجابات أعجبتهم',
    funnel: 'رحلة المستخدم', chatted: 'تحدّثوا', readLink: 'قرأوا رابطاً', storyboard: 'ستوريبورد', video: 'فيديو', paid: 'دفعوا',
    perAction: 'الربح لكل عملية', action: 'العملية', count: 'العدد', credits: 'الرصيد', cost: 'التكلفة', below: 'أقل من ٧٠٪', ok: 'جيد',
    byModel: 'التكلفة حسب النموذج', reasons: 'لماذا لم تعجبهم الإجابات',
    prices: 'الأسعار والعروض', save: 'حفظ', saved: 'تم الحفظ', default: 'الافتراضي', models: 'نماذج الذكاء', role: 'الدور', aiOn: 'إجابات الذكاء', on: 'يعمل', off: 'متوقف', classic: 'الأدمن القديم',
    users: 'المستخدمون', productions: 'الإنتاجات', reports: 'التقارير', controls: 'المزوّدون', audit: 'سجل التغييرات',
    err: 'لم يتم الحفظ. تحقق من القيمة.', none: 'لا بيانات بعد',
    k_chatFast: 'رسالة سريعة', k_chatPro: 'رسالة Pro', k_linkRead: 'قراءة رابط (لكل رسالة)', k_freeDailyMessages: 'رسائل سريعة مجانية يومياً (الحسابات)', k_guestMessages: 'رسائل مجانية يومياً (الزوار)', k_guestLinkReads: 'قراءة روابط مجانية يومياً (الزوار)', k_image: 'صورة', k_voice: 'تعليق صوتي', k_firstPurchaseBonus: 'هدية أول شراء (٪)', k_referralReward: 'مكافأة الدعوة (رصيد لكل واحد)',
    a_chat_fast: 'رسائل سريعة', a_chat_pro: 'رسائل Pro', a_chat_extras: 'العناوين والاقتراحات', a_video: 'الفيديوهات',
  },
} as const;
type Word = keyof typeof L.en;

interface Overview {
  days: number;
  people: { visitors: number; guestChats: number; signups: number; activeUsers: number };
  money: { revenueUsd: number; refundsUsd: number; payingUsers: number; payments: number; activeSubscriptions: number; creditsSold: number; geminiSpendUsd: number; grossMargin: number | null };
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
  const lang = useLang() as Lang;
  const w = (key: Word) => L[lang][key] ?? L.en[key];
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Overview | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [denied, setDenied] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [models, setModels] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');

  useEffect(() => {
    document.title = 'Linklest · Cockpit';
    document.documentElement.setAttribute('dir', getLang() === 'ar' ? 'rtl' : 'ltr');
  }, [lang]);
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
    ['spend', usd(data.money.geminiSpendUsd)],
    ['margin', pct(data.money.grossMargin)],
    ['paying', data.money.payingUsers.toLocaleString()],
    ['subs', data.money.activeSubscriptions.toLocaleString()],
    ['signups', data.people.signups.toLocaleString()],
    ['visitors', data.people.visitors.toLocaleString()],
    ['active', data.people.activeUsers.toLocaleString()],
    ['videos', data.videos.done.toLocaleString(), data.videos.failed ? `${data.videos.failed} ${w('failed')}` : undefined],
    ['love', pct(data.love.upRate), data.love.up + data.love.down ? `+${data.love.up} · −${data.love.down}` : undefined],
  ] : [];
  const funnel: Array<[Word, number]> = data ? [['visitors', data.people.visitors], ['chatted', data.funnel.chatted], ['readLink', data.funnel.readLink], ['storyboard', data.funnel.storyboard], ['signups', data.funnel.signups], ['video', data.funnel.video], ['paid', data.funnel.paid]] : [];
  const top = Math.max(1, ...funnel.map(([, n]) => n));

  return (
    <main className="cockpit">
      <header className="cockpit__head">
        <a href="/" className="cockpit__brand"><Mark size={26} tile /> <strong>{w('title')}</strong></a>
        <div className="seg">
          {([1, 7, 30] as const).map((n) => <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>{n === 1 ? w('today') : n === 7 ? w('d7') : w('d30')}</button>)}
        </div>
        <button className="btn btn--line btn--sm" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{lang === 'ar' ? 'English' : 'العربية'}</button>
      </header>
      {note && <div className="toast" role="status">{note}</div>}

      {!data ? <p className="cockpit__muted">{w('loading')}</p> : (
        <>
          <section className="cockpit__tiles">
            {tiles.map(([key, value, sub]) => (
              <div key={key} className="tile"><span className="tile__label">{w(key)}</span><strong className="tile__value">{value}</strong>{sub && <span className="tile__sub">{sub}</span>}</div>
            ))}
          </section>

          <section className="cockpit__card">
            <h2>{w('perAction')}</h2>
            <table className="cockpit__table">
              <thead><tr><th>{w('action')}</th><th>{w('count')}</th><th>{w('credits')}</th><th>{w('cost')}</th><th>{w('margin')}</th></tr></thead>
              <tbody>
                {data.actions.length === 0 && <tr><td colSpan={5} className="cockpit__muted">{w('none')}</td></tr>}
                {data.actions.map((row) => (
                  <tr key={row.action}>
                    <td>{(L[lang] as Record<string, string>)[`a_${row.action}`] ?? row.action}</td>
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
              <h2>{w('funnel')}</h2>
              {funnel.map(([key, n]) => (
                <div key={key} className="bar"><span>{w(key)}</span><span className="bar__track"><span className="bar__fill" style={{ width: `${Math.max(2, (n / top) * 100)}%` }} /></span><strong>{n.toLocaleString()}</strong></div>
              ))}
            </div>
            <div className="cockpit__card">
              <h2>{w('byModel')}</h2>
              {data.spendByModel.length === 0 ? <p className="cockpit__muted">{w('none')}</p> : data.spendByModel.map((row) => (
                <div key={row.model} className="kv"><code>{row.model}</code><strong>{usd(row.costUsd)}</strong></div>
              ))}
              {data.love.reasons.length > 0 && <>
                <h2 style={{ marginTop: 18 }}>{w('reasons')}</h2>
                {data.love.reasons.map((row) => <div key={row.reason} className="kv"><span>{row.reason.replace(/^reason/, '')}</span><strong>{row.count}</strong></div>)}
              </>}
            </div>
          </section>
        </>
      )}

      {settings && (
        <section className="cockpit__grid">
          <div className="cockpit__card">
            <h2>{w('prices')}</h2>
            {Object.keys(settings.pricingDefaults).map((key) => (
              <label key={key} className="kv kv--input">
                <span>{(L[lang] as Record<string, string>)[`k_${key}`] ?? key}</span>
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
              {([['users', '/admin/users'], ['productions', '/admin/productions'], ['reports', '/admin/reports'], ['controls', '/admin/controls'], ['audit', '/admin/audit']] as const).map(([key, href]) => (
                <a key={key} className="btn btn--line btn--sm" href={href}>{w(key)}</a>
              ))}
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
