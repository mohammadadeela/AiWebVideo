/**
 * The Linklest mark: an "L" (the link) holding a play triangle (the video). `thinking` turns it into the thinking
 * indicator: the L draws itself and the play pulses. Respects prefers-reduced-motion (CSS).
 */
export function Mark({ size = 28, thinking = false, tile = false, className = '' }: { size?: number; thinking?: boolean; tile?: boolean; className?: string }) {
  if (tile) {
    return (
      <svg className={`mark mark--tile ${className}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
        <path d="M32 0C55 0 64 9 64 32S55 64 32 64 0 55 0 32 9 0 32 0Z" fill="var(--accent)" />
        <path d="M22 14V39a10 10 0 0 0 10 10H47" fill="none" stroke="#fff" strokeWidth="8" strokeLinecap="round" />
        <path d="M33 20.5 46.5 28.5 33 36.5Z" fill="#fff" stroke="#fff" strokeWidth="4.5" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg className={`mark ${thinking ? 'mark--thinking' : ''} ${className}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path className="mark__l" d="M14 6V40a14 14 0 0 0 14 14H56" fill="none" stroke="var(--accent)" strokeWidth="10" strokeLinecap="round" pathLength={100} />
      <path className="mark__play" d="M30 14 50 26 30 38Z" fill="var(--accent)" stroke="var(--accent)" strokeWidth="6" strokeLinejoin="round" />
    </svg>
  );
}

export function Wordmark({ size = 22 }: { size?: number }) {
  return (
    <span className="wordmark" style={{ fontSize: size * 0.82 }}>
      <Mark size={size} tile />
      <span>Linklest</span>
    </span>
  );
}
