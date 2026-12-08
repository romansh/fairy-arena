import { describe, expect, it, vi } from 'vitest';
import { HUD, fitTeamDots } from '../src/ui/HUD.js';

const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });

/**
 * A HUD with just what _placeTeamBadge reads, and no layout: the widgets answer with fixed rects, the
 * capsule answers with a rect that follows the `left` / `top` the method gives it (a 50 % left is the
 * middle of the screen; "calc(50% + Npx)" is N px off it).
 */
function makeHud({ viewW, capsule, score, lives = null, round = null, scoreDigits = 5, scoreFontSize = 20 }) {
  const badge = {
    style: {},
    getBoundingClientRect() {
      const shift = /calc\(50% \+ (-?\d+)px\)/.exec(this.style.left ?? '');
      const left = viewW / 2 - capsule.width / 2 + (shift ? Number(shift[1]) : 0);
      return rect(left, parseFloat(this.style.top), capsule.width, capsule.height);
    },
  };
  const widget = (r) => (r ? { style: { display: 'flex' }, getBoundingClientRect: () => r } : null);
  const hud = Object.create(HUD.prototype);
  Object.assign(hud, {
    _viewW: viewW,
    _hudMargin: 14,
    _hudBelowGap: 10,
    _teamScoreBadge: badge,
    _scoreChip: widget(score),
    _livesRow: widget(lives),
    _roundProgress: widget(round),
    _scoreDigits: scoreDigits,
    _scoreFontSize: scoreFontSize,
    _cloudDangerBadge: { style: {} },
    _hintSlot: { style: {} },
    _layoutBoostChip: vi.fn(),
    _edgeInsetsDirty: false,
  });
  return hud;
}

