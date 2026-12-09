import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api';
import { t, useT } from '../i18n';
import { IconBag, IconCheck, IconExternal, IconSearch, IconShare, IconCode } from '../icons';
import { closeModal, loadConnections, openModal, openPage, openTool, toast, useStore, type Connection } from '../store';
import { Modal } from './Modal';
import { Menu, MenuItem, useMenu } from './Menu';

/* Connected apps: what each one does and how it connects, its window, the product picker and "Send to" on results. */

export type ProviderKind = 'store' | 'hook' | 'google' | 'oauth' | 'github';
export type ProviderGroup = 'store' | 'publish' | 'save';
export interface ProviderInfo {
  id: string;
  name: string;
  kind: ProviderKind;
  /** Where it sits in the directory. */
  group: ProviderGroup;
  /** One line under the name. */
  body: string;
  /** The tile colour behind the first letter, until the owner adds the app's own picture. */
  color: string;
  /** What you can do once it is connected. */
  can: string[];
  /** What Linklest is allowed to see or do in that app. */
  sees: string;
  steps: string[];
  docs?: string;
}

export const PROVIDER_INFO: ProviderInfo[] = [
  {
    id: 'shopify', name: 'Shopify', kind: 'store', group: 'store', color: '#5e8e3e', body: 'Pick products from your store in the chat. No copying links.',
    can: ['Pick any product from your store inside Linklest', 'Make a video ad, studio photos or captions from it in one step'],
    sees: 'Reads your product names, prices and pictures. It cannot see orders or customers and cannot change your store.',
    steps: ['In Shopify admin open Settings → Apps and sales channels → Develop apps.', 'Create an app, give it the read_products access, and install it.', 'Copy the Admin API access token (starts with shpat_) and your store address.'],
    docs: 'https://help.shopify.com/en/manual/apps/app-types/custom-apps',
  },
  {
    id: 'woocommerce', name: 'WooCommerce', kind: 'store', group: 'store', color: '#7f54b3', body: 'Your WooCommerce products, ready to turn into videos.',
    can: ['Pick any product from your store inside Linklest', 'Make a video ad, studio photos or captions from it in one step'],
    sees: 'Reads your products with a read-only key. It cannot see orders or customers and cannot change your store.',
    steps: ['In WordPress open WooCommerce → Settings → Advanced → REST API.', 'Add a key with Read permission.', 'Copy the Consumer key and Consumer secret.'],
    docs: 'https://woocommerce.com/document/woocommerce-rest-api/',
  },
  {
    id: 'instagram', name: 'Instagram', kind: 'oauth', group: 'publish', color: '#d62976', body: 'Post Reels and pictures to your Instagram professional account.',
    can: ['Post a finished video as a Reel', 'Post a picture with its caption and hashtags'],
    sees: 'Posts only what you send, when you press Send. It does not read your messages or followers.',
    steps: ['Sign in with the Facebook account that manages your Instagram professional account.'],
  },
  {
    id: 'tiktok', name: 'TikTok', kind: 'oauth', group: 'publish', color: '#6b7280', body: 'Send videos to your TikTok drafts, add a sound and post from the app.',
    can: ['Send a finished video to your TikTok drafts', 'Add a sound and post it yourself from the TikTok app'],
    sees: 'Uploads only the videos you send. Nothing is posted publicly without you.',
    steps: ['Sign in with TikTok and allow Linklest to upload videos.'],
  },
  {
    id: 'facebook', name: 'Facebook Page', kind: 'oauth', group: 'publish', color: '#0866ff', body: 'Post videos and pictures to your Facebook Page.',
    can: ['Post a finished video or picture to your Page', 'Send the caption with it'],
    sees: 'Posts only what you send to the Page you choose. It does not read your personal profile.',
    steps: ['Sign in with Facebook and choose your Page.'],
  },
  {
    id: 'youtube', name: 'YouTube', kind: 'google', group: 'publish', color: '#ff0033', body: 'Upload a finished video to your channel as private, then publish it yourself.',
    can: ['Upload a finished video to your channel', 'It arrives as private, so nothing goes live by surprise'],
    sees: 'Can only upload videos. It cannot see or change the videos already on your channel.',
    steps: ['Sign in with the Google account of your channel.', 'Uploads start as private so nothing goes live by surprise.'],
  },
  {
    id: 'canva', name: 'Canva', kind: 'oauth', group: 'publish', color: '#00c4cc', body: 'Open pictures in Canva to edit them, and keep videos in your Canva uploads.',
    can: ['Open a picture in Canva to edit it', 'Keep finished videos in your Canva uploads'],
    sees: 'Adds files to your Canva account. It does not read your existing designs.',
    steps: ['Sign in with Canva and allow Linklest to add files.'],
  },
  {
    id: 'github', name: 'GitHub', kind: 'github', group: 'store', color: '#1f2328', body: 'Make a video of your own site, private repositories included.',
    can: ['Use a private repository of yours for a video of your site', 'Linklest reads the files that say what the site does, nothing else'],
    sees: 'Reads the files of the repository you paste, when you ask for a video of it. Files that hold keys are never opened, and nothing is ever run or changed.',
    steps: ['Sign in with GitHub and allow Linklest to read your repositories.', 'Then paste a repository link in the chat box under Add code.'],
    docs: 'https://docs.github.com/en/apps/oauth-apps',
  },
  {
    id: 'google_drive', name: 'Google Drive', kind: 'google', group: 'save', color: '#1a73e8', body: 'Save videos, images and voiceovers to a Linklest folder.',
    can: ['Save any finished video, image or voiceover to Drive', 'Everything goes into one Linklest folder'],
    sees: 'Sees only the files it creates. It cannot open the rest of your Drive.',
    steps: ['Sign in with Google and allow Linklest to add files.', 'Linklest only sees the files it creates.'],
  },
  {
    id: 'zapier', name: 'Zapier', kind: 'hook', group: 'save', color: '#ff4f00', body: 'Send every finished video and image to 7,000+ apps.',
    can: ['Start a Zap every time a video, image or voiceover is ready', 'Send it on to your sheet, your team chat or your scheduler'],
    sees: 'Receives the title and a download link of each finished result. Nothing else.',
    steps: ['In Zapier create a Zap with the trigger “Webhooks by Zapier → Catch Hook”.', 'Copy the webhook address and paste it here.', 'Every finished result is sent with its title and download link.'],
    docs: 'https://zapier.com/apps/webhook/integrations',
  },
  {
    id: 'make', name: 'Make', kind: 'hook', group: 'save', color: '#6d00cc', body: 'Start a scenario when a video or image is ready.',
    can: ['Start a scenario every time a result is ready', 'Route it to any app Make supports'],
    sees: 'Receives the title and a download link of each finished result. Nothing else.',
    steps: ['In Make add the module “Webhooks → Custom webhook”.', 'Copy the address and paste it here.', 'Every finished result is sent with its title and download link.'],
    docs: 'https://www.make.com/en/help/tools/webhooks',
  },
  {
    id: 'webhook', name: 'Webhook', kind: 'hook', group: 'save', color: '#1f2937', body: 'Your own server gets a message for every finished result.',
    can: ['Get a POST request with JSON for every finished result', 'Build your own automation on top'],
    sees: 'Sends the title and a download link of each finished result to the address you give.',
    steps: ['Paste an https address that accepts POST requests with JSON.', 'We send a test message now, then one for every finished video, image and voiceover.'],
  },
];

