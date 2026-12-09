import { useEffect, useRef, useState } from 'react';
import { IconBag, IconCheck, IconChevron, IconClose, IconCode, IconFile, IconFolder, IconMic, IconPlug, IconPlus, IconSend, IconStop, IconTools } from '../icons';
import { t, useT, type Key } from '../i18n';
import { Menu, MenuItem, useMenu } from './Menu';
import { api, ApiError } from '../api';
import { openModal, openPage, outOfCredits, runTool, send, setCode, setMode, setTool, setToolValue, stop, toast, useStore, type ActiveTool, type OutgoingFile } from '../store';
import { TOOLS, choicesOf, fill, photoLimit, pricedByLength, toolById, type Choice, type Field, type Missing } from '../tools';
import { STARTER_ICONS } from './Starter';
import { findLink, ideasFor, withoutLink, LINK_IDEAS, type LinkKind } from '../../../../api-server/src/linklest/links';

export { findLink };

const MAX_FILES = 4;

/** Photos are resized in the browser (max 1600 px, JPEG) so they upload fast on phones; PDFs are sent as-is. */
export async function prepareFile(file: File): Promise<OutgoingFile> {
  const isImage = /^image\/(jpeg|png|webp|gif)$/.test(file.type);
  if (!isImage && file.type !== 'application/pdf') throw new Error('type');
  if (file.size > 20 * 1024 * 1024) throw new Error('size');
  if (!isImage || file.type === 'image/gif') {
    if (file.size > 9 * 1024 * 1024) throw new Error('size');
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    return { name: file.name, type: file.type, data, preview: isImage ? `data:${file.type};base64,${data}` : '' };
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL('image/jpeg', 0.86);
  return { name: file.name.replace(/\.\w+$/, '.jpg'), type: 'image/jpeg', data: url.split(',')[1] ?? '', preview: url };
}

type SpeechCtor = new () => { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null };
const Speech: SpeechCtor | undefined = typeof window !== 'undefined'
  ? ((window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor }).SpeechRecognition
    ?? (window as unknown as { webkitSpeechRecognition?: SpeechCtor }).webkitSpeechRecognition)
  : undefined;

function ModelPicker() {
  useT();
  const mode = useStore((s) => s.mode);
  const prices = useStore((s) => s.me?.prices);
  const menu = useMenu();
  const options = [
    { id: 'fast' as const, name: t('fast'), desc: t('modelFastDesc'), cost: prices?.fast ?? 1 },
    { id: 'pro' as const, name: t('pro'), desc: t('modelProDesc'), cost: prices?.pro ?? 4 },
  ];
  return (
    <div className="model" ref={menu.ref}>
      <button className="model__btn" aria-haspopup="menu" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
        {mode === 'pro' ? t('pro') : t('fast')} <IconChevron size={16} />
      </button>
      {menu.open && (
        <Menu style={{ bottom: 40, insetInlineStart: 0, minWidth: 300 }}>
          {options.map((option) => (
            <button key={option.id} role="menuitemradio" aria-checked={mode === option.id} className="model__item menu__item" style={{ height: 'auto' }}
              onClick={() => { menu.setOpen(false); setMode(option.id); }}>
              <span className="model__name">{option.name}{mode === option.id && <IconCheck size={15} className="model__check" />}</span>
              <span className="model__desc">{option.desc}</span>
              <span className="model__cost">{option.cost === 1 ? t('modeCost', { n: 1 }) : t('modeCostMany', { n: option.cost })}</span>
            </button>
          ))}
        </Menu>
      )}
    </div>
  );
}

const numberText = (n: number) => n.toLocaleString('en-US');
const NEED: Record<Exclude<Missing, null>, Key> = { needSource: 'stNeedSource', needLinkOrPhoto: 'stNeedLinkOrPhoto', needPhoto: 'stNeedPhoto', needDrawing: 'stNeedDrawing', needWords: 'stNeedWords' };

/**
 * What the chat box is set to make. "Tools" lists everything Linklest makes; with a tool on, its name stays in the box
 * with an x to go back to a plain message. The starter cards, the categories and "Try it" switch this for you. It is
 * the one place tools are picked: the sidebar has no Create buttons, which would only repeat this menu.
 */