describe('HUD team capsule placement (_placeTeamBadge)', () => {
  it('stays in the middle of the top row where it fits', () => {
    const hud = makeHud({
      viewW: 1000,
      capsule: { width: 300, height: 60 },
      score: rect(14, 14, 110, 30),
      round: rect(760, 14, 140, 44),
    });
    hud._placeTeamBadge();
    expect(hud._teamScoreBadge.style.left).toBe('50%');
    expect(hud._teamScoreBadge.style.top).toBe('14px');
    expect(hud._teamStackRect).toBe(null);
    // what hangs below follows the capsule: the cloud badge under it, the hint slot under the badge
    expect(hud._cloudDangerBadge.style.top).toBe('84px'); // 14 + 60 + 10
    expect(hud._hintSlot.style.top).toBe('122px'); // 84 + the badge's 38
    expect(hud._layoutBoostChip).toHaveBeenCalled();
    expect(hud._edgeInsetsDirty).toBe(true);
  });

  it('slides to the side that has room when the score chip is a little in its way', () => {
    const hud = makeHud({
      viewW: 700,
      capsule: { width: 360, height: 60 }, // 170 .. 530
      score: rect(14, 14, 176, 30), // right edge 190: the capsule starts 26 px too far left (with the 6 px gap)
      round: rect(600, 14, 90, 44),
      scoreDigits: 5,
    });
    hud._placeTeamBadge();
    expect(hud._teamScoreBadge.style.left).toBe('calc(50% + 26px)');
    expect(hud._teamScoreBadge.style.top).toBe('14px');
    expect(hud._teamStackRect).toBe(null);
  });

  it('slides the other way when the round chip is in its way', () => {
    const hud = makeHud({
      viewW: 700,
      capsule: { width: 360, height: 60 }, // 170 .. 530
      score: rect(14, 14, 100, 30), // right edge 114: room
      round: rect(510, 14, 90, 44), // starts 20 px (+ 6 px gap) inside the capsule
    });
    hud._placeTeamBadge();
    expect(hud._teamScoreBadge.style.left).toBe('calc(50% + -26px)');
    expect(hud._teamStackRect).toBe(null);
  });

  it('takes a row of its own under the corner widgets when sliding would not be enough', () => {
    const hud = makeHud({
      viewW: 390,
      capsule: { width: 340, height: 54 }, // 25 .. 365: on both chips
      score: rect(10, 10, 90, 28),
      lives: rect(10, 44, 58, 20),
      round: rect(164, 10, 110, 40),
    });
    hud._hudBelowGap = 8; // phones keep 8 px below the capsule
    hud._placeTeamBadge();
    // under the lowest of: the round chip, the pause / sound buttons (8 + 46), the lives row (64), plus 6 px
    expect(hud._teamScoreBadge.style.top).toBe('70px');
    expect(hud._teamScoreBadge.style.left).toBe('50%');
    expect(hud._teamStackRect).toEqual(rect(25, 70, 340, 54));
    expect(hud._cloudDangerBadge.style.top).toBe(`${70 + 54 + 8}px`);
    expect(hud._hintSlot.style.top).toBe(`${70 + 54 + 8 + 38}px`);
  });

  it('stacks rather than slides when the shift would be more than 40 px', () => {
    const hud = makeHud({
      viewW: 800,
      capsule: { width: 400, height: 60 }, // 200 .. 600
      score: rect(14, 14, 250, 30), // right edge 264: 70 px into the capsule
      round: rect(700, 14, 90, 44),
    });
    hud._placeTeamBadge();
    expect(hud._teamStackRect).not.toBe(null);
    // under the lowest of the round chip (bottom 58), the corner buttons (12 + 46) and the score chip (44), plus 6
    expect(hud._teamScoreBadge.style.top).toBe('64px');
  });

  it('stacks when there is no room on the other side either', () => {
    const hud = makeHud({
      viewW: 700,
      capsule: { width: 360, height: 60 }, // 170 .. 530
      score: rect(14, 14, 176, 30), // 26 px in the way on the left ...
      round: rect(530, 14, 90, 44), // ... and 6 px (with the gap) on the right
    });
    hud._placeTeamBadge();
    expect(hud._teamStackRect).not.toBe(null);
  });

  it('counts the score chip as if it already showed five digits', () => {
    // the chip is narrow now (one digit) but grows 0.57 em per digit: 4 * 0.57 * 20 = 45.6 px
    const base = {
      viewW: 700,
      capsule: { width: 360, height: 60 }, // 170 .. 530
      score: rect(14, 14, 110, 30), // right edge 124: clear of the capsule today
      round: rect(600, 14, 90, 44),
      scoreFontSize: 20,
    };
    const already = makeHud({ ...base, scoreDigits: 5 }); // five digits drawn: nothing to add
    already._placeTeamBadge();
    expect(already._teamScoreBadge.style.left).toBe('50%');

    const one = makeHud({ ...base, scoreDigits: 1 });
    one._placeTeamBadge();
    // 124 + 45.6 + 6 = 175.6 against the capsule's left edge 170: it moves aside before the score grows
    expect(one._teamScoreBadge.style.left).toBe('calc(50% + 6px)');
  });

  it('ignores a chip that is not shown', () => {
    const hud = makeHud({
      viewW: 700,
      capsule: { width: 360, height: 60 },
      score: rect(14, 14, 176, 30),
      round: rect(600, 14, 90, 44),
    });
    hud._scoreChip.style.display = 'none';
    hud._placeTeamBadge();
    expect(hud._teamScoreBadge.style.left).toBe('50%');
    expect(hud._teamStackRect).toBe(null);
  });
});

