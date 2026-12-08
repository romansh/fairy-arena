import { describe, expect, it } from 'vitest';
import {
  ROUND_OVERLAY_TONES,
  buildRoundOverlay,
  resolveRoundOverlayTone,
  roundOverlayHintText,
} from '../src/ui/roundOverlay.js';

describe('round overlay tone', () => {
  it('takes the tone asked for', () => {
    for (const tone of ROUND_OVERLAY_TONES) {
      expect(resolveRoundOverlayTone('ROUND 2', { tone })).toBe(tone);
    }
  });

  it('falls back to what the title implies', () => {
    expect(resolveRoundOverlayTone('All rounds completed!')).toBe('final');
    expect(resolveRoundOverlayTone('ARENA MASTER!', { tone: 'rainbow' })).toBe('final');
    expect(resolveRoundOverlayTone('ROUND 3')).toBe('neutral');
    expect(resolveRoundOverlayTone('The cloud caught you', { tone: null })).toBe('neutral');
  });
});

describe('buildRoundOverlay', () => {
  it('a won round: the win is the headline, the next round under it, sun rays behind', () => {
    const view = buildRoundOverlay({
      title: 'ROUND 2',
      subtitle: '<span class="fa-ov-perks">+1 Fairy per team</span>',
      options: { tone: 'win', kicker: 'ROUND CLEAR!', showClickHint: false },
    });

    expect(view.tone).toBe('win');
    expect(view.className).toBe('fa-ov fa-ov--win');
    expect(view.html).toContain('<div class="fa-ov-rays"></div>');
    expect(view.html).toContain('fa-ov-kicker">ROUND CLEAR!</div>');
    expect(view.html).toContain('<div class="fa-ov-next">Up next</div>');
    expect(view.html.indexOf('ROUND CLEAR!')).toBeLessThan(view.html.indexOf('>ROUND 2<'));
    expect(view.html).toContain('<div class="fa-ov-sub"><span class="fa-ov-perks">+1 Fairy per team</span></div>');
    expect(view.html).not.toContain('fa-ov-hint');
  });

  it('the loss screen: cool title, no rays, no kicker', () => {
    const view = buildRoundOverlay({ title: 'The cloud caught you', options: { tone: 'loss', showClickHint: false } });

    expect(view.className).toBe('fa-ov fa-ov--loss');
    expect(view.html).toContain('fa-ui-title--cool');
    expect(view.html).not.toContain('fa-ov-rays');
    expect(view.html).not.toContain('fa-ov-kicker');
    expect(view.html).not.toContain('fa-ov-next');
  });

  it('the final win: the huge gold title with the badge', () => {
    const view = buildRoundOverlay({ title: 'All rounds completed!' });

    expect(view.tone).toBe('final');
    expect(view.html).toContain('fa-ui-title--gold fa-ov-title--huge');
    expect(view.html).toContain('<div class="fa-ov-badge">ARENA MASTER</div>');
    expect(view.html).toContain('fa-ov-rays');
  });

  it('words the continue hint for the device and shows it by default', () => {
    expect(roundOverlayHintText(false)).toBe('CLICK TO CONTINUE');
    expect(roundOverlayHintText(true)).toBe('TAP TO CONTINUE');
    expect(buildRoundOverlay({ title: 'ROUND 3' }).html).toContain('<div class="fa-ov-hint">CLICK TO CONTINUE</div>');
    expect(buildRoundOverlay({ title: 'ROUND 3', touch: true }).html).toContain('<div class="fa-ov-hint">TAP TO CONTINUE</div>');
  });

  it('puts the hint above the text when asked', () => {
    const base = { title: 'ROUND 3', subtitle: 'SUBTEXT' };
    const below = buildRoundOverlay(base).html;
    const above = buildRoundOverlay({ ...base, options: { clickHintFirst: true } }).html;

    expect(below.indexOf('SUBTEXT')).toBeLessThan(below.indexOf('fa-ov-hint'));
    expect(above.indexOf('fa-ov-hint')).toBeLessThan(above.indexOf('SUBTEXT'));
  });

  it('shows the score block only with stats', () => {
    expect(buildRoundOverlay({ title: 'ROUND 3' }).html).not.toContain('fa-ov-score');

    const html = buildRoundOverlay({ title: 'ROUND 3', stats: { score: 1200, bestScore: 900, time: 42, isRecord: true } }).html;
    expect(html).toContain('<div class="fa-ov-score-value">1200</div>');
    expect(html).toContain('Best 900 • Time 42s');
    expect(html).toContain('NEW BEST SCORE');
    expect(buildRoundOverlay({ title: 'ROUND 3', stats: { score: 1, bestScore: 9, time: 3, isRecord: false } }).html).not.toContain('NEW BEST SCORE');
  });

  it('escapes the title, the kicker, the stats and the font size', () => {
    const html = buildRoundOverlay({
      title: '<b>ROUND</b> & "2"',
      stats: { score: '<i>9</i>', bestScore: 1, time: 2 },
      options: { tone: 'win', kicker: '<script>x</script>', titleFontSize: '40px" onclick="x' },
    }).html;

    expect(html).toContain('&lt;b&gt;ROUND&lt;/b&gt; &amp; &quot;2&quot;');
    expect(html).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(html).toContain('&lt;i&gt;9&lt;/i&gt;');
    expect(html).toContain('style="font-size:40px&quot; onclick=&quot;x"');
    expect(html).not.toContain('<b>');
    expect(html).not.toContain('<script>');
  });

  it('a blank kicker adds nothing, and an empty call still gives a card', () => {
    expect(buildRoundOverlay({ title: 'ROUND 2', options: { tone: 'win', kicker: '   ' } }).html).not.toContain('fa-ov-kicker');

    const empty = buildRoundOverlay();
    expect(empty.className).toBe('fa-ov fa-ov--neutral');
    expect(empty.html).toContain('fa-ui-card fa-ov-card');
    expect(empty.html).toContain('fa-ui-sparkles');
  });
});