function ToolPicker({ active }: { active: ActiveTool | null }) {
  useT();
  const menu = useMenu();
  const tool = active ? toolById(active.id) : null;
  const Icon = tool ? STARTER_ICONS[tool.icon] : IconTools;
  return (
    <div className={`toolpick ${tool ? 'toolpick--on' : ''}`} ref={menu.ref}>
      <button className="pillbtn toolpick__btn" aria-haspopup="menu" aria-expanded={menu.open} aria-label={tool ? `${t('stTools')}: ${tool.name}` : t('stTools')} onClick={() => menu.setOpen(!menu.open)}>
        <Icon size={16} /><span>{tool ? tool.name : t('stTools')}</span>{!tool && <IconChevron size={14} />}
      </button>
      {tool && <button className="toolpick__x" aria-label={t('stOff')} title={t('stOff')} onClick={() => setTool(null)}><IconClose size={12} /></button>}
      {menu.open && (
        <Menu className="menu--up">
          {TOOLS.map((item) => {
            const ItemIcon = STARTER_ICONS[item.icon];
            return (
              <button key={item.id} role="menuitemradio" aria-checked={item.id === active?.id} className="menu__item toolpick__item" onClick={() => { menu.setOpen(false); setTool(item.id); }}>
                <ItemIcon size={17} />
                <span className="toolpick__text"><span>{item.name}</span><small>{item.about}</small></span>
                {item.id === active?.id && <IconCheck size={15} />}
              </button>
            );
          })}
          {tool && <><div className="menu__sep" /><MenuItem onClick={() => { menu.setOpen(false); setTool(null); }}><IconClose size={16} />{t('stOff')}</MenuItem></>}
        </Menu>
      )}
    </div>
  );
}

/** One choice of the tool (the length, the shape, the sound, the style) as a small menu in the chat box. */
function OptionMenu({ field, value, hint }: { field: Extract<Field, { kind: 'choice' }>; value: string; hint: (option: Choice) => string }) {
  const menu = useMenu();
  const current = field.options.find((option) => option.id === value) ?? field.options[0];
  return (
    <div className="optmenu" ref={menu.ref}>
      <button className="pillbtn" aria-haspopup="menu" aria-expanded={menu.open} aria-label={`${field.label}: ${current.label}`} title={field.label} data-option={field.key} onClick={() => menu.setOpen(!menu.open)}>
        <span>{current.label}</span>{current.hint && <small>{current.hint}</small>}<IconChevron size={14} />
      </button>
      {menu.open && (
        <Menu className="menu--up" style={{ minWidth: 220 }}>
          <div className="menu__label">{field.label}</div>
          {field.options.map((option) => (
            <button key={option.id} role="menuitemradio" aria-checked={option.id === current.id} className="menu__item" onClick={() => { menu.setOpen(false); setToolValue(field.key, option.id); }}>
              <span>{option.label}</span>
              <span className="menu__hint">{hint(option)}</span>
              {option.id === current.id && <IconCheck size={15} />}
            </button>
          ))}
        </Menu>
      )}
    </div>
  );
}

const MAX_ZIP = 11 * 1024 * 1024;

/**
 * The site's own code, for a video of a link: a public GitHub link or a zip of the project. The server reads it
 * once to find every feature and page (it is never run), so the film can show and name what a visitor's browser
 * alone would miss. Optional: without it the film is made from the site as it is.
 */
