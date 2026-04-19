import { afterEach, describe, it, expect } from 'vitest';
import { IntroFlow } from '../src/ui/IntroFlow.js';

function mountIntroDom() {
  const promptText = { innerHTML: '' };
  const clickPrompt = {
    classList: { add() {}, remove() {} },
    querySelector(selector) {
      return selector === '.text' ? promptText : null;
    },
  };
  const countdown = { id: 'intro-countdown', style: {}, textContent: '' };
  const body = {
    appendChild(node) {
      if (node?.id === 'intro-countdown') {
        countdown.style = node.style ?? {};
        countdown.textContent = node.textContent ?? '';
      }
    },
  };

  globalThis.document = {
    body,
    getElementById(id) {
      if (id === 'click-prompt') return clickPrompt;
      if (id === 'intro-countdown') return null;
      return null;
    },
    createElement() {
      return { id: '', style: {}, textContent: '' };
    },
  };
}

describe('IntroFlow', () => {
  afterEach(() => {
    delete globalThis.document;
  });

  it('starts automatically after a short countdown', () => {
    mountIntroDom();
    const flow = new IntroFlow();

    flow.update(1.4, { anyClickEver: false });

    expect(flow.state).toBe('assisted1');
    expect(flow.shouldSpectate()).toBe(false);
  });

  it('starts immediately when the player clicks early', () => {
    mountIntroDom();
    const flow = new IntroFlow();

    flow.update(0.05, { anyClickEver: true });

    expect(flow.state).toBe('assisted1');
  });
});