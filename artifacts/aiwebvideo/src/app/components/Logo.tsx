/**
 * The Linklest mark: one chain link with a play window — a link that becomes a video. Flat, one colour.
 * `thinking` turns it into the thinking indicator: the link swings and its window fills (respects reduced motion).
 */
const MARK = 'M51.45 33.06A14.5 14.5 0 0 0 30.94 12.55L12.55 30.94A14.5 14.5 0 0 0 33.06 51.45ZM31.15 23.81L40.96 29.78Q44.60 32.00 40.96 34.22L31.15 40.19Q27.20 42.60 27.20 37.97L27.20 26.03Q27.20 21.40 31.15 23.81Z';
const WINDOW = 'M31.15 23.81L40.96 29.78Q44.60 32.00 40.96 34.22L31.15 40.19Q27.20 42.60 27.20 37.97L27.20 26.03Q27.20 21.40 31.15 23.81Z';

export function Mark({ size = 28, thinking = false, tile = false, className = '' }: { size?: number; thinking?: boolean; tile?: boolean; className?: string }) {
  if (tile) {
    return (
      <svg className={`mark mark--tile ${thinking ? 'mark--thinking' : ''} ${className}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
        <rect width="64" height="64" rx="15" fill="var(--accent)" />
        <g transform="translate(32 32) scale(.78) translate(-32 -32)">
          <path className="mark__link" d={MARK} fill="#fff" fillRule="evenodd" />
          <path className="mark__fill" d={WINDOW} fill="#fff" />
        </g>
      </svg>
    );
  }
  return (
    <svg className={`mark ${thinking ? 'mark--thinking' : ''} ${className}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path className="mark__link" d={MARK} fill="var(--accent)" fillRule="evenodd" />
      <path className="mark__fill" d={WINDOW} fill="var(--accent)" />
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
