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

// The gold "watch an ad" pill (InternalUiTheme.js: .fa-ov-gold). Two things stay inline because
// the game depends on them even without the stylesheet: 56px high (comfortable for a thumb, and
// still small enough for an 800x450 window), and it takes the pointer although the overlay
// around it does not.
const BUTTON_STYLE = 'min-height:56px;pointer-events:auto';

/**
 * The offer button. `offer`: id for the click handler; `label`: its text; `busy`: the ad is being
 * requested (the button is shown disabled with a loading text instead).
 */
export function buildRewardedOfferButton({ offer = REVIVE_OFFER_ID, label = REVIVE_OFFER_LABEL, busy = false } = {}) {
  const text = busy ? REWARDED_OFFER_BUSY_LABEL : label;
  return `<button type="button" tabindex="-1" data-role="${REWARDED_OFFER_BUTTON_ROLE}" data-offer="${escapeHtml(offer)}" ${busy ? 'disabled aria-busy="true" ' : ''}class="fa-ov-gold" style="${BUTTON_STYLE}">${escapeHtml(text)}</button>`;
}

/** The short neutral line that replaces the button when no reward came out of the ad. */
export function buildRewardedOfferNote(text = REWARDED_OFFER_UNAVAILABLE_NOTE) {
  return `<span data-role="rewarded-offer-note" class="fa-ov-note">${escapeHtml(text)}</span>`;
}

export const AD_BREAK_LINE = 'Short ad break…';

/**
 * The line on the round overlay while a midgame ad is being requested: the ad does not come as a
 * surprise, and the card has nothing to click while the auctions run (it pulses like a spinner).
 */
export function buildAdBreakLine(text = AD_BREAK_LINE) {
  return `<span data-role="ad-break" class="fa-ov-countdown" style="animation:faHintPulse 1.4s ease-in-out infinite">${escapeHtml(text)}</span>`;
}

/** The slot (with its first content) for a markup builder such as buildLossScreen. */
export function buildRewardedOfferSlot(innerHtml = '', { marginTop = 14 } = {}) {
  return `<div data-role="${REWARDED_OFFER_SLOT_ROLE}" style="margin-top:${Math.max(0, Math.round(marginTop))}px;min-height:56px;display:flex;align-items:center;justify-content:center">${innerHtml}</div>`;
}
