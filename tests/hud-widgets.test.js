import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { HUD } from '../src/ui/HUD.js';
import { ScorePopupQueue } from '../src/ui/scorePopups.js';

function stubEl(extra = {}) {
  const writes = { textContent: 0 };
  let text = '';
  const el = {
    style: {},
    children: [],
    classList: { toggle: vi.fn(), add: vi.fn(), remove: vi.fn() },
    get textContent() { return text; },
    set textContent(value) { text = value; writes.textContent += 1; },
    writes,
    ...extra,
  };
  return el;
}

function makeHud(props = {}) {
  const hud = Object.create(HUD.prototype);
  Object.assign(hud, props);
  return hud;
}

describe('HUD round timer', () => {
  it('shows m:ss and only writes the DOM when the shown second changes', () => {
    const badge = stubEl();
    const hud = makeHud({ _matchTimerBadge: badge, _matchTimerKey: '' });

    hud.updateMatchTimer(180, 180, false);
    expect(badge.textContent).toBe('3:00');
    const writes = badge.writes.textContent;

    // sixty frames inside the same second: no DOM writes
    for (let i = 0; i < 60; i++) hud.updateMatchTimer(179.99 - i * 0.0001, 180, false);
    expect(badge.writes.textContent).toBe(writes);
    expect(badge.textContent).toBe('3:00');

    hud.updateMatchTimer(178.6, 180, false);
    expect(badge.textContent).toBe('2:59');
    expect(badge.writes.textContent).toBe(writes + 1);
  });

  it('pads the seconds', () => {
    const badge = stubEl();
    const hud = makeHud({ _matchTimerBadge: badge, _matchTimerKey: '' });
    hud.updateMatchTimer(125, 180, false);
    expect(badge.textContent).toBe('2:05');
  });

  it('turns to the warning colour in the last 10 seconds', () => {
    const badge = stubEl();
    const hud = makeHud({ _matchTimerBadge: badge, _matchTimerKey: '' });
    hud.updateMatchTimer(40, 180, false);
    const normalColor = badge.style.color;
    hud.updateMatchTimer(10, 180, false);
    expect(badge.style.color).not.toBe(normalColor);
    expect(badge.textContent).toBe('0:10');
    const warningColor = badge.style.color;
    hud.updateMatchTimer(4.2, 180, false);
    expect(badge.style.color).toBe(warningColor);
    expect(badge.textContent).toBe('0:05');
    expect(badge.classList.toggle).toHaveBeenLastCalledWith('fa-timer-warn', true);
  });

  it('shows OVERTIME once the overtime flag is set', () => {
    const badge = stubEl();
    const hud = makeHud({ _matchTimerBadge: badge, _matchTimerKey: '' });
    hud.updateMatchTimer(0, 180, false);
    expect(badge.textContent).toBe('0:00');
    hud.updateMatchTimer(0, 180, true);
    expect(badge.textContent).toBe('OVERTIME');
    expect(badge.style.color).not.toBe('#c8eeff');
  });

  it('goes back to the normal look for the next round', () => {
    const badge = stubEl();
    const hud = makeHud({ _matchTimerBadge: badge, _matchTimerKey: '' });
    hud.updateMatchTimer(0, 180, true);
    hud.updateMatchTimer(180, 180, false);
    expect(badge.textContent).toBe('3:00');
    expect(badge.style.color).toBe('#c8eeff');
    expect(badge.classList.toggle).toHaveBeenLastCalledWith('fa-timer-warn', false);
  });

  // The display face has proportional digits: a centred "1:11" -> "1:10" would move every glyph.
  it('lays the digits out from a fixed left edge in a box of fixed width, and centres OVERTIME', () => {
    const badge = stubEl();
    const hud = makeHud({
      _matchTimerBadge: badge,
      _matchTimerKey: '',
      _timerBox: { width: 62, leftPadding: 14, sidePadding: 11 },
    });
    hud.updateMatchTimer(111, 180, false);
    expect(badge.style.width).toBe('62px');
    expect(badge.style.justifyContent).toBe('flex-start');
    expect(badge.style.padding).toBe('3px 0 3px 14px');

    hud.updateMatchTimer(9, 180, false);
    expect(badge.style.width).toBe('62px');
    expect(badge.style.justifyContent).toBe('flex-start');

    hud.updateMatchTimer(0, 180, true);
    expect(badge.style.width).toBe('auto');
    expect(badge.style.justifyContent).toBe('center');
    expect(badge.style.padding).toBe('3px 11px');

    hud.updateMatchTimer(180, 180, false);
    expect(badge.style.width).toBe('62px');
    expect(badge.style.justifyContent).toBe('flex-start');
  });

  it('ignores a missing badge and bad input', () => {
    expect(() => makeHud().updateMatchTimer(10, 180, false)).not.toThrow();
    const badge = stubEl();
    const hud = makeHud({ _matchTimerBadge: badge, _matchTimerKey: '' });
    hud.updateMatchTimer(NaN, 180, false);
    expect(badge.textContent).toBe('0:00');
  });
});

