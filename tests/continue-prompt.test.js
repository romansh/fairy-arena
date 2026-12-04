import { describe, expect, it } from 'vitest';
import { ContinuePrompt, buildContinuePromptCopy, getControlWait } from '../src/ui/ContinuePrompt.js';

describe('getControlWait: what the game waits for after an ad', () => {
  const captured = { expectsLock: true, capturedThisRound: true, locked: false };

  it('a captured mouse without its lock waits for the click', () => {
    expect(getControlWait(captured)).toBe('lock');
  });

  it('nothing to wait for while the lock is there or its request is in flight', () => {
    expect(getControlWait({ ...captured, locked: true })).toBeNull();
    expect(getControlWait({ ...captured, lockRequestPending: true })).toBeNull();
  });

  it('touch and cursor-follow never wait', () => {
    expect(getControlWait({ ...captured, touch: true })).toBeNull();
    expect(getControlWait({ ...captured, expectsLock: false })).toBeNull(); // cursor-follow
    expect(getControlWait({ expectsLock: false, hasFocus: false })).toBeNull(); // the cursor steers without focus
  });

  it('a mouse that never had the lock this round has nothing to take back', () => {
    expect(getControlWait({ ...captured, capturedThisRound: false })).toBeNull();
  });

  it('keyboard play waits only when the page lost the keyboard focus', () => {
    expect(getControlWait({ ...captured, capturedThisRound: false, keyboardRound: true })).toBeNull();
    expect(getControlWait({ ...captured, capturedThisRound: false, keyboardRound: true, hasFocus: false })).toBe('focus');
    expect(getControlWait({ touch: true, keyboardRound: true, hasFocus: false })).toBeNull();
  });
});

describe('buildContinuePromptCopy', () => {
  it('names the round and offers PLAY with the Enter alternative', () => {
    expect(buildContinuePromptCopy({ roundNumber: 3 })).toEqual({ title: 'ROUND 3', action: 'Play', alt: 'or press Enter' });
  });

  it('says what the revive gave', () => {
    expect(buildContinuePromptCopy({ roundNumber: 3, revive: true }).title).toBe('+1 LIFE');
  });

  it('without the focus a key cannot answer: no Enter line', () => {
    expect(buildContinuePromptCopy({ roundNumber: 2, kind: 'focus' }).alt).toBe('');
  });

  it('copes with a missing round number', () => {
    expect(buildContinuePromptCopy({ roundNumber: undefined }).title).toBe('ROUND 1');
  });
});

/** Enough of a DOM for the prompt: elements with style, attributes, children and text. */
function fakeDocument() {
  const make = (tag) => ({
    tag,
    style: {},
    attributes: {},
    children: [],
    textContent: '',
    setAttribute(name, value) { this.attributes[name] = String(value); },
    append(...nodes) { this.children.push(...nodes); },
    appendChild(node) { this.children.push(node); return node; },
    remove() { this.removed = true; },
  });
  return { body: make('body'), createElement: make };
}

describe('ContinuePrompt view', () => {
  it('builds itself on first show, ignores the pointer and shows the copy', () => {
    const doc = fakeDocument();
    const prompt = new ContinuePrompt(doc);
    expect(doc.body.children).toHaveLength(0);

    prompt.show(buildContinuePromptCopy({ roundNumber: 4 }));
    expect(prompt.visible).toBe(true);
    const [root] = doc.body.children;
    expect(root.style.cssText).toContain('pointer-events:none');
    expect(root.style.opacity).toBe('1');
    expect(root.children.map((el) => el.textContent)).toEqual(['ROUND 4', 'Play', 'or press Enter']);

    prompt.hide();
    expect(prompt.visible).toBe(false);
    expect(root.style.opacity).toBe('0');
    expect(root.style.visibility).toBe('hidden');
  });

  it('hides the alternative line when there is none and reuses its element', () => {
    const doc = fakeDocument();
    const prompt = new ContinuePrompt(doc);
    prompt.show(buildContinuePromptCopy({ roundNumber: 2 }));
    prompt.show(buildContinuePromptCopy({ roundNumber: 2, kind: 'focus' }));
    expect(doc.body.children).toHaveLength(1);
    expect(doc.body.children[0].children[2].style.display).toBe('none');
  });

  it('is a safe no-op without a document', () => {
    const prompt = new ContinuePrompt(null);
    prompt.show(buildContinuePromptCopy());
    prompt.hide();
    expect(prompt.visible).toBe(false);
  });
});
