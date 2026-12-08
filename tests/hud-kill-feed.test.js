import { describe, it, expect } from 'vitest';
import { HUD } from '../src/ui/HUD.js';

function createFeedStub() {
  const children = [];
  return {
    children,
    appendChild(node) {
      children.push(node);
    },
    removeChild(node) {
      const index = children.indexOf(node);
      if (index >= 0) children.splice(index, 1);
    },
    get firstChild() {
      return children[0] ?? null;
    },
  };
}

describe('HUD kill feed entries', () => {
  it('keeps a maximum of five entries and uses themed class markup', () => {
    const hud = Object.create(HUD.prototype);
    hud._killFeed = createFeedStub();
    hud._esc = (value) => value;

    const previousRAF = globalThis.requestAnimationFrame;
    const previousDocument = globalThis.document;
    const previousTimeout = globalThis.setTimeout;
    globalThis.requestAnimationFrame = (fn) => {
      fn();
      return 0;
    };
    globalThis.setTimeout = () => 0;
    globalThis.document = {
      createElement() {
        return {
          className: '',
          innerHTML: '',
          classList: { add() {} },
          remove() {},
        };
      },
    };

    for (let i = 0; i < 7; i++) {
      hud.showKillFeed(`Killer ${i}`, `Victim ${i}`);
    }

    expect(hud._killFeed.children.length).toBe(5);
    expect(hud._killFeed.children[4].innerHTML).toContain('kill-killer');
    expect(hud._killFeed.children[4].innerHTML).toContain('kill-victim');
    // the arrow between the names is drawn by CSS: an empty span, hidden from screen readers, no "->" text
    expect(hud._killFeed.children[4].innerHTML).toContain('<span class="kill-arrow" aria-hidden="true"></span>');
    expect(hud._killFeed.children[4].innerHTML).not.toContain('->');
    expect(hud._killFeed.children[4].innerHTML).not.toContain('-&gt;');

    globalThis.requestAnimationFrame = previousRAF;
    globalThis.document = previousDocument;
    globalThis.setTimeout = previousTimeout;
  });
});
