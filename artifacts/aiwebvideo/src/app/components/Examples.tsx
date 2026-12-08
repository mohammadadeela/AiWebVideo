import { useEffect, useMemo, useRef, useState } from 'react';
import { t, useT, type Key } from '../i18n';
import { IconArrowRight, IconPlay } from '../icons';
import { openPage, openTool, startWith, useStore } from '../store';
import type { ToolLink } from '../tools';
import { Modal } from './Modal';
import { useShowcase } from './Showcase';

/*
 * Examples, like ChatGPT's image gallery: real videos and pictures made with Linklest in one grid. The owner adds
 * them in the admin (Homepage media); the pictures the server made for the Features page join them. Open one to see
 * it large and start your own from it.
 */

type Category = 'video' | 'website' | 'product' | 'photo' | 'interior' | 'architecture' | 'realestate' | 'story';
interface Example { id: string; url: string; poster: string | null; caption: string; kind: 'image' | 'video'; category: Category }

interface MarketingItem { id: string; url: string | null; posterUrl: string | null; caption: string | null; overlayText: string | null; kind?: 'image' | 'video'; feature: string | null }

const FROM_FEATURE: Record<string, Category> = {
  website: 'website', video: 'video', photo: 'photo', 'product-video': 'product', scenario: 'story', interior: 'interior', architecture: 'architecture',
};

const FROM_SHOWCASE: Array<[string, Category, string]> = [
  ['product-ad', 'product', 'Product ad from one photo'],
  ['product-lifestyle', 'product', 'Lifestyle shot from one photo'],
  ['room-after', 'interior', 'Room redesign, Japandi'],
  ['plan-render', 'architecture', '3D render from a floor plan'],
  ['estate-front', 'realestate', 'Listing photo, exterior'],
  ['estate-living', 'realestate', 'Listing photo, living room'],
  ['product-photo', 'photo', 'Studio product photo'],
];

const LABEL: Record<Category, Key> = {
  video: 'exVideo', website: 'exWebsite', product: 'exProduct', photo: 'exPhoto', interior: 'exInterior', architecture: 'exArchitecture', realestate: 'exRealEstate', story: 'exStory',
};

/** The tool "Make one like this" opens for each kind of example, with what the example shows already filled in. */
export function toolFor(example: Pick<Example, 'category' | 'caption' | 'kind'>): ToolLink {
  const caption = example.caption.trim();
  switch (example.category) {
    case 'website': return { tool: 'video', values: { goal: 'reel' } };
    case 'product': return { tool: 'product', values: { output: example.kind === 'video' ? 'ad' : 'photos' } };
    case 'interior': return { tool: 'room', values: caption ? { notes: `Like this: ${caption}` } : {} };
    case 'architecture': return { tool: 'render' };
    case 'realestate': return { tool: 'listing' };
    case 'photo': return { tool: 'image', values: caption ? { prompt: caption } : {} };
    default: return { tool: 'video', values: caption ? { details: `Like this: ${caption}` } : {} };
  }
}

let marketing: Promise<MarketingItem[]> | null = null;
function loadMarketing(): Promise<MarketingItem[]> {
  marketing ??= fetch('/api/marketing').then((response) => (response.ok ? response.json() : null))
    .then((data: { videos?: { showcase?: MarketingItem[] } } | null) => data?.videos?.showcase ?? []).catch(() => []);
  return marketing;
}

export function useExamples(): Example[] | null {
  const showcase = useShowcase();
  const [items, setItems] = useState<MarketingItem[] | null>(null);
  useEffect(() => { let live = true; void loadMarketing().then((value) => { if (live) setItems(value); }); return () => { live = false; }; }, []);
  return useMemo(() => {
    if (items === null) return null;
    const owner: Example[] = items.filter((item) => item.url && item.feature && FROM_FEATURE[item.feature]).map((item) => ({
      id: item.id, url: item.url!, poster: item.posterUrl, caption: (item.caption || item.overlayText || '').trim(),
      kind: item.kind === 'image' ? 'image' : 'video', category: FROM_FEATURE[item.feature!],
    }));
    const made: Example[] = FROM_SHOWCASE.filter(([id]) => showcase[id]).map(([id, category, caption]) => ({ id: `made-${id}`, url: showcase[id], poster: null, caption, kind: 'image', category }));
    return [...owner, ...made];
  }, [items, showcase]);
}

