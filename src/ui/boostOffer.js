// Markup for the round boosts (src/meta/RoundBoosts.js): the cards on the round-clear overlay
// ("pick one for free, add a second one for an ad, have them next round") and the chip the HUD
// shows while boosts are active.
// The cards' look is in InternalUiTheme.js (.fa-boost-*).
// Pure builders; Game puts the cards into the overlay's rewarded-offer slot and handles the click
// through the same listener as the other rewarded offers (data-role="rewarded-offer").

import { REWARDED_OFFER_BUTTON_ROLE, REWARDED_OFFER_BUSY_LABEL } from './rewardedOffer.js';

export const BOOST_OFFER_PREFIX = 'boost:';

/** data-offer value of a boost card. */
export function boostOfferId(boostId) {
  return `${BOOST_OFFER_PREFIX}${boostId}`;
}

/** The boost id behind a data-offer value, or null for any other offer. */
export function parseBoostOfferId(offerId) {
  const text = String(offerId ?? '');
  return text.startsWith(BOOST_OFFER_PREFIX) && text.length > BOOST_OFFER_PREFIX.length
    ? text.slice(BOOST_OFFER_PREFIX.length)
    : null;
}

const SVG_OPEN = '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"';

// Line pictograms in the HUD's style.
export const BOOST_ICONS = Object.freeze({
  // a shot hitting hard: an arrow into impact lines
  'power-shot': `${SVG_OPEN}><path d="M5 24h21"/><path d="M19 15l9 9-9 9"/><path d="M35 13l5-5M37 24h7M35 35l5 5"/></svg>`,
  // a heart with a plus
  'extra-life': `${SVG_OPEN}><path d="M24 41C12 32 5 25 5 16.5 5 10.5 9.5 6 15 6c4 0 7 2.2 9 5.4C26 8.2 29 6 33 6c5.5 0 10 4.5 10 10.5C43 25 36 32 24 41z"/><path d="M24 17v12M18 23h12"/></svg>`,
  // a horseshoe magnet
  'cloud-magnet': `${SVG_OPEN}><path d="M12 6v18a12 12 0 0 0 24 0V6"/><path d="M12 14h8M28 14h8"/><path d="M20 6v18a4 4 0 0 0 8 0V6"/></svg>`,
  // a five-point star: Star Power (src/meta/RoundFeatures.js), shown in the same chip
  'star-power': `${SVG_OPEN}><path d="M24 5l5.6 12 13 1.5-9.6 8.9 2.6 12.9L24 33.8 12.4 40.3 15 27.4 5.4 18.5l13-1.5z"/></svg>`,
});

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** The icon with its own inline look: for the HUD chip, which lives outside the overlay stylesheet. */
function iconMarkup(boost, size) {
  const svg = BOOST_ICONS[boost?.id] ?? '';
  return `<span style="display:inline-flex;width:${size};height:${size};color:${boost?.color ?? '#fff0d1'};filter:drop-shadow(0 0 6px ${boost?.color ?? '#fff0d1'}88)">${svg.replace('<svg ', '<svg style="width:100%;height:100%" ')}</span>`;
}

/** The icon inside a card or the granted note (look: InternalUiTheme.js, .fa-boost-icon). */
function cardIconMarkup(boost) {
  return `<span class="fa-boost-icon">${BOOST_ICONS[boost?.id] ?? ''}</span>`;
}

/** Only a safe CSS colour reaches the inline custom property. */
function boostColor(boost) {
  const color = String(boost?.color ?? '');
  return /^#[0-9a-f]{3,8}$/i.test(color) ? color : '#fff0d1';
}

// The cards are dark glass in the boost's colour with the gold "watch an ad" pill
// (InternalUiTheme.js: .fa-boost-*). They take the pointer although the overlay does not: that
// stays inline, the game depends on it.
const CARD_STYLE = 'pointer-events:auto';
// Cards that replace cards already on screen (the second offer, a loading ad) do not pop in again.
const STILL_CARD_STYLE = 'animation:none';

function boostList(boosts) {
  return (Array.isArray(boosts) ? boosts : [boosts]).filter(Boolean);
}

/** "Power Shot" or "Power Shot + Extra Life". */
function boostTitles(boosts) {
  return boostList(boosts).map((boost) => boost.title).join(' + ');
}

export const BOOST_FREE_LABEL = 'Free';
export const BOOST_AD_LABEL = '▶ Watch ad';
export const BOOST_PICKED_LABEL = '✓ Yours';

/**
 * One card: a button of the rewarded-offer family. `free`: taken without an ad; `picked`: the free
 * pick, shown (not clickable) while the others are offered for an ad; `busy`: its ad is loading;
 * `disabled`: another one is loading.
 */
