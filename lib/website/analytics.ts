// Analytics foundation — provider agnostic on purpose.
//
// The booking funnel emits a fixed set of events. Where they GO is a hotel
// decision: the page forwards them to window.dataLayer (GTM / GA4) when an id is
// configured, and always dispatches a DOM CustomEvent so any other tag manager,
// a Plausible snippet or a future server-side collector can subscribe without a
// code change. No analytics vendor is bundled and nothing is sent by default.

export const WEBSITE_EVENTS = [
  "booking_search",
  "room_view",
  "rate_selected",
  "extras_selected",
  "booking_started",
  "booking_completed",
  "booking_abandoned",
] as const;

export type WebsiteEventName = (typeof WEBSITE_EVENTS)[number];

export type WebsiteEventPayload = {
  hotelId?: string;
  locale?: string;
  checkIn?: string;
  checkOut?: string;
  nights?: number;
  adults?: number;
  children?: number;
  rooms?: number;
  roomTypeId?: string;
  roomName?: string;
  ratePlanId?: string;
  step?: string;
  reference?: string;
  valueCents?: number;
  currency?: string;
  extras?: string[];
};

export const WEBSITE_EVENT_CHANNEL = "meinhotel:website";

type DataLayerWindow = Window & {
  dataLayer?: unknown[];
};

/**
 * Emit one funnel event. Safe to call during render-free client callbacks only
 * (it touches `window`); it never throws, so analytics can never break a booking.
 */
export function trackWebsiteEvent(name: WebsiteEventName, payload: WebsiteEventPayload = {}): void {
  if (typeof window === "undefined") return;
  const detail = { event: name, ...payload, timestamp: Date.now() };
  try {
    const target = window as DataLayerWindow;
    if (Array.isArray(target.dataLayer)) target.dataLayer.push(detail);
    window.dispatchEvent(new CustomEvent(WEBSITE_EVENT_CHANNEL, { detail }));
  } catch {
    // Analytics is best-effort by design.
  }
}
