import { useEffect, useState } from 'react';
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
  if (kind === 'unreadable') return t('unreadable', { host });
  if (kind === 'fallback') return t('fallback');
  return code;
}

function Thinking({ message }: { message: Message }) {
  useT();
  const live = Boolean(message.thinkingLive) && message.status === 'streaming';
  const [open, setOpen] = useState(false);
  const hasText = Boolean(message.thinking);
  if (!live && !hasText) return null;
  const seconds = message.thinkingMs ? Math.max(1, Math.round(message.thinkingMs / 1000)) : null;
  return (
    <div className="think">
      <button className="think__head" aria-expanded={open} onClick={() => setOpen(!open)} disabled={!hasText}>
        <Mark size={18} thinking={live} />
        <span className={live ? 'think__live' : ''}>{live ? t('thinking') : seconds ? t('thoughtFor', { n: seconds }) : t('thinking').replace('…', '')}</span>
        {hasText && <IconChevron size={16} className="chev" />}
      </button>
      {open && hasText && <div className="think__body" dir="auto">{message.thinking}</div>}
    </div>
  );
}

function Steps({ message }: { message: Message }) {
  useT();
  if (!message.steps?.length) return null;
  return (
    <ul className="steps" aria-live="polite">
      {message.steps.map((step) => (
        <li key={step.id} className={`step ${step.done ? 'step--done' : ''}`}>
          <span className="step__dot">{step.done ? <IconCheck size={15} /> : <i />}</span>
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

  return (
    <div className={`msg msg--assistant ${last ? 'msg--last' : ''}`} aria-busy={streaming}>
      {waiting ? (
        <div className="think"><span className="think__head"><Mark size={18} thinking /><span className="think__live">{t('thinking')}</span></span></div>
      ) : <Thinking message={message} />}
      <Steps message={message} />
      {message.cards.filter((card) => card.type === 'link').map((card) => <Card key={card.id} card={card} messageId={message.id} readOnly={readOnly} />)}
      {message.text && (
        <div className={streaming && !message.cards.length ? 'cursor-wrap' : ''} dir="auto">
          <Markdown text={message.text} />
        </div>
      )}
      {message.cards.filter((card) => card.type !== 'link').map((card) => <Card key={card.id} card={card} messageId={message.id} readOnly={readOnly} />)}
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
