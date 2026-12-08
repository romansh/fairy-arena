// Markup for the Fairy Dust line on the round-end screens (loss screen, round clear) and the
// "new best round" line. Pure builders; the reward line carries data-role="round-reward".
// The look (pink pill, mint ribbon) is in InternalUiTheme.js: .fa-ov-reward, .fa-ov-best.
//
// Fairy Dust is pink and drawn as a four-point sparkle, the same pink as the sparkle trail behind
// the fairy. The gold coins in the HUD's round chip stay what they are: one per cleared round.

export const ROUND_REWARD_ROLE = 'round-reward';
export const DUST_COLOR = '#ffb8ee';

const SPARKLE_PATH = 'M8 0C8.7 4.3 11.7 7.3 16 8C11.7 8.7 8.7 11.7 8 16C7.3 11.7 4.3 8.7 0 8C4.3 7.3 7.3 4.3 8 0Z';

/** Inline four-point sparkle, `size` in CSS units (default: the text size). */
export function dustIconMarkup(size = '1em') {
  return `<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" style="display:inline-block;width:${size};height:${size};vertical-align:-0.12em;margin-right:0.28em;filter:drop-shadow(0 0 4px rgba(255,150,230,0.85))"><path d="${SPARKLE_PATH}" fill="${DUST_COLOR}"/></svg>`;
}

function whole(value) {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && number > 0 ? number : 0;
}

/** "+42 Fairy Dust". */
export function formatRewardText({ amount = 0 } = {}) {
  return `+${whole(amount)} Fairy Dust`;
}

/** The short hint after the amount: how far the next look is, or that one can be picked now. */
export function formatRewardHint(nextLook) {
  if (!nextLook) return '';
  const missing = whole(nextLook.missing);
  return missing > 0 ? `${missing} more for a new look` : 'New look ready on the title screen';
}

/** The reward line's hint when the round took the daily gift: "daily gift +30 included · day 2". */
export function formatDailyGiftHint(daily) {
  const amount = whole(daily?.amount);
  if (amount <= 0) return '';
  const streak = whole(daily?.streak);
  return `daily gift +${amount} included${streak > 1 ? ` · day ${streak}` : ''}`;
}

/**
 * The title screen's daily gift line (DailyGift.getDailyGiftState + day), or '' while the gift is off:
 * "Daily gift: +30 after a round · day 2" before it is taken, "Tomorrow's gift: +40" after.
 */
export function formatDailyGiftStatus(state) {
  if (!state) return '';
  if (state.ready) {
    const streak = whole(state.streakDay);
    return `Daily gift: +${whole(state.amount)} after a round${streak > 1 ? ` · day ${streak}` : ''}`;
  }
  return `Tomorrow's gift: +${whole(state.tomorrowAmount)}`;
}

/** Inner markup of the reward line. */
export function buildRoundRewardInner({ amount = 0, hint = '' } = {}) {
  const text = formatRewardText({ amount });
  const hintMarkup = hint
    ? `<span class="fa-ov-reward-hint">&nbsp;· ${escapeHtml(hint)}</span>`
    : '';
  return `${dustIconMarkup()}<span>${escapeHtml(text)}</span>${hintMarkup}`;
}

export function buildRoundRewardLine(view = {}) {
  return `<span data-role="${ROUND_REWARD_ROLE}" class="fa-ov-reward">${buildRoundRewardInner(view)}</span>`;
}

/** "New best: Round 7!" */
export function buildNewBestLine(roundNumber) {
  const round = whole(roundNumber);
  if (round <= 0) return '';
  return `<span class="fa-ov-best">New best: Round ${round}!</span>`;
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
