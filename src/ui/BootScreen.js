// Drives the #boot-screen element from index.html: the loading bar and stage
// label while the game starts, and full-screen messages in the same look when
// WebGL is unavailable or the graphics context is lost.

const INITIAL_PROGRESS = 0.04; // matches the bar width painted by index.html
const FADE_OUT_MS = 320;

export const BOOT_MESSAGES = Object.freeze({
  webglUnavailable: Object.freeze({
    title: 'Your browser could not start 3D graphics',
    text: 'Fairy Arena needs WebGL 2. It is usually turned off together with hardware acceleration, or blocked for this graphics driver.',
    tips: Object.freeze([
      'Chrome or Edge: open Settings > System, turn on "Use graphics acceleration when available" and restart the browser.',
      'Firefox: open Settings > General > Performance and allow hardware acceleration.',
      'Update your browser and graphics drivers, or try another browser such as Chrome, Edge or Firefox.',
    ]),
    actionLabel: 'Try again',
  }),
  contextLost: Object.freeze({
    title: 'The graphics stopped responding',
    text: 'Your graphics driver was reset, so the battle is paused. Reload to continue.',
    tips: Object.freeze([]),
    actionLabel: 'Reload the game',
  }),
  contextRestored: Object.freeze({
    title: 'The graphics are back',
    text: 'Reload to jump back into the arena.',
    tips: Object.freeze([]),
    actionLabel: 'Reload',
  }),
  loadFailed: Object.freeze({
    title: 'The Fairy Arena failed to prepare for battle',
    text: 'Something went wrong while loading. Reloading the page usually fixes it.',
    tips: Object.freeze([]),
    actionLabel: 'Reload',
  }),
});

function reloadPage() {
  globalThis.location?.reload?.();
}

export class BootScreen {
  constructor(root = globalThis.document?.getElementById?.('boot-screen') ?? null) {
    this.root = root;
    this._fill = root?.querySelector?.('.boot-progress-fill') ?? null;
    this._bar = root?.querySelector?.('.boot-progress') ?? null;
    this._stage = root?.querySelector?.('[data-role="stage"]') ?? null;
    this._progress = INITIAL_PROGRESS;
    this._label = this._stage?.textContent ?? '';
    this._hideTimer = null;
  }

  get progress() {
    return this._progress;
  }

  /** Shows overall loading progress (0..1, never moves back) and the stage label. */
  update(label, fraction) {
    if (!this.root) return;
    const shown = INITIAL_PROGRESS + (1 - INITIAL_PROGRESS) * Math.min(1, Math.max(0, Number(fraction) || 0));
    if (shown > this._progress) {
      this._progress = shown;
      if (this._fill) this._fill.style.transform = `scaleX(${shown.toFixed(4)})`;
      this._bar?.setAttribute?.('aria-valuenow', `${Math.round(shown * 100)}`);
    }
    if (typeof label === 'string' && label && label !== this._label) {
      this._label = label;
      if (this._stage) this._stage.textContent = label;
    }
  }

  /** Fades the screen out; the element stays in the DOM for later messages. */
  hide() {
    if (!this.root) return;
    this.root.classList.add('hidden');
    this.root.setAttribute?.('aria-busy', 'false');
    clearTimeout(this._hideTimer);
    this._hideTimer = setTimeout(() => {
      if (this.root.classList.contains('hidden')) this.root.style.display = 'none';
    }, FADE_OUT_MS);
  }

  /**
   * Replaces the loading bar with a message in the boot-screen style and
   * brings the screen back on top of the game.
   * @param {{ title: string, text?: string, tips?: string[], actionLabel?: string, onAction?: () => void }} message
   */
  showMessage(message) {
    const root = this.root;
    const doc = globalThis.document;
    if (!root || !doc?.createElement) return;
    clearTimeout(this._hideTimer);

    root.querySelector('.boot-message')?.remove();
    const box = doc.createElement('div');
    box.className = 'boot-message';
    box.setAttribute('role', 'alert');

    const title = doc.createElement('div');
    title.className = 'boot-message-title';
    title.textContent = message.title;
    box.appendChild(title);

    if (message.text) {
      const text = doc.createElement('p');
      text.className = 'boot-message-text';
      text.textContent = message.text;
      box.appendChild(text);
    }

    if (message.tips?.length) {
      const list = doc.createElement('ul');
      list.className = 'boot-message-tips';
      for (const tip of message.tips) {
        const item = doc.createElement('li');
        item.textContent = tip;
        list.appendChild(item);
      }
      box.appendChild(list);
    }

    if (message.actionLabel) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'boot-message-action';
      button.textContent = message.actionLabel;
      button.addEventListener('click', () => (message.onAction ?? reloadPage)());
      box.appendChild(button);
    }

    const card = root.querySelector('.boot-card') ?? root;
    card.appendChild(box);
    root.classList.add('boot-screen--message');
    root.classList.remove('hidden');
    root.style.display = '';
    root.setAttribute('aria-busy', 'false');
    if (doc.pointerLockElement) doc.exitPointerLock?.();
  }
}
