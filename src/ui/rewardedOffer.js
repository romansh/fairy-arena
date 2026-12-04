// Markup for a "watch an ad for a reward" offer inside a round overlay (the loss screen's revive
// today; any other rewarded offer can reuse it). Pure functions: Game puts the result into its
// round overlay and handles the click.
//
// The offer sits in a slot (data-role="rewarded-offer-slot"). The slot is what Game updates in
// place: button -> "loading" button -> note. The button carries data-offer="<id>" so one click
// handler on the overlay can tell the offers apart.

export const REWARDED_OFFER_SLOT_ROLE = 'rewarded-offer-slot';
export const REWARDED_OFFER_BUTTON_ROLE = 'rewarded-offer';

export const REVIVE_OFFER_ID = 'revive';
export const REVIVE_OFFER_LABEL = '▶ Watch an ad: +1 life';
export const REWARDED_OFFER_BUSY_LABEL = 'Loading ad…';
export const REWARDED_OFFER_UNAVAILABLE_NOTE = 'No ad available right now';

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Same family as the rest of the overlay (system-ui, heavy weight, cream / warm light, dark outline
// shadow). 56px high: comfortable for a thumb, and still small enough for an 800x450 window.
const BUTTON_STYLE = [
  'display:inline-block',
  'box-sizing:border-box',
  'min-height:56px',
  // Its own line of text at any usual size: the slot is as narrow as the overlay's widest text
  // line, so a share of it (or shrinking as a flex item) wrapped the label on wide screens.
  'max-width:min(92vw,560px)',
  'flex-shrink:0',
  'padding:12px 30px',
  'border:2px solid rgba(255,240,209,0.92)',
  'border-radius:16px',
  'background:linear-gradient(180deg,#ffe49a 0%,#f2b544 100%)',
  'color:#3a2306',
  'font-family:inherit',
  'font-size:clamp(17px,2.7vw,24px)',
  'font-weight:950',
  'letter-spacing:0.8px',
  'line-height:1.2',
  'text-shadow:0 1px 0 rgba(255,246,214,0.7)',
  'box-shadow:0 4px 0 rgba(120,70,10,0.75),0 8px 24px rgba(0,0,0,0.55)',
  'cursor:pointer',
  'pointer-events:auto',
  'touch-action:manipulation',
  '-webkit-tap-highlight-color:transparent',
  'user-select:none',
].join(';');

const BUTTON_BUSY_STYLE = [
  'cursor:default',
  'opacity:0.78',
  'filter:saturate(0.7)',
].join(';');

/**
 * The offer button. `offer`: id for the click handler; `label`: its text; `busy`: the ad is being
 * requested (the button is shown disabled with a loading text instead).
 */
export function buildRewardedOfferButton({ offer = REVIVE_OFFER_ID, label = REVIVE_OFFER_LABEL, busy = false } = {}) {
  const text = busy ? REWARDED_OFFER_BUSY_LABEL : label;
  const style = busy ? `${BUTTON_STYLE};${BUTTON_BUSY_STYLE}` : BUTTON_STYLE;
  return `<button type="button" tabindex="-1" data-role="${REWARDED_OFFER_BUTTON_ROLE}" data-offer="${escapeHtml(offer)}" ${busy ? 'disabled aria-busy="true"' : ''} style="${style}">${escapeHtml(text)}</button>`;
}

/** The short neutral line that replaces the button when no reward came out of the ad. */
export function buildRewardedOfferNote(text = REWARDED_OFFER_UNAVAILABLE_NOTE) {
  return `<span data-role="rewarded-offer-note" style="display:inline-block;color:rgba(218,235,250,0.9);font-size:clamp(14px,2vw,18px);font-weight:900;letter-spacing:0.8px">${escapeHtml(text)}</span>`;
}

/** The slot (with its first content) for a markup builder such as buildLossScreen. */
export function buildRewardedOfferSlot(innerHtml = '', { marginTop = 14 } = {}) {
  return `<div data-role="${REWARDED_OFFER_SLOT_ROLE}" style="margin-top:${Math.max(0, Math.round(marginTop))}px;min-height:56px;display:flex;align-items:center;justify-content:center">${innerHtml}</div>`;
}
