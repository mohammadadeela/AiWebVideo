import { useEffect, useRef, useState } from 'react';
import { Modal } from './Modal';
import { Mark } from './Logo';
import { api, ApiError, type Catalog, type CheckoutConfig } from '../api';
import { closeModal, openModal, paymentDone, useStore } from '../store';
import { t, useT } from '../i18n';
import { IconCheck, IconLock } from '../icons';

/**
 * The in-page checkout, laid out like the big checkouts people trust: what you buy on the left, how you pay on the
 * right, one clear Pay button. Card numbers go into PayPal's hosted fields (they never touch this site); PayPal itself
 * opens in PayPal's own small window. The window is shown only once the payment fields are ready, so nobody watches
 * it assemble. Plans renew monthly (cancel anytime in Billing); top-ups are one-time.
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
interface ButtonsInstance { isEligible(): boolean; render(target: HTMLElement): Promise<void> }
interface PayPalNamespace {
  Buttons(options: Record<string, unknown>): ButtonsInstance;
  CardFields?(options: Record<string, unknown>): CardFieldsInstance;
  FUNDING?: { PAYPAL?: string; CARD?: string };
}
interface SavedCard { id: string; brand: string; lastDigits: string; expiry: string | null }

const sdkLoads = new Map<string, Promise<PayPalNamespace>>();
let configCache: { value: CheckoutConfig; at: number } | null = null;

async function checkoutConfig(): Promise<CheckoutConfig> {
  if (configCache && Date.now() - configCache.at < 120_000) return configCache.value;
  const value = await api.checkoutConfig();
  configCache = { value, at: Date.now() };
  return value;
}

/** One-time payments and subscriptions need different PayPal script settings: each gets its own namespace. */
function loadPayPal(config: CheckoutConfig, mode: 'pay' | 'subscribe'): Promise<PayPalNamespace> {
  const namespace = mode === 'pay' ? 'linklestPay' : 'linklestSubscribe';
  const key = `${namespace}:${config.environment}:${config.clientId}`;
  const existing = sdkLoads.get(key);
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
    if (mode === 'pay' && config.userIdToken) script.setAttribute('data-user-id-token', config.userIdToken);
    script.onload = () => {
      const sdk = (window as unknown as Record<string, PayPalNamespace | undefined>)[namespace];
      if (sdk) resolve(sdk); else reject(new Error('sdk'));
    };
    script.onerror = () => { sdkLoads.delete(key); script.remove(); reject(new Error('sdk')); };
    document.head.appendChild(script);
  });
  sdkLoads.set(key, promise);
  return promise;
}

/** Warm the payment scripts while someone looks at the plans, so the checkout opens at once. Never throws. */
export function prewarmCheckout(): void {
  void checkoutConfig().then((config) => {
    if (!config.configured || !config.clientId) return;
    void loadPayPal(config, 'pay').catch(() => undefined);
    void loadPayPal(config, 'subscribe').catch(() => undefined);
  }).catch(() => undefined);
}

/** "2028-08" → "08/2028". */
export function expiryText(value: string): string {
  const [year, month] = value.split('-');
  return month && year ? `${month}/${year}` : value;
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
    if (error.code === 'PLAN_REQUIRED') return t('payPlanRequired');
    if (error.code === 'RATE_LIMITED') return t('payTooMany');
    if (error.code === 'CARD_PAYMENT_FAILED') return t('payCardDeclined');
    if (error.code === 'PAYMENT_METHOD_NOT_FOUND') return t('payCardGone');
    if (error.code === 'PAYMENT_NOT_COMPLETED' || error.code.startsWith('PAYMENT_')) return t('payNotFinished');
    if (error.code === 'NETWORK') return t('errNetwork');
  }
  const raw = error instanceof Error ? error.message : String(error ?? '');
  if (/window closed|popup close|cancel/i.test(raw)) return t('payClosed');
  return t('payFailed');
}

function brandName(brand: string): string {
  const value = brand.toUpperCase();
  if (value.includes('VISA')) return 'Visa';
  if (value.includes('MASTER')) return 'Mastercard';
  if (value.includes('AMEX') || value.includes('AMERICAN')) return 'Amex';
  if (value.includes('DISCOVER')) return 'Discover';
  return 'Card';
}