export const providerInfo = (id: string) => PROVIDER_INFO.find((item) => item.id === id);

/**
 * The app's picture. The owner uploads each app's own official logo in the cockpit; until then a neutral tile with
 * the first letter stands in (we do not ship other companies' logos in the code).
 */
export function ProviderLogo({ info, size = 40 }: { info: ProviderInfo; size?: number }) {
  const logo = useStore((s) => s.connections.find((item) => item.id === info.id)?.logo ?? null);
  const [broken, setBroken] = useState(false);
  if (logo && !broken) return <img className="plogo plogo--img" src={logo} width={size} height={size} alt="" onError={() => setBroken(true)} />;
  // No picture yet: a letter on the app's tile. A webhook is not a company, so it gets a plain code glyph of our own.
  if (info.id === 'webhook') return <span className="plogo plogo--own" style={{ width: size, height: size }} aria-hidden><IconCode size={Math.round(size * 0.5)} /></span>;
  return <span className="plogo" style={{ width: size, height: size, background: info.color, fontSize: size * 0.42 }} aria-hidden>{info.name.slice(0, 1)}</span>;
}

function errorText(error: unknown): string {
  if (error instanceof ApiError && error.message && !/^[A-Z_]+$/.test(error.message)) return error.message;
  return t('connectFailed');
}

