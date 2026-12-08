import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildKeyHintMarkup, parseKeyHint } from '../src/ui/keyHint.js';
import { getControlCopy } from '../src/ui/controlCopy.js';
import { HUD } from '../src/ui/HUD.js';

describe('corner key hint', () => {
  it('reads "action: key / key" lines as an action with its keys', () => {
    expect(parseKeyHint('Pause: P / Esc\nBrake: Space / Right Click')).toEqual([
      { label: 'Pause', inputs: ['P', 'Esc'], inputFirst: false },
      { label: 'Brake', inputs: ['Space', 'Right Click'], inputFirst: false },
    ]);
  });

  it('reads "input: action" lines (touch copy) with the input first', () => {
    expect(parseKeyHint('Second finger: brake')).toEqual([
      { label: 'brake', inputs: ['Second finger'], inputFirst: true },
    ]);
  });

  it('reads lower-case key names as keys too (an action never flips to the right of its keys)', () => {
    expect(parseKeyHint('Pause: p / esc\nBrake: space / right click')).toEqual([
      { label: 'Pause', inputs: ['p', 'esc'], inputFirst: false },
      { label: 'Brake', inputs: ['space', 'right click'], inputFirst: false },
    ]);
    expect(parseKeyHint('Move: arrow keys / wasd')).toEqual([
      { label: 'Move', inputs: ['arrow keys', 'wasd'], inputFirst: false },
    ]);
    expect(parseKeyHint('Fire: mouse')).toEqual([{ label: 'Fire', inputs: ['mouse'], inputFirst: false }]);
  });

  it('reads symbol keys as keys', () => {
    expect(parseKeyHint('Steer: \u2190 / \u2192')).toEqual([
      { label: 'Steer', inputs: ['\u2190', '\u2192'], inputFirst: false },
    ]);
  });

  it('still flips a line whose right side is a phrase, in any case of the left side', () => {
    expect(parseKeyHint('Second finger: brake')[0]).toMatchObject({ label: 'brake', inputs: ['Second finger'], inputFirst: true });
    expect(parseKeyHint('two fingers: slow down')[0]).toMatchObject({ label: 'slow down', inputs: ['two fingers'], inputFirst: true });
    expect(parseKeyHint('Hold: right click to brake')[0]).toMatchObject({ label: 'right click to brake', inputs: ['Hold'], inputFirst: true });
  });

  it('draws lower-case keys as keycaps after the action', () => {
    const markup = buildKeyHintMarkup('Pause: p / esc');
    expect(markup).toBe('<span class="fa-keyhint-row"><span class="fa-keyhint-label">Pause</span><kbd class="fa-keycap">p</kbd><kbd class="fa-keycap">esc</kbd></span>');
  });

  it('keeps a line without a colon as plain text and skips empty lines', () => {
    expect(parseKeyHint('Hold to brake\n\n')).toEqual([{ label: 'Hold to brake', inputs: [], inputFirst: false }]);
    expect(parseKeyHint('')).toEqual([]);
    expect(parseKeyHint(undefined)).toEqual([]);
  });

  it('draws every input of the mouse and touch copy as a keycap', () => {
    const mouse = buildKeyHintMarkup(getControlCopy('mouse').menuHint);
    expect(mouse.match(/<kbd class="fa-keycap">/g)).toHaveLength(4);
    expect(mouse.match(/class="fa-keyhint-row"/g)).toHaveLength(2);
    for (const word of ['Pause', 'P', 'Esc', 'Brake', 'Space', 'Right Click']) expect(mouse).toContain(`>${word}<`);

    const touch = buildKeyHintMarkup(getControlCopy('touch').menuHint);
    expect(touch).toContain('<kbd class="fa-keycap">Second finger</kbd><span class="fa-keyhint-label">brake</span>');
  });

  it('escapes the copy', () => {
    const markup = buildKeyHintMarkup('Fire: <b> / A&B');
    expect(markup).not.toContain('<b>');
    expect(markup).toContain('&lt;b&gt;');
    expect(markup).toContain('A&amp;B');
  });

  it('index.html ships the mouse hint already drawn, so it looks the same before the game sets it', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toContain(`<div id="menu-hint">${buildKeyHintMarkup(getControlCopy('mouse').menuHint)}</div>`);
  });

  it('the HUD rebuilds the hint only when the copy changes', () => {
    let writes = 0;
    let html = '';
    const el = {};
    Object.defineProperty(el, 'innerHTML', { get: () => html, set: (value) => { html = value; writes += 1; } });
    const hud = Object.create(HUD.prototype);
    hud._menuHint = el;

    hud.setMenuHintText('Pause: P / Esc');
    hud.setMenuHintText('Pause: P / Esc');
    expect(writes).toBe(1);
    expect(html).toContain('<kbd class="fa-keycap">Esc</kbd>');

    hud.setMenuHintText('Second finger: brake');
    expect(writes).toBe(2);
    expect(html).toContain('Second finger');

    hud.setMenuHintText(null);
    expect(writes).toBe(2);
  });
});