function CodeMenu() {
  useT();
  const menu = useMenu();
  const code = useStore((s) => s.code);
  const signedIn = useStore((s) => Boolean(s.me?.user));
  const [repo, setRepo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** The repository is private and their GitHub is not connected: one press connects it. */
  const [locked, setPrivate] = useState(false);
  const zipInput = useRef<HTMLInputElement>(null);

  const read = async (body: { repo: string } | { zip: string; name: string }) => {
    setBusy(true);
    setError('');
    try {
      setCode(await api.addCode(body));
      setRepo('');
      menu.setOpen(false);
    } catch (failure) {
      // A private repository: their own GitHub is what opens it, so offer that instead of only naming the problem.
      setPrivate(failure instanceof ApiError && failure.code === 'CODE_PRIVATE');
      setError(failure instanceof ApiError && failure.message ? failure.message : t('codeFailed'));
    } finally { setBusy(false); }
  };
  const readZip = async (file: File) => {
    if (!/\.zip$/i.test(file.name)) { setError(t('codeNotZip')); return; }
    if (file.size > MAX_ZIP) { setError(t('codeTooBig')); return; }
    const zip = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    }).catch(() => '');
    if (!zip) { setError(t('codeFailed')); return; }
    await read({ zip, name: file.name });
  };
  const open = () => {
    if (!signedIn) { openModal({ type: 'auth', reason: 'signup' }); return; }
    menu.setOpen(!menu.open);
  };

  return (
    <div className="optmenu codemenu" ref={menu.ref}>
      <button className={`pillbtn ${code ? 'pillbtn--on' : ''}`} aria-haspopup="dialog" aria-expanded={menu.open} data-option="code" title={t('codeTitle')} onClick={open}>
        <IconCode size={15} /><span>{code ? code.name : t('codeAdd')}</span>{code ? <IconCheck size={14} /> : <IconChevron size={14} />}
      </button>
      {menu.open && (
        <Menu className="menu--up codemenu__panel" style={{ minWidth: 320 }}>
          <div className="menu__label">{t('codeTitle')}</div>
          <p className="codemenu__about">{t('codeAbout')}</p>
          {code ? (
            <div className="codemenu__have">
              <span><strong>{code.name}</strong><small>{t('codeFiles', { n: code.files })}</small></span>
              <button className="btn btn--ghost btn--sm" onClick={() => setCode(null)}>{t('codeRemove')}</button>
            </div>
          ) : (
            <>
              <form className="codemenu__row" onSubmit={(e) => { e.preventDefault(); if (repo.trim() && !busy) void read({ repo: repo.trim() }); }}>
                <input className="field" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder={t('codeRepo')} aria-label={t('codeRepoLabel')} inputMode="url" autoCapitalize="off" spellCheck={false} maxLength={300} disabled={busy} />
                <button className="btn btn--primary btn--sm" type="submit" disabled={busy || repo.trim().length < 8}>{busy ? t('codeReading') : t('codeRead')}</button>
              </form>
              <button className="menu__item codemenu__zip" disabled={busy} onClick={() => zipInput.current?.click()}><IconFile size={16} /><span>{t('codeZip')}</span><span className="menu__hint">{t('codeZipHint')}</span></button>
              <input ref={zipInput} type="file" hidden accept=".zip,application/zip,application/x-zip-compressed" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void readZip(file); }} />
            </>
          )}
          {error && <p className="codemenu__error" role="alert">{error}</p>}
          {locked && <a className="btn btn--line btn--sm codemenu__connect" href="/api/connectors/github/start"><IconCode size={15} />{t('codeConnectGithub')}</a>}
        </Menu>
      )}
    </div>
  );
}

/** "+": add photos and files, or pick a product from a connected store. */
function AddMenu({ disabled, onFiles }: { disabled: boolean; onFiles: () => void }) {
  useT();
  const menu = useMenu();
  const signedIn = useStore((s) => Boolean(s.me?.user));
  const hasStore = useStore((s) => s.connections.some((item) => item.connected && (item.id === 'shopify' || item.id === 'woocommerce')));
  return (
    <div className="addmenu" ref={menu.ref}>
      <button className="icon-btn" aria-haspopup="menu" aria-expanded={menu.open} aria-label={t('attach')} title={t('attach')} onClick={() => menu.setOpen(!menu.open)}><IconPlus /></button>
      {menu.open && (
        <Menu style={{ bottom: 40, insetInlineStart: 0, minWidth: 240 }}>
          <MenuItem onClick={() => { menu.setOpen(false); if (!disabled) onFiles(); }}><IconFile size={17} />{t('addFiles')}</MenuItem>
          <MenuItem onClick={() => { menu.setOpen(false); if (!signedIn) { openModal({ type: 'auth', reason: 'signup' }); return; } openModal({ type: 'files' }); }}><IconFolder size={17} />{t('myFiles')}</MenuItem>
          <MenuItem onClick={() => { menu.setOpen(false); if (!signedIn) { openModal({ type: 'auth', reason: 'signup' }); return; } openModal({ type: 'products' }); }}><IconBag size={17} />{t('fromMyStore')}{!hasStore && <span className="menu__hint">{t('connect')}</span>}</MenuItem>
          <div className="menu__sep" />
          <MenuItem onClick={() => { menu.setOpen(false); openPage('connectors'); }}><IconPlug size={17} />{t('connectApps')}</MenuItem>
        </Menu>
      )}
    </div>
  );
}