/** Google sign-in leaves the site; it comes back to /connectors with the result in the address. */
export function startGoogle(provider: string) {
  window.location.assign(`/api/connectors/google/start?provider=${encodeURIComponent(provider)}`);
}

/** Instagram, Facebook, TikTok and Canva sign-in: the same round trip on the platform's own page. */
export function startOauth(provider: string) {
  window.location.assign(`/api/connectors/oauth/${encodeURIComponent(provider)}/start`);
}

export function startGithub() {
  window.location.assign('/api/connectors/github/start');
}

/** Every app opens its own window first: what it does, what it can see, then Connect. */
export function connectProvider(id: string) {
  if (providerInfo(id)) openModal({ type: 'connect', provider: id });
}

export function ConnectModal({ provider }: { provider: string }) {
  useT();
  const info = providerInfo(provider);
  const me = useStore((s) => s.me);
  const connection = useStore((s) => s.connections.find((item) => item.id === provider));
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [asked, setAsked] = useState(false);
  if (!info) return null;
  const set = (key: string) => (event: { target: { value: string } }) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const signedIn = Boolean(me?.user);
  const connected = Boolean(connection?.connected);
  const signIn = info.kind === 'oauth' || info.kind === 'google' || info.kind === 'github';
  // An app that signs in on its own page works once the owner has added that app's keys in the cockpit.
  const available = !signIn || connection?.state === 'ready';

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const result = info.id === 'shopify' ? await api.connectShopify(values.shop ?? '', values.token ?? '')
        : info.id === 'woocommerce' ? await api.connectWoo(values.url ?? '', values.key ?? '', values.secret ?? '')
          : await api.connectHook(info.id, values.url ?? '');
      await loadConnections();
      closeModal();
      toast(t('connectedTo', { name: result.label || info.name }));
    } catch (failure) {
      setError(errorText(failure));
    } finally { setBusy(false); }
  };
  const disconnect = async () => {
    setBusy(true);
    try { await api.disconnect(info.id); await loadConnections(); toast(t('disconnected')); } catch { toast(t('errGeneric')); } finally { setBusy(false); }
  };
  const ask = async () => {
    if (!signedIn) { openModal({ type: 'auth', reason: 'signup' }); return; }
    setAsked(true);
    try { await api.requestConnector(info.id); toast(t('connectorRequested')); } catch { toast(t('errGeneric')); }
  };

  const fields = info.id === 'shopify'
    ? [{ key: 'shop', label: t('storeAddress'), placeholder: 'your-store.myshopify.com' }, { key: 'token', label: t('accessToken'), placeholder: 'shpat_…', secret: true }]
    : info.id === 'woocommerce'
      ? [{ key: 'url', label: t('storeAddress'), placeholder: 'https://your-store.com' }, { key: 'key', label: t('consumerKey'), placeholder: 'ck_…', secret: true }, { key: 'secret', label: t('consumerSecret'), placeholder: 'cs_…', secret: true }]
      : info.kind === 'hook' ? [{ key: 'url', label: t('webhookAddress'), placeholder: 'https://hooks.zapier.com/…' }] : [];
  const ready = fields.every((field) => (values[field.key] ?? '').trim().length > 3);
  const group = info.group === 'store' ? t('groupStores') : info.group === 'publish' ? t('groupSocial') : t('groupSave');

  return (
    <Modal onClose={closeModal} label={info.name} className="connect-modal">
      <div className="connect-modal__head">
        <ProviderLogo info={info} size={52} />
        <div>
          <h2 className="modal__title">{info.name}</h2>
          <p className="modal__sub">{group}{connected ? <> · <span className="cx-on"><IconCheck size={13} /> {connection?.label || t('connectedShort')}</span></> : null}</p>
        </div>
      </div>
      <p className="cx-body">{info.body}</p>
      <section className="cx-block">
        <h3>{t('cxCan')}</h3>
        <ul className="cx-list">{info.can.map((line) => <li key={line}><IconCheck size={15} />{line}</li>)}</ul>
      </section>
      <section className="cx-block">
        <h3>{t('cxSees')}</h3>
        <p className="cx-sees">{info.sees}</p>
      </section>

      {connected ? (
        <div className="cx-actions">
          {connection?.error && <p className="app__error">{t('lastSendFailed')}: {connection.error}</p>}
          {info.kind === 'store' && <button className="btn btn--primary btn--block" onClick={() => openModal({ type: 'products' })}>{t('seeProducts')}</button>}
          <button className="btn btn--line btn--block" disabled={busy} onClick={() => void disconnect()}>{t('disconnect')}</button>
        </div>
      ) : !available ? (
        <div className="cx-actions">
          <div className="connect-modal__note">{t('cxNotYet', { name: info.name })}</div>
          {me?.user?.isAdmin
            ? <a className="btn btn--primary btn--block" href="/admin#connectors">{t('cxSetUp')}</a>
            : <button className="btn btn--line btn--block" disabled={asked} onClick={() => void ask()}>{asked ? t('requested') : t('cxTellMe')}</button>}
        </div>
      ) : !signedIn ? (
        <div className="cx-actions">
          <button className="btn btn--primary btn--block" data-autofocus onClick={() => openModal({ type: 'auth', reason: 'signup' })}>{t('connectName', { name: info.name })}</button>
          <p className="connect-safe">{t('cxNeedAccount')}</p>
        </div>
      ) : signIn ? (
        <div className="cx-actions">
          <button className="btn btn--primary btn--block" data-autofocus onClick={() => (info.kind === 'google' ? startGoogle(info.id) : info.kind === 'github' ? startGithub() : startOauth(info.id))}>
            {info.kind === 'google' ? t('continueWithGoogle') : t('continueWith', { name: info.id === 'instagram' ? 'Facebook' : info.name })}
          </button>
          <p className="connect-safe"><IconCheck size={13} /> {t('cxApprove', { name: info.kind === 'google' ? 'Google' : info.id === 'instagram' ? 'Facebook' : info.name })}</p>
        </div>
      ) : (
        <form className="connect-form" onSubmit={(event) => { event.preventDefault(); if (ready && !busy) void submit(); }}>
          <details className="cx-how">
            <summary>{t('cxWhere')}</summary>
            <ol className="connect-steps">{info.steps.map((step) => <li key={step}>{step}</li>)}</ol>
            {info.docs && <a className="connect-docs" href={info.docs} target="_blank" rel="noreferrer">{t('howToGetIt')} <IconExternal size={13} /></a>}
          </details>
          {fields.map((field, index) => (
            <label key={field.key} className="connect-field">
              <span>{field.label}</span>
              <input className="field" type={field.secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} placeholder={field.placeholder}
                value={values[field.key] ?? ''} onChange={set(field.key)} data-autofocus={index === 0 ? true : undefined} />
            </label>
          ))}
          {error && <div className="msg__error" role="alert">{error}</div>}
          <button className="btn btn--primary btn--block" type="submit" disabled={!ready || busy}>{busy ? t('checking') : t('connect')}</button>
          <p className="connect-safe"><IconCheck size={13} /> {t('keysSafe')}</p>
        </form>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------------------------------------------------ */
/* "From my store": pick a product and the product tool opens with its page already in the link field.             */

type Product = { id: string; title: string; url: string; image: string | null; price: string | null; store: string };

export function ProductsModal() {
  useT();
  const [products, setProducts] = useState<Product[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [connected, setConnected] = useState(true);
  const [search, setSearch] = useState('');
  useEffect(() => {
    api.storeProducts()
      .then((data) => { setProducts(data.products); setErrors(data.errors); setConnected(data.connected); })
      .catch(() => { setProducts([]); setErrors([t('errGeneric')]); });
  }, []);
  const shown = useMemo(() => (products ?? []).filter((product) => product.title.toLowerCase().includes(search.trim().toLowerCase())), [products, search]);
  const pick = (product: Product) => openTool('product', { link: product.url });
  return (
    <Modal onClose={closeModal} label={t('fromMyStore')} wide className="products-modal">
      <h2 className="modal__title">{t('fromMyStore')}</h2>
      {!connected ? (
        <div className="products-empty">
          <IconBag size={28} />
          <p>{t('noStoreYet')}</p>
          <div className="products-empty__actions">
            <button className="btn btn--primary" onClick={() => openModal({ type: 'connect', provider: 'shopify' })}>{t('connectName', { name: 'Shopify' })}</button>
            <button className="btn btn--line" onClick={() => openModal({ type: 'connect', provider: 'woocommerce' })}>{t('connectName', { name: 'WooCommerce' })}</button>
          </div>
        </div>
      ) : (
        <>
          <label className="products-search"><IconSearch size={16} /><input placeholder={t('searchProducts')} value={search} onChange={(e) => setSearch(e.target.value)} data-autofocus /></label>
          {errors.map((error) => <div key={error} className="msg__error">{error}</div>)}
          {products === null ? <div className="products-grid">{Array.from({ length: 6 }, (_, i) => <div key={i} className="product product--loading" />)}</div> : (
            shown.length ? (
              <div className="products-grid">
                {shown.map((product) => (
                  <button key={`${product.store}-${product.id}`} className="product" onClick={() => pick(product)}>
                    <span className="product__img">{product.image ? <img src={product.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <IconBag size={22} />}</span>
                    <span className="product__title">{product.title}</span>
                    <span className="product__meta">{product.price ? `${product.price} · ` : ''}{product.store}</span>
                  </button>
                ))}
              </div>
            ) : <p className="muted">{t('noProducts')}</p>
          )}
        </>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------------------------------------------------ */
/* "Send to" on a finished result.                                                                               */

/** Phones can hand a file straight to Instagram, TikTok, WhatsApp and the rest through the share sheet. */
function canShareFiles(kind: 'video' | 'image' | 'audio'): boolean {
  try {
    const probe = new File([new Blob([''])], kind === 'video' ? 'a.mp4' : kind === 'audio' ? 'a.m4a' : 'a.png', { type: kind === 'video' ? 'video/mp4' : kind === 'audio' ? 'audio/mp4' : 'image/png' });
    return typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [probe] });
  } catch { return false; }
}

const SEND_ORDER = ['instagram', 'tiktok', 'facebook', 'google_drive', 'youtube', 'canva', 'zapier', 'make', 'webhook'];

function fitsTarget(id: string, kind: 'video' | 'image' | 'audio'): boolean {
  if (id === 'youtube' || id === 'tiktok') return kind === 'video';
  if (id === 'instagram' || id === 'facebook') return kind !== 'audio';
  return true;
}

function targetLabel(id: string, name: string): string {
  if (id === 'google_drive') return t('saveToDrive');
  if (id === 'youtube') return t('uploadToYouTube');
  if (id === 'instagram') return t('postTo', { name: 'Instagram' });
  if (id === 'facebook') return t('postTo', { name: 'Facebook' });
  if (id === 'tiktok') return t('sendToTikTok');
  if (id === 'canva') return t('openInCanva');
  return name;
}

export function SendTo({ url, title, kind, format = '1:1' }: { url: string; title: string; kind: 'video' | 'image' | 'audio'; format?: string }) {
  useT();
  const connections = useStore((s) => s.connections);
  const signedIn = useStore((s) => Boolean(s.me?.user));
  const menu = useMenu();
  const [busy, setBusy] = useState(false);
  if (!signedIn) return null;
  const targets = SEND_ORDER.filter((id) => fitsTarget(id, kind))
    .map((id) => connections.find((item) => item.id === id && item.connected))
    .filter((item): item is Connection => Boolean(item));
  const shareSheet = canShareFiles(kind);

  const share = async () => {
    menu.setOpen(false);
    try {
      const response = await fetch(url, { credentials: 'same-origin' });
      const blob = await response.blob();
      const extension = kind === 'video' ? 'mp4' : kind === 'audio' ? 'm4a' : 'png';
      await navigator.share({ files: [new File([blob], `${(title || 'linklest').replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'linklest'}.${extension}`, { type: blob.type })], title });
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') toast(t('errGeneric'));
    }
  };

  const send = async (id: string) => {
    menu.setOpen(false);
    const name = providerInfo(id)?.name ?? id;
    setBusy(true);
    toast(t('sendingTo', { name }));
    const open = (link: string) => ({ label: t('open'), onClick: () => window.open(link, '_blank', 'noopener') });
    try {
      if (id === 'google_drive') {
        const saved = await api.saveToDrive(url, title, kind);
        toast(t('savedTo', { name }), open(saved.link));
      } else if (id === 'youtube') {
        const uploaded = await api.uploadToYouTube(url, title);
        toast(t('uploadedPrivate'), open(uploaded.link));
      } else if (id === 'instagram' || id === 'facebook' || id === 'tiktok' || id === 'canva') {
        const result = await api.publish(id, { url, title, kind, format });
        if (id === 'tiktok') toast(t('sentToTikTok'));
        else if (id === 'canva') toast(t('openedInCanva'), result.link ? open(result.link) : null);
        else toast(t('postedTo', { name }), result.link ? open(result.link) : null);
      } else {
        await api.sendToHook(id, url, title, kind);
        toast(t('sentTo', { name }));
      }
    } catch (error) {
      toast(errorText(error));
    } finally { setBusy(false); }
  };
  return (
    <div className="sendto" ref={menu.ref}>
      <button className="btn btn--ghost" disabled={busy} aria-haspopup="menu" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}><IconShare size={17} />{busy ? t('sending') : t('sendTo')}</button>
      {menu.open && (
        <Menu style={{ bottom: 44, insetInlineStart: 0, minWidth: 240 }}>
          {shareSheet && <MenuItem onClick={() => void share()}><IconShare size={17} />{t('shareToApps')}</MenuItem>}
          {targets.map((target) => {
            const info = providerInfo(target.id)!;
            return <MenuItem key={target.id} onClick={() => void send(target.id)}><ProviderLogo info={info} size={20} />{targetLabel(info.id, info.name)}</MenuItem>;
          })}
          {(targets.length > 0 || shareSheet) && <div className="menu__sep" />}
          <MenuItem onClick={() => { menu.setOpen(false); openPage('connectors'); }}>{targets.length ? t('manageApps') : t('connectApps')}</MenuItem>
        </Menu>
      )}
    </div>
  );
}
