import { useEffect, useRef, useState } from 'react';
import type { ChatCard, HooksCard, LinkCard, MediaCard, NoticeCard, ScriptCard, StoryboardCard, VideoCard } from '../../../../api-server/src/linklest/cards';
import { IconCheck, IconCopy, IconDownload, IconExternal, IconMic, IconShare } from '../icons';
import { t, useT, type Key } from '../i18n';
import { askForPhotos, checkout, createMedia, createVideo, getState, openModal, send, shareChat, toast, useStore } from '../store';
import { api, type Catalog } from '../api';
import { SendTo } from './Connect';
import { SiteView } from './Site';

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

/**
 * A place read from a map link: its real street photos, large, with what can be made from them one press away.
 * The photos are other people's (Street View or Mapillary volunteers), so their source and date always show.
 */
function PlaceView({ card, readOnly }: { card: LinkCard; readOnly: boolean }) {
  useT();
  const photos = card.images;
  const ask = (key: Key) => void send(t(key, { name: card.title }));
  return (
    <div className="card place">
      <div className="place__head">
        <div style={{ minWidth: 0 }}>
          <div className="link-card__host">{t('placeLabel')}</div>
          <div className="link-card__title" dir="auto">{card.title}</div>
        </div>
        <a className="btn btn--ghost place__map" href={card.url} target="_blank" rel="noopener noreferrer nofollow">{t('placeOpen')}<IconExternal size={13} /></a>
      </div>
      {photos.length > 0 ? (
        <div className={`place__photos place__photos--${Math.min(3, photos.length)}`}>
          {photos.slice(0, 3).map((src, index) => (
            <a key={src} href={src} target="_blank" rel="noopener noreferrer" aria-label={t('placePhoto', { n: index + 1 })}><Picture url={src} alt={t('placePhoto', { n: index + 1 })} /></a>
          ))}
        </div>
      ) : null}
      <div className="place__credit" dir="auto">{photos.length > 0 ? card.description : t('placeNoPhoto')}</div>
      {!readOnly && (
        <div className="card__foot">
          {photos.length > 0 ? (
            <>
              <button className="btn btn--primary" onClick={() => ask('placeFront')}>{t('placeFrontBtn')}</button>
              <button className="btn btn--line" onClick={() => ask('placeVideo')}>{t('placeVideoBtn')}</button>
              <button className="btn btn--line" onClick={() => ask('placePost')}>{t('placePostBtn')}</button>
              <button className="btn btn--ghost" onClick={() => askForPhotos()}>{t('placeOwn')}</button>
            </>
          ) : (
            <button className="btn btn--primary" onClick={() => askForPhotos()}>{t('photosAdd')}</button>
          )}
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

/**
 * A picture in the chat is shown from a lighter copy (the server keeps one at 960 px for every stored picture), so a
 * 3 MB original does not hold the chat up. Opening or downloading it still gives the full-size original.
 */
function light(url: string): string {
  return url.startsWith('/api/assets/') ? `${url}${url.includes('?') ? '&' : '?'}w=960` : url;
}

function Picture({ url, alt }: { url: string; alt: string }) {
  const [src, setSrc] = useState(light(url));
  return <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => { if (src !== url) setSrc(url); }} />;
}

/** A room before and after, under one handle: drag it (or use the arrow keys) to wipe between the two. */
function Compare({ before, after, alt }: { before: string; after: string; alt: string }) {
  const [at, setAt] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const move = (clientX: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (rect && rect.width > 0) setAt(Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100)));
  };
  return (
    <div
      className="compare" ref={box} dir="ltr"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); move(e.clientX); }}
      onPointerMove={(e) => { if (e.buttons || e.pointerType === 'touch') move(e.clientX); }}
    >
      <Picture url={after} alt={alt} />
      <div className="compare__before" style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}><Picture url={before} alt="" /></div>
      <span className="compare__tag compare__tag--before">{t('before')}</span>
      <span className="compare__tag compare__tag--after">{t('after')}</span>
      <div
        className="compare__handle" style={{ left: `${at}%` }} role="slider" tabIndex={0}
        aria-label={t('compare')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(at)}
        onKeyDown={(e) => { if (e.key === 'ArrowLeft') setAt((v) => Math.max(0, v - 5)); if (e.key === 'ArrowRight') setAt((v) => Math.min(100, v + 5)); }}
      ><span /></div>
    </div>
  );
}