/**
 * Credits running low or gone, said above the chat box before anything fails (like "approaching your limit"):
 * how much is left, and the two ways on. Extra credits are one-time and cost more per credit; a plan is the better
 * buy. Members are offered the credits first, everyone else the plans first. It can be hidden; it comes back when
 * the balance has dropped again.
 */
function CreditsBar() {
  useT();
  const me = useStore((s) => s.me);
  const [hiddenAt, setHiddenAt] = useState<number | null>(null);
  if (!me?.user) return null;
  const video = me.prices.linkVideo ?? me.prices.video?.[8] ?? 0;
  const monthly = me.subscription?.credits ?? 0;
  const out = me.credits < Math.max(1, me.prices.fast);
  const low = me.credits < Math.max(video, Math.round(monthly / 10));
  if (!out && !low) return null;
  if (hiddenAt !== null && me.credits > hiddenAt - 80 && !(out && hiddenAt >= Math.max(1, me.prices.fast))) return null;
  const member = Boolean(me.subscription);
  const buy = <button className={`creditsbar__btn ${member ? 'creditsbar__btn--main' : ''}`} onClick={() => openModal({ type: 'upgrade', topup: true })}>{t('buyCredits')}</button>;
  const plans = <button className={`creditsbar__btn ${member ? '' : 'creditsbar__btn--main'}`} onClick={() => openModal({ type: 'upgrade' })}>{member ? t('upgradePlan') : t('seePlans')}</button>;
  return (
    <div className={`creditsbar ${out ? 'creditsbar--out' : ''}`} role="status">
      <span className="creditsbar__text">
        {out ? t('lowOut') : t('lowLeft', { n: numberText(me.credits) })}
        {!out && video > me.credits && <span className="creditsbar__more"> {t('lowVideo', { n: numberText(video) })}</span>}
      </span>
      <span className="creditsbar__actions">
        {member ? <>{buy}{plans}</> : <>{plans}{buy}</>}
        <button className="creditsbar__x" aria-label={t('lowHide')} title={t('lowHide')} onClick={() => setHiddenAt(me.credits)}><IconClose size={13} /></button>
      </span>
    </div>
  );
}

/**
 * For a visitor: how many free messages are left today, shown only when few are left, with the way to keep going.
 * Nothing is lost by signing up: the visitor's chats move to the new account (server: claimGuestChats).
 */
function GuestBar() {
  useT();
  const me = useStore((s) => s.me);
  const talking = useStore((s) => s.messages.length > 0);
  if (!me || me.user || !me.guest) return null;
  const left = me.guest.messagesLeft;
  if (left > 3 || (left > 0 && !talking)) return null;
  return (
    <div className={`creditsbar ${left === 0 ? 'creditsbar--out' : ''}`} role="status" data-guest-left={left}>
      <span className="creditsbar__text">
        {left === 0 ? t('guestOut') : left === 1 ? t('guestLeftOne') : t('guestLeft', { n: left })}
        <span className="creditsbar__more"> {t('guestKeep')}</span>
      </span>
      <span className="creditsbar__actions">
        <button className="creditsbar__btn creditsbar__btn--main" onClick={() => openModal({ type: 'auth', reason: left === 0 ? 'limit' : 'signup' })}>{t('signup')}</button>
        <button className="creditsbar__btn" onClick={() => openModal({ type: 'auth', reason: 'login' })}>{t('login')}</button>
      </span>
    </div>
  );
}

