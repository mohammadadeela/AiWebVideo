/**
 * Ask the open composer to show the purchase window or the sign-up window. Used where the request comes from deep
 * inside the composer (the assistant running out of free messages) and the windows live in ChatWidgetBase.
 */
export const OPEN_PAYWALL_EVENT = "aiwebvideo:open-paywall";
export const OPEN_SIGNUP_EVENT = "aiwebvideo:open-signup";

export function requestPaywall() {
  window.dispatchEvent(new Event(OPEN_PAYWALL_EVENT));
}

export function requestSignup() {
  window.dispatchEvent(new Event(OPEN_SIGNUP_EVENT));
}
