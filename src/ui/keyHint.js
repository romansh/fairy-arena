// The corner controls hint (#menu-hint) as chips: every line of the copy becomes an action with the
// inputs that trigger it drawn as small keycaps. The copy stays plain text (controlCopy.js):
//
//   "Pause: P / Esc"         ->  Pause [P] [Esc]            keys are named with a capital in the copy
//                                                           (or are key words: "Pause: p / esc")
//   "Second finger: brake"   ->  [Second finger] brake      otherwise the left side is the input
//
// Pure string work: the HUD writes the result once when the input mode changes. Look: index.html
// (#menu-hint, .fa-keyhint-*).

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// A key or a mouse button, in any case: "Pause: p / esc" is still an action with its keys.
const KEY_WORD = new RegExp(
  '^(?:esc(?:ape)?|space(?:bar)?|enter|return|tab|shift|ctrl|control|alt|option|cmd|command|backspace|delete|del'
  + '|home|end|page ?(?:up|down)|arrows?(?: keys?)?|wasd|f\\d{1,2}|scroll|(?:mouse )?wheel'
  + '|(?:(?:left|right|middle) )?(?:click|mouse(?: button)?)|\\S)$',
  'i',
);

// Keys are named with a capital in the copy ("Esc", "Right Click"), or are a key word or a single
// character in lower case; an input that starts with a lower-case letter and says anything else
// is a phrase ("brake"), and the line reads "input: action".
const startsLikeAKeyName = (token) => !/^\p{Ll}/u.test(token) || KEY_WORD.test(token);

/**
 * @param {string} text  lines of "action: input / input" or "input: action"
 * @returns {{ label: string, inputs: string[], inputFirst: boolean }[]}
 */
export function parseKeyHint(text) {
  if (typeof text !== 'string') return [];
  const rows = [];
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon < 0) {
      rows.push({ label: line, inputs: [], inputFirst: false });
      continue;
    }
    const left = line.slice(0, colon).trim();
    const right = line.slice(colon + 1).trim();
    const tokens = right.split(' / ').map((token) => token.trim()).filter(Boolean);
    if (tokens.length > 0 && tokens.every(startsLikeAKeyName)) {
      rows.push({ label: left, inputs: tokens, inputFirst: false });
    } else {
      rows.push({ label: right, inputs: left ? [left] : [], inputFirst: true });
    }
  }
  return rows;
}

/** Markup of the hint: one `.fa-keyhint-row` per line, `<kbd class="fa-keycap">` per input. */
export function buildKeyHintMarkup(text) {
  return parseKeyHint(text).map((row) => {
    const label = row.label ? `<span class="fa-keyhint-label">${escapeHtml(row.label)}</span>` : '';
    const caps = row.inputs.map((input) => `<kbd class="fa-keycap">${escapeHtml(input)}</kbd>`).join('');
    return `<span class="fa-keyhint-row">${row.inputFirst ? caps + label : label + caps}</span>`;
  }).join('');
}
