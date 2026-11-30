import { useEffect, useMemo, useRef, useState } from 'react';
import type { SiteCard } from '../../../../api-server/src/linklest/cards';
import { api, type SiteInfo } from '../api';
import { t, useT } from '../i18n';
import { IconCheck, IconCode, IconCopy, IconDownload, IconExternal, IconGlobe, IconMonitor, IconPhone, IconRocket, IconTablet } from '../icons';
import { runSite, send, toast, useStore, type SiteLive } from '../store';
import { Modal } from './Modal';

/*
 * A website or app in the chat. Draft: the plan with its price. Building: the person watches it being made — the
 * thinking, each file as it is written and the page itself taking shape. Ready: a live preview (computer, tablet,
 * phone), the code, versions, download, publish and Hostinger deployment.
 */

function kb(bytes: number) { return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`; }

/** The page as it is being written: the HTML so far with the styles so far, rendered without running scripts. */
function liveDocument(live: SiteLive): string {
  const html = live.text['index.html'] ?? '';
  if (!html) return '';
  const css = live.text['styles.css'] ?? '';
  const style = `<style>${css}</style><style>[data-ai-image]{background:linear-gradient(135deg,#e9e9ec,#d8d8de);min-height:120px}</style>`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (head) => `${head}${style}`) : `${style}${html}`;
}

function Building({ card, live }: { card: SiteCard; live: SiteLive | undefined }) {
  useT();
  const [doc, setDoc] = useState('');
  // Refresh the live page at most twice a second so it grows smoothly instead of flickering.
  useEffect(() => {
    if (!live) return;
    const timer = setTimeout(() => setDoc(liveDocument(live)), 450);
    return () => clearTimeout(timer);
  }, [live?.text['index.html']?.length, live?.text['styles.css']?.length]);
  const thought = (live?.thinking ?? '').replace(/\*\*/g, '').trim().split(/\n+/).filter(Boolean).slice(-2).join(' ');
  const writing = live?.files.find((file) => !file.done);
  return (
    <div className="site-build">
      <div className="site-build__steps">
        <div className={`site-step ${live?.files.length ? 'is-done' : 'is-on'}`}>
          <span className="site-step__dot">{live?.files.length ? <IconCheck size={12} /> : <span className="spinner spinner--xs" />}</span>
          <div><strong>{t('siteDesigning')}</strong>{thought && !live?.files.length && <p className="site-step__thought">{thought.slice(-220)}</p>}</div>
        </div>
        <div className={`site-step ${!live?.files.length ? '' : writing ? 'is-on' : 'is-done'}`}>
          <span className="site-step__dot">{live?.files.length && !writing ? <IconCheck size={12} /> : live?.files.length ? <span className="spinner spinner--xs" /> : null}</span>
          <div>
            <strong>{t('siteWriting')}</strong>
            {!!live?.files.length && (
              <ul className="site-files">
                {live.files.map((file) => (
                  <li key={file.path} className={file.done ? 'is-done' : ''}>
                    <IconCode size={14} /><span className="site-files__path">{file.path}</span><span className="site-files__size">{kb(file.bytes)}</span>
                    {file.done ? <IconCheck size={13} /> : <span className="spinner spinner--xs" />}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        {!!live?.images.total && (
          <div className={`site-step ${live.images.done >= live.images.total ? 'is-done' : 'is-on'}`}>
            <span className="site-step__dot">{live.images.done >= live.images.total ? <IconCheck size={12} /> : <span className="spinner spinner--xs" />}</span>
            <div><strong>{t('sitePhotos', { done: live.images.done, total: live.images.total })}</strong></div>
          </div>
        )}
      </div>
      <div className={`site-frame site-frame--live${card.kind === 'app' ? ' site-frame--phone' : ''}`}>
        <div className="site-frame__bar"><i /><i /><i /><span>{card.title}</span></div>
        {doc ? <iframe title={card.title} sandbox="" srcDoc={doc} /> : <div className="site-frame__skeleton"><b /><b /><b /><b /></div>}
      </div>
    </div>
  );
}

function CodeView({ files }: { files: Record<string, string> }) {
  const names = useMemo(() => Object.keys(files).sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b))), [files]);
  const [open, setOpen] = useState(names[0] ?? '');
  const content = files[open] ?? '';
  return (
    <div className="site-code">
      <ul className="site-code__files">
        {names.map((name) => <li key={name}><button className={name === open ? 'is-on' : ''} onClick={() => setOpen(name)}>{name}</button></li>)}
      </ul>
      <div className="site-code__body">
        <div className="site-code__head"><span>{open}</span><button className="btn btn--ghost btn--sm" onClick={() => { void navigator.clipboard.writeText(content).then(() => toast(t('copied'))); }}><IconCopy size={14} />{t('copy')}</button></div>
        <pre><code>{content.split('\n').map((line, index) => <span key={index} className="site-code__line"><em>{index + 1}</em>{line}{'\n'}</span>)}</code></pre>
      </div>
    </div>
  );
}

function DeployModal({ info, onClose }: { info: SiteInfo; onClose: () => void }) {
  useT();
  const hasServer = Object.keys(info.files).some((path) => path.startsWith('server/'));
  return (
    <Modal onClose={onClose} label={t('siteDeploy')} className="site-deploy">
      <h2 className="modal__title">{t('siteDeployTitle')}</h2>
      <ol className="connect-steps">
        <li>{t('siteDeploy1')}</li>
        <li>{t('siteDeploy2')}</li>
        <li>{t('siteDeploy3')}</li>
        <li>{t('siteDeploy4')}</li>
      </ol>
      {hasServer && (
        <>
          <h3 className="plans-section__title">{t('siteDeployServer')}</h3>
          <ol className="connect-steps">
            <li>{t('siteDeployS1')}</li>
            <li>{t('siteDeployS2')}</li>
            <li>{t('siteDeployS3')}</li>
          </ol>
        </>
      )}
      <p className="connect-safe"><IconCheck size={13} /> {t('siteDeploySecrets')}</p>
      <a className="btn btn--primary btn--block" href={`/api/sites/${info.site.id}/zip?version=${info.version}`} download><IconDownload size={16} />{t('siteDownload')}</a>
    </Modal>
  );
}

function Ready({ card, readOnly }: { card: SiteCard; readOnly: boolean }) {
  useT();
  const [info, setInfo] = useState<SiteInfo | null>(null);
  const [view, setView] = useState<'preview' | 'code'>('preview');
  const [device, setDevice] = useState<'desktop' | 'tablet' | 'phone'>(card.kind === 'app' ? 'phone' : 'desktop');
  const [change, setChange] = useState('');
  const [deploy, setDeploy] = useState(false);
  const [version, setVersion] = useState(card.version ?? 0);
  const frame = useRef<HTMLIFrameElement>(null);
  const pricing = useStore((s) => s.me?.prices);
  useEffect(() => {
    if (!card.siteId || readOnly) return;
    api.site(card.siteId, version).then(setInfo).catch(() => setInfo(null));
  }, [card.siteId, version, readOnly]);
  if (readOnly) return <div className="site-ready__shared">{card.notes}</div>;
  const publish = async (on: boolean) => {
    if (!info) return;
    try {
      const result = await api.sitePublish(info.site.id, on);
      setInfo({ ...info, site: { ...info.site, published: result.url, publishedVersion: on ? info.version : null } });
      if (result.url) { await navigator.clipboard.writeText(result.url).catch(() => undefined); toast(t('sitePublished')); } else toast(t('siteUnpublished'));
    } catch { toast(t('errGeneric')); }
  };
  const restore = async (target: number) => {
    if (!info) return;
    try { const result = await api.siteRestore(info.site.id, target); setVersion(result.version); toast(t('siteRestored', { n: target })); } catch { toast(t('errGeneric')); }
  };
  const ask = () => {
    const text = change.trim();
    if (!text) return;
    void send(`${t('siteChangePrefix', { name: card.title })} ${text}`);
    setChange('');
  };
  return (
    <div className="site-ready">
      <div className="site-toolbar">
        <div className="site-tabs" role="tablist">
          <button role="tab" aria-selected={view === 'preview'} onClick={() => setView('preview')}><IconGlobe size={15} />{t('sitePreview')}</button>
          <button role="tab" aria-selected={view === 'code'} onClick={() => setView('code')}><IconCode size={15} />{t('siteCode')}</button>
        </div>
        {view === 'preview' && (
          <div className="site-devices" role="group" aria-label={t('siteDevice')}>
            {([['desktop', IconMonitor], ['tablet', IconTablet], ['phone', IconPhone]] as const).map(([id, Icon]) => (
              <button key={id} aria-pressed={device === id} title={t(id === 'desktop' ? 'siteDesktop' : id === 'tablet' ? 'siteTablet' : 'sitePhone')} onClick={() => setDevice(id)}><Icon size={16} /></button>
            ))}
          </div>
        )}
        <span className="site-toolbar__space" />
        {info && info.versions.length > 1 && (
          <select className="site-versions" value={info.version} onChange={(event) => setVersion(Number(event.target.value))} aria-label={t('siteVersions')}>
            {info.versions.map((item) => <option key={item.version} value={item.version}>{t('siteVersion', { n: item.version })}</option>)}
          </select>
        )}
        {info && <a className="btn btn--ghost btn--sm" href={info.preview} target="_blank" rel="noopener"><IconExternal size={14} />{t('open')}</a>}
      </div>
      {view === 'preview' ? (
        <div className={`site-stage site-stage--${device}`}>
          <div className={`site-frame${device === 'phone' ? ' site-frame--phone' : ''}`}>
            {device !== 'phone' && <div className="site-frame__bar"><i /><i /><i /><span>{info?.site.published ?? card.title}</span></div>}
            {info ? <iframe ref={frame} title={card.title} src={info.preview} sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads" loading="lazy" /> : <div className="site-frame__skeleton"><b /><b /><b /><b /></div>}
          </div>
        </div>
      ) : info ? <CodeView files={info.files} /> : <div className="site-frame__skeleton"><b /><b /></div>}
      {info && info.version !== info.site.version && (
        <div className="site-old">{t('siteOldVersion', { n: info.version })} <button className="link" onClick={() => void restore(info.version)}>{t('siteRestore')}</button></div>
      )}
      {card.notes && <p className="site-notes">{card.notes}</p>}
      <div className="site-actions">
        {info && <a className="btn btn--primary" href={`/api/sites/${info.site.id}/zip?version=${info.version}`} download><IconDownload size={16} />{t('siteDownload')}</a>}
        {info && (info.site.published
          ? <><a className="btn btn--line" href={info.site.published} target="_blank" rel="noopener"><IconGlobe size={16} />{t('siteLive')}</a><button className="btn btn--ghost" onClick={() => void publish(info.site.publishedVersion !== info.site.version)}>{info.site.publishedVersion !== info.site.version ? t('siteUpdateLive') : t('siteUnpublish')}</button></>
          : <button className="btn btn--line" onClick={() => void publish(true)}><IconGlobe size={16} />{t('sitePublish')}</button>)}
        {info && <button className="btn btn--ghost" onClick={() => setDeploy(true)}><IconRocket size={16} />{t('siteDeploy')}</button>}
      </div>
      <form className="site-change" onSubmit={(event) => { event.preventDefault(); ask(); }}>
        <input className="field" value={change} maxLength={1500} onChange={(event) => setChange(event.target.value)} placeholder={t('siteChangePh')} aria-label={t('siteChangePh')} />
        <button className="btn btn--primary" type="submit" disabled={!change.trim()}>{pricing?.siteEdit ? t('siteChangeAsk', { n: pricing.siteEdit.toLocaleString('en-US') }) : t('siteChangeAskPlain')}</button>
      </form>
      {deploy && info && <DeployModal info={info} onClose={() => setDeploy(false)} />}
    </div>
  );
}

export function SiteView({ card, messageId, readOnly }: { card: SiteCard; messageId: string; readOnly: boolean }) {
  useT();
  const live = useStore((s) => s.siteLive[card.id]);
  const me = useStore((s) => s.me);
  const [editing, setEditing] = useState(false);
  const [brief, setBrief] = useState(card.brief);
  const change = card.mode === 'change';
  const label = change ? t('siteChange') : card.kind === 'app' ? t('siteApp') : t('siteWebsite');
  return (
    <div className={`card site site--${card.state}`}>
      <div className="card__head site__head">
        <span className="site__icon">{card.kind === 'app' ? <IconPhone size={18} /> : <IconGlobe size={18} />}</span>
        <div className="site__titles">
          <span className="site__kind">{label}{card.state === 'ready' && card.version ? ` · ${t('siteVersion', { n: card.version })}` : ''}</span>
          <span className="card__title" dir="auto">{card.title}</span>
        </div>
        {card.state === 'building' && <span className="site__badge"><span className="spinner spinner--xs" />{t('siteBuilding')}</span>}
      </div>
      {card.state === 'draft' && (
        <div className="card__body site-plan">
          {editing
            ? <textarea className="media__prompt" dir="auto" rows={5} value={brief} maxLength={3000} onChange={(event) => setBrief(event.target.value)} aria-label={t('edit')} />
            : <p className="site-plan__brief" dir="auto">{brief}</p>}
          {card.style && <p className="site-plan__style"><strong>{t('siteLook')}</strong> {card.style}</p>}
          {card.pages.length > 0 && <div className="site-chips">{card.pages.map((page) => <span key={page}>{page}</span>)}</div>}
          {card.features.length > 0 && <ul className="site-features">{card.features.map((feature) => <li key={feature}><IconCheck size={14} />{feature}</li>)}</ul>}
          {card.error && <div className="msg__error">{t('siteFailed')}</div>}
        </div>
      )}
      {card.state === 'building' && <Building card={card} live={live} />}
      {card.state === 'ready' && <Ready card={card} readOnly={readOnly} />}
      {!readOnly && card.state === 'draft' && (
        <div className="card__foot">
          <button className="btn btn--primary" onClick={() => void runSite(messageId, card, brief !== card.brief ? { brief } : {})}>
            {change ? t('siteApply', { n: card.credits.toLocaleString('en-US') }) : t('siteBuild', { n: card.credits.toLocaleString('en-US') })}
          </button>
          {editing
            ? <button className="btn btn--ghost" onClick={() => setEditing(false)}><IconCheck size={16} />{t('save')}</button>
            : <button className="btn btn--ghost" onClick={() => setEditing(true)}>{t('edit')}</button>}
          {me?.user && me.credits < card.credits && <span className="card__meta">{t('credits', { n: me.credits.toLocaleString('en-US') })}</span>}
        </div>
      )}
    </div>
  );
}
