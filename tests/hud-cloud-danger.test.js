import { describe, expect, it } from 'vitest';
import { HUD } from '../src/ui/HUD.js';

// An element whose every write (style property or text) is recorded.
function recordingEl(log, name) {
  let text = '';
  const style = new Proxy({}, {
    set(target, prop, value) {
      log.push(`${name}.${String(prop)}=${value}`);
      target[prop] = value;
      return true;
    },
  });
  return {
    style,
    get textContent() { return text; },
    set textContent(value) { text = value; log.push(`${name}.textContent=${value}`); },
  };
}

function makeHud(props = {}) {
  const log = [];
  const hud = Object.create(HUD.prototype);
  Object.assign(hud, {
    _cloudDangerBadge: recordingEl(log, 'badge'),
    _cloudDangerIcon: recordingEl(log, 'icon'),
    _cloudDangerGap: recordingEl(log, 'gap'),
    _cloudDangerKey: null,
    _attractMode: false,
    ...props,
  });
  return { hud, log };
}

describe('HUD cloud badge', () => {
  it('writes the DOM once for sixty identical calls (Game calls it every frame)', () => {
    const { hud, log } = makeHud();
    hud.updateCloudDanger('DANGER', 0.5, 5.04);
    const first = log.length;
    // display, border colour, glow and opacity on the badge, the icon colour and the distance text
    expect(first).toBe(6);
    expect(hud._cloudDangerGap.textContent).toBe('5.0 m');
    expect(hud._cloudDangerBadge.style.display).toBe('flex');

    for (let i = 0; i < 60; i++) hud.updateCloudDanger('DANGER', 0.5, 5.04);
    expect(log.length).toBe(first);
  });

  it('does not write for a change that is not drawn (distance under 0.1 m, opacity under 0.01)', () => {
    const { hud, log } = makeHud();
    hud.updateCloudDanger('DANGER', 0.5, 5.04);
    const first = log.length;
    hud.updateCloudDanger('DANGER', 0.5004, 5.0401);
    hud.updateCloudDanger('DANGER', 0.4996, 5.0399);
    expect(log.length).toBe(first);
  });

  it('writes again when the distance changes', () => {
    const { hud, log } = makeHud();
    hud.updateCloudDanger('DANGER', 0.5, 5.0);
    const first = log.length;
    hud.updateCloudDanger('DANGER', 0.5, 4.6);
    expect(log.length).toBeGreaterThan(first);
    expect(hud._cloudDangerGap.textContent).toBe('4.6 m');
    const second = log.length;
    hud.updateCloudDanger('DANGER', 0.5, 4.6);
    expect(log.length).toBe(second);
  });

  it('writes again when the level changes, with the new colours', () => {
    const { hud, log } = makeHud();
    hud.updateCloudDanger('DANGER', 0.5, 4.0);
    const iconColor = hud._cloudDangerIcon.style.color;
    const border = hud._cloudDangerBadge.style.borderColor;
    const first = log.length;
    hud.updateCloudDanger('CRITICAL', 0.5, 4.0);
    expect(log.length).toBeGreaterThan(first);
    expect(hud._cloudDangerIcon.style.color).not.toBe(iconColor);
    expect(hud._cloudDangerBadge.style.borderColor).not.toBe(border);
  });

  it('writes again when the urgency changes the opacity by a visible step', () => {
    const { hud, log } = makeHud();
    hud.updateCloudDanger('CAUTION', 0.1, 7.0);
    const first = log.length;
    hud.updateCloudDanger('CAUTION', 0.6, 7.0);
    expect(log.length).toBeGreaterThan(first);
    expect(hud._cloudDangerBadge.style.opacity).toBe('0.86');
  });

  it('hides once while the cloud is far away, and shows (and writes) again when it comes back', () => {
    const { hud, log } = makeHud();
    hud.hideCloudDanger(); // nothing was showing: nothing to write
    hud.updateCloudDanger('SAFE', 0, Infinity);
    expect(log).toEqual([]);

    hud.updateCloudDanger('CAUTION', 0.3, 7.5);
    const shown = log.length;
    for (let i = 0; i < 30; i++) hud.updateCloudDanger('SAFE', 0, Infinity);
    expect(log.slice(shown)).toEqual(['badge.display=none']);

    hud.updateCloudDanger('CAUTION', 0.3, 7.5); // the very same values as before the hide
    expect(log.length).toBe(shown + 1 + shown);
    expect(hud._cloudDangerBadge.style.display).toBe('flex');
  });

  it('stays hidden during the title screen demo (it is hidden already: nothing to write)', () => {
    const { hud, log } = makeHud({ _attractMode: true });
    hud.updateCloudDanger('CRITICAL', 0.9, 1.0);
    expect(log).toEqual([]);
    expect(hud._cloudDangerKey).toBe(null);
  });
});
