/**
 * One funnel step, sent without cookies or device storage (the server derives a daily, non-reversible visitor id).
 * Fire-and-forget: a blocked or failed beacon never affects the page.
 */
export type FunnelEvent = "landing_view" | "composer_send" | "pricing_view";

export function track(event: FunnelEvent): void {
  try {
    const body = JSON.stringify({ event, path: window.location.pathname });
    const blob = new Blob([body], { type: "application/json" });
    if (navigator.sendBeacon?.("/api/events", blob)) return;
    void fetch("/api/events", { method: "POST", body, keepalive: true, credentials: "same-origin", headers: { "Content-Type": "application/json" } }).catch(() => undefined);
  } catch { /* measurement is optional */ }
}
