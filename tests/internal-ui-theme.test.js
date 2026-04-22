import { describe, it, expect, afterEach } from 'vitest';
import { ensureInternalUiTheme } from '../src/ui/InternalUiTheme.js';

describe('Internal UI theme injection', () => {
  afterEach(() => {
    delete globalThis.document;
  });

  it('injects stylesheet once with core internal UI classes', () => {
    const appended = [];
    globalThis.document = {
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

    ensureInternalUiTheme();

    expect(appended.length).toBe(1);
    expect(appended[0].textContent).toContain('.fa-ui-modal-overlay');
    expect(appended[0].textContent).toContain('.fa-ui-floating-panel');

    ensureInternalUiTheme();
    expect(appended.length).toBe(1);
  });
});
