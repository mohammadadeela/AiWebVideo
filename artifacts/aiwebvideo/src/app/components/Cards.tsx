import { useState } from 'react';
import type { ChatCard, HooksCard, LinkCard, NoticeCard, ScriptCard, StoryboardCard, VideoCard } from '../../../../api-server/src/linklest/cards';
import { IconCheck, IconCopy, IconDownload, IconExternal, IconMic, IconShare } from '../icons';
import { t, useT, type Key } from '../i18n';
import { createVideo, openModal, send, toast, useStore } from '../store';

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); toast(t('copied')); } catch { /* ignore */ }
}

function LinkView({ card }: { card: LinkCard }) {
  useT();
  const [image, ...more] = card.images;
  return (
    <div className="card">
      <a className="link-card" href={card.url} target="_blank" rel="noopener noreferrer nofollow" style={{ color: 'inherit', textDecoration: 'none' }}>
        <div style={{ minWidth: 0 }}>
          <div className="link-card__host">{card.siteName || card.host}<IconExternal size={12} /></div>
          <div className="link-card__title" dir="auto">{card.title || card.host}</div>
          {card.description && <div className="link-card__desc" dir="auto">{card.description}</div>}
          {card.price && <span className="link-card__price">{card.price}</span>}
        </div>
        {image && <img className="link-card__img" src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />}
      </a>
      {more.length > 0 && (
        <div className="thumbs">
          {more.map((src) => <img key={src} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />)}
        </div>
      )}
    </div>
  );
}

