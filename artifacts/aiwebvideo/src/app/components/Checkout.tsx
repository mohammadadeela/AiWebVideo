import { useEffect, useRef, useState } from 'react';
import { Modal } from './Modal';
import { api, ApiError, type Catalog, type CheckoutConfig } from '../api';
import { closeModal, getState, openModal, paymentDone, useStore } from '../store';
import { t, useT } from '../i18n';
import { IconCheck, IconLock } from '../icons';

/**
 * The in-page checkout. Card fields (PayPal's hosted fields, so card numbers never touch this site) and the PayPal
 * button (approved in PayPal's own small window) sit in one Linklest window over the chat: nobody is sent away to a
 * PayPal page, and the price on the button is the price charged. Plans renew monthly; top-ups are one-time.
 */

interface HostedField { render(target: string | HTMLElement): Promise<void> | void }
interface CardFieldsInstance {
  isEligible(): boolean;
  NameField(options?: Record<string, unknown>): HostedField;
  NumberField(options?: Record<string, unknown>): HostedField;
  ExpiryField(options?: Record<string, unknown>): HostedField;
  CVVField(options?: Record<string, unknown>): HostedField;
  submit(): Promise<void>;
}
interface ButtonsInstance { isEligible(): boolean; render(target: HTMLElement): Promise<void>; close?(): Promise<void> }
interface PayPalNamespace {
  Buttons(options: Record<string, unknown>): ButtonsInstance;
  CardFields?(options: Record<string, unknown>): CardFieldsInstance;
  FUNDING?: { PAYPAL?: string; CARD?: string };
}

const loaded = new Map<string, Promise<PayPalNamespace>>();

/** Load PayPal's script once per mode. One-time payments and subscriptions need different script settings, so each
 * gets its own namespace and both can live on the page. */
function loadPayPal(config: CheckoutConfig, mode: 'pay' | 'subscribe'): Promise<PayPalNamespace> {
  const namespace = mode === 'pay' ? 'linklestPay' : 'linklestSubscribe';
  const key = `${namespace}:${config.environment}:${config.clientId}`;
  const existing = loaded.get(key);
  if (existing) return existing;
  const params = new URLSearchParams({ 'client-id': config.clientId ?? '', currency: 'USD' });
  if (mode === 'pay') { params.set('intent', 'capture'); params.set('components', 'buttons,card-fields'); }
  else { params.set('intent', 'subscription'); params.set('vault', 'true'); params.set('components', 'buttons'); }
  const promise = new Promise<PayPalNamespace>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `${config.sdkBase}/sdk/js?${params.toString()}`;
    script.async = true;
    script.setAttribute('data-namespace', namespace);
    script.setAttribute('data-page-type', 'checkout');
    script.onload = () => {
      const sdk = (window as unknown as Record<string, PayPalNamespace | undefined>)[namespace];
      if (sdk) resolve(sdk); else reject(new Error('sdk'));
    };
    script.onerror = () => { loaded.delete(key); script.remove(); reject(new Error('sdk')); };
    document.head.appendChild(script);
  });
  loaded.set(key, promise);
  return promise;
}

function dark(): boolean {
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

function fieldStyle() {
  const ink = dark() ? '#f2f2f2' : '#0d0d0d';
  return {
    input: { color: ink, background: 'transparent', border: '0', 'box-shadow': 'none', 'font-size': '16px', 'font-family': 'Inter, system-ui, sans-serif', padding: '0 14px', height: '48px', outline: 'none' },
    ':focus': { color: ink, border: '0', 'box-shadow': 'none', outline: 'none' },
    '.invalid': { color: '#e5484d' },
    '.valid': { color: ink },
  };
}

function message(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'ALREADY_SUBSCRIBED') return t('payAlreadySubscribed');
    if (error.code === 'RATE_LIMITED') return t('payTooMany');
    if (error.code === 'CARD_PAYMENT_FAILED') return t('payCardDeclined');
    if (error.code === 'PAYMENT_NOT_COMPLETED' || error.code.startsWith('PAYMENT_')) return t('payNotFinished');
    if (error.code === 'NETWORK') return t('errNetwork');
  }
  const raw = error instanceof Error ? error.message : String(error ?? '');
  if (/window closed|popup close|cancel/i.test(raw)) return t('payClosed');
  return t('payFailed');
}