describe('HUD score chip', () => {
  it('shows the rounded running score and skips unchanged values', () => {
    const value = stubEl();
    const hud = makeHud({ _scoreValueEl: value, _scoreShown: 0 });
    hud.updateObjectiveScore(12.4);
    expect(value.textContent).toBe('12');
    const writes = value.writes.textContent;
    hud.updateObjectiveScore(12.49);
    expect(value.writes.textContent).toBe(writes);
    hud._setScoreValue(150.6);
    expect(value.textContent).toBe('151');
  });

  it('reserves one digit width per character, so the chip resizes only when the score gains a digit', () => {
    const widths = [];
    const style = {};
    Object.defineProperty(style, 'minWidth', { get: () => widths[widths.length - 1], set: (v) => { widths.push(v); } });
    const value = stubEl({ style });
    const hud = makeHud({ _scoreValueEl: value, _scoreShown: 0, _scoreDigits: 1 });
    for (const score of [4, 7, 9]) hud._setScoreValue(score);
    expect(widths).toEqual([]);
    for (const score of [10, 57, 99]) hud._setScoreValue(score);
    expect(widths).toEqual(['2ch']);
    hud._setScoreValue(1280);
    hud._setScoreValue(1281);
    expect(widths).toEqual(['2ch', '4ch']);
    hud._setScoreValue(0);
    expect(widths).toEqual(['2ch', '4ch', '1ch']);
  });

  it('reads the continuously accruing score from the scoring system every frame', () => {
    const value = stubEl();
    const hud = makeHud({
      _scoreValueEl: value,
      _scoreShown: 0,
      _updateEdgeIndicators() {},
      _flushTrailCanvas() {},
    });
    hud.update({}, null, null, null, { score: 42.2 });
    expect(value.textContent).toBe('42');
  });
});

