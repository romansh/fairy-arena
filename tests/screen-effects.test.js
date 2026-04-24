import { describe, it, expect, afterEach } from 'vitest';
import { ScreenEffects } from '../src/ui/ScreenEffects.js';

function installDocumentStub() {
  const body = {
    appendChild() {},
  };
  globalThis.document = {
    body,
    createElement() {
      return {
        style: {},
      };
    },
  };
}

describe('ScreenEffects directional damage flash', () => {
  afterEach(() => {
    delete globalThis.document;
  });

  it('composites directional flashes from multiple hit sides', () => {
    installDocumentStub();
    const effects = new ScreenEffects();

    effects.triggerDamage(1, 'left');
    effects.triggerDamage(0.8, 'right');
    effects.update();

    expect(effects._overlay.style.boxShadow).toContain('inset 220px 0');
    expect(effects._overlay.style.boxShadow).toContain('inset -220px 0');
    expect(effects._halo.style.background).toContain('radial-gradient');
    expect(Number(effects._halo.style.opacity)).toBeGreaterThan(0);
  });

  it('decays bursts and clears overlay shadow', () => {
    installDocumentStub();
    const effects = new ScreenEffects();

    effects.triggerDamage(1, 'top');
    for (let i = 0; i < 8; i++) {
      effects.update();
    }

    expect(effects._overlay.style.boxShadow).toBe('none');
    expect(effects._halo.style.opacity).toBe('0');
  });
});