export function buildBoostCard(boost, { busy = false, disabled = false, free = false, picked = false, still = false } = {}) {
  const off = disabled && !busy && !picked ? ' fa-boost-card--off' : '';
  const inactive = busy || disabled || picked;
  let action = BOOST_AD_LABEL;
  if (picked) action = BOOST_PICKED_LABEL;
  else if (busy) action = REWARDED_OFFER_BUSY_LABEL;
  else if (free) action = BOOST_FREE_LABEL;
  return [
    `<button type="button" tabindex="-1" data-role="${REWARDED_OFFER_BUTTON_ROLE}" data-offer="${escapeHtml(boostOfferId(boost.id))}"`,
    `${inactive ? ' disabled' : ''}${busy ? ' aria-busy="true"' : ''} class="fa-boost-card${off}" style="--boost:${boostColor(boost)};${CARD_STYLE}${still ? `;${STILL_CARD_STYLE}` : ''}">`,
    cardIconMarkup(boost),
    `<span class="fa-boost-title">${escapeHtml(boost.title)}</span>`,
    `<span class="fa-boost-text">${escapeHtml(boost.text)}</span>`,
    `<span class="fa-boost-action">${escapeHtml(action)}</span>`,
    '</button>',
  ].join('');
}

/**
 * The offer: a heading, one card per boost and (while one can still be picked) a bar that runs
 * out with the overlay (`showMs`).
 *  - no `picked`: every card is a free pick ("Pick a boost for round 3");
 *  - `picked` (the free boost): it stays as "✓ Yours", the others cost an ad. `busyId`: the card
 *    whose ad is loading (the others are off then).
 */
export function buildBoostOffer(boosts, { roundNumber = 2, showMs = 0, busyId = null, picked = null } = {}) {
  const round = Math.max(1, Math.round(Number(roundNumber) || 1));
  const free = !picked;
  const cards = boosts.map((boost) => buildBoostCard(boost, {
    free,
    still: !free || busyId != null,
    picked: boost === picked || boost.id === picked?.id,
    busy: boost.id === busyId,
    disabled: busyId != null && boost.id !== busyId,
  })).join('');
  const bar = showMs > 0 && busyId == null
    ? `<span class="fa-boost-bar"><span style="animation:boostOfferCountdown ${Math.round(showMs)}ms linear forwards"></span></span>`
    : '';
  const title = free ? `Pick a boost for round ${round}` : 'Add a second boost?';
  return [
    '<span style="display:flex;flex-direction:column;align-items:center;max-width:100%">',
    `<span class="fa-ov-offer-title">${title}</span>`,
    `<span class="fa-boost-row">${cards}</span>`,
    bar,
    '</span>',
  ].join('');
}

/** What replaces the cards once the boosts are granted: "Power Shot + Extra Life: on for round 3". */
export function buildBoostGrantedNote(boosts, roundNumber = 2) {
  const list = boostList(boosts);
  if (list.length === 0) return '';
  const round = Math.max(1, Math.round(Number(roundNumber) || 1));
  const icons = list.map(cardIconMarkup).join('');
  return `<span data-role="boost-granted" class="fa-boost-granted" style="--boost:${boostColor(list[0])}">${icons}<span>${escapeHtml(boostTitles(list))}: on for round ${round}</span></span>`;
}

/**
 * The line under the cards once the free boost is picked: a click anywhere else (or Space /
 * Enter) goes on at once. `second`: the two other cards are still offered for an ad.
 */
export function buildBoostSkipHint({ touch = false, second = false } = {}) {
  let text;
  if (second) text = touch ? 'No thanks? Tap anywhere' : 'No thanks? Click anywhere or press Space';
  else text = touch ? 'Tap to continue' : 'Click or press Space to continue';
  return `<span data-role="boost-skip-hint" class="fa-ov-countdown">${escapeHtml(text)}</span>`;
}

/** Puts pieces of the offer slot under one another (the slot itself lays out in a row). */
export function stackOfferLines(...parts) {
  const inner = parts.filter(Boolean).join('');
  return inner ? `<span style="display:flex;flex-direction:column;align-items:center;max-width:100%">${inner}</span>` : '';
}

/** Inner markup of the HUD chip while boosts are active ('' without any). */
export function buildBoostChipInner(boosts) {
  return boostList(boosts)
    .map((boost) => `${iconMarkup(boost, '1.25em')}<span style="color:${boost.color}">${escapeHtml(boost.title)}</span>`)
    .join('');
}

/** The round-start line: "Power Shot: shots push 1.5x harder", or "Boosts on: Power Shot + Extra Life". */
export function formatBoostStartMessage(boosts) {
  const list = boostList(boosts);
  if (list.length === 0) return '';
  if (list.length > 1) return `Boosts on: ${boostTitles(list)}`;
  const [boost] = list;
  return `${boost.title}: ${boost.text.charAt(0).toLowerCase()}${boost.text.slice(1)}`;
}
