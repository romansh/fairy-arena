// The title screen's Fairy Dust strip: balance, best round, one button per fairy look and the
// daily gift line under them.
// One click (or tap) selects an owned look or buys an affordable one; locked looks show their
// price and shake. The look buttons are the only part of the title screen that takes the pointer
// (index.html: `#click-prompt.visible .ts-meta.shown .ts-looks`), so a click on them never starts the
// round; a click on the rest of the strip does, like one anywhere else on the title screen.

import { dustIconMarkup } from './roundReward.js';

const SPARKLE_PATH = 'M8 0C8.7 4.3 11.7 7.3 16 8C11.7 8.7 8.7 11.7 8 16C7.3 11.7 4.3 8.7 0 8C4.3 7.3 7.3 4.3 8 0Z';
const STATES = ['selected', 'owned', 'affordable', 'locked'];
// Classic keeps the team colour on the ring.
const TEAM_RING = '#5ff3ff';

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function describeLook(item) {
  if (item.state === 'selected') return `${item.name}: selected`;
  if (item.state === 'owned') return `${item.name}: tap to use`;
  return `${item.name}: ${item.price} Fairy Dust`;
}

export class LookStrip {
  constructor(root, { onPick = null } = {}) {
    this._root = root ?? null;
    this._onPick = onPick;
    this._buttons = new Map();
    this._ids = '';
    this._renderKey = '';
    this._onClick = this._onClick.bind(this);
    this._root?.addEventListener?.('click', this._onClick);
  }

  /** model: Cosmetics.buildLookStripModel(...). Cheap to call again with the same model. */
  render(model) {
    const root = this._root;
    if (!root || !model) return;
    const key = JSON.stringify(model);
    if (key === this._renderKey) return;
    this._renderKey = key;
    root.classList?.toggle?.('shown', model.visible === true);
    if (!model.visible) return;

    const ids = model.items.map((item) => item.id).join(',');
    if (ids !== this._ids) this._build(model.items, ids);
    if (this._balanceEl) this._balanceEl.textContent = String(model.balance);
    if (this._bestEl) {
      this._bestEl.textContent = model.bestRound > 0 ? `Best: Round ${model.bestRound}` : '';
      this._bestEl.hidden = !(model.bestRound > 0);
    }
    if (this._dailyEl) {
      const daily = typeof model.daily === 'string' ? model.daily : '';
      this._dailyEl.innerHTML = daily ? `${dustIconMarkup('0.9em')}${escapeHtml(daily)}` : '';
      this._dailyEl.hidden = !daily;
    }
    for (const item of model.items) {
      const button = this._buttons.get(item.id);
      if (!button) continue;
      for (const state of STATES) button.classList.toggle(`is-${state}`, item.state === state);
      button.setAttribute('aria-pressed', item.state === 'selected' ? 'true' : 'false');
      const label = describeLook(item);
      button.setAttribute('aria-label', label);
      button.title = label;
      const price = button.querySelector('.ts-look-price');
      if (price) {
        const showPrice = item.state === 'locked' || item.state === 'affordable';
        price.innerHTML = showPrice ? `${dustIconMarkup('0.85em')}${item.price}` : '';
      }
    }
  }

  /** Short feedback on a button: 'bought' pops it, 'locked' shakes it. */
  flash(id, action) {
    const button = this._buttons.get(id);
    const name = action === 'locked' ? 'shake' : (action === 'bought' ? 'pop' : null);
    if (!button || !name) return;
    button.classList.remove('shake', 'pop');
    void button.offsetWidth; // restart the animation
    button.classList.add(name);
  }

  _build(items, ids) {
    const doc = this._root.ownerDocument ?? globalThis.document;
    if (!doc) return;
    this._ids = ids;
    this._buttons.clear();
    this._root.textContent = '';

    const wallet = doc.createElement('div');
    wallet.className = 'ts-wallet';
    wallet.title = 'Fairy Dust';
    wallet.innerHTML = `${dustIconMarkup()}<span data-role="balance">0</span>`;
    this._balanceEl = wallet.querySelector('[data-role="balance"]');

    const group = doc.createElement('div');
    group.className = 'ts-looks';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Fairy looks');
    for (const item of items) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.tabIndex = -1;
      button.className = 'ts-look';
      button.dataset.look = item.id;
      button.style.setProperty('--trail', item.trail);
      button.style.setProperty('--ring', item.ring ?? TEAM_RING);
      if (item.prism) {
        button.classList.add('is-prism');
        button.style.setProperty('--prism', `conic-gradient(${[...item.prism, item.prism[0]].join(',')})`);
      }
      button.innerHTML = `<span class="ts-look-gem"><svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="${SPARKLE_PATH}"/></svg></span><span class="ts-look-price"></span>`;
      group.appendChild(button);
      this._buttons.set(item.id, button);
    }

    const best = doc.createElement('div');
    best.className = 'ts-best';
    this._bestEl = best;

    const daily = doc.createElement('div');
    daily.className = 'ts-daily';
    daily.hidden = true;
    this._dailyEl = daily;

    this._root.append(wallet, group, best, daily);
  }

  _onClick(event) {
    const button = event?.target?.closest?.('[data-look]');
    if (!button || !this._root?.contains?.(button)) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    // A focused button would take Enter / Space, which start the round on the title screen.
    button.blur?.();
    this._onPick?.(button.dataset.look);
  }

  dispose() {
    this._root?.removeEventListener?.('click', this._onClick);
  }
}
