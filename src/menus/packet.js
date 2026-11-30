import { configValue, diagramItems, headerIndex, lines, statementTitle, updateConfig } from './shared.js';

const lastBodyLine = (list) => {
  for (let i = list.length - 1; i >= 0; i -= 1) if (list[i].trim()) return i;
  return 0;
};

// Packet diagram: fields `start-end: "Label"` (or `bit: "Label"` or `+bits: "Label"`).
// Fields must be contiguous, so edits rewrite every field's bit range in order.

const FIELD = /^(\s*)(?:(\d+)(?:\s*-\s*(\d+))?|\+(\d+))\s*:\s*"((?:[^"\\]|\\.)*)"\s*$/;
const DIAGRAM = { title: statementTitle('title') };

export function parsePacket(code) {
  const header = headerIndex(code);
  const fields = [];
  let next = 0;
  lines(code).forEach((text, index) => {
    if (index <= header) return;
    const match = text.match(FIELD);
    if (!match) return;
    const start = match[4] ? next : Number(match[2]);
    const bits = match[4] ? Number(match[4]) : (match[3] === undefined ? 1 : Number(match[3]) - Number(match[2]) + 1);
    fields.push({ index, indent: match[1], start, bits, label: match[5] });
    next = start + bits;
  });
  return fields;
}

// Replace all field lines with `fields` (in order), recomputing the ranges.
function rewrite(code, original, fields) {
  const list = lines(code);
  const indent = original[0]?.indent ?? '  ';
  let start = original[0]?.start ?? 0;
  const out = fields.map((field) => {
    const end = start + field.bits - 1;
    const line = `${indent}${field.bits === 1 ? start : `${start}-${end}`}: "${field.label.replaceAll('"', "'")}"`;
    start = end + 1;
    return line;
  });
  // The new lines go where the first field was (no field lines come before it).
  const first = original[0]?.index ?? lastBodyLine(list) + 1;
  const old = new Set(original.map((f) => f.index));
  const keep = list.filter((_, i) => !old.has(i));
  keep.splice(first, 0, ...out);
  return keep.join('\n');
}

const fieldDialog = (ctx, { title, label = '', bits = 8, submitLabel = 'Apply', onField }) => ctx.openDialog({
  title,
  fields: [{ name: 'label', label: 'Label', type: 'text', value: label }, { name: 'bits', label: 'Size (bits)', type: 'number', value: String(bits), min: 1, step: 1 }],
  submitLabel,
  onSubmit: ({ label: text, bits: raw }) => {
    const size = Number(raw);
    if (!text.trim()) return 'Enter a label.';
    if (!Number.isInteger(size) || size < 1) return 'Enter a whole number of bits, 1 or more.';
    return onField({ label: text.trim(), bits: size });
  }
});

export function packetMenuItems(ctx) {
  const fields = parsePacket(ctx.code);
  const target = ctx.target instanceof Element ? ctx.target : null;
  let field = null;
  if (target?.matches('text.packetLabel')) field = fields.find((f) => f.label === target.textContent.trim());
  if (!field && target?.matches('rect.packetBlock')) {
    // A block's label is the next .packetLabel text after it.
    let element = target.nextElementSibling;
    while (element && !element.matches('text.packetLabel')) element = element.nextElementSibling;
    field = fields.find((f) => f.label === element?.textContent.trim());
  }
  const typeMenu = { label: 'Packet', background: true, items: backgroundItems(ctx, fields, false) };
  if (field) return [...fieldItems(ctx, fields, fields.indexOf(field)), { separator: true }, typeMenu];
  return backgroundItems(ctx, fields, true);
}

function fieldItems(ctx, fields, position) {
  const { apply } = ctx;
  const field = fields[position];
  const change = (next, message) => apply((c) => rewrite(c, fields, next), message);
  const moved = (to) => {
    const copy = [...fields];
    [copy[position], copy[to]] = [copy[to], copy[position]];
    return copy;
  };
  return [
    { heading: `${field.label} (bits ${field.start}–${field.start + field.bits - 1})` },
    { label: 'Edit…', onSelect: () => fieldDialog(ctx, { title: 'Field', label: field.label, bits: field.bits, onField: (f) => change(fields.map((x, i) => (i === position ? f : x)), 'Updated the field; later fields moved to fit.') }) },
    { label: 'Add field after…', onSelect: () => fieldDialog(ctx, { title: 'New field', submitLabel: 'Add', onField: (f) => change([...fields.slice(0, position + 1), f, ...fields.slice(position + 1)], `Added ${f.label}.`) }) },
    {
      label: 'Move',
      items: [
        { label: 'Earlier', disabled: position === 0, onSelect: () => change(moved(position - 1), 'Moved earlier.') },
        { label: 'Later', disabled: position === fields.length - 1, onSelect: () => change(moved(position + 1), 'Moved later.') }
      ]
    },
    { separator: true },
    { label: 'Delete', disabled: fields.length <= 1, onSelect: () => change(fields.filter((_, i) => i !== position), `Deleted ${field.label}; later fields moved up.`) }
  ];
}

function backgroundItems(ctx, fields, withHeading) {
  const { apply, code } = ctx;
  let perRow = 32;
  let showBits = true;
  try {
    perRow = configValue(code, 'packet', 'bitsPerRow') ?? 32;
    showBits = configValue(code, 'packet', 'showBits') ?? true;
  } catch {
    // Invalid directive.
  }
  return [
    ...(withHeading ? [{ heading: 'Packet', background: true }] : []),
    { label: 'Add field…', onSelect: () => fieldDialog(ctx, { title: 'New field', submitLabel: 'Add', onField: (f) => apply((c) => rewrite(c, fields, [...fields, f]), `Added ${f.label}.`) }) },
    { separator: true },
    {
      label: 'Bits per row',
      items: [8, 16, 32, 64].map((value) => ({ label: String(value), checked: perRow === value, onSelect: () => apply((c) => updateConfig(c, { packet: { bitsPerRow: value === 32 ? null : value } }), `${value} bits per row.`) }))
    },
    { label: 'Show bit numbers', checked: showBits !== false, onSelect: () => apply((c) => updateConfig(c, { packet: { showBits: showBits !== false ? false : null } }), showBits !== false ? 'Bit numbers hidden.' : 'Bit numbers shown.') },
    { separator: true },
    ...diagramItems(ctx, DIAGRAM)
  ];
}
