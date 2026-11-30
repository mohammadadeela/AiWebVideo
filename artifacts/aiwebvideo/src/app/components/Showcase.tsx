import { useEffect, useState, type CSSProperties } from 'react';
import type { Feature } from '../features';

/*
 * Real pictures on the Features page, made by Linklest's own image model on the server (see showcase.ts there):
 * each "after" was made from its "before", the way a customer's request is. No drawings and no looping motion; the
 * only movement is the before/after handle, which follows the visitor's hand.
 */

type Images = Record<string, string>;
let cache: Promise<Images> | null = null;

export function useShowcase(): Images {
  const [images, setImages] = useState<Images>({});
  useEffect(() => {
    cache ??= fetch('/api/showcase').then((response) => (response.ok ? response.json() : { images: {} })).then((data: { images?: Images }) => data.images ?? {}).catch(() => ({}));
    let live = true;
    void cache.then((value) => { if (live) setImages(value); });
    return () => { live = false; };
  }, []);
  return images;
}

/** One picture with a plain caption. While a picture is still being made, a quiet tile holds its place. */
function Shot({ src, caption, ratio, made = false, style }: { src?: string; caption: string; ratio: string; made?: boolean; style?: CSSProperties }) {
  const [broken, setBroken] = useState(false);
  return (
    <figure className="shot" style={{ aspectRatio: ratio, ...style }}>
      {src && !broken ? <img src={src} alt={caption} loading="lazy" decoding="async" onError={() => setBroken(true)} /> : <span className="shot__wait" />}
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
  switch (id) {
    case 'video':
      return (
        <div className="sc sc--video">
          <div className="sc-phone">
            <Shot src={images['video-frame']} caption="15s · 9:16" ratio="9 / 16" made />
            <p className="sc-phone__caption">I walked 20,000 steps in these</p>
          </div>
          <div className="sc-note">
            <span className="sc-chip">allbirds.com/products/tree-runners</span>
            <span className="sc-note__text">One link in, a vertical video out: hook, scenes, voiceover and captions.</span>
          </div>
        </div>
      );
    case 'product':
      return (
        <div className="sc sc--product">
          <Shot src={images['product-photo']} caption="Your photo" ratio="1 / 1" />
          <Shot src={images['product-ad']} caption="Ad" ratio="4 / 5" made />
          <Shot src={images['product-lifestyle']} caption="Lifestyle" ratio="4 / 5" made />
        </div>
      );
    case 'interior':
      return <div className="sc sc--interior"><BeforeAfter before={images['room-before']} after={images['room-after']} /></div>;
    case 'architecture':
      return (
        <div className="sc sc--pair">
          <Shot src={images['floor-plan']} caption="Your floor plan" ratio="4 / 3" />
          <Shot src={images['plan-render']} caption="3D render" ratio="4 / 3" made />
        </div>
      );
    case 'realestate':
      return (
        <div className="sc sc--estate">
          <Shot src={images['estate-front']} caption="Exterior" ratio="16 / 9" made />
          <Shot src={images['estate-living']} caption="Living room" ratio="16 / 9" made />
          <Shot src={images['estate-bedroom']} caption="Bedroom" ratio="16 / 9" made />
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
        <Shot src={images['video-frame']} caption="Video · 15s" ratio="9 / 16" made />
        <Shot src={images['product-ad']} caption="Ad photo" ratio="4 / 5" made />
        <Shot src={images['room-after']} caption="Room redesign" ratio="4 / 5" made />
      </div>
    </div>
  );
}