function nextMonth(): string {
  const date = new Date();
  date.setMonth(date.getMonth() + 1);
  return date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

type Phase = 'preparing' | 'ready' | 'paying' | 'done' | 'unavailable';
type Method = 'card' | 'paypal';

export function CheckoutModal({ product }: { product: string }) {
  useT();
  const me = useStore((s) => s.me);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [config, setConfig] = useState<CheckoutConfig | null>(null);
  const [phase, setPhase] = useState<Phase>('preparing');
  const [error, setError] = useState('');
  const [method, setMethod] = useState<Method>('card');
  const [cardsReady, setCardsReady] = useState(false);
  const [paypalReady, setPaypalReady] = useState(false);
  const [paypalCardReady, setPaypalCardReady] = useState(false);
  const [saved, setSaved] = useState<SavedCard[]>([]);
  const [chosen, setChosen] = useState<string>('new');
  const [saveCard, setSaveCard] = useState(true);
  const fieldsRef = useRef<CardFieldsInstance | null>(null);
  const paypalBox = useRef<HTMLDivElement>(null);
  const paypalCardBox = useRef<HTMLDivElement>(null);
  const saveRef = useRef(true);
  const before = useRef(me?.credits ?? 0);

  const plan = catalog?.plans.find((item) => item.id === product) ?? null;
  const topup = catalog?.topups.find((item) => item.id === product) ?? null;
  const monthly = Boolean(plan);
  const price = plan?.price ?? topup?.price ?? 0;
  const credits = plan?.credits ?? topup?.credits ?? 0;
  const money = `$${price.toFixed(2)}`;
  const upgradeFrom = monthly && catalog?.currentPlan && catalog.currentPlan.autoRenew && catalog.currentPlan.id !== product ? catalog.currentPlan : null;
  useEffect(() => { saveRef.current = saveCard; }, [saveCard]);

  const finish = () => {
    setPhase('done');
    setTimeout(() => paymentDone(before.current), 900);
  };
  const fail = (value: unknown) => { setError(message(value)); setPhase((current) => (current === 'preparing' ? 'unavailable' : 'ready')); };

  useEffect(() => {
    let cancelled = false;
    // Never leave anyone waiting: after 12 s the window shows whatever is ready.
    const giveUp = setTimeout(() => { if (!cancelled) setPhase((current) => (current === 'preparing' ? 'ready' : current)); }, 12_000);
    (async () => {
      try {
        const [list, settings] = await Promise.all([api.plans(), checkoutConfig()]);
        if (cancelled) return;
        setCatalog(list);
        setConfig(settings);
        const isPlan = list.plans.some((item) => item.id === product);
        if (!isPlan && !list.topups.some((item) => item.id === product)) { closeModal(); return; }
        if (!settings.configured || !settings.clientId) { setPhase('unavailable'); return; }

        const cardsHere = settings.advancedCardsEnabled && (!isPlan || settings.vaultEnabled);
        if (cardsHere && settings.vaultEnabled) {
          const cards = await api.savedCards().then((data) => data.methods).catch(() => [] as SavedCard[]);
          if (!cancelled && cards.length) { setSaved(cards); setChosen(cards[0].id); }
        }

        // 1. Our own card form (PayPal's hosted fields) with our Pay button.
        const paySdk = cardsHere || !isPlan ? await loadPayPal(settings, 'pay') : null;
        if (cancelled) return;
        if (cardsHere && paySdk?.CardFields) {
          const fields = paySdk.CardFields({
            style: fieldStyle(),
            createOrder: async () => {
              const order = isPlan
                ? await api.planCardOrderWith(product, { source: 'card' })
                : await api.topupOrderWith(product, { source: 'card', saveCard: settings.vaultEnabled && saveRef.current });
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
            fieldsRef.current = fields;
            await Promise.all([
              Promise.resolve(fields.NumberField({ placeholder: '1234 1234 1234 1234' }).render('#lk-card-number')),
              Promise.resolve(fields.ExpiryField({ placeholder: 'MM / YY' }).render('#lk-card-expiry')),
              Promise.resolve(fields.CVVField({ placeholder: 'CVC' }).render('#lk-card-cvv')),
              Promise.resolve(fields.NameField({ placeholder: t('payNameOnCard') }).render('#lk-card-name')),
            ]);
            if (!cancelled) setCardsReady(true);
          }
        }

        // 2. PayPal (and, when our card form is not available, PayPal's own card button).
        const style = { layout: 'vertical', shape: 'rect', height: 48, label: isPlan ? 'subscribe' : 'pay', color: dark() ? 'white' : 'black', tagline: false };
        const sdk = isPlan ? await loadPayPal(settings, 'subscribe') : paySdk ?? await loadPayPal(settings, 'pay');
        if (cancelled) return;
        const handlers = isPlan ? {
          createSubscription: async () => (await api.planSubscription(product)).subscriptionId,
          onApprove: async ({ subscriptionID }: { subscriptionID: string }) => {
            try { setPhase('paying'); await api.confirmSubscription(subscriptionID); finish(); }
            catch (confirmError) { fail(confirmError); }
          },
        } : {
          createOrder: async () => (await api.topupOrderWith(product, { source: 'paypal' })).orderId,
          onApprove: async ({ orderID }: { orderID: string }) => {
            try { setPhase('paying'); await api.captureOrder(orderID); finish(); }
            catch (captureError) { fail(captureError); }
          },
        };
        const common = { style, ...handlers, onCancel: () => { setError(t('payClosed')); }, onError: (buttonError: unknown) => fail(buttonError) };
        const paypalButton = sdk.Buttons({ ...common, ...(sdk.FUNDING?.PAYPAL ? { fundingSource: sdk.FUNDING.PAYPAL } : {}) });
        if (paypalBox.current && paypalButton.isEligible()) {
          await paypalButton.render(paypalBox.current);
          if (!cancelled) setPaypalReady(true);
        }
        if (!fieldsRef.current && sdk.FUNDING?.CARD) {
          const cardButton = sdk.Buttons({ ...common, fundingSource: sdk.FUNDING.CARD, style: { ...style, color: 'black', label: isPlan ? 'subscribe' : 'pay' } });
          if (paypalCardBox.current && cardButton.isEligible()) {
            await cardButton.render(paypalCardBox.current);
            if (!cancelled) setPaypalCardReady(true);
          }
        }
        if (cancelled) return;
        if (!fieldsRef.current && !paypalButton.isEligible()) { setPhase('unavailable'); return; }
        if (!fieldsRef.current && !paypalCardBox.current?.childElementCount) setMethod('paypal');
        setPhase('ready');
      } catch (loadError) {
        if (cancelled) return;
        if (loadError instanceof ApiError && loadError.status === 401) { closeModal(); openModal({ type: 'auth', reason: 'login' }); return; }
        setError(message(loadError));
        setPhase('unavailable');
      } finally {
        clearTimeout(giveUp);
      }
    })();
    return () => { cancelled = true; clearTimeout(giveUp); };
  }, [product]);

  const pay = async () => {
    if (phase === 'paying') return;
    setError('');
    if (chosen !== 'new') {
      // A saved card: the server charges it directly (the bank may still ask to confirm).
      setPhase('paying');
      try {
        const order = monthly
          ? await api.planCardOrderWith(product, { source: 'saved_card', paymentMethodId: chosen })
          : await api.topupOrderWith(product, { source: 'saved_card', paymentMethodId: chosen });
        if (order.payerActionRequired && order.payerActionUrl) { window.location.href = order.payerActionUrl; return; }
        if (monthly) await api.capturePlanCardOrder(order.orderId); else await api.captureOrder(order.orderId);
        finish();
      } catch (payError) {
        if (payError instanceof ApiError && payError.code === 'PAYMENT_METHOD_NOT_FOUND') setSaved((cards) => cards.filter((card) => card.id !== chosen));
        fail(payError);
      }
      return;
    }
    if (!fieldsRef.current) return;
    setPhase('paying');
    try { await fieldsRef.current.submit(); }
    catch (submitError) {
      setPhase('ready');
      setError(/invalid|INVALID|empty|required/i.test(String((submitError as Error)?.message ?? submitError)) ? t('payCheckCard') : message(submitError));
    }
  };

  const busy = phase === 'paying' || phase === 'done';
  const vault = Boolean(config?.vaultEnabled);
  const payLabel = phase === 'paying' ? t('paying') : monthly ? t('subscribeFor', { price: money }) : t('payAmount', { price: money });

  return (
    <Modal
      onClose={() => { if (!busy) closeModal(); }}
      wide
      label={t('checkout')}
      className="modal--checkout"
      preparing={phase === 'preparing' ? <><span className="spinner" />{t('payPreparing')}</> : undefined}>
      <div className="co">
        <aside className="co__summary">
          <div className="co__brand"><Mark size={26} tile /><span>Linklest</span></div>
          <div className="co__what">{plan ? t('coPlan', { name: plan.name }) : t('coTopUp')}</div>
          <div className="co__price">{catalog ? money : '—'}{monthly && <small>{t('perMonthLong')}</small>}</div>
          <div className="co__credits"><strong>{credits.toLocaleString('en-US')}</strong> {monthly ? t('creditsEveryMonth') : t('creditsAddedNow')}</div>
          {plan && <ul className="co__points">{plan.points.map((point) => <li key={point}><IconCheck size={15} />{point}</li>)}</ul>}
          {upgradeFrom && <div className="co__note">{t('coUpgradeNote', { from: upgradeFrom.name, to: plan?.name ?? '' })}</div>}
          <div className="co__lines">
            <div><span>{plan ? t('coPlan', { name: plan.name }) : t('coTopUp')}</span><span>{money}</span></div>
            <div><span>{t('coFees')}</span><span>{t('coIncluded')}</span></div>
            <div className="co__total"><span>{t('coDueToday')}</span><span>{money}</span></div>
          </div>
          {monthly && <p className="co__renew">{t('coRenews', { date: nextMonth(), price: money })}</p>}
        </aside>

        <section className="co__pay">
          {phase === 'done' ? (
            <div className="co__done" role="status">
              <span className="checkout__tick"><IconCheck size={24} /></span>
              <strong>{t('paymentDone')}</strong>
              <span className="muted small">{t('creditsArriving')}</span>
            </div>
          ) : phase === 'unavailable' ? (
            <div className="co__unavailable">
              <strong>{t('payUnavailableTitle')}</strong>
              <p className="muted">{error || t('payUnavailable')}</p>
              <button className="btn btn--line" onClick={closeModal}>{t('close')}</button>
            </div>
          ) : (
            <>
              <h2 className="co__title">{t('coPayWith')}</h2>
              <div className="co__methods" role="tablist">
                <button role="tab" aria-selected={method === 'card'} className="co__method" onClick={() => setMethod('card')} disabled={busy || (!cardsReady && !paypalCardReady && !saved.length)}>
                  <span className="co__radio" />{t('coCard')}<span className="co__brands"><i>VISA</i><i>MC</i><i>AMEX</i></span>
                </button>
                <button role="tab" aria-selected={method === 'paypal'} className="co__method" onClick={() => setMethod('paypal')} disabled={busy || !paypalReady}>
                  <span className="co__radio" />PayPal
                </button>
              </div>

              <div className={`co__panel${method === 'card' ? '' : ' co__panel--off'}`}>
                {saved.length > 0 && (
                  <div className="co__saved">
                    {saved.map((card) => (
                      <label key={card.id} className={`co__savedcard${chosen === card.id ? ' is-on' : ''}`}>
                        <input type="radio" name="lk-card" checked={chosen === card.id} onChange={() => setChosen(card.id)} />
                        <span className="co__cardbrand">{brandName(card.brand)}</span>
                        <span>•••• {card.lastDigits}</span>
                        {card.expiry && <span className="muted small">{expiryText(card.expiry)}</span>}
                      </label>
                    ))}
                    {cardsReady && (
                      <label className={`co__savedcard${chosen === 'new' ? ' is-on' : ''}`}>
                        <input type="radio" name="lk-card" checked={chosen === 'new'} onChange={() => setChosen('new')} />
                        <span>{t('coNewCard')}</span>
                      </label>
                    )}
                  </div>
                )}
                <div className={`co__fields${cardsReady && chosen === 'new' ? '' : ' co__fields--hidden'}`}>
                  <label className="co__label">{t('coCardNumber')}</label>
                  <div className="field-shell" id="lk-card-number" />
                  <div className="checkout__row">
                    <div><label className="co__label">{t('coExpiry')}</label><div className="field-shell" id="lk-card-expiry" /></div>
                    <div><label className="co__label">{t('coCvc')}</label><div className="field-shell" id="lk-card-cvv" /></div>
                  </div>
                  <label className="co__label">{t('payNameOnCard')}</label>
                  <div className="field-shell" id="lk-card-name" />
                  {vault && !monthly && (
                    <label className="co__check"><input type="checkbox" checked={saveCard} onChange={(e) => setSaveCard(e.target.checked)} />{t('coSaveCard')}</label>
                  )}
                  {vault && monthly && <p className="muted small co__fine">{t('coCardKept')}</p>}
                </div>
                {(cardsReady || saved.length > 0) && (
                  <button className="btn btn--primary btn--block btn--lg co__buy" onClick={() => void pay()} disabled={busy || !catalog}>
                    {phase === 'paying' ? <span className="spinner spinner--on-primary" /> : <IconLock size={16} />}{payLabel}
                  </button>
                )}
                {/* PayPal's own card button, used when the card form above is not available on this account. */}
                <div ref={paypalCardBox} className={cardsReady || !paypalCardReady ? 'co__hidden' : 'co__paypalcard'} />
              </div>

              <div className={`co__panel${method === 'paypal' ? '' : ' co__panel--off'}`}>
                <p className="muted small">{t('coPaypalNote')}</p>
                <div ref={paypalBox} className="co__paypal" />
              </div>

              {error && <div className="checkout__error" role="alert">{error}</div>}
              <p className="co__legal">
                {monthly ? t('coLegalPlan', { price: money }) : t('coLegalOnce')}{' '}
                <button className="link" onClick={() => openModal({ type: 'legal', id: 'terms' })}>{t('terms')}</button> · <button className="link" onClick={() => openModal({ type: 'legal', id: 'refund' })}>{t('refund')}</button>
              </p>
              <div className="co__secure"><IconLock size={13} />{t('paySecure')}</div>
            </>
          )}
        </section>
      </div>
    </Modal>
  );
}
