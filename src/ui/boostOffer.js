// Markup for the round boosts (src/meta/RoundBoosts.js): the cards on the round-clear overlay
// ("pick one, watch an ad, have it next round") and the chip the HUD shows while one is active.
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

function iconMarkup(boost, size) {
  const svg = BOOST_ICONS[boost?.id] ?? '';
  return `<span style="display:inline-flex;width:${size};height:${size};color:${boost?.color ?? '#fff0d1'};filter:drop-shadow(0 0 6px ${boost?.color ?? '#fff0d1'}88)">${svg.replace('<svg ', '<svg style="width:100%;height:100%" ')}</span>`;
}

// Same family as the other overlay buttons (rewardedOffer.js): heavy system font, cream text,
// the gold "watch an ad" pill; the card body is the HUD chips' dark glass.
const CARD_STYLE = [
  'display:flex',
  'flex-direction:column',
  'align-items:center',
  'gap:6px',
  'box-sizing:border-box',
  'width:clamp(118px,25vw,184px)',
  'padding:12px 10px 10px',
  'border-radius:16px',
  'background:rgba(8,14,28,0.78)',
  'color:#fff0d1',
  'font-family:inherit',
  'text-align:center',
  'line-height:1.15',
  'box-shadow:0 8px 24px rgba(0,0,0,0.5)',
  'cursor:pointer',
  'pointer-events:auto',
  'touch-action:manipulation',
  '-webkit-tap-highlight-color:transparent',
  'user-select:none',
].join(';');

const CARD_TITLE_STYLE = 'display:block;font-size:clamp(15px,2.2vw,20px);font-weight:950;letter-spacing:0.6px;color:#fff6e0';
const CARD_TEXT_STYLE = 'display:block;min-height:2.3em;font-size:clamp(11px,1.6vw,14px);font-weight:800;color:rgba(232,240,255,0.9)';
const CARD_ACTION_STYLE = [
  'display:block',
  'margin-top:2px',
  'padding:6px 12px',
  'border-radius:999px',
  'background:linear-gradient(180deg,#ffe49a 0%,#f2b544 100%)',
  'color:#3a2306',
  'font-size:clamp(12px,1.7vw,15px)',
  'font-weight:950',
  'letter-spacing:0.5px',
  'white-space:nowrap',
  'box-shadow:0 3px 0 rgba(120,70,10,0.75)',
].join(';');

/** One card: a button of the rewarded-offer family. `busy`: its ad is loading; `disabled`: another one was picked. */
export function buildBoostCard(boost, { busy = false, disabled = false } = {}) {
  const border = `border:2px solid ${boost.color}`;
  const dim = disabled && !busy ? ';opacity:0.45;filter:saturate(0.5);cursor:default' : busy ? ';cursor:default' : '';
  const action = busy ? REWARDED_OFFER_BUSY_LABEL : '▶ Watch ad';
  return [
    `<button type="button" tabindex="-1" data-role="${REWARDED_OFFER_BUTTON_ROLE}" data-offer="${escapeHtml(boostOfferId(boost.id))}"`,
    `${busy || disabled ? ' disabled' : ''}${busy ? ' aria-busy="true"' : ''} style="${CARD_STYLE};${border}${dim}">`,
    iconMarkup(boost, 'clamp(26px,4.4vw,38px)'),
    `<span style="${CARD_TITLE_STYLE}">${escapeHtml(boost.title)}</span>`,
    `<span style="${CARD_TEXT_STYLE}">${escapeHtml(boost.text)}</span>`,
    `<span style="${CARD_ACTION_STYLE}">${escapeHtml(action)}</span>`,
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
    ? `<span style="display:block;width:min(560px,84vw);height:4px;margin:12px auto 0;border-radius:2px;background:rgba(255,240,209,0.22);overflow:hidden"><span style="display:block;height:100%;background:#ffe49a;transform-origin:left center;animation:boostOfferCountdown ${Math.round(showMs)}ms linear forwards"></span></span>`
    : '';
  return [
    '<span style="display:flex;flex-direction:column;align-items:center">',
    `<span style="display:block;margin-bottom:8px;color:#fff0d1;font-size:clamp(14px,2.1vw,19px);font-weight:900;letter-spacing:0.8px">Pick a boost for round ${round}</span>`,
    `<span style="display:flex;flex-wrap:wrap;justify-content:center;gap:clamp(8px,1.6vw,14px)">${cards}</span>`,
    bar,
    '</span>',
  ].join('');
}

/** What replaces the cards once the boost is granted: "Power Shot: on for round 3". */
export function buildBoostGrantedNote(boost, roundNumber = 2) {
  const round = Math.max(1, Math.round(Number(roundNumber) || 1));
  return `<span data-role="boost-granted" style="display:inline-flex;align-items:center;gap:10px;color:${boost.color};font-size:clamp(17px,2.6vw,24px);font-weight:950;letter-spacing:0.8px;text-shadow:0 2px 6px rgba(0,0,0,0.9)">${iconMarkup(boost, '1.5em')}<span>${escapeHtml(boost.title)}: on for round ${round}</span></span>`;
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