function HooksView({ card, readOnly }: { card: HooksCard; readOnly: boolean }) {
  useT();
  return (
    <div className="card">
      <div className="card__head"><span className="card__title">{t('hooks')}</span></div>
      <div className="card__body hooks">
        {card.hooks.map((hook, index) => (
          <button key={index} className={`hook ${index === card.best ? 'hook--best' : ''}`} disabled={readOnly}
            onClick={() => void send(t('useHookPrompt', { n: index + 1, text: hook.text }))}>
            <span className="hook__n">{index + 1}</span>
            <span className="hook__text" dir="auto">{hook.text}<span className="hook__angle">{hook.angle}</span></span>
            {index === card.best && <span className="tag">{t('best')}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

function ScriptView({ card }: { card: ScriptCard }) {
  useT();
  const all = [card.lines.map((line) => line.text).join('\n'), card.caption, card.hashtags.map((tag) => `#${tag}`).join(' ')].filter(Boolean).join('\n\n');
  return (
    <div className="card">
      <div className="card__head">
        <span className="card__title" dir="auto">{card.title || t('script')}</span>
        <button className="icon-btn icon-btn--sm" onClick={() => copy(all)} aria-label={t('copyAll')} title={t('copyAll')}><IconCopy size={17} /></button>
      </div>
      <div className="card__body">
        <ol className="script-lines">
          {card.lines.map((line, index) => (
            <li key={index}>{typeof line.seconds === 'number' && <time>{line.seconds}s</time>}<span dir="auto">{line.text}</span></li>
          ))}
        </ol>
        {(card.caption || card.hashtags.length > 0) && (
          <div className="caption" dir="auto">
            {card.caption}
            {card.hashtags.length > 0 && <div className="caption__tags">{card.hashtags.map((tag) => `#${tag}`).join(' ')}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

function FormatGlyph({ format }: { format: StoryboardCard['format'] }) {
  const [w, h] = format === '9:16' ? [9, 15] : format === '1:1' ? [13, 13] : [16, 9];
  return <span className="format"><span className="format__box" style={{ width: w, height: h }} />{format}</span>;
}

function StoryboardView({ card, messageId, readOnly }: { card: StoryboardCard; messageId: string; readOnly: boolean }) {
  useT();
  const me = useStore((s) => s.me);
  const [editing, setEditing] = useState(false);
  const [scenes, setScenes] = useState(card.scenes);
  const live = card.state === 'rendering';
  let start = 0;
  return (
    <div className="card">
      <div className="card__head">
        <span className="card__title" dir="auto">{card.title || t('storyboard')}</span>
        <span className="card__meta"><FormatGlyph format={card.format} /> · {t('seconds', { n: card.seconds })}{card.voice ? ` · ${t('voiceOn')}` : ''}</span>
      </div>
      <div className="card__body">
        <ol className="scenes">
          {scenes.map((scene, index) => {
            const at = start;
            start += scene.seconds;
            return (
              <li key={index} className="scene">
                <span className="scene__time">{at}–{at + scene.seconds}s</span>
                <div>
                  {editing ? (
                    <textarea dir="auto" value={scene.visual} aria-label={`${t('edit')} ${index + 1}`}
                      onChange={(e) => setScenes((current) => current.map((item, i) => (i === index ? { ...item, visual: e.target.value } : item)))} />
                  ) : <div className="scene__visual" dir="auto">{scene.visual}</div>}
                  {(scene.onScreen || scene.voice) && (
                    <div className="scene__extra" dir="auto">
                      {scene.onScreen && <div><b>“</b>{scene.onScreen}<b>”</b></div>}
                      {scene.voice && <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}><IconMic size={13} style={{ flex: 'none', position: 'relative', top: 2 }} />{scene.voice}</div>}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        {live && (
          <>
            <div className="progress" role="progressbar" aria-valuenow={card.progress ?? 0} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.max(3, card.progress ?? 3)}%` }} /></div>
            <div className="progress__label" aria-live="polite"><span>{card.stage ? t(`stage_${card.stage}` as Key) : t('creating')}</span><span>{Math.round(card.progress ?? 0)}%</span></div>
          </>
        )}
        {card.state === 'failed' && <div className="msg__error" style={{ marginTop: 10 }}>{t(card.error === 'credits' ? 'failedCredits' : 'failed')}</div>}
      </div>
      {!readOnly && card.state === 'draft' && (
        <div className="card__foot">
          <button className="btn btn--primary" onClick={() => void createVideo(messageId, { ...card, scenes })}>
            {t('create', { n: card.credits.toLocaleString() })}
          </button>
          {editing
            ? <button className="btn btn--ghost" onClick={() => setEditing(false)}><IconCheck size={16} />{t('save')}</button>
            : <button className="btn btn--ghost" onClick={() => setEditing(true)}>{t('edit')}</button>}
          {me?.user && me.credits < card.credits && <span className="card__meta">{t('credits', { n: me.credits })}</span>}
        </div>
      )}
    </div>
  );
}

function VideoView({ card }: { card: VideoCard }) {
  useT();
  const portrait = card.format === '9:16';
  return (
    <div className={`card video-card ${portrait ? 'video-card--portrait' : ''}`}>
      <video src={card.url} poster={card.poster || undefined} controls playsInline preload="metadata" />
      <div className="card__foot" style={{ paddingTop: 14 }}>
        <a className="btn btn--primary" href={`${card.downloadUrl}${card.downloadUrl.includes('?') ? '&' : '?'}download=1`} download><IconDownload size={17} />{t('download')}</a>
        <button className="btn btn--ghost" onClick={async () => {
          const shareData = { title: card.title, url: window.location.href };
          if (navigator.share) await navigator.share(shareData).catch(() => null);
          else await copy(window.location.href);
        }}><IconShare size={17} />{t('share')}</button>
        <span className="card__meta" style={{ marginInlineStart: 'auto' }}>{card.format} · {t('seconds', { n: card.seconds })}</span>
      </div>
    </div>
  );
}

function NoticeView({ card }: { card: NoticeCard }) {
  useT();
  const starter = useStore((s) => s.me?.starterCredits ?? 0);
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  if (card.kind === 'signup') {
    return (
      <div className="card notice">
        <div className="notice__text">
          <div className="notice__title">{t('signupTitle')}</div>
          {starter > 0 && <div className="notice__body">{t('signupBody', { n: starter })}</div>}
        </div>
        <div className="notice__actions">
          <button className="btn btn--primary" onClick={() => openModal({ type: 'auth', reason: 'limit' })}>{t('signup')}</button>
          <button className="btn btn--ghost" onClick={() => setHidden(true)}>{t('notNow')}</button>
        </div>
      </div>
    );
  }
  if (card.kind === 'upgrade') {
    return (
      <div className="card notice">
        <div className="notice__text">
          <div className="notice__title">{t('outTitle')}</div>
          <div className="notice__body">{t('outBody')}</div>
        </div>
        <div className="notice__actions">
          <button className="btn btn--primary" onClick={() => openModal({ type: 'upgrade' })}>{t('getPro')}</button>
          <button className="btn btn--line" onClick={() => openModal({ type: 'upgrade' })}>{t('topUp')}</button>
          <button className="btn btn--ghost" onClick={() => setHidden(true)}>{t('notNow')}</button>
        </div>
      </div>
    );
  }
  return <div className="msg__error">{t('errGeneric')}</div>;
}

export function Card({ card, messageId, readOnly = false }: { card: ChatCard; messageId: string; readOnly?: boolean }) {
  switch (card.type) {
    case 'link': return <LinkView card={card} />;
    case 'hooks': return <HooksView card={card} readOnly={readOnly} />;
    case 'script': return <ScriptView card={card} />;
    case 'storyboard': return <StoryboardView card={card} messageId={messageId} readOnly={readOnly} />;
    case 'video': return <VideoView card={card} />;
    case 'notice': return readOnly ? null : <NoticeView card={card} />;
    default: return null;
  }
}
