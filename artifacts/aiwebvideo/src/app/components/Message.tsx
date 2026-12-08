import { useEffect, useRef, useState } from 'react';
import type { Message } from '../api';
import { Markdown } from '../markdown';
import { Mark } from './Logo';
import { Card } from './Cards';
import { IconCheck, IconChevron, IconCopy, IconEdit, IconFile, IconRetry, IconThumbDown, IconThumbUp } from '../icons';
import { t, useT, type Key } from '../i18n';
import { editLastMessage, rate, regenerate, send, toast, useStore } from '../store';

/** Status lines arrive as codes from the server (read:host, unreadable:host, fallback) and are worded here. */
function stepText(code: string, done: boolean): string {
  const [kind, ...rest] = code.split(':');
  const host = rest.join(':');
  if (kind === 'read') return t(done ? 'read' : 'reading', { host });
  if (kind === 'unreadable') return host === 'maps' ? t('placeLost') : t('unreadable', { host });
  if (kind === 'place') return done ? t('placeFound', { name: host }) : t('placeFinding');
  if (kind === 'fallback') return t('fallback');
  return code;
}

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The model sends its words in bursts. They are shown the way they were written: steadily, a few characters a
 * frame, faster when there is more waiting, so an answer is read as it comes and never lands as one block. A message
 * that was already finished when it was opened is shown whole at once.
 */
function useTyped(full: string, live: boolean): { text: string; typing: boolean } {
  const [shown, setShown] = useState(() => (live && !calm() ? 0 : full.length));
  const length = useRef(full.length);
  length.current = full.length;
  const behind = shown < full.length;
  useEffect(() => {
    if (!behind) return;
    if (calm()) { setShown(length.current); return; }
    let frame = requestAnimationFrame(function step() {
      setShown((at) => (at >= length.current ? at : Math.min(length.current, at + Math.max(1, Math.min(14, Math.ceil((length.current - at) / 26))))));
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [behind]);
  return { text: behind ? full.slice(0, shown) : full, typing: behind };
}

/** Seconds since this started being true, for "Thinking · 4s". */
function useSeconds(running: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 500);
    return () => clearInterval(timer);
  }, [running]);
  return seconds;
}

/** True when nothing new has arrived for a moment while the answer is still being made. */
function useQuiet(live: boolean, marker: string, after = 700): boolean {
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    setQuiet(false);
    if (!live) return;
    const timer = setTimeout(() => setQuiet(true), after);
    return () => clearTimeout(timer);
  }, [live, marker, after]);
  return quiet && live;
}

/**
 * The model's thinking, live: while it thinks its notes are written out as they come, with the time running; when
 * it is done they fold into "Thought for N seconds", one press away.
 */
function Thinking({ message }: { message: Message }) {
  useT();
  const streaming = message.status === 'streaming';
  const live = Boolean(message.thinkingLive) && streaming;
  const [open, setOpen] = useState(false);
  const typed = useTyped(message.thinking ?? '', streaming);
  const running = useSeconds(live);
  const body = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (!live || !body.current) return;
    body.current.scrollTop = body.current.scrollHeight;
    setLong(body.current.scrollHeight > body.current.clientHeight + 4);
  }, [live, typed.text]);
  const hasText = Boolean(message.thinking);
  if (!live && !hasText) return null;
  const seconds = message.thinkingMs ? Math.max(1, Math.round(message.thinkingMs / 1000)) : null;
  const showing = hasText && (live || open);
  return (
    <div className={`think ${live ? 'think--live' : ''}`}>
      <button className="think__head" aria-expanded={showing} onClick={() => setOpen(!open)} disabled={!hasText || live}>
        <Mark size={18} thinking={live} />
        <span className={live ? 'think__live' : ''}>{live ? (running >= 2 ? t('thinkingFor', { n: running }) : t('thinking')) : seconds ? t('thoughtFor', { n: seconds }) : t('thinking').replace('…', '')}</span>
        {hasText && !live && <IconChevron size={16} className="chev" />}
      </button>
      {showing && <div className={`think__body ${live && long ? 'think__body--long' : ''}`} dir="auto" ref={body}><Markdown text={live ? typed.text : message.thinking} /></div>}
    </div>
  );
}