describe('team dots that fit the capsule', () => {
  it('leaves the size and the gap alone where they fit', () => {
    expect(fitTeamDots(8, 16, 4, 400)).toEqual({ size: 16, gap: 4 });
    expect(fitTeamDots(8, 12, 4, 124)).toEqual({ size: 12, gap: 4 }); // exactly
    expect(fitTeamDots(1, 12, 4, 5)).toEqual({ size: 12, gap: 4 }); // a single dot has no gap to give
    expect(fitTeamDots(0, 12, 4, 5)).toEqual({ size: 12, gap: 4 });
  });

  it('gives up gap first, and only then size', () => {
    // 8 x 12 + 7 x 4 = 124 px; with a 2 px gap the same dots take 110
    expect(fitTeamDots(8, 12, 4, 118)).toEqual({ size: 12, gap: 3 });
    expect(fitTeamDots(8, 12, 4, 110)).toEqual({ size: 12, gap: 2 });
    // below that the dots shrink, in whole pixels, never wider than the room
    const tight = fitTeamDots(8, 12, 4, 95);
    expect(tight).toEqual({ size: 10, gap: 2 });
    expect(8 * tight.size + 7 * tight.gap).toBeLessThanOrEqual(95);
  });

  it('never goes below the smallest dot or gap, and never grows', () => {
    expect(fitTeamDots(8, 12, 4, 10)).toEqual({ size: 8, gap: 2 });
    expect(fitTeamDots(8, 6, 1, 20)).toEqual({ size: 6, gap: 1 });
  });

  function fitHud({ viewW, perTeam, versusWidth, dotSize = 12, drawn = null }) {
    const hud = Object.create(HUD.prototype);
    Object.assign(hud, {
      _viewW: viewW,
      _teamDotSize: dotSize,
      _teamDotsPerTeam: perTeam,
      _teamDotFit: drawn,
      _teamScoreVersus: { offsetWidth: versusWidth },
    });
    return hud;
  }

  it('shrinks the dots of eight against eight on a 320 px screen and keeps them on a 390 px one', () => {
    // room per side: (320 - 24 - 2 - 2 * 8 clearance to the edge - versus 50 - 2 * 6 clearance to it) / 2 = 108
    const narrow = fitHud({ viewW: 320, perTeam: 8, versusWidth: 50 });
    expect(narrow._fitTeamDots()).toBe(true);
    expect(narrow._teamDotFit).toEqual({ size: 11, gap: 2 });
    expect(narrow._fitTeamDots()).toBe(false); // already drawn like that

    const wide = fitHud({ viewW: 390, perTeam: 8, versusWidth: 50 });
    expect(wide._fitTeamDots()).toBe(false);
    expect(wide._teamDotFit).toEqual({ size: 12, gap: 4 });
  });

  it('keeps the dots of a screen where they already fit, 360 px with eight against eight (count 52 px wide)', () => {
    // room per side: (336 - 2 - 16 - 52 - 12) / 2 = 127: the 124 px of dots stay as they are
    const hud = fitHud({ viewW: 360, perTeam: 8, versusWidth: 52 });
    expect(hud._fitTeamDots()).toBe(false);
    expect(hud._teamDotFit).toEqual({ size: 12, gap: 4 });
  });

  it('goes back to the full size when the teams get smaller', () => {
    const hud = fitHud({ viewW: 320, perTeam: 8, versusWidth: 50, drawn: { size: 11, gap: 2 } });
    hud._teamDotsPerTeam = 3;
    expect(hud._fitTeamDots()).toBe(true);
    expect(hud._teamDotFit).toEqual({ size: 12, gap: 4 });
  });

  it('draws the dots at the fitted size and gap', () => {
    const style = {};
    const dots = () => ({ style: {}, innerHTML: '' });
    const hud = fitHud({ viewW: 320, perTeam: 8, versusWidth: 50, drawn: { size: 10, gap: 2 } });
    Object.assign(hud, {
      _teamScoreBadge: { style },
      _teamScoreLeftDots: dots(),
      _teamScoreRightDots: dots(),
      _teamScoreVersus: { offsetWidth: 50, textContent: '', style: {} },
    });
    hud.updateTeamScoreDisplay({ allyScore: 6, enemyScore: 3, allyTotal: 8, enemyTotal: 8 });
    expect(hud._teamScoreLeftDots.style.gap).toBe('2px');
    expect(hud._teamScoreLeftDots.innerHTML.match(/width:10px;height:10px/g)).toHaveLength(8);
    expect(hud._teamScoreRightDots.innerHTML.match(/width:10px;height:10px/g)).toHaveLength(8);
  });
});
