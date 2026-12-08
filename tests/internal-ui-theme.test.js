import { describe, it, expect, afterEach } from 'vitest';
import { ensureInternalUiTheme, INTERNAL_UI_CSS, sparklesMarkup } from '../src/ui/InternalUiTheme.js';
import { ensureDevUiTheme, DEV_UI_CSS } from '../src/ui/DevUiTheme.js';

function fakeDocument(appended) {
  return {
    head: {
      appendChild(node) {
        appended.push(node);
      },
    },
    createElement() {
      return { id: '', textContent: '' };
    },
    getElementById() {
      return null;
    },
  };
}

describe('Internal UI theme injection', () => {
  afterEach(() => {
    delete globalThis.document;
  });

  it('injects stylesheet once with core internal UI classes', () => {
    const appended = [];
    globalThis.document = fakeDocument(appended);

    ensureInternalUiTheme();

    expect(appended.length).toBe(1);
    expect(appended[0].textContent).toContain('.fa-ui-modal-overlay');
    expect(appended[0].textContent).toContain('.fa-ui-card');
    expect(appended[0].textContent).toContain('.fa-ov-card');

    ensureInternalUiTheme();
    expect(appended.length).toBe(1);
  });

  it('keeps the developer panels out of the player stylesheet: they have their own, injected once', () => {
    expect(INTERNAL_UI_CSS).not.toContain('.fa-ui-floating-panel');
    expect(INTERNAL_UI_CSS).not.toContain('.fa-ui-pause-dev');

    const appended = [];
    globalThis.document = fakeDocument(appended);
    ensureDevUiTheme();
    ensureDevUiTheme();

    expect(appended.length).toBe(1);
    expect(appended[0].textContent).toBe(DEV_UI_CSS);
    expect(DEV_UI_CSS).toContain('.fa-ui-floating-panel');
    expect(DEV_UI_CSS).toContain('.fa-ui-pause-dev');
  });

  it('never blurs the scene behind an overlay and only animates transform / opacity', () => {
    // backdrop-filter re-blurs the whole WebGL canvas on every frame it changes.
    expect(INTERNAL_UI_CSS).not.toMatch(/backdrop-filter\s*:/);
    const keyframes = [...INTERNAL_UI_CSS.matchAll(/@keyframes\s+\w+\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)].map((m) => m[1]);
    expect(keyframes.length).toBeGreaterThan(5);
    for (const body of keyframes) {
      const properties = [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      expect(properties.filter((name) => name !== 'transform' && name !== 'opacity')).toEqual([]);
    }
  });

  it('builds the decorative sparkles as hidden, pointer-free markup', () => {
    const html = sparklesMarkup();
    expect(html).toContain('aria-hidden="true"');
    expect(html.match(/<i><\/i>/g)).toHaveLength(6);
    expect(sparklesMarkup(2).match(/<i><\/i>/g)).toHaveLength(2);
    expect(sparklesMarkup(0)).not.toContain('<i>');
  });
});