describe('HUD score popups', () => {
  let now = 0;
  beforeEach(() => {
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function makePopupHud() {
    const pool = Array.from({ length: 5 }, () => ({
      root: stubEl(),
      inner: stubEl({ animate: vi.fn(() => ({ cancel: vi.fn() })) }),
      pts: stubEl(),
      combo: stubEl(),
      anim: null,
      hideTimer: null,
    }));
    const hud = makeHud({
      _attractMode: false,
      _scorePopups: new ScorePopupQueue(),
      _popupLayer: stubEl(),
      _popupPool: pool,
      _scoreValueEl: stubEl({ animate: vi.fn() }),
      _getPopupAnchor: () => ({ x: 400, y: 300 }),
    });
    return { hud, pool };
  }

  it('renders +N in a pooled element and animates it', () => {
    const { hud, pool } = makePopupHud();
    hud.showScorePopup(3, new THREE.Vector3());
    expect(pool[0].pts.textContent).toBe('+3');
    expect(pool[0].combo.style.display).toBe('none');
    expect(pool[0].root.style.display).toBe('block');
    expect(pool[0].inner.animate).toHaveBeenCalledTimes(1);
  });

  it('shows x2 / x3 when gains follow each other within the combo window', () => {
    const { hud, pool } = makePopupHud();
    hud.showScorePopup(3);
    now += 600;
    hud.showScorePopup(3);
    now += 600;
    hud.showScorePopup(25);
    expect(pool[1].combo.textContent).toBe('x2');
    // the first popup has faded out by now, so its pooled element is reused
    expect(pool[0].pts.textContent).toBe('+25');
    expect(pool[0].combo.textContent).toBe('x3');
  });

  it('merges a rapid burst into one growing popup', () => {
    const { hud, pool } = makePopupHud();
    hud.showScorePopup(3);
    now += 100;
    hud.showScorePopup(3);
    now += 100;
    hud.showScorePopup(3);
    expect(pool[0].pts.textContent).toBe('+9');
    expect(pool[1].root.style.display).toBeUndefined();
  });

  it('draws penalties in a different colour without a combo label', () => {
    const { hud, pool } = makePopupHud();
    hud.showScorePopup(3);
    now += 600;
    hud.showScorePopup(-5);
    expect(pool[1].pts.textContent).toBe('\u20135');
    expect(pool[1].pts.style.color).not.toBe(pool[0].pts.style.color);
    expect(pool[1].combo.style.display).toBe('none');
  });

  it('does nothing while the title screen demo is running', () => {
    const { hud, pool } = makePopupHud();
    hud._attractMode = true;
    hud.showScorePopup(3);
    expect(pool[0].inner.animate).not.toHaveBeenCalled();
    expect(hud._scorePopups.active).toHaveLength(0);
  });

  it('clearing the popups hides every element', () => {
    const { hud, pool } = makePopupHud();
    hud.showScorePopup(3);
    hud._clearScorePopups();
    expect(pool[0].root.style.display).toBe('none');
    expect(hud._scorePopups.active).toHaveLength(0);
  });
});

describe('HUD labels and round chip', () => {
  it('reads as allies versus enemies', () => {
    const left = stubEl();
    const right = stubEl();
    const versus = stubEl();
    const hud = makeHud({
      _teamScoreBadge: stubEl(),
      _teamScoreLeftDots: left,
      _teamScoreRightDots: right,
      _teamScoreVersus: versus,
    });
    hud.updateTeamScoreDisplay({ allyScore: 3, enemyScore: 4, allyTotal: 4, enemyTotal: 4 });
    expect(versus.textContent).toBe('3 - 4');
    expect(left.innerHTML.match(/<span/g)).toHaveLength(4);
    expect(right.innerHTML.match(/<span/g)).toHaveLength(4);
  });

  it('does not rebuild the team dots when nothing changed', () => {
    const left = stubEl();
    const hud = makeHud({
      _teamScoreBadge: stubEl(),
      _teamScoreLeftDots: left,
      _teamScoreRightDots: stubEl(),
      _teamScoreVersus: stubEl(),
    });
    const spy = vi.spyOn(hud, '_buildTeamDotsMarkup');
    hud.updateTeamScoreDisplay({ allyScore: 4, enemyScore: 4 });
    const calls = spy.mock.calls.length;
    hud.updateTeamScoreDisplay({ allyScore: 4, enemyScore: 4 });
    expect(spy.mock.calls.length).toBe(calls);
  });

  it('writes ROUND n / N for the round progress chip and hides the attempts line at zero', () => {
    const slots = Array.from({ length: 5 }, () => ({ style: {} }));
    const counts = Array.from({ length: 5 }, () => ({ style: {}, textContent: '' }));
    const label = stubEl();
    const total = stubEl();
    const hud = makeHud({
      _progressSlots: slots,
      _progressCounts: counts,
      _roundLabelEl: label,
      _totalAttemptsBadge: total,
    });
    hud.updateRoundProgress(0, 5, [0, 0, 0, 0, 0]);
    expect(label.textContent).toBe('Round 1 / 5');
    expect(total.style.display).toBe('none');

    hud.updateRoundProgress(2, 5, [3, 1, 0, 0, 0]);
    expect(label.textContent).toBe('Round 3 / 5');
    expect(total.textContent).toBe('Attempts: 4');
    expect(total.style.display).toBe('block');
    // the per-round attempt counts stay available inside the dots
    expect(counts[0].textContent).toBe('3');
    expect(counts[1].textContent).toBe('1');

    hud.updateRoundProgress(5, 5, [3, 1, 1, 1, 1]);
    expect(label.textContent).toBe('Round 5 / 5');
  });

  it('skips the styling work when the round progress did not change', () => {
    const slots = Array.from({ length: 3 }, () => ({ style: {} }));
    const counts = Array.from({ length: 3 }, () => ({ style: {}, textContent: '' }));
    const hud = makeHud({ _progressSlots: slots, _progressCounts: counts });
    hud.updateRoundProgress(1, 3, [1, 0, 0]);
    slots[0].style.borderColor = 'sentinel';
    hud.updateRoundProgress(1, 3, [1, 0, 0]);
    expect(slots[0].style.borderColor).toBe('sentinel');
    hud.updateRoundProgress(2, 3, [1, 0, 0]);
    expect(slots[0].style.borderColor).not.toBe('sentinel');
  });
});

describe('HUD lives widget', () => {
  it('stays hidden until setLives is called, then shows one dot per life slot', () => {
    const row = stubEl();
    row.style.display = 'none';
    row.innerHTML = '';
    const hud = makeHud({
      _livesRow: row,
      _livesState: null,
      _livesKey: '',
      _livesDotSize: 12,
      _allyColor: '#00ffff',
    });
    hud._renderLives();
    expect(row.style.display).toBe('none');

    hud.setLives(2, 3);
    expect(row.style.display).toBe('flex');
    expect(row.innerHTML.match(/<span/g)).toHaveLength(3);
    // two filled bubbles in the team colour, one spent
    expect(row.innerHTML.match(/#00ffff/g).length).toBeGreaterThanOrEqual(2);

    hud.setLives(0, 3);
    expect(row.innerHTML.match(/<span/g)).toHaveLength(3);
    hud.setLives(9, 3); // clamped
    expect(row.innerHTML.match(/<span/g)).toHaveLength(3);
  });

  it('can be hidden again with zero lives slots', () => {
    const row = stubEl();
    row.style.display = 'none';
    const hud = makeHud({ _livesRow: row, _livesState: null, _livesKey: '', _livesDotSize: 12, _allyColor: '#00ffff' });
    hud.setLives(1, 3);
    hud.setLives(0, 0);
    expect(row.style.display).toBe('none');
  });
});

describe('HUD attract mode and alerts', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function makeAttractHud() {
    const panel = () => stubEl();
    const container = stubEl();
    container.firstChild = null;
    const hud = makeHud({
      _attractMode: null,
      _pauseModeActive: false,
      _roundProgress: panel(),
      _teamScoreBadge: panel(),
      _scoreChip: panel(),
      _livesRow: panel(),
      _captureAlertContainer: container,
      _edgeLayer: panel(),
      _popupLayer: panel(),
      _cloudDangerBadge: panel(),
      _menuHint: stubEl(),
      _menuHintTimer: null,
      _alertQueue: [],
      _activeAlert: null,
      _drainAlertQueue: vi.fn(),
      _clearScorePopups: vi.fn(),
    });
    return hud;
  }

  it('hides the gameplay widgets while the demo battle shows and restores them for the round', () => {
    const hud = makeAttractHud();
    hud.setIntroHintsVisible(true); // Game's per-frame signal: startFlow.shouldSpectate()
    for (const panel of [hud._roundProgress, hud._teamScoreBadge, hud._scoreChip, hud._livesRow]) {
      expect(panel.style.visibility).toBe('hidden');
    }
    expect(hud._captureAlertContainer.style.visibility).toBe('hidden');
    expect(hud._edgeLayer.style.visibility).toBe('hidden');
    expect(hud._popupLayer.style.visibility).toBe('hidden');
    expect(hud._cloudDangerBadge.style.display).toBe('none');

    hud.setIntroHintsVisible(false);
    for (const panel of [hud._roundProgress, hud._teamScoreBadge, hud._scoreChip, hud._livesRow]) {
      expect(panel.style.visibility).toBe('visible');
    }
    expect(hud._captureAlertContainer.style.visibility).toBe('visible');
    expect(hud._edgeLayer.style.visibility).toBe('visible');
  });

  it('drops capture alerts instead of queueing them during the demo battle', () => {
    const hud = makeAttractHud();
    hud.setAttractMode(true);
    hud.showCaptureAlert('Petal got scooped', '#ffffff', 'capture');
    expect(hud._alertQueue).toHaveLength(0);
    expect(hud._drainAlertQueue).not.toHaveBeenCalled();

    hud.setAttractMode(false);
    hud.showCaptureAlert('Real alert', '#ffffff', 'capture');
    expect(hud._alertQueue).toHaveLength(1);
    expect(hud._drainAlertQueue).toHaveBeenCalledTimes(1);
  });

  it('clears queued and visible alerts when the round starts', () => {
    const hud = makeAttractHud();
    const remove = vi.fn();
    hud._alertQueue.push({ message: 'old' }, { message: 'older' });
    hud._activeAlert = { el: { isConnected: true, remove } };
    hud.clearAlerts();
    expect(hud._alertQueue).toHaveLength(0);
    expect(hud._activeAlert).toBeNull();
    expect(remove).toHaveBeenCalled();
  });

  it('wipes alerts and popups when the attract mode flips', () => {
    const hud = makeAttractHud();
    hud.setAttractMode(true);
    hud._alertQueue.push({ message: 'leftover' });
    hud.setAttractMode(false);
    expect(hud._alertQueue).toHaveLength(0);
    expect(hud._clearScorePopups).toHaveBeenCalled();
  });

  it('fades the menu hint out about six seconds after the round starts', () => {
    const hud = makeAttractHud();
    hud.setAttractMode(true);
    expect(hud._menuHint.style.opacity).toBe('1');

    hud.setAttractMode(false);
    expect(hud._menuHint.style.opacity).toBe('1');
    vi.advanceTimersByTime(5900);
    expect(hud._menuHint.style.opacity).toBe('1');
    vi.advanceTimersByTime(200);
    expect(hud._menuHint.style.opacity).toBe('0');
    expect(hud._menuHint.style.transition).toContain('opacity');

    // back on the title screen the hint is there again, and its timer is cancelled
    hud.setAttractMode(true);
    expect(hud._menuHint.style.opacity).toBe('1');
    hud.setAttractMode(false);
    hud.setAttractMode(true);
    vi.advanceTimersByTime(7000);
    expect(hud._menuHint.style.opacity).toBe('1');
  });

  it('hides everything on pause and keeps the arrows hidden', () => {
    const hud = makeAttractHud();
    hud._enemyMarker = null;
    hud._hud = stubEl();
    hud.setAttractMode(false);
    hud.setPauseMode(true);
    expect(hud._roundProgress.style.opacity).toBe('0');
    expect(hud._scoreChip.style.opacity).toBe('0');
    expect(hud._edgeLayer.style.visibility).toBe('hidden');
    hud.hidePointerLockHint = vi.fn();
    hud.setPauseMode(false);
    expect(hud._scoreChip.style.opacity).toBe('1');
    expect(hud._edgeLayer.style.visibility).toBe('visible');
  });
});
