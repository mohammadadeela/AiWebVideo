import { useEffect, useRef, useState } from 'react';
import { IconBag, IconCheck, IconChevron, IconClose, IconFile, IconFolder, IconMic, IconPlug, IconPlus, IconSend, IconStop } from '../icons';
import { t, useT, type Key } from '../i18n';
import { Menu, MenuItem, useMenu } from './Menu';
import { api } from '../api';
import { openModal, openPage, send, setMode, stop, toast, useStore, type OutgoingFile } from '../store';
import { findLink, ideasFor, withoutLink, LINK_IDEAS, type LinkKind } from '../../../../api-server/src/linklest/links';

export { findLink };

const MAX_FILES = 4;

/** Photos are resized in the browser (max 1600 px, JPEG) so they upload fast on phones; PDFs are sent as-is. */
async function prepareFile(file: File): Promise<OutgoingFile> {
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
        Linklest {mode === 'pro' ? t('pro') : t('fast')} <IconChevron size={16} />
      </button>
      {menu.open && (
        <Menu style={{ bottom: 40, insetInlineStart: 0, minWidth: 300 }}>
          {options.map((option) => (
            <button key={option.id} role="menuitemradio" aria-checked={mode === option.id} className="model__item menu__item" style={{ height: 'auto' }}
              onClick={() => { menu.setOpen(false); setMode(option.id); }}>
              <span className="model__name">Linklest {option.name}{mode === option.id && <IconCheck size={15} className="model__check" />}</span>
              <span className="model__desc">{option.desc}</span>
              <span className="model__cost">{option.cost === 1 ? t('modeCost', { n: 1 }) : t('modeCostMany', { n: option.cost })}</span>
            </button>
          ))}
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

  const addFiles = async (list: FileList | File[]) => {
    const incoming = Array.from(list).slice(0, MAX_FILES - files.length);
    for (const file of incoming) {
      try {
        const prepared = await prepareFile(file);
        setFiles((current) => (current.length >= MAX_FILES ? current : [...current, prepared]));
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

  const submit = () => {
    if (streaming || (!text.trim() && !files.length)) return;
    recognition.current?.stop();
    void send(text, files);
    setText('');
    setFiles([]);
    setPreview(null);
  };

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

  const canSend = Boolean(text.trim() || files.length);

  // What this message will cost, shown on the link chip before anything is spent (the server charges the same).
  const linkCost = (() => {
    if (!me || !preview) return '';
    if (!me.user) return me.guest && me.guest.linkReadsLeft > 0 ? t('freeRead') : t('signupToRead');
    const base = mode === 'fast' && (me.freeMessagesLeft ?? 0) > 0 ? 0 : me.prices[mode];
    const total = base + (me.prices.linkRead ?? 0);
    return total === 1 ? t('oneCredit') : t('credits', { n: total });
  })();
  const ideas = preview ? (preview.kind ? LINK_IDEAS[preview.kind] : ideasFor(preview.url)) : [];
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
      <div className={`composer ${drag ? 'composer--drag' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (e.dataTransfer.files.length) { void addFiles(e.dataTransfer.files); return; }
          const dropped = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
          if (dropped) setText((current) => `${current ? `${current.trimEnd()} ` : ''}${dropped.trim()}`);
        }}>
        {preview && (
          <div className="link-row">
            <div className="link-chip" title={preview.url}>
              {preview.image ? <img src={preview.image} alt="" referrerPolicy="no-referrer" /> : <span className="fav">{preview.host.slice(0, 1).toUpperCase()}</span>}
              <span className="link-chip__title">{preview.title || preview.host}</span>
              {linkCost && <span className="link-chip__cost">{linkCost}</span>}
              <button className="link-chip__x" onClick={removeLink} aria-label={t('removeLink')} title={t('removeLink')}><IconClose size={12} /></button>
            </div>
            <div className="ideas" role="group" aria-label={t('linkIdeas')}>
              {ideas.map((idea, index) => (
                <button key={idea} className={`idea ${index === 0 ? 'idea--best' : ''}`} disabled={streaming} onClick={() => pickIdea(idea)}>{t(`idea_${idea}` as Key)}</button>
              ))}
            </div>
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
          placeholder={t('placeholder')} aria-label={t('placeholder')} maxLength={8000}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void addFiles(e.clipboardData.files); } }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }} />
        <div className="composer__bar">
          <AddMenu disabled={files.length >= MAX_FILES} onFiles={() => fileInput.current?.click()} />
          <input ref={fileInput} type="file" hidden multiple accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
            onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ''; }} />
          <ModelPicker />
          <span className="composer__spacer" />
          {Speech && !streaming && (
            <button className={`icon-btn ${listening ? 'mic--live' : ''}`} onClick={toggleMic} aria-label={t('mic')} title={t('mic')} aria-pressed={listening}><IconMic /></button>
          )}
          {streaming ? (
            <button className="send send--stop" onClick={stop} aria-label={t('stop')} title={t('stop')}><IconStop size={18} /></button>
          ) : (
            <button className="send" onClick={submit} disabled={!canSend} aria-label={t('send')} title={t('send')}><IconSend size={18} /></button>
          )}
        </div>
      </div>
    </div>
  );
}
