import { useRef, useState, type FormEvent } from 'react';
import { Modal } from './Modal';
import { Mark } from './Logo';
import { t, useT } from '../i18n';
import { api, ApiError } from '../api';
import { afterSignIn, closeModal, forgetToolRun, openModal, useStore } from '../store';
import { googleAvailable, signInWithGoogle } from '../google';

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z" />
      <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.6 10.7l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}

/** Sign up and log in are the same thing: Google, or an emailed 6-digit code. The chat continues afterwards. */
export function AuthModal() {
  useT();
  const modal = useStore((s) => s.modal);
  const starter = useStore((s) => s.me?.starterCredits ?? 0);
  const [step, setStep] = useState<'start' | 'code'>('start');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reason = modal?.type === 'auth' ? modal.reason : undefined;

  const friendly = (err: unknown) => {
    if (err instanceof ApiError) {
      if (err.code === 'CODE_INVALID') return t('errCode');
      if (err.code === 'RATE_LIMITED') return t('errLimit');
      if (err.code === 'NETWORK') return t('errNetwork');
      return err.message && err.message !== 'error' ? err.message : t('errGeneric');
    }
    return t('errGeneric');
  };

  const google = async () => {
    setBusy(true);
    setError('');
    try {
      await signInWithGoogle();
      closeModal();
      await afterSignIn();
    } catch (err) {
      const code = (err as { code?: string }).code ?? '';
      if (!/popup-closed|cancelled-popup/.test(code)) setError(friendly(err));
    } finally {
      setBusy(false);
    }
  };

  // The code box opens at once; the request runs behind it (the server answers before the email is even sent).
  const requestCode = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return;
    setError('');
    setStep('code');
    setCode('');
    try {
      await api.requestCode(email.trim());
    } catch (err) {
      setStep('start');
      setError(friendly(err));
    }
  };

  const verifying = useRef(false);
  const verify = async (value: string) => {
    if (verifying.current) return; // typing the 6th digit and pressing Verify must not send it twice
    verifying.current = true;
    setBusy(true);
    setError('');
    try {
      await api.verifyCode(email.trim(), value);
      closeModal(); // the window goes away the moment the code is accepted
      await afterSignIn();
    } catch (err) {
      setError(friendly(err));
      setCode('');
      setBusy(false);
    } finally {
      verifying.current = false;
    }
  };

  return (
    <Modal onClose={() => { forgetToolRun(); closeModal(); }} label={t('welcome')}>
      <div style={{ display: 'grid', placeItems: 'center', marginTop: 6 }}><Mark size={40} tile /></div>
      {step === 'start' ? (
        <>
          <h2 className="modal__title">{reason === 'login' ? t('welcome') : t('signupTitle')}</h2>
          {reason !== 'login' && starter > 0 && <p className="modal__sub">{t('signupBody', { n: starter })}</p>}
          <div className="stack">
            {googleAvailable && (
              <>
                <button className="btn btn--line btn--block" onClick={google} disabled={busy}><GoogleG />{t('google')}</button>
                <div className="or">{t('or')}</div>
              </>
            )}
            <form className="stack" onSubmit={requestCode}>
              {/* A phone must not capitalize or "correct" an address, and Go must send the form. */}
              <input className="field" type="email" inputMode="email" autoComplete="email" placeholder={t('email')} aria-label={t('email')}
                autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" dir="ltr"
                value={email} onChange={(e) => setEmail(e.target.value)} data-autofocus={googleAvailable ? undefined : true} required />
              <button className="btn btn--primary btn--block" type="submit" disabled={busy}>{t('emailCode')}</button>
            </form>
          </div>
        </>
      ) : (
        <>
          <h2 className="modal__title">{t('code')}</h2>
          <p className="modal__sub">{t('codeSent', { email: email.trim() })}</p>
          <div className="stack">
            <input className="field field--code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-label={t('code')} data-autofocus
              autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="done" dir="ltr" pattern="[0-9]*"
              value={code} disabled={busy}
              onChange={(e) => {
                const value = e.target.value.replace(/\D/g, '').slice(0, 6);
                setCode(value);
                if (value.length === 6) void verify(value);
              }} />
            <button className="btn btn--primary btn--block" disabled={busy || code.length !== 6} onClick={() => verify(code)}>{t('verify')}</button>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <button className="btn btn--ghost btn--sm" onClick={() => { setStep('start'); setError(''); }}>{t('changeEmail')}</button>
              <button className="btn btn--ghost btn--sm" onClick={() => requestCode()} disabled={busy}>{t('resend')}</button>
            </div>
          </div>
        </>
      )}
      <p className="form-error" role="alert">{error}</p>
      <p className="fine">
        {t('agree', { terms: '\u0001', privacy: '\u0002' }).split(/(\u0001|\u0002)/).map((part, index) =>
          part === '\u0001' ? <button key={index} className="link" onClick={() => openModal({ type: 'legal', id: 'terms' })}>{t('terms')}</button>
            : part === '\u0002' ? <button key={index} className="link" onClick={() => openModal({ type: 'legal', id: 'privacy' })}>{t('privacy')}</button>
              : <span key={index}>{part}</span>)}
      </p>
    </Modal>
  );
}
