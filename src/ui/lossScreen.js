// Copy and markup for the round-loss screen: the cause, one tip, what the player did this
// round, and the auto-continue countdown. Pure functions; Game shows the result in its round
// overlay (the look of the lines is in InternalUiTheme.js, .fa-ov-*).

import { buildRewardedOfferButton, buildRewardedOfferSlot, REVIVE_OFFER_ID } from './rewardedOffer.js';
import { buildNewBestLine, buildRoundRewardLine } from './roundReward.js';

export const LOSS_SCREEN_TITLES = {
  cloud: 'The cloud caught you',
  team: 'Your team got scooped',
};

// `keyboard`: only shown when the player has a keyboard (not on touch devices).
export const LOSS_TIPS = [
  { text: 'Watch the Cloud arrow at the screen edge and keep your distance.' },
  { text: 'Push enemies toward the cloud to scoop them.' },
  { text: 'Hold Space to brake near walls.', keyboard: true },
  { text: 'After a respawn you are shielded for a few seconds. Use them to get clear.' },
  { text: 'Shooting is automatic. Keep an enemy in front of you.' },
];

export const LOSS_COUNTDOWN_ROLE = 'loss-countdown';

export function getLossTitle(cause = 'cloud') {
  return LOSS_SCREEN_TITLES[cause] ?? LOSS_SCREEN_TITLES.cloud;
}

/** One tip, never the same as the previous one when there is a choice. */
export function pickLossTip({ previous = null, touch = false, random = Math.random, tips = LOSS_TIPS } = {}) {
  const usable = tips.filter((tip) => !(touch && tip.keyboard)).map((tip) => tip.text);
  if (usable.length === 0) return '';
  const pool = usable.length > 1 ? usable.filter((text) => text !== previous) : usable;
  const roll = Number(random());
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor((Number.isFinite(roll) ? roll : 0) * pool.length)));
  return pool[index];
}

/** 42.7 -> "0:42", 125 -> "2:05". */
export function formatDuration(totalSec) {
  const whole = Math.max(0, Math.floor(Number.isFinite(totalSec) ? totalSec : 0));
  const minutes = Math.floor(whole / 60);
  const seconds = whole % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function count(value) {
  return Math.max(0, Math.round(Number.isFinite(value) ? value : 0));
}

/** "Survived 0:42 · Pushed 17 · Scooped 2" */
export function formatLossStats({ survivedSec = 0, pushes = 0, scoops = 0 } = {}) {
  return `Survived ${formatDuration(survivedSec)} · Pushed ${count(pushes)} · Scooped ${count(scoops)}`;
}

/**
 * The three numbers of the attempt as chips (look: InternalUiTheme.js, .fa-ov-stats). The group
 * is labelled with the one-line form, so a screen reader hears it as before.
 */
export function buildLossStats({ survivedSec = 0, pushes = 0, scoops = 0 } = {}) {
  const chip = (value, label) => `<span class="fa-ov-stat"><strong>${escapeHtml(value)}</strong><span>${label}</span></span>`;
  return [
    `<span class="fa-ov-stats" role="img" aria-label="${escapeHtml(formatLossStats({ survivedSec, pushes, scoops }))}">`,
    chip(formatDuration(survivedSec), 'Survived'),
    chip(count(pushes), 'Pushed'),
    chip(count(scoops), 'Scooped'),
    '</span>',
  ].join('');
}

/** Whole seconds shown by the countdown: 2.5 -> 3, 0.2 -> 1. */
export function getCountdownSeconds(remainingSec) {
  const remaining = Number.isFinite(remainingSec) ? remainingSec : 0;
  return Math.max(1, Math.ceil(remaining - 1e-6));
}

/** "Next try in 3 · Click or press Space" (touch: "· Tap to play now"). */
export function formatLossCountdown(remainingSec, { touch = false } = {}) {
  const skip = touch ? 'Tap to play now' : 'Click or press Space';
  return `Next try in ${getCountdownSeconds(remainingSec)} · ${skip}`;
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Title and subtitle markup for Game's round overlay. The countdown line carries
 * data-role="loss-countdown" so Game can update it every second. `offer` ({ label, id? }) adds
 * the rewarded button in its slot between the tip and the countdown (see rewardedOffer.js).
 * `reward` (see roundReward.js) adds the Fairy Dust line, `newBestRound` the record line above
 * the stats.
 */
export function buildLossScreen({ cause = 'cloud', stats = {}, tip = '', remainingSec = 0, touch = false, offer = null, reward = null, newBestRound = 0 } = {}) {
  const lines = [];
  if (newBestRound > 0) lines.push(buildNewBestLine(newBestRound));
  lines.push(buildLossStats(stats));
  if (reward) lines.push(buildRoundRewardLine(reward));
  if (tip) {
    lines.push(`<span class="fa-ov-tip">Tip: ${escapeHtml(tip)}</span>`);
  }
  if (offer) {
    lines.push(buildRewardedOfferSlot(buildRewardedOfferButton({ offer: offer.id ?? REVIVE_OFFER_ID, label: offer.label }), { marginTop: 14 }));
  }
  lines.push(`<span data-role="${LOSS_COUNTDOWN_ROLE}" class="fa-ov-countdown">${escapeHtml(formatLossCountdown(remainingSec, { touch }))}</span>`);
  return {
    title: getLossTitle(cause),
    subtitle: lines.join(''),
  };
}
