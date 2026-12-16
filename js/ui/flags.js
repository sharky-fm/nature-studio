// URL switches and settings rows. A module registers its own, from its own file:
//
//   const LEAVES = registerFlag({ name: 'leaves', type: 'switch', def: true, label: 'Leaves on the trees', where: 'move',
//     onChange: (on) => { forest.visible = on; } });
//   if (LEAVES.value) ...
//
// That gives ?leaves=0 in the address and, because it has a label, one row in the settings.
//   name      the URL parameter
//   type      'switch' (0, off, no, false = off; anything else, or nothing after the name, = on)
//             'choice' with options: { value: 'what the person reads' }; a value that is not listed counts as not given
//             'number' with min, max, step;  'text'
//   def       the value when nobody says otherwise
//   label     what the settings row says; no label, no row. help: a line under it
//   where     'settings' (default: the ℹ tab) or 'move' (the Move screen), or a list of both
//   onChange  called with the new value when the person changes the row (not at start: read .value then)
//   when      () => boolean: a row that is only there while this says so (asked when the rows are drawn)
//   reload    true when a change only works on the next visit: the row says so
// The value comes from the address, else from what the person last chose on this device, else from def.
export const Q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);

const flags = new Map();
const KEY = 'nature-studio:flag:';
const stored = (name) => {
  try {
    return localStorage.getItem(KEY + name);
  } catch {
    return null;
  }
};

// the text of a flag → its value, or undefined when the text makes no sense for it
function parse(f, text) {
  if (text == null) return undefined;
  if (f.type === 'switch') return !/^(0|off|no|false)$/i.test(text);
  if (f.type === 'choice') return Object.hasOwn(f.options, text) ? text : undefined;
  if (f.type === 'number') {
    const v = Number(text);
    return text !== '' && Number.isFinite(v) ? Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, v)) : undefined;
  }
  return text;
}

export function registerFlag(spec) {
  const f = { type: 'switch', where: 'settings', ...spec };
  if (flags.has(f.name)) throw new Error(`flags: ?${f.name} is registered twice`);
  if (f.type === 'choice' && !f.options) throw new Error(`flags: ?${f.name} is a choice without options`);
  const url = parse(f, Q.get(f.name)),
    kept = f.label ? parse(f, stored(f.name)) : undefined;
  f.value = url ?? kept ?? f.def;
  f.from = url !== undefined ? 'address' : kept !== undefined ? 'device' : 'default';
  f.set = (v) => {
    // a change by the person: remembered on this device
    f.value = v;
    f.from = 'device';
    try {
      localStorage.setItem(KEY + f.name, f.type === 'switch' ? (v ? '1' : '0') : String(v));
    } catch {
      /* private mode */
    }
    f.onChange?.(v);
  };
  flags.set(f.name, f);
  return f;
}
export const flag = (name) => flags.get(name);

// What the modules that ?classic=1 never loads give to the rest: NEW.mergeParts(g), NEW.setLayer(o, 'play') ...
// js/new.js lists them, js/app.js fills this before boot(). It is empty in the classic app, so ask CLASSIC.value first.
// (A static import in a module of the classic app would load the file for everyone; js/ui/options.js also imports
// js/ui/mode.js back, which this keeps apart.)
export const NEW = {};

// ?classic=1: the app exactly as it was before the 2026-12 upgrade: the old picture, the old figure, the old rules.
// The gate (tools/golden.mjs) always runs with it, so the old behaviour stays protected while the new look, the new
// body and the new movement become what everyone gets. Every new default must ask for it: `if (!CLASSIC.value) ...`.
export const CLASSIC = registerFlag({ name: 'classic', type: 'switch', def: false });

const rowsFor = (where) =>
  [...flags.values()].filter((f) => f.label && [].concat(f.where).includes(where) && (!f.when || f.when()));
export const hasFlagRows = (where) => rowsFor(where).length > 0;
// Draws the rows registered for one place into `box` (an element). only(f): which of them.
export function renderFlagRows(box, where = 'settings', only = () => true) {
  box.replaceChildren(...rowsFor(where).filter(only).flatMap(flagRow));
}

function flagRow(f) {
  const el = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids);
    return e;
  };
  const row = el('label', { className: 'ctl' }, el('span', { textContent: f.label })),
    note = el('span');
  let input;
  if (f.type === 'choice')
    input = el(
      'select',
      {},
      ...Object.entries(f.options).map(([value, text]) =>
        el('option', { value, textContent: text, selected: value === f.value }),
      ),
    );
  else if (f.type === 'switch') input = el('input', { type: 'checkbox', checked: !!f.value });
  else if (f.type === 'number') {
    input = el('input', { type: 'range', min: f.min, max: f.max, step: f.step ?? 'any' });
    input.value = f.value;
    note.textContent = f.value;
  } else input = el('input', { type: 'text', value: f.value ?? '' });
  input.dataset.flag = f.name;
  if (f.type === 'number')
    input.oninput = () => {
      note.textContent = input.value;
    };
  input.onchange = () => {
    f.set(f.type === 'switch' ? input.checked : f.type === 'number' ? +input.value : input.value);
    if (f.reload) note.textContent = 'reload';
  };
  row.append(input, note);
  return f.help ? [row, el('p', { className: 'dim', textContent: f.help })] : [row];
}