type Phase = 'loading' | 'ready' | 'paying' | 'done' | 'error' | 'unavailable';

export function CheckoutModal({ product }: { product: string }) {
  useT();
  const me = useStore((s) => s.me);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [cardReady, setCardReady] = useState(false);
  const [paypalReady, setPaypalReady] = useState(false);
  const cardRef = useRef<CardFieldsInstance | null>(null);
  const paypalBox = useRef<HTMLDivElement>(null);
  const before = useRef(me?.credits ?? 0);

  const plan = catalog?.plans.find((item) => item.id === product) ?? null;
  const topup = catalog?.topups.find((item) => item.id === product) ?? null;
  const monthly = Boolean(plan);
  const price = plan?.price ?? topup?.price ?? 0;
  const credits = plan?.credits ?? topup?.credits ?? 0;

  const finish = () => {
    setPhase('done');
    setTimeout(() => paymentDone(before.current), 700);
  };
  const fail = (value: unknown) => { setError(message(value)); setPhase('error'); };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [list, config] = await Promise.all([api.plans(), api.checkoutConfig()]);
        if (cancelled) return;
        setCatalog(list);
        const isPlan = list.plans.some((item) => item.id === product);
        if (!list.plans.some((item) => item.id === product) && !list.topups.some((item) => item.id === product)) { closeModal(); return; }
        if (!config.configured || !config.clientId) { setPhase('unavailable'); return; }
        setPhase('ready');

        // Card fields: one-time payments, and monthly plans when the merchant account can keep a card on file.
        const cardsForThis = config.advancedCardsEnabled && (!isPlan || config.vaultEnabled);
        const paySdk = cardsForThis || !isPlan ? await loadPayPal(config, 'pay') : null;
        if (cancelled) return;
        if (cardsForThis && paySdk?.CardFields) {
          const fields = paySdk.CardFields({
            style: fieldStyle(),
            createOrder: async () => {
              const order = isPlan ? await api.planCardOrder(product) : await api.topupOrder(product, 'card');
              return order.orderId;
            },
            onApprove: async ({ orderID }: { orderID: string }) => {
              try {
                setPhase('paying');
                if (isPlan) await api.capturePlanCardOrder(orderID); else await api.captureOrder(orderID);
                finish();
              } catch (captureError) { fail(captureError); }
            },
            onCancel: () => { setPhase('ready'); setError(t('payClosed')); },
            onError: (cardError: unknown) => fail(cardError),
          });
          if (fields.isEligible()) {
            cardRef.current = fields;
            await Promise.all([
              Promise.resolve(fields.NameField({ placeholder: t('payNameOnCard') }).render('#lk-card-name')),
              Promise.resolve(fields.NumberField({ placeholder: '1234 5678 9012 3456' }).render('#lk-card-number')),
              Promise.resolve(fields.ExpiryField({ placeholder: 'MM / YY' }).render('#lk-card-expiry')),
              Promise.resolve(fields.CVVField({ placeholder: 'CVV' }).render('#lk-card-cvv')),
            ]);
            if (!cancelled) setCardReady(true);
          }
        }

        // The PayPal button. When our card fields are not available, PayPal's own button row also offers a card.
        const onlyPayPal = Boolean(cardRef.current);
        const style = { layout: 'vertical', shape: 'pill', height: 46, label: isPlan ? 'subscribe' : 'pay', color: dark() ? 'white' : 'black', tagline: false };
        let buttons: ButtonsInstance;
        if (isPlan) {
          const subSdk = await loadPayPal(config, 'subscribe');
          if (cancelled) return;
          buttons = subSdk.Buttons({
            style,
            ...(onlyPayPal && subSdk.FUNDING?.PAYPAL ? { fundingSource: subSdk.FUNDING.PAYPAL } : {}),
            createSubscription: async () => (await api.planSubscription(product)).subscriptionId,
            onApprove: async ({ subscriptionID }: { subscriptionID: string }) => {
              try { setPhase('paying'); await api.confirmSubscription(subscriptionID); finish(); }
              catch (confirmError) { fail(confirmError); }
            },
            onCancel: () => { setPhase('ready'); setError(t('payClosed')); },
            onError: (buttonError: unknown) => fail(buttonError),
          });
        } else {
          const sdk = paySdk ?? await loadPayPal(config, 'pay');
          if (cancelled) return;
          buttons = sdk.Buttons({
            style,
            ...(onlyPayPal && sdk.FUNDING?.PAYPAL ? { fundingSource: sdk.FUNDING.PAYPAL } : {}),
            createOrder: async () => (await api.topupOrder(product, 'paypal')).orderId,
            onApprove: async ({ orderID }: { orderID: string }) => {
              try { setPhase('paying'); await api.captureOrder(orderID); finish(); }
              catch (captureError) { fail(captureError); }
            },
            onCancel: () => { setPhase('ready'); setError(t('payClosed')); },
            onError: (buttonError: unknown) => fail(buttonError),
          });
        }
        if (paypalBox.current && buttons.isEligible()) {
          await buttons.render(paypalBox.current);
          if (!cancelled) setPaypalReady(true);
        }
        if (!cancelled && !cardRef.current && !buttons.isEligible()) setPhase('unavailable');
      } catch (loadError) {
        if (!cancelled) {
          if (loadError instanceof ApiError && loadError.status === 401) { closeModal(); openModal({ type: 'auth', reason: 'login' }); return; }
          setError(message(loadError));
          setPhase('unavailable');
        }
      }
    })();
    return () => { cancelled = true; };
  }, [product]);

  const payByCard = async () => {
    if (!cardRef.current || phase === 'paying') return;
    setError('');
    setPhase('paying');
    try { await cardRef.current.submit(); }
    catch (submitError) {
      // Field problems (empty or invalid) come back here before anything is charged.
      setPhase('ready');
      setError(/invalid|INVALID|empty/i.test(String((submitError as Error)?.message ?? submitError)) ? t('payCheckCard') : message(submitError));
    }
  };

  const money = `$${price.toFixed(2)}`;
  const busy = phase === 'paying' || phase === 'done';
  return (
    <Modal onClose={() => { if (!busy) closeModal(); }} label={t('checkout')}>
      <div className="checkout">
        <button className="link checkout__back" onClick={() => openModal({ type: 'upgrade', topup: Boolean(topup) })} disabled={busy}>← {t('allOptions')}</button>
        <div className="checkout__summary">
          <div className="checkout__what">
            <span className="checkout__kind">{plan ? t('planMonthly', { name: plan.name }) : t('topUpOnce')}</span>
            <strong className="checkout__credits">{t('credits', { n: credits.toLocaleString('en-US') })}</strong>
            <span className="checkout__sub">{plan ? t('everyMonth') : t('addedNow')}</span>
          </div>
          <div className="checkout__price">{catalog ? money : '—'}<small>{monthly ? t('perMonth') : ''}</small></div>
        </div>

        {phase === 'done' ? (
          <div className="checkout__done" role="status"><span className="checkout__tick"><IconCheck size={22} /></span>{t('paymentDone')}</div>
        ) : phase === 'unavailable' ? (
          <div className="checkout__error" role="alert">{error || t('payUnavailable')}</div>
        ) : (
          <>
            <div className={`checkout__card${cardReady ? '' : ' checkout__card--hidden'}`} aria-hidden={!cardReady}>
              <div className="field-shell" id="lk-card-name" />
              <div className="field-shell" id="lk-card-number" />
              <div className="checkout__row">
                <div className="field-shell" id="lk-card-expiry" />
                <div className="field-shell" id="lk-card-cvv" />
              </div>
              <button className="btn btn--primary btn--block btn--lg" onClick={() => void payByCard()} disabled={busy || !catalog}>
                <IconLock size={16} />{phase === 'paying' ? t('paying') : monthly ? t('subscribeFor', { price: money }) : t('payAmount', { price: money })}
              </button>
              <div className="checkout__or"><span>{t('or')}</span></div>
            </div>
            {phase === 'loading' && <div className="checkout__loading"><span className="spinner" />{t('payLoading')}</div>}
            <div ref={paypalBox} className={`checkout__paypal${paypalReady ? '' : ' checkout__paypal--loading'}`} />
            {error && <div className="checkout__error" role="alert">{error}</div>}
          </>
        )}

        <ul className="checkout__trust">
          <li><IconLock size={14} />{t('paySecure')}</li>
          <li><IconCheck size={14} />{monthly ? t('payCancelAnytime') : t('payOneTime')}</li>
        </ul>
        {getState().me?.user && <p className="checkout__email">{t('receiptTo', { email: getState().me!.user!.email })}</p>}
      </div>
    </Modal>
  );
}
