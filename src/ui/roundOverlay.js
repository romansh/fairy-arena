// Markup of the round overlay: the card Game shows between rounds (round clear, loss screen,
// the final win, "click to continue"). A pure builder; Game owns the element, its timing and the
// clicks. The look is in InternalUiTheme.js (.fa-ov-*).
//
// Tones:
//   'win'     a round was won: gold edge, slow sun rays behind the card
//   'final'   the last scripted round was won: the same, with the huge title and the badge
//   'loss'    the loss screen: cool title, a denser scrim
//   'neutral' anything else

import { sparklesMarkup } from './InternalUiTheme.js';

export const ROUND_OVERLAY_TONES = Object.freeze(['win', 'final', 'loss', 'neutral']);

const FINAL_TITLES = new Set(['NO ENEMIES LEFT!', 'ARENA MASTER!', 'All rounds completed!']);
const MASTERY_TITLE = 'All rounds completed!';

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** The tone asked for, or the one the title implies. */
export function resolveRoundOverlayTone(title, options = {}) {
  if (ROUND_OVERLAY_TONES.includes(options?.tone)) return options.tone;
  return FINAL_TITLES.has(title) ? 'final' : 'neutral';
}

/** "CLICK TO CONTINUE", or the touch wording. */
export function roundOverlayHintText(touch = false) {
  return touch ? 'TAP TO CONTINUE' : 'CLICK TO CONTINUE';
}

function scoreMarkup(stats) {
  if (!stats) return '';
  return [
    '<div class="fa-ov-score">',
    '<div class="fa-ov-score-label">ROUND SCORE</div>',
    `<div class="fa-ov-score-value">${escapeHtml(stats.score)}</div>`,
    `<div class="fa-ov-score-meta">Best ${escapeHtml(stats.bestScore)} • Time ${escapeHtml(stats.time)}s</div>`,
    stats.isRecord ? '<div class="fa-ov-score-record">NEW BEST SCORE</div>' : '',
    '</div>',
  ].join('');
}

/**
 * @param {object} view
 * @param {string} view.title         plain text
 * @param {string} [view.subtitle]    trusted markup from the builders (lossScreen.js, roundReward.js, boostOffer.js, Game)
 * @param {object|null} [view.stats]  { score, bestScore, time, isRecord }: the score block
 * @param {object} [view.options]     tone, kicker (headline above the title, e.g. "ROUND CLEAR!"),
 *                                    showClickHint, clickHintFirst, titleFontSize
 * @param {boolean} [view.touch]      touch wording of the continue hint
 * @returns {{ tone: string, className: string, html: string }}
 */
export function buildRoundOverlay({ title = '', subtitle = '', stats = null, options = {}, touch = false } = {}) {
  const tone = resolveRoundOverlayTone(title, options);
  const festive = tone === 'win' || tone === 'final';
  const kicker = typeof options?.kicker === 'string' ? options.kicker.trim() : '';

  const titleClasses = ['fa-ui-title', 'fa-ov-title'];
  if (tone === 'final') titleClasses.push('fa-ui-title--gold', 'fa-ov-title--huge');
  else if (tone === 'loss') titleClasses.push('fa-ui-title--cool');
  const titleStyle = options?.titleFontSize ? ` style="font-size:${escapeHtml(options.titleFontSize)}"` : '';

  const showClickHint = options?.showClickHint !== false;
  const hint = showClickHint ? `<div class="fa-ov-hint">${roundOverlayHintText(touch)}</div>` : '';
  const sub = subtitle ? `<div class="fa-ov-sub">${subtitle}</div>` : '';
  const score = scoreMarkup(stats);

  const parts = [
    '<div class="fa-ov-scrim"></div>',
    '<div class="fa-ov-stage">',
    festive ? '<div class="fa-ov-rays"></div>' : '',
    '<div class="fa-ui-card fa-ov-card">',
    sparklesMarkup(),
  ];
  if (kicker) {
    // A won round: the win is the headline, the round that follows is announced under it.
    parts.push(`<div class="fa-ui-title fa-ui-title--gold fa-ov-kicker">${escapeHtml(kicker)}</div>`);
    parts.push('<div class="fa-ov-next">Up next</div>');
  }
  parts.push(`<div class="${titleClasses.join(' ')}"${titleStyle}>${escapeHtml(title)}</div>`);
  if (title === MASTERY_TITLE) parts.push('<div class="fa-ov-badge">ARENA MASTER</div>');

  if (options?.clickHintFirst) parts.push(hint, sub, score);
  else parts.push(sub, score, hint);

  parts.push('</div>', '</div>');
  return { tone, className: `fa-ov fa-ov--${tone}`, html: parts.join('') };
}
