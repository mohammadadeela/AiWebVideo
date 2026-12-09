import { useEffect, useRef, type ReactNode } from 'react';
import { IconClose } from '../icons';
import { t } from '../i18n';

/** One modal style for everything (a bottom sheet on phones). Esc and the backdrop close it; focus stays inside. */
export function Modal({ onClose, children, wide = false, label, className = '', preparing }: { onClose: () => void; children: ReactNode; wide?: boolean; label: string; className?: string; preparing?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // The window must set up its focus once, when it opens — never again while the person types. Were this effect to
  // depend on onClose (a new function on every render of the page behind it), every letter typed would send the
  // cursor out of the field and back: on a phone the keyboard drops and the page jumps after each letter.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const node = ref.current;
    const focusables = () => Array.from(node?.querySelectorAll<HTMLElement>('button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])') ?? []).filter((el) => !el.hasAttribute('disabled'));
    // preventScroll: the browser must not drag the page to the field; the window is already where the person looks.
    (node?.querySelector<HTMLElement>('[data-autofocus]') ?? focusables()[1] ?? focusables()[0])?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopPropagation(); close.current(); }
      if (event.key === 'Tab') {
        const list = focusables();
        if (!list.length) return;
        const first = list[0];
        const last = list[list.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = overflow;
      // Back to whatever the person was on before, if it is still there.
      if (previous?.isConnected) previous.focus?.({ preventScroll: true });
    };
  }, []);
  return (
    <div className={`modal-backdrop${preparing ? ' modal-backdrop--preparing' : ''}`} onMouseDown={(event) => { if (event.target === event.currentTarget) close.current(); }}>
      {/* While something essential loads (the payment fields), only a small status shows; the window appears complete. */}
      {preparing && <div className="modal-preparing" role="status">{preparing}</div>}
      <div ref={ref} className={`modal ${wide ? 'modal--wide' : ''} ${className}`} role="dialog" aria-modal="true" aria-label={label} aria-hidden={preparing ? true : undefined}>
        <button className="icon-btn modal__close" onClick={onClose} aria-label={t('close')}><IconClose /></button>
        {children}
      </div>
    </div>
  );
}
