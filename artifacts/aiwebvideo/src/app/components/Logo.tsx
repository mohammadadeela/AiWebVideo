/**
 * The Linklest mark: a link (the open bracket) and a play button, on a soft square — paste a link, get a video.
 * Dark theme: lime square, dark glyph. Light theme: ink square, lime glyph (lime is too light on white).
 * `thinking` turns it into the thinking indicator: the play nudges forward and the link breathes (reduced motion: still).
 */
const TILE = 'M32 0C55 0 64 9 64 32S55 64 32 64 0 55 0 32 9 0 32 0Z';
const LINK = 'M29 17.7L25.5 17.7A14.3 14.3 0 0 0 25.5 46.3L29 46.3A3.3 3.3 0 0 0 29 39.7L25.5 39.7A7.7 7.7 0 0 1 25.5 24.3L29 24.3A3.3 3.3 0 0 0 29 17.7Z';
const PLAY = 'M39.77 23.77L49.31 30.08Q52.20 32.00 49.31 33.92L39.77 40.23Q36.20 42.60 36.20 38.32L36.20 25.68Q36.20 21.40 39.77 23.77Z';

export function Mark({ size = 28, thinking = false, className = '' }: { size?: number; thinking?: boolean; tile?: boolean; className?: string }) {
  return (
    <svg className={`mark ${thinking ? 'mark--thinking' : ''} ${className}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path className="mark__tile" d={TILE} />
      <path className="mark__link" d={LINK} />
      <path className="mark__play" d={PLAY} />
    </svg>
  );
}

/** The mark and the lowercase name, as on the brand sheet. */
export function Wordmark({ size = 22 }: { size?: number }) {
  return (
    <span className="wordmark" style={{ fontSize: size * 0.9 }}>
      <Mark size={size} />
      <span>linklest</span>
    </span>
  );
}