function Steps({ message }: { message: Message }) {
  useT();
  if (!message.steps?.length) return null;
  return (
    <ul className="steps" aria-live="polite">
      {message.steps.map((step) => (
        <li key={step.id} className={`step ${step.done ? 'step--done' : ''} ${step.text.startsWith('unreadable:') ? 'step--warn' : ''}`}>
          <span className="step__dot">{!step.done ? <i /> : step.text.startsWith('unreadable:') ? <b>!</b> : <IconCheck size={15} />}</span>
          <span dir="auto">{stepText(step.text, step.done)}</span>
        </li>
      ))}
    </ul>
  );
}

export function UserMessage({ message, editable = false }: { message: Message; editable?: boolean }) {
  useT();
  const streaming = useStore((s) => s.streaming);
  const [editing, setEditing] = useState(false);
  const [draft, setDraftText] = useState(message.text);
  if (editing) {
    return (
      <div className="msg msg--user">
        <div className="edit-box">
          <textarea dir="auto" value={draft} autoFocus rows={Math.min(8, Math.max(2, draft.split('\n').length))} aria-label={t('editMessage')}
            onChange={(e) => setDraftText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false); if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (draft.trim()) { setEditing(false); void editLastMessage(message.id, draft); } } }} />
          <div className="edit-box__actions">
            <button className="btn btn--ghost btn--sm" onClick={() => { setEditing(false); setDraftText(message.text); }}>{t('cancel')}</button>
            <button className="btn btn--primary btn--sm" disabled={!draft.trim() || streaming} onClick={() => { setEditing(false); void editLastMessage(message.id, draft); }}>{t('send')}</button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className={`msg msg--user ${editable ? 'msg--editable' : ''}`}>
      {message.attachments?.length > 0 && (
        <div className="msg__files">
          {message.attachments.map((file, index) => {
            const src = file.preview || file.url;
            return file.type.startsWith('image/') && src
              ? <img key={index} src={src} alt={file.name} loading="lazy" />
              : <span key={index} className="file-pill"><IconFile size={16} />{file.name}</span>;
          })}
        </div>
      )}
      {message.text && <div className="bubble" dir="auto">{message.text}</div>}
      {editable && message.text && !message.attachments?.length && !streaming && !message.id.startsWith('local-') && (
        <button className="icon-btn icon-btn--sm msg__edit" aria-label={t('editMessage')} title={t('editMessage')} onClick={() => { setDraftText(message.text); setEditing(true); }}><IconEdit size={16} /></button>
      )}
    </div>
  );
}

