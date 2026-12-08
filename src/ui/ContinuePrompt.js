// "Ready?" prompt for the moment the game has to wait for the player after an ad or a rewarded
// offer: the next round (or the revived one) is set up, but the player cannot steer yet.
//
// Two reasons to wait (getControlWait):
//  - 'lock':  the player flies with the captured mouse and the pointer lock is gone: it was given
//             back for the ad's own buttons, or the player let go of it (Esc) on a round overlay.
//             Only a click (or a key press) can take it back; flying on without it would send
//             the fairy into a wall.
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

// The round overlays' lettering and the title screen's PLAY pill on a soft dark spot (the game is
// frozen behind it, so the spot only has to make the two readable). Inline, like the rest of this
// view: it must look right before any stylesheet of the game's UI is in.
const FONT = "var(--fa-font-display,'Fredoka','Segoe UI',system-ui,sans-serif)";

const ROOT_STYLE = [
  'position:fixed',
  'inset:0',
  'display:flex',
  'flex-direction:column',
  'align-items:center',
  'justify-content:center',
  'gap:clamp(12px,2.6vh,22px)',
  'z-index:9998',
  'pointer-events:none',
  'user-select:none',
  '-webkit-user-select:none',
  'text-align:center',
  'background:radial-gradient(closest-side at 50% 50%,rgba(34,14,76,0.82) 0%,rgba(30,12,66,0.62) 46%,rgba(20,8,48,0.34) 100%)',
  'opacity:0',
  'visibility:hidden',
  'transition:opacity 180ms ease',
].join(';');

const TITLE_STYLE = [
  'color:#fff3d6',
  `font:700 clamp(36px,8vh,64px)/1.04 ${FONT}`,
  'letter-spacing:0.035em',
  'background:linear-gradient(180deg,#ffffff 0%,#fff3d6 34%,#ffd0f2 72%,#f5a3e6 100%)',
  '-webkit-background-clip:text',
  'background-clip:text',
  '-webkit-text-fill-color:transparent',
  'filter:drop-shadow(0 2px 0 #7d4bd8) drop-shadow(0 4px 0 #4f2a9c) drop-shadow(0 10px 16px rgba(14,4,40,0.55))',
].join(';');

const PLAY_STYLE = [
  'display:inline-block',
  'border-radius:999px',
  'padding:0.4em 1.9em 0.46em',
  'background:linear-gradient(180deg,#c9a6ff 0%,#a56cf5 48%,#8444e0 100%)',
  'color:#fffbe8',
  `font:700 clamp(24px,5.4vh,46px)/1 ${FONT}`,
  'letter-spacing:0.12em',
  'text-transform:uppercase',
  'text-shadow:0 2px 0 rgba(70,28,150,0.65)',
  'box-shadow:0 6px 0 #5a2bb4,0 16px 30px rgba(72,24,160,0.45),0 0 0 5px rgba(255,255,255,0.22),0 0 44px rgba(182,144,255,0.75),inset 0 2px 0 rgba(255,255,255,0.5)',
  'animation:clickPromptPulse 2.2s ease-in-out infinite',
].join(';');

const ALT_STYLE = [
  'padding:4px 14px 5px',
  'border-radius:999px',
  'background:rgba(30,14,66,0.55)',
  'color:#f3ebff',
  `font:600 clamp(12px,2.3vh,17px)/1.2 ${FONT}`,
  'letter-spacing:0.04em',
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