function Tile({ example, onOpen }: { example: Example; onOpen: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  return (
    <button className={`ex-tile ex-tile--${example.kind}`} onClick={onOpen}
      onMouseEnter={() => { void video.current?.play().catch(() => undefined); }}
      onMouseLeave={() => { if (video.current) { video.current.pause(); video.current.currentTime = 0; } }}
      onFocus={() => { void video.current?.play().catch(() => undefined); }}
      onBlur={() => video.current?.pause()}
      aria-label={example.caption || t(LABEL[example.category])}>
      {example.kind === 'video'
        ? <video ref={video} src={example.url} poster={example.poster ?? undefined} muted loop playsInline preload="metadata" />
        : <img src={example.url} alt={example.caption} loading="lazy" decoding="async" />}
      {example.kind === 'video' && <span className="ex-tile__play" aria-hidden><IconPlay size={14} /></span>}
      <span className="ex-tile__info">
        <span className="ex-tile__cat">{t(LABEL[example.category])}</span>
        {example.caption && <span className="ex-tile__cap">{example.caption}</span>}
      </span>
    </button>
  );
}

function ExampleView({ example, onClose }: { example: Example; onClose: () => void }) {
  useT();
  return (
    <Modal onClose={onClose} wide label={example.caption || t(LABEL[example.category])} className="ex-view">
      <div className="ex-view__grid">
        <div className={`ex-view__media ex-view__media--${example.kind}`}>
          {example.kind === 'video'
            ? <video src={example.url} poster={example.poster ?? undefined} controls autoPlay muted loop playsInline />
            : <img src={example.url} alt={example.caption} />}
        </div>
        <div className="ex-view__side">
          <span className="ex-view__cat">{t(LABEL[example.category])}</span>
          <h2 className="ex-view__title">{example.caption || t(LABEL[example.category])}</h2>
          <p className="muted">{t('exMadeWith')}</p>
          <button className="btn btn--primary btn--block" data-autofocus onClick={() => { onClose(); const link = toolFor(example); openTool(link.tool, link.values); }}>{t('exMakeOne')} <IconArrowRight size={16} /></button>
          <a className="btn btn--line btn--block" href={`${example.url}${example.url.includes('?') ? '&' : '?'}download=1`} download>{t('download')}</a>
        </div>
      </div>
    </Modal>
  );
}

export function ExamplesPage() {
  useT();
  const examples = useExamples();
  const admin = useStore((s) => Boolean(s.me?.user?.isAdmin));
  const [filter, setFilter] = useState<'all' | 'videos' | 'images' | Category>('all');
  const [open, setOpen] = useState<Example | null>(null);
  const categories = useMemo(() => [...new Set((examples ?? []).map((item) => item.category))], [examples]);
  const shown = (examples ?? []).filter((item) => filter === 'all' || (filter === 'videos' ? item.kind === 'video' : filter === 'images' ? item.kind === 'image' : item.category === filter));
  const hasVideos = (examples ?? []).some((item) => item.kind === 'video');
  const hasImages = (examples ?? []).some((item) => item.kind === 'image');
  const chips: Array<['all' | 'videos' | 'images' | Category, string]> = [
    ['all', t('filesAll')],
    ...(hasVideos && hasImages ? [['videos', t('exVideos')] as ['videos', string], ['images', t('exImages')] as ['images', string]] : []),
    // "Video" and "Image" would repeat the two chips before them.
    ...categories.filter((category) => !(hasVideos && hasImages && (category === 'video' || category === 'photo'))).map((category) => [category, t(LABEL[category])] as [Category, string]),
  ];
  return (
    <div className="page page--examples">
      <div className="page__inner page__inner--wide">
        <header className="ex-head">
          <div>
            <h1>{t('examples')}</h1>
            <p>{t('exSub')}</p>
          </div>
          {admin && <a className="btn btn--line btn--sm" href="/admin/landing">{t('exManage')}</a>}
        </header>
        {examples && examples.length > 0 && (
          <div className="ex-chips" role="tablist">
            {chips.map(([id, label]) => <button key={id} role="tab" aria-selected={filter === id} className="files-tab" onClick={() => setFilter(id)}>{label}</button>)}
          </div>
        )}
        {examples === null ? (
          <div className="ex-grid">{Array.from({ length: 9 }, (_, index) => <div key={index} className="ex-tile ex-tile--loading" style={{ height: [260, 340, 200][index % 3] }} />)}</div>
        ) : examples.length === 0 ? (
          <div className="ex-empty">
            <p>{t('exEmpty')}</p>
            <div className="ex-empty__actions">
              <button className="btn btn--primary" onClick={() => startWith('')}>{t('startFree')}</button>
              <button className="btn btn--line" onClick={() => openPage('features')}>{t('features')}</button>
              {admin && <a className="btn btn--line" href="/admin/landing">{t('exManage')}</a>}
            </div>
          </div>
        ) : (
          <div className="ex-grid">{shown.map((example) => <Tile key={example.id} example={example} onOpen={() => setOpen(example)} />)}</div>
        )}
      </div>
      {open && <ExampleView example={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
