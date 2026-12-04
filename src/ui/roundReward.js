// Markup for the Fairy Dust line on the round-end screens (loss screen, round clear) and the
// "new best round" line. Pure builders; the reward line carries data-role="round-reward" so Game
// can rewrite it in place when the reward is doubled.
//
// Fairy Dust is pink and drawn as a four-point sparkle, the same pink as the sparkle trail behind
// the fairy. The gold coins in the HUD's round chip stay what they are: one per cleared round.

export const ROUND_REWARD_ROLE = 'round-reward';
export const DUST_COLOR = '#ffb8ee';

// The rewarded offer on the round-clear overlay (button built by rewardedOffer.js).
export const DOUBLE_REWARD_OFFER_ID = 'double-reward';

/** "▶ Watch an ad: +42 Fairy Dust" (the bonus the ad pays: the round's reward once more). */
export function formatDoubleRewardLabel(amount) {
  return `▶ Watch an ad: +${whole(amount)} Fairy Dust`;
}

const SPARKLE_PATH = 'M8 0C8.7 4.3 11.7 7.3 16 8C11.7 8.7 8.7 11.7 8 16C7.3 11.7 4.3 8.7 0 8C4.3 7.3 7.3 4.3 8 0Z';

/** Inline four-point sparkle, `size` in CSS units (default: the text size). */
export function dustIconMarkup(size = '1em') {
  return `<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" style="display:inline-block;width:${size};height:${size};vertical-align:-0.12em;margin-right:0.28em;filter:drop-shadow(0 0 4px rgba(255,150,230,0.85))"><path d="${SPARKLE_PATH}" fill="${DUST_COLOR}"/></svg>`;
}

function whole(value) {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && number > 0 ? number : 0;
}

/** "+42 Fairy Dust", "+84 Fairy Dust (x2)". */
export function formatRewardText({ amount = 0, doubled = false } = {}) {
  const total = whole(amount) * (doubled ? 2 : 1);
  return `+${total} Fairy Dust${doubled ? ' (x2)' : ''}`;
}

/** The short hint after the amount: how far the next look is, or that one can be picked now. */
export function formatRewardHint(nextLook) {
  if (!nextLook) return '';
  const missing = whole(nextLook.missing);
  return missing > 0 ? `${missing} more for a new look` : 'New look ready on the title screen';
}

/** Inner markup of the reward line (also used to rewrite it after doubling). */
export function buildRoundRewardInner({ amount = 0, doubled = false, hint = '' } = {}) {
  const text = formatRewardText({ amount, doubled });
  const hintMarkup = hint
    ? `<span style="color:rgba(255,226,248,0.86);font-weight:800;font-size:0.82em;letter-spacing:0.3px"> · ${escapeHtml(hint)}</span>`
    : '';
  return `${dustIconMarkup()}<span>${escapeHtml(text)}</span>${hintMarkup}`;
}

export function buildRoundRewardLine(view = {}) {
  return `<span data-role="${ROUND_REWARD_ROLE}" style="display:block;margin-top:10px;color:${DUST_COLOR};font-size:clamp(15px,2.3vw,20px);font-weight:900;letter-spacing:0.6px">${buildRoundRewardInner(view)}</span>`;
}

/** "New best: Round 7!" */
export function buildNewBestLine(roundNumber) {
  const round = whole(roundNumber);
  if (round <= 0) return '';
  return `<span style="display:block;margin-bottom:8px;color:#9ff6a9;font-size:clamp(17px,2.8vw,24px);font-weight:950;letter-spacing:1px">New best: Round ${round}!</span>`;
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