export function Composer({ autoFocus = false }: { autoFocus?: boolean }) {
  useT();
  const streaming = useStore((s) => s.streaming);
  const draft = useStore((s) => s.draft);
  const draftVersion = useStore((s) => s.draftVersion);
  const attach = useStore((s) => s.attach);
  const attachVersion = useStore((s) => s.attachVersion);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<OutgoingFile[]>([]);
  const [drag, setDrag] = useState(false);
  const [listening, setListening] = useState(false);
  const [preview, setPreview] = useState<{ url: string; host: string; title: string; image: string; kind?: LinkKind } | null>(null);
  const me = useStore((s) => s.me);
  const mode = useStore((s) => s.mode);
  const active = useStore((s) => s.tool);
  const resume = useStore((s) => s.toolResume);
  // A card asked for photos: open the picture picker (the press on the card's button is the person's own gesture).
  const photoAsk = useStore((s) => s.photoAsk);
  const askedAt = useRef(photoAsk);
  useEffect(() => { if (photoAsk !== askedAt.current) { askedAt.current = photoAsk; fileInput.current?.click(); } }, [photoAsk]);
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const recognition = useRef<InstanceType<SpeechCtor> | null>(null);

  // A suggestion chip or an entry page fills the box.
  useEffect(() => {
    if (draftVersion === 0) return;
    setText(draft);
    requestAnimationFrame(() => {
      area.current?.focus();
      const length = area.current?.value.length ?? 0;
      area.current?.setSelectionRange(length, length);
    });
  }, [draft, draftVersion]);

  // A tool was switched on: the cursor goes to the box (not on phones, where that would throw the keyboard up).
  useEffect(() => {
    if (active && window.matchMedia?.('(min-width: 900px)').matches) area.current?.focus();
  }, [active?.id]);

  // Grow with the text.
  useEffect(() => {
    const node = area.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.min(node.scrollHeight, 220)}px`;
  }, [text]);

  // "/" focuses the box from anywhere.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key === '/' && !/INPUT|TEXTAREA/.test(target.tagName) && !target.isContentEditable) { event.preventDefault(); area.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Link chip: host at once, then the page title when the server has read it.
  const link = findLink(text);
  useEffect(() => {
    if (!link) { setPreview(null); return; }
    let host = '';
    try { host = new URL(link).hostname.replace(/^www\./, ''); } catch { setPreview(null); return; }
    setPreview((current) => (current?.url === link ? current : { url: link, host, title: '', image: '' }));
    const timer = setTimeout(() => {
      api.linkPreview(link).then((data) => setPreview((current) => (current?.url === link ? { url: link, host: data.host || host, title: data.title, image: data.image, kind: data.kind } : current))).catch(() => null);
    }, 500);
    return () => clearTimeout(timer);
  }, [link]);

  // The tool the box is set to, with what is typed placed where the tool expects it.
  const tool = active ? toolById(active.id) : null;
  const values = tool && active ? fill(tool, active.values, text) : null;
  const photos = files.filter((file) => /^image\/(jpeg|png|webp)$/.test(file.type)).length;
  const missing = tool && values ? tool.missing(values, photos) : null;
  const plan = tool && values ? tool.run(values, photos) : null;
  const price = tool && values && me ? tool.price(values, me.prices) : 0;
  const maxFiles = tool ? photoLimit(tool) || MAX_FILES : MAX_FILES;
  /** A tool that starts at once and costs more than the balance. (The server refuses it too; this saves the trip.) */
  const short = Boolean(tool && plan?.via === 'card' && me?.user && price > me.credits);

  const addFiles = async (list: FileList | File[]) => {
    const incoming = Array.from(list).slice(0, Math.max(0, maxFiles - files.length));
    for (const file of incoming) {
      try {
        const prepared = await prepareFile(file);
        setFiles((current) => (current.length >= maxFiles ? current : [...current, prepared]));
      } catch (error) {
        toast(t((error as Error).message === 'size' ? 'errFileSize' : 'errFileType'));
      }
    }
  };

  // Files picked from "My files" arrive here.
  useEffect(() => {
    if (attachVersion === 0 || !attach.length) return;
    void addFiles(attach);
    requestAnimationFrame(() => area.current?.focus());
  }, [attachVersion]);

  const submit = async () => {
    if (streaming || busy) return;
    if (tool) {
      if (missing) { area.current?.focus(); return; }
      // Not enough credits for this: nothing is started; the window to get credits opens and the box keeps everything.
      if (short) { outOfCredits(price); return; }
      recognition.current?.stop();
      setBusy(true);
      const result = await runTool(text, files);
      setBusy(false);
      if (result === 'sent') { setText(''); setFiles([]); setPreview(null); }
      return;
    }
    if (!text.trim() && !files.length) return;
    // A visitor with no free messages left today is asked to sign up before anything is sent: what they typed
    // stays in the box, and their chat is waiting for them after they are in.
    if (me && !me.user && me.guest && me.guest.messagesLeft <= 0) { openModal({ type: 'auth', reason: 'limit' }); return; }
    recognition.current?.stop();
    void send(text, files);
    setText('');
    setFiles([]);
    setPreview(null);
  };

  // Asked to sign up in the middle of a tool: once signed in, it goes on by itself with what is in the box.
  const resumed = useRef(resume);
  useEffect(() => {
    if (resume === resumed.current) return;
    resumed.current = resume;
    void submit();
  }, [resume]);

  const toggleMic = () => {
    if (!Speech) return;
    if (listening) { recognition.current?.stop(); return; }
    const rec = new Speech();
    rec.lang = navigator.language || 'en-US'; // people speak their own language; the AI answers in it
    rec.interimResults = true;
    rec.continuous = false;
    const base = text ? `${text.trimEnd()} ` : '';
    rec.onresult = (event) => {
      const said = Array.from(event.results).map((result) => result[0]?.transcript ?? '').join('');
      setText(base + said);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognition.current = rec;
    setListening(true);
    rec.start();
  };

  const canSend = tool ? !missing && !busy : Boolean(text.trim() || files.length);

  // What this message will cost, shown on the link chip before anything is spent (the server charges the same).
  const linkCost = (() => {
    if (!me || !preview) return '';
    if (!me.user) return me.guest && me.guest.linkReadsLeft > 0 ? t('freeRead') : t('signupToRead');
    const base = mode === 'fast' && (me.freeMessagesLeft ?? 0) > 0 ? 0 : me.prices[mode];
    const total = base + (me.prices.linkRead ?? 0);
    return total === 1 ? t('oneCredit') : t('credits', { n: total });
  })();
  // With a tool on, the tool says what to make from the link; without one, the link offers its ideas.
  const ideas = preview && !tool ? (preview.kind ? LINK_IDEAS[preview.kind] : ideasFor(preview.url)) : [];
  const showLink = Boolean(preview) && (!tool || plan?.via === 'chat');

  // What pressing the button leads to, said before it is pressed (the server charges the same).
  const hint = (() => {
    if (!tool || !plan || !me) return '';
    if (missing) return t(NEED[missing]);
    if (short) return t('stShort', { have: numberText(me.credits), n: numberText(price) });
    if (plan.via === 'card') return me.user ? t('stCardNote', { n: numberText(price) }) : t('stNeedAccount');
    return price ? t('stThenCost', { n: numberText(price) }) : t('stPlanFree');
  })();
  const optionHint = (field: Extract<Field, { kind: 'choice' }>) => (option: Choice) => {
    // A length shows what it costs, so the price is known before choosing. With a link in the box the video is
    // filmed from the real site at one price, so the lengths carry no price of their own.
    if (field.key !== 'seconds' || !tool || tool.id === 'voice' || !values) return option.hint ?? '';
    // Described in words the video is generated: each length has its price and 30 s is the longest. With a link it
    // is filmed from the site: one price up to 30 s, more for the full promo.
    if (pricedByLength(values)) return Number(option.id) > 30 ? t('stLinkOnly') : t('credits', { n: numberText(me?.prices.video?.[option.id] ?? 0) });
    const filmed = me?.prices.linkVideoBy?.[option.id];
    return Number(option.id) > 30 && filmed ? `${option.hint} · ${t('credits', { n: numberText(filmed) })}` : option.hint ?? '';
  };
  const pickIdea = (idea: string) => {
    if (!preview || streaming) return;
    const rest = withoutLink(text, preview.url);
    const prompt = t(`ideaP_${idea}` as Key, { url: preview.url });
    void send(rest ? `${prompt}\n${rest}` : prompt, files);
    setText('');
    setFiles([]);
    setPreview(null);
  };
  const removeLink = () => {
    if (!preview) return;
    setText((current) => withoutLink(current, preview.url));
    setPreview(null);
    area.current?.focus();
  };

  return (
    <div className="composer-wrap">
      <CreditsBar />
      <GuestBar />
      <div className={`composer ${drag ? 'composer--drag' : ''} ${tool ? 'composer--tool' : ''}`} data-tool={tool?.id}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (e.dataTransfer.files.length) { void addFiles(e.dataTransfer.files); return; }
          const dropped = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
          if (dropped) setText((current) => `${current ? `${current.trimEnd()} ` : ''}${dropped.trim()}`);
        }}>
        {preview && showLink && (
          <div className="link-row">
            <div className="link-chip" title={preview.url}>
              {preview.image ? <img src={preview.image} alt="" referrerPolicy="no-referrer" /> : <span className="fav">{preview.host.slice(0, 1).toUpperCase()}</span>}
              <span className="link-chip__title">{preview.title || preview.host}</span>
              {linkCost && <span className="link-chip__cost">{linkCost}</span>}
              <button className="link-chip__x" onClick={removeLink} aria-label={t('removeLink')} title={t('removeLink')}><IconClose size={12} /></button>
            </div>
            {ideas.length > 0 && (
              <div className="ideas" role="group" aria-label={t('linkIdeas')}>
                {ideas.map((idea, index) => (
                  <button key={idea} className={`idea ${index === 0 ? 'idea--best' : ''}`} disabled={streaming} onClick={() => pickIdea(idea)}>{t(`idea_${idea}` as Key)}</button>
                ))}
              </div>
            )}
          </div>
        )}
        {files.length > 0 && (
          <div className="composer__files">
            {files.map((file, index) => (
              <div key={index} className="composer__file">
                {file.preview ? <img src={file.preview} alt={file.name} /> : <span className="file-pill"><IconFile size={16} />{file.name}</span>}
                <button className="x" aria-label={t('delete')} onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}><IconClose size={12} /></button>
              </div>
            ))}
          </div>
        )}
        <textarea ref={area} rows={1} value={text} autoFocus={autoFocus} dir="auto"
          placeholder={tool && active ? tool.placeholder(active.values) : t('placeholder')} aria-label={tool && active ? tool.placeholder(active.values) : t('placeholder')} maxLength={8000}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void addFiles(e.clipboardData.files); } }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }} />
        <div className="composer__bar">
          <AddMenu disabled={files.length >= maxFiles} onFiles={() => fileInput.current?.click()} />
          <input ref={fileInput} type="file" hidden multiple accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
            onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ''; }} />
          <ToolPicker active={active} />
          {tool && active
            ? <div className="composer__opts" role="group" aria-label={tool.name} key={tool.id}>{choicesOf(tool, active.values).map((field) => <OptionMenu key={field.key} field={field} value={active.values[field.key]} hint={optionHint(field)} />)}{tool.id === 'video' && Boolean(fill(tool, active.values, text).link) && <CodeMenu />}</div>
            : <ModelPicker />}
          <span className="composer__spacer" />
          {Speech && !streaming && (
            <button className={`icon-btn ${listening ? 'mic--live' : ''}`} onClick={toggleMic} aria-label={t('mic')} title={t('mic')} aria-pressed={listening}><IconMic /></button>
          )}
          {streaming ? (
            <button className="send send--stop" onClick={stop} aria-label={t('stop')} title={t('stop')}><IconStop size={18} /></button>
          ) : (
            tool && active ? (
              <button className="send send--tool" onClick={() => void submit()} disabled={!canSend} title={hint}>
                <span className="send__label">{busy ? t('stStarting') : tool.action(active.values)}</span>
                {plan?.via === 'card' && price > 0 && <span className="send__cost">{t('credits', { n: numberText(price) })}</span>}
                <IconSend size={17} />
              </button>
            ) : (
              <button className="send" onClick={() => void submit()} disabled={!canSend} aria-label={t('send')} title={t('send')}><IconSend size={18} /></button>
            )
          )}
        </div>
      </div>
      {tool && (
        <p className="composer__hint" role="status">
          <span>{hint}</span>
          {(missing === 'needPhoto' || missing === 'needDrawing' || missing === 'needLinkOrPhoto') && <button className="composer__hint-btn" onClick={() => fileInput.current?.click()}><IconPlus size={14} />{t('stAddPhoto')}</button>}
          {!missing && short && <button className="composer__hint-btn" onClick={() => outOfCredits(price)}>{t('buyCredits')}</button>}
        </p>
      )}
    </div>
  );
}
