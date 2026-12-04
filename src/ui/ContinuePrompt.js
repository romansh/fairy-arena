// "Ready?" prompt for the moment the game has to wait for the player after an ad or a rewarded
// offer: the next round (or the revived one) is set up, but the player cannot steer yet.
//
// Two reasons to wait (getControlWait):
//  - 'lock':  the player flies with the captured mouse and the ad (or the offer button) took the
//             pointer lock away. Only a click (or a key press) can take it back; flying on without
//             it would send the fairy into a wall.
//  - 'focus': keyboard play, and the page no longer has the keyboard focus (the portal's ad was on
//             top of the game frame): key presses would not arrive until the player clicks in.
// Touch and cursor-follow play need neither and go on by themselves.
//
// The view is the title screen's PLAY pill under a round-overlay title ("ROUND 3" / "+1 LIFE"), so
// it reads as the same "press PLAY" the player started the game with. It ignores the pointer: the
// click lands on the canvas, where Input turns it into the pointer-lock request (the same gesture
// the title screen's PLAY uses).

/** 'lock' | 'focus' | null: what the game has to wait for before the player has control again. */
export function getControlWait({
  touch = false,
  expectsLock = false,
  capturedThisRound = false,
  locked = false,
  lockRequestPending = false,
  keyboardRound = false,
  hasFocus = true,
} = {}) {
  if (touch) return null;
  // A request already in flight (the click that dismissed the round overlay) settles by itself:
  // granted it resumes, refused it switches to cursor-follow.
  if (expectsLock && capturedThisRound && !keyboardRound && !locked && !lockRequestPending) return 'lock';
  if (keyboardRound && !hasFocus) return 'focus';
  return null;
}

/** Text of the prompt: { title, action, alt }. */
export function buildContinuePromptCopy({ roundNumber = 1, revive = false, kind = 'lock' } = {}) {
  const round = Math.max(1, Math.round(Number(roundNumber) || 1));
  return {
    title: revive ? '+1 LIFE' : `ROUND ${round}`,
    action: 'Play',
    // Keys reach the game only while it has the focus; without it the click is the only way in.
    alt: kind === 'lock' ? 'or press Enter' : '',
  };
}

// Same look as the round overlay's title (Game._doShowRoundOverlay) and the title screen's PLAY
// pill and "or press Enter" line (index.html, #click-prompt .ts-play / .ts-alt).
const ROOT_STYLE = [
  'position:fixed',
  'inset:0',
  'display:flex',
  'flex-direction:column',
  'align-items:center',
  'justify-content:center',
  'gap:clamp(10px,2.2vh,18px)',
  'z-index:9998',
  'pointer-events:none',
  'user-select:none',
  '-webkit-user-select:none',
  'text-align:center',
  'opacity:0',
  'visibility:hidden',
  'transition:opacity 180ms ease',
].join(';');

const TITLE_STYLE = [
  'color:#fff0d1',
  'font-family:system-ui,sans-serif',
  'font-size:clamp(34px,6.4vw,56px)',
  'font-weight:950',
  'letter-spacing:2px',
  'line-height:1.1',
  'text-shadow:0 2px 8px rgba(0,0,0,1), 0 0 26px rgba(0,0,0,0.95), 2px 2px 0 rgba(0,0,0,0.9)',
].join(';');

const PLAY_STYLE = [
  'display:inline-block',
  'border-radius:999px',
  'padding:0.46em 1.9em 0.5em',
  'background:linear-gradient(90deg,#8e4be4 0%,#b690ff 100%)',
  'color:#fff9d5',
  "font:900 clamp(22px,4.8vh,40px)/1 'Rajdhani','Segoe UI',sans-serif",
  'letter-spacing:1.6px',
  'text-transform:uppercase',
  'text-shadow:0 1px 2px rgba(46,29,70,0.55)',
  'box-shadow:0 8px 22px rgba(92,31,177,0.32),0 0 26px rgba(182,144,255,0.5)',
  'animation:clickPromptPulse 2.4s ease-in-out infinite',
].join(';');

const ALT_STYLE = [
  'color:rgba(240,222,192,0.96)',
  "font:840 clamp(13px,2.5vh,19px)/1.2 'Rajdhani','Segoe UI',sans-serif",
  'letter-spacing:0.4px',
  'text-shadow:0 2px 5px rgba(0,0,0,1), 0 0 14px rgba(0,0,0,0.88), 1px 1px 0 rgba(0,0,0,0.84)',
].join(';');

export class ContinuePrompt {
  constructor(doc = globalThis.document) {
    this._doc = doc ?? null;
    this._root = null;
    this._title = null;
    this._action = null;
    this._alt = null;
    this._visible = false;
    this._key = '';
  }

  get visible() { return this._visible; }

  _ensure() {
    if (this._root || !this._doc?.createElement || !this._doc.body) return this._root;
    const root = this._doc.createElement('div');
    root.style.cssText = ROOT_STYLE;
    root.setAttribute('data-role', 'continue-prompt');
    root.setAttribute('aria-hidden', 'true');
    const title = this._doc.createElement('div');
    title.style.cssText = TITLE_STYLE;
    const action = this._doc.createElement('div');
    action.style.cssText = PLAY_STYLE;
    const alt = this._doc.createElement('div');
    alt.style.cssText = ALT_STYLE;
    root.append(title, action, alt);
    this._doc.body.appendChild(root);
    this._root = root;
    this._title = title;
    this._action = action;
    this._alt = alt;
    return root;
  }

  /** Shows `copy` ({ title, action, alt }); cheap to call every frame with the same copy. */
  show(copy) {
    const key = `${copy?.title ?? ''}|${copy?.action ?? ''}|${copy?.alt ?? ''}`;
    if (this._visible && key === this._key) return;
    const root = this._ensure();
    if (!root) return;
    if (key !== this._key) {
      this._key = key;
      this._title.textContent = copy?.title ?? '';
      this._action.textContent = copy?.action ?? '';
      this._alt.textContent = copy?.alt ?? '';
      this._alt.style.display = copy?.alt ? '' : 'none';
    }
    this._visible = true;
    root.style.visibility = 'visible';
    root.style.opacity = '1';
    root.setAttribute('aria-hidden', 'false');
  }

  hide() {
    if (!this._visible) return;
    this._visible = false;
    if (!this._root) return;
    this._root.style.opacity = '0';
    this._root.style.visibility = 'hidden';
    this._root.setAttribute('aria-hidden', 'true');
  }

  dispose() {
    this.hide();
    this._root?.remove?.();
    this._root = null;
  }
}