export function AssistantMessage({ message, last, readOnly = false }: { message: Message; last: boolean; readOnly?: boolean }) {
  useT();
  const streaming = message.status === 'streaming';
  const anyStreaming = useStore((s) => s.streaming);
  const [copied, setCopied] = useState(false);
  const [askWhy, setAskWhy] = useState(false);
  const price = useStore((s) => (s.me?.user ? (message.mode === 'pro' ? s.me.prices.pro : s.me.prices.fast) : 0));
  // A card drawn straight from the chat box in tool mode (no AI turn): "try again" there would send the request to
  // the AI as a message, which is a different thing. The card has its own Create button.
  const drawn = !message.text && !message.thinking && message.thinkingMs === null && message.cards.some((card) => card.type === 'media' || card.type === 'site');
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(false), 1500); return () => clearTimeout(timer); }, [copied]);
  const waiting = streaming && !message.text && !message.cards.length && !message.thinking && !message.steps?.length;
  const typed = useTyped(message.text, streaming);
  // Cards that arrive while the answer is being made come in line by line; the ones already there when the chat
  // was opened are simply there.
  const known = useRef<Set<string> | null>(null);
  if (known.current === null) known.current = new Set(streaming ? [] : message.cards.map((card) => card.id));
  const fresh = (id: string) => !known.current?.has(id);
  // Between the thinking and the next words or card the model is still writing: say so instead of standing still.
  const quiet = useQuiet(streaming && !waiting && !message.thinkingLive && !typed.typing, `${message.text.length}:${message.cards.length}:${message.steps?.length ?? 0}:${(message.thinking ?? '').length}`);

  return (
    <div className={`msg msg--assistant ${last ? 'msg--last' : ''}`} aria-busy={streaming}>
      {waiting ? (
        <div className="think"><span className="think__head"><Mark size={18} thinking /><span className="think__live">{t('thinking')}</span></span></div>
      ) : <Thinking message={message} />}
      <Steps message={message} />
      {message.cards.filter((card) => card.type === 'link').map((card) => <Card key={card.id} card={card} messageId={message.id} readOnly={readOnly} />)}
      {message.text && (
        <div className={typed.typing || (streaming && !message.cards.length) ? 'cursor-wrap' : ''} dir="auto">
          <Markdown text={typed.text} />
        </div>
      )}
      {message.cards.filter((card) => card.type !== 'link').map((card, index) => (
        fresh(card.id)
          ? <div key={card.id} className="reveal" style={{ animationDelay: `${Math.min(index, 4) * 0.18}s` }}><Card card={card} messageId={message.id} readOnly={readOnly} /></div>
          : <Card key={card.id} card={card} messageId={message.id} readOnly={readOnly} />
      ))}
      {quiet && <div className="working" role="status"><Mark size={16} thinking /><span className="think__live">{t('working')}</span></div>}
      {message.error && (
        <div className="msg__error" role="alert">
          {t(message.error as Key)}
          {!readOnly && <button className="btn btn--line btn--sm" onClick={() => regenerate(message.id)} disabled={anyStreaming}>{t('retry')}</button>}
        </div>
      )}
      {!readOnly && !streaming && (message.text || message.cards.length > 0) && (
        <div className="msg__actions">
          {message.text && (
            <button className="icon-btn icon-btn--sm" aria-label={t('copy')} title={copied ? t('copied') : t('copy')}
              onClick={async () => { try { await navigator.clipboard.writeText(message.text); setCopied(true); } catch { toast(t('errGeneric')); } }}>
              {copied ? <IconCheck size={17} /> : <IconCopy size={17} />}
            </button>
          )}
          {last && !drawn && (
            <button className="icon-btn icon-btn--sm" aria-label={t('regenerate')} disabled={anyStreaming} onClick={() => regenerate(message.id)}
              title={price ? t('regenerateCost', { n: price === 1 ? t('oneCredit') : t('credits', { n: price }) }) : t('regenerate')}>
              <IconRetry size={17} />
            </button>
          )}
          <button className="icon-btn icon-btn--sm" aria-label={t('good')} title={t('good')} aria-pressed={message.feedback === 1} onClick={() => void rate(message.id, 1)}>
            <IconThumbUp size={17} fill={message.feedback === 1 ? 'currentColor' : 'none'} />
          </button>
          <button className="icon-btn icon-btn--sm" aria-label={t('bad')} title={t('bad')} aria-pressed={message.feedback === -1}
            onClick={() => { setAskWhy(message.feedback !== -1); void rate(message.id, -1); }}>
            <IconThumbDown size={17} fill={message.feedback === -1 ? 'currentColor' : 'none'} />
          </button>
        </div>
      )}
      {!readOnly && last && !streaming && (message.status === 'stopped' || message.status === 'error') && message.text && (
        <div className="chips"><button className="chip" onClick={() => void send(t('continuePrompt'))}>{t('continue')}</button></div>
      )}
      {askWhy && (
        <div className="chips chips--why">
          {(['reasonWrong', 'reasonUnhelpful', 'reasonLong'] as const).map((key) => (
            <button key={key} className="chip" onClick={() => { setAskWhy(false); void rate(message.id, -1, key); toast(t('thanks')); }}>{t(key)}</button>
          ))}
        </div>
      )}
      {!readOnly && last && !streaming && message.suggestions && message.suggestions.length > 0 && (
        <div className="chips">
          {message.suggestions.map((item) => <button key={item} className="chip" dir="auto" onClick={() => void send(item)}>{item}</button>)}
        </div>
      )}
    </div>
  );
}
