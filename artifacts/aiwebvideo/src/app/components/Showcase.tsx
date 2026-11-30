import { useEffect, useState, type CSSProperties } from 'react';
import type { Feature } from '../features';

/*
 * Real pictures on the Features page, made by Linklest's own image model on the server (see showcase.ts there):
 * each "after" was made from its "before", the way a customer's request is. No drawings and no looping motion; the
 * only movement is the before/after handle, which follows the visitor's hand.
 */

type Images = Record<string, string>;
let cache: Promise<Images> | null = null;

/*
 * Until the server has made its own pictures (a few minutes after a deploy), real photos from Unsplash and Pexels
 * (free to use under their licenses) fill each spot. They are shown as photos of the kind of thing each feature is
 * for, never labelled as something Linklest made; the before/after compare appears only with Linklest's own pair.
 */
const unsplash = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1400&q=80`;
const STOCK: Record<string, { src: string; caption: string }> = {
  'video-frame': { src: unsplash('photo-1547053295-bb530ab5af2c'), caption: 'Street style' },
  'product-photo': { src: unsplash('photo-1634671494478-18ae96453241'), caption: 'Shoes' },
  'product-ad': { src: unsplash('photo-1631050165423-3f29788b977b'), caption: 'Skincare' },
  'product-lifestyle': { src: unsplash('photo-1547053295-bb530ab5af2c'), caption: 'Sneakers' },
  'room-before': { src: unsplash('photo-1709746837880-f96b4f588ce5'), caption: 'Scandinavian' },
  'room-after': { src: unsplash('photo-1777613359399-d13a513aa571'), caption: 'Japandi' },
  'floor-plan': { src: 'https://images.pexels.com/photos/4458205/pexels-photo-4458205.jpeg?auto=compress&cs=tinysrgb&w=1400', caption: 'Floor plan' },
  'plan-render': { src: unsplash('photo-1757361653037-dbf0d0a820ae'), caption: 'Modern villa' },
  'estate-front': { src: unsplash('photo-1754962850942-5700d2939917'), caption: 'Exterior' },
  'estate-living': { src: unsplash('photo-1740446568969-59d25b4802c0'), caption: 'Living room' },
  'estate-bedroom': { src: unsplash('photo-1600054648630-e10e710825f6'), caption: 'Bedroom' },
};

/** Linklest's own picture when it exists (with its caption), otherwise the real photo for that spot. */
function pick(images: Images, id: string, caption: string): { src?: string; caption: string; made: boolean } {
  if (images[id]) return { src: images[id], caption, made: true };
  const stock = STOCK[id];
  return stock ? { src: stock.src, caption: stock.caption, made: false } : { caption, made: false };
}

export function useShowcase(): Images {
  const [images, setImages] = useState<Images>({});
  useEffect(() => {
    cache ??= fetch('/api/showcase', { cache: 'no-store' }).then((response) => (response.ok ? response.json() : { images: {} })).then((data: { images?: Images }) => data.images ?? {}).catch(() => ({}));
    let live = true;
    void cache.then((value) => { if (live) setImages(value); });
    return () => { live = false; };
  }, []);
  return images;
}

/** One picture with a plain caption. While a picture is still being made, a quiet tile holds its place. */
function Shot({ src, caption, ratio, made = false, style }: { src?: string; caption: string; ratio: string; made?: boolean; style?: CSSProperties }) {
  // Pictures from outside sites load without sending this page's address.
  const [broken, setBroken] = useState(false);
  return (
    <figure className="shot" style={{ aspectRatio: ratio, ...style }}>
      {src && !broken ? <img src={src} alt={caption} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} /> : <span className="shot__wait" />}
      <figcaption className={`shot__cap${made ? ' shot__cap--made' : ''}`}>{caption}</figcaption>
    </figure>
  );
}

/** Before and after on one picture; drag the handle (or use the arrow keys) to compare. */
function BeforeAfter({ before, after }: { before?: string; after?: string }) {
  const [split, setSplit] = useState(50);
  return (
    <div className="compare" style={{ '--split': `${split}%` } as CSSProperties}>
      <Shot src={before} caption="Before" ratio="4 / 3" />
      <div className="compare__after"><Shot src={after} caption="After · Japandi" ratio="4 / 3" made /></div>
      <span className="compare__line" aria-hidden />
      <input className="compare__range" type="range" min={0} max={100} value={split} aria-label="Compare before and after" onChange={(event) => setSplit(Number(event.target.value))} />
    </div>
  );
}

export function FeatureVisual({ id }: { id: Feature['id'] }) {
  const images = useShowcase();
  const P = (key: string, caption: string) => pick(images, key, caption);
  switch (id) {
    case 'video': {
      const frame = P('video-frame', '15s · 9:16');
      return (
        <div className="sc sc--video">
          <div className="sc-phone">
            <Shot {...frame} ratio="9 / 16" />
            <p className="sc-phone__caption">I walked 20,000 steps in these</p>
          </div>
          <div className="sc-note">
            <span className="sc-chip">allbirds.com/products/tree-runners</span>
            <span className="sc-note__text">One link in, a vertical video out: hook, scenes, voiceover and captions.</span>
          </div>
        </div>
      );
    }
    case 'product':
      return (
        <div className="sc sc--product">
          <Shot {...P('product-photo', 'Your photo')} ratio="1 / 1" />
          <Shot {...P('product-ad', 'Ad')} ratio="4 / 5" />
          <Shot {...P('product-lifestyle', 'Lifestyle')} ratio="4 / 5" />
        </div>
      );
    case 'interior':
      return images['room-before'] && images['room-after']
        ? <div className="sc sc--interior"><BeforeAfter before={images['room-before']} after={images['room-after']} /></div>
        : (
          <div className="sc sc--pair">
            <Shot {...P('room-after', 'Japandi')} ratio="4 / 5" />
            <Shot {...P('room-before', 'Scandinavian')} ratio="4 / 5" />
          </div>
        );
    case 'architecture':
      return (
        <div className="sc sc--pair">
          <Shot {...P('floor-plan', 'Your floor plan')} ratio="4 / 3" />
          <Shot {...P('plan-render', '3D render')} ratio="4 / 3" />
        </div>
      );
    case 'realestate':
      return (
        <div className="sc sc--estate">
          <Shot {...P('estate-front', 'Exterior')} ratio="16 / 9" />
          <Shot {...P('estate-living', 'Living room')} ratio="16 / 9" />
          <Shot {...P('estate-bedroom', 'Bedroom')} ratio="16 / 9" />
        </div>
      );
    case 'sites':
      return (
        <div className="sc sc--sites">
          <div className="sc-browser">
            <div className="site-frame__bar"><i /><i /><i /><span>lucerne-shoes.linklest.site</span></div>
            <Shot {...P('estate-living', 'Your website')} ratio="16 / 10" />
          </div>
          <div className="sc-phone sc-phone--small"><Shot {...P('product-photo', 'Your app')} ratio="9 / 16" /></div>
        </div>
      );
    case 'voice':
      return (
        <div className="sc sc--voice">
          <div className="sc-card">
            <div className="sc-card__head">Hooks</div>
            <ol className="sc-hooks">
              <li>Your feet called. They want to breathe.</li>
              <li className="is-best">I walked 20,000 steps in these and forgot I had shoes on.</li>
              <li>Sneakers made from trees? Watch this.</li>
            </ol>
          </div>
          <div className="sc-card sc-card--row">
            <span className="sc-play" aria-hidden>▶</span>
            <div className="sc-voice">
              <strong>Voiceover · warm and upbeat</strong>
              <span>Light as air, made from trees. Try them today.</span>
            </div>
            <span className="sc-time">0:06</span>
          </div>
        </div>
      );
    default:
      return null;
  }
}

/** The opening picture of the Features page: one request and three real results from it. */
export function HeroShowcase() {
  const images = useShowcase();
  return (
    <div className="sc-hero">
      <div className="sc-hero__ask">
        <span className="sc-chip">allbirds.com/products/tree-runners</span>
        <span>Make a 15-second TikTok ad, product photos and a room for the shop window</span>
      </div>
      <div className="sc-hero__results">
        <Shot {...pick(images, 'video-frame', 'Video · 15s')} ratio="9 / 16" />
        <Shot {...pick(images, 'product-photo', 'Product photo')} ratio="4 / 5" />
        <Shot {...pick(images, 'room-after', 'Room redesign')} ratio="4 / 5" />
      </div>
    </div>
  );
}
