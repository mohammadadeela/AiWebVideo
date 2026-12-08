import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

/** A small popover menu: one style, keyboard friendly, closes on outside click and Esc. */
export function useMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent | TouchEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLElement>('.menu__item')?.focus();
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return { open, setOpen, ref };
}

export function Menu({ children, style, className = '' }: { children: ReactNode; style?: CSSProperties; className?: string }) {
  return (
    <div className={`menu ${className}`.trim()} role="menu" style={style}
      onKeyDown={(event) => {
        const items = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.menu__item'));
        const index = items.indexOf(document.activeElement as HTMLElement);
        if (event.key === 'ArrowDown') { event.preventDefault(); items[(index + 1) % items.length]?.focus(); }
        if (event.key === 'ArrowUp') { event.preventDefault(); items[(index - 1 + items.length) % items.length]?.focus(); }
      }}>
      {children}
    </div>
  );
}

export function MenuItem({ children, onClick, danger = false }: { children: ReactNode; onClick: () => void; danger?: boolean }) {
  return <button role="menuitem" className={`menu__item ${danger ? 'menu__item--danger' : ''}`} onClick={onClick}>{children}</button>;
}