function MediaView({ card, messageId, readOnly }: { card: MediaCard; messageId: string; readOnly: boolean }) {
  useT();
  const me = useStore((s) => s.me);
  const [prompt, setPrompt] = useState(card.prompt);
  const [editing, setEditing] = useState(false);
  const making = card.state === 'making';
  const label = card.kind === 'voice' ? t('mediaVoice') : card.kind === 'room' ? t('mediaRoom') : t('mediaImage');
  return (
    <div className="card media">
      <div className="card__head">
        <span className="card__title" dir="auto">{card.title || label}</span>
        <span className="card__meta">{card.kind === 'voice' ? (card.style || label) : `${card.format}${card.style ? ` · ${card.style}` : ''}`}</span>
      </div>
      <div className="card__body">
        {card.state === 'ready' && card.outputs.map((output) => output.type === 'image'
          ? (output.before
            ? <div key={output.url} className={`media__image media__image--${card.format.replace(':', 'x')}`}><Compare before={output.before} after={output.url} alt={card.title} /></div>
            : <a key={output.url} href={output.url} target="_blank" rel="noreferrer" className={`media__image media__image--${card.format.replace(':', 'x')}`}><Picture url={output.url} alt={card.title} /></a>)
          : <audio key={output.url} className="media__audio" src={output.url} controls preload="metadata" />)}
        {card.state !== 'ready' && (editing
          ? <textarea className="media__prompt" dir="auto" value={prompt} onChange={(e) => setPrompt(e.target.value)} aria-label={t('edit')} rows={card.kind === 'voice' ? 5 : 3} />
          : <div className="media__text" dir="auto">{card.kind === 'voice' ? <><IconMic size={13} /> {prompt}</> : prompt}</div>)}
        {making && <div className="media__making" aria-live="polite"><span className="shimmer" />{t('making')}</div>}
        {card.state === 'failed' && <div className="msg__error" style={{ marginTop: 10 }}>{t(card.error === 'photo' ? 'needPhoto' : 'failed')}</div>}
      </div>
      {card.state === 'ready' && (
        <div className="card__foot">
          {card.outputs.map((output) => (
            <a key={output.url} className="btn btn--primary" href={`${output.url}${output.url.includes('?') ? '&' : '?'}download=1`} download><IconDownload size={17} />{t('download')}</a>
          ))}
          {!readOnly && card.outputs[0] && <SendTo url={card.outputs[0].url} title={card.title || label} kind={card.outputs[0].type === 'audio' ? 'audio' : 'image'} format={card.format} />}
        </div>
      )}
      {!readOnly && card.state === 'draft' && (
        <div className="card__foot">
          <button className="btn btn--primary" onClick={() => void createMedia(messageId, card, prompt !== card.prompt ? { prompt } : {})}>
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

function VideoView({ card, readOnly }: { card: VideoCard; readOnly: boolean }) {
  useT();
  const portrait = card.format === '9:16';
  return (
    <div className={`card video-card ${portrait ? 'video-card--portrait' : ''}`}>
      <video src={card.url} poster={card.poster || undefined} controls playsInline preload="metadata" />
      <div className="card__foot" style={{ paddingTop: 14 }}>
        <a className="btn btn--primary" href={`${card.downloadUrl}${card.downloadUrl.includes('?') ? '&' : '?'}download=1`} download><IconDownload size={17} />{t('download')}</a>
        <button className="btn btn--ghost" onClick={async () => {
          // A public, read-only link to this result (never the private chat address), carrying the sharer's invite.
          const chatId = getState().chatId;
          const url = chatId ? await shareChat(chatId) : null;
          if (!url) return;
          if (navigator.share) await navigator.share({ title: card.title, url }).catch(() => null);
          else await copy(url);
        }}><IconShare size={17} />{t('share')}</button>
        {!readOnly && <SendTo url={card.url} title={card.title} kind="video" format={card.format} />}
        <span className="card__meta" style={{ marginInlineStart: 'auto' }}>{card.format} · {t('seconds', { n: card.seconds })}</span>
      </div>
    </div>
  );
}

function NoticeView({ card }: { card: NoticeCard }) {
  useT();
  const starter = useStore((s) => s.me?.starterCredits ?? 0);
  const me = useStore((s) => s.me);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [plans, setPlans] = useState<Catalog | null>(null);
  useEffect(() => { if (card.kind === 'upgrade' && me?.user) api.plans().then(setPlans).catch(() => setPlans(null)); }, [card.kind, me?.user]);
  if (hidden) return null;
  if (card.kind === 'signup') {
    if (me?.user) return null; // already signed in: nothing to ask
    return (
      <div className="card notice">
        <div className="notice__text">
          <div className="notice__title">{card.code === 'guest_messages' ? t('signupLimitTitle') : t('signupTitle')}</div>
          <div className="notice__body">{t('signupKept')}{starter > 0 ? ` ${t('signupBody', { n: starter })}` : ''}</div>
        </div>
        <div className="notice__actions">
          <button className="btn btn--primary" onClick={() => openModal({ type: 'auth', reason: 'limit' })}>{t('signup')}</button>
          <button className="btn btn--ghost" onClick={() => setHidden(true)}>{t('notNow')}</button>
        </div>
      </div>
    );
  }
  if (card.kind === 'photos') {
    // The page could not be read: the product's own photos are one press away, and the work goes on from them.
    return (
      <div className="card notice">
        <div className="notice__text">
          <div className="notice__title">{t('photosTitle')}</div>
          <div className="notice__body">{t('photosBody')}</div>
        </div>
        <div className="notice__actions">
          <button className="btn btn--primary" onClick={() => askForPhotos()}>{t('photosAdd')}</button>
        </div>
      </div>
    );
  }
  if (card.kind === 'upgrade') {
    // Out of credits, like a usage limit: keep going with extra credits (one-time, dearer per credit) or get a plan
    // (the better buy). Members see the credits first; everyone else sees the plan first. The work stays saved and
    // after paying the person is right here.
    const shortfall = Math.max(0, (card.needed ?? 0) - (card.credits ?? me?.credits ?? 0));
    const member = Boolean(plans?.member);
    const pack = plans?.topups.find((item) => item.credits >= shortfall) ?? plans?.topups[plans.topups.length - 1] ?? null;
    const buyPack = async () => { if (!pack) return; setBusy(true); await checkout(pack.id); setBusy(false); };
    return (
      <div className="card notice">
        <div className="notice__text">
          <div className="notice__title">{shortfall > 0 ? t('needMore', { n: shortfall.toLocaleString('en-US') }) : t('outTitle')}</div>
          <div className="notice__body">{member ? t('outBodyMember') : t('outBodyFree')}</div>
        </div>
        <div className="notice__actions">
          {member ? (
            <>
              <button className="btn btn--primary" disabled={!pack || busy} onClick={() => void buyPack()}>
                {pack ? t('getCreditsFor', { n: pack.credits.toLocaleString('en-US'), price: `$${pack.price}` }) : t('buyCredits')}
              </button>
              <button className="btn btn--ghost" onClick={() => openModal({ type: 'upgrade' })}>{t('upgradePlan')}</button>
            </>
          ) : (
            <>
              <button className="btn btn--primary" disabled={!plans} onClick={() => openModal({ type: 'upgrade' })}>{t('choosePlan')}</button>
              {pack && <button className="btn btn--line notice__buy" disabled={busy} onClick={() => void buyPack()}>{t('buyOnceFor', { n: pack.credits.toLocaleString('en-US'), price: `$${pack.price}` })}</button>}
            </>
          )}
          <button className="link notice__more" onClick={() => setHidden(true)}>{t('notNow')}</button>
        </div>
      </div>
    );
  }
  return <div className="msg__error">{t('errGeneric')}</div>;
}

export function Card({ card, messageId, readOnly = false }: { card: ChatCard; messageId: string; readOnly?: boolean }) {
  switch (card.type) {
    case 'link': return card.host === 'maps' ? <PlaceView card={card} readOnly={readOnly} /> : <LinkView card={card} />;
    case 'hooks': return <HooksView card={card} readOnly={readOnly} />;
    case 'script': return <ScriptView card={card} />;
    case 'storyboard': return <StoryboardView card={card} messageId={messageId} readOnly={readOnly} />;
    case 'video': return <VideoView card={card} readOnly={readOnly} />;
    case 'media': return <MediaView card={card} messageId={messageId} readOnly={readOnly} />;
    case 'site': return <SiteView card={card} messageId={messageId} readOnly={readOnly} />;
    case 'notice': return readOnly ? null : <NoticeView card={card} />;
    default: return null;
  }
}
