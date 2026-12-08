// Markup for the round boosts (src/meta/RoundBoosts.js): the cards on the round-clear overlay
// ("pick one, watch an ad, have it next round") and the chip the HUD shows while one is active.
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

/** One card: a button of the rewarded-offer family. `busy`: its ad is loading; `disabled`: another one was picked. */
export function buildBoostCard(boost, { busy = false, disabled = false } = {}) {
  const off = disabled && !busy ? ' fa-boost-card--off' : '';
  const action = busy ? REWARDED_OFFER_BUSY_LABEL : '▶ Watch ad';
  return [
    `<button type="button" tabindex="-1" data-role="${REWARDED_OFFER_BUTTON_ROLE}" data-offer="${escapeHtml(boostOfferId(boost.id))}"`,
    `${busy || disabled ? ' disabled' : ''}${busy ? ' aria-busy="true"' : ''} class="fa-boost-card${off}" style="--boost:${boostColor(boost)};${CARD_STYLE}">`,
    cardIconMarkup(boost),
    `<span class="fa-boost-title">${escapeHtml(boost.title)}</span>`,
    `<span class="fa-boost-text">${escapeHtml(boost.text)}</span>`,
    `<span class="fa-boost-action">${escapeHtml(action)}</span>`,
    '</button>',
  ].join('');
}

/**
 * The offer: a heading, one card per boost and (while it can still be picked) a bar that runs
 * out with the overlay (`showMs`). `busyId`: the card whose ad is loading (the others are off).
 */
export function buildBoostOffer(boosts, { roundNumber = 2, showMs = 0, busyId = null } = {}) {
  const round = Math.max(1, Math.round(Number(roundNumber) || 1));
  const cards = boosts.map((boost) => buildBoostCard(boost, { busy: boost.id === busyId, disabled: busyId != null && boost.id !== busyId })).join('');
  const bar = showMs > 0 && busyId == null
    ? `<span class="fa-boost-bar"><span style="animation:boostOfferCountdown ${Math.round(showMs)}ms linear forwards"></span></span>`
    : '';
  return [
    '<span style="display:flex;flex-direction:column;align-items:center;max-width:100%">',
    `<span class="fa-ov-offer-title">Pick a boost for round ${round}</span>`,
    `<span class="fa-boost-row">${cards}</span>`,
    bar,
    '</span>',
  ].join('');
}

/** What replaces the cards once the boost is granted: "Power Shot: on for round 3". */
export function buildBoostGrantedNote(boost, roundNumber = 2) {
  const round = Math.max(1, Math.round(Number(roundNumber) || 1));
  return `<span data-role="boost-granted" class="fa-boost-granted" style="--boost:${boostColor(boost)}">${cardIconMarkup(boost)}<span>${escapeHtml(boost.title)}: on for round ${round}</span></span>`;
}

/** Inner markup of the HUD chip while a boost is active. */
export function buildBoostChipInner(boost) {
  if (!boost) return '';
  return `${iconMarkup(boost, '1.25em')}<span style="color:${boost.color}">${escapeHtml(boost.title)}</span>`;
}

/** The round-start line ("Power Shot: shots push 1.5x harder"). */
export function formatBoostStartMessage(boost) {
  return boost ? `${boost.title}: ${boost.text.charAt(0).toLowerCase()}${boost.text.slice(1)}` : '';
}
