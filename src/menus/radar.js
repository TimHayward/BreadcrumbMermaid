import { askText, bodyIndent, deleteLines, diagramItems, headerIndex, insertLines, lastContentLine, lines, replaceLine, statementTitle } from './shared.js';

// Radar chart: `axis id["Label"], …`, `curve id["Label"]{1, 2, …}` and
// settings lines (max, min, ticks, graticule, showLegend).

const ITEM = /([\w-]+)\s*(?:\["([^"]*)"\])?/g;
const CURVE = /^(\s*)curve\s+([\w-]+)\s*(?:\["([^"]*)"\])?\s*\{([^}]*)\}\s*$/;
const DIAGRAM = { title: statementTitle('title') };

export function parseRadar(code) {
  const header = headerIndex(code);
  const axes = [];
  const axisLines = [];
  const curves = [];
  const settings = {};
  lines(code).forEach((text, index) => {
    if (index <= header) return;
    const trimmed = text.trim();
    if (/^axis\s/.test(trimmed)) {
      axisLines.push(index);
      for (const match of trimmed.slice(5).matchAll(ITEM)) axes.push({ id: match[1], label: match[2] ?? match[1] });
      return;
    }
    const setting = trimmed.match(/^(max|min|ticks|graticule|showLegend)\s+(\S+)$/);
    if (setting) {
      settings[setting[1]] = { index, value: setting[2] };
      return;
    }
    const curve = text.match(CURVE);
    if (curve) curves.push({ index, indent: curve[1], id: curve[2], label: curve[3] ?? curve[2], raw: curve[4] });
  });
  // Values may be positional ({1, 2}) or keyed ({design: 1, build: 2}).
  for (const curve of curves) {
    const parts = curve.raw.split(',').map((p) => p.trim()).filter(Boolean);
    curve.values = parts.some((p) => p.includes(':'))
      ? axes.map((axis) => Number(parts.find((p) => p.split(':')[0].trim() === axis.id)?.split(':')[1] ?? 0))
      : parts.map(Number);
  }
  return { axes, axisLines, curves, settings, header };
}

const formatItem = ({ id, label }) => `${id}["${label.replaceAll('"', "'")}"]`;
const formatCurve = ({ indent, id, label, values }) => `${indent}curve ${formatItem({ id, label })}{${values.join(', ')}}`;
const slug = (text, taken) => {
  const base = text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'item';
  let id = base;
  for (let n = 2; taken.includes(id); n += 1) id = `${base}${n}`;
  return id;
};

// Rewrite the axis lines as one line, and every curve with its values.
function rewrite(code, parsed, axes, curves) {
  let list = lines(code);
  const indent = list[parsed.axisLines[0]]?.match(/^\s*/)[0] ?? bodyIndent(code);
  for (const curve of curves) list[curve.index] = formatCurve(curve);
  const first = parsed.axisLines[0];
  const drop = new Set(parsed.axisLines.slice(1));
  if (first !== undefined) list[first] = `${indent}axis ${axes.map(formatItem).join(', ')}`;
  list = list.filter((_, i) => !drop.has(i));
  return list.join('\n');
}

export function radarMenuItems(ctx) {
  const parsed = parseRadar(ctx.code);
  const target = ctx.target instanceof Element ? ctx.target : null;
  const svg = target?.closest('svg');
  const typeMenu = { label: 'Radar chart', background: true, items: backgroundItems(ctx, parsed, false) };
  const curvePath = target?.closest('[class*="radarCurve-"]');
  let curve = curvePath ? parsed.curves[Number(curvePath.getAttribute('class').match(/radarCurve-(\d+)/)[1])] : null;
  // A legend entry is a small group holding a swatch and a .radarLegendText.
  const legend = target?.closest('text.radarLegendText') ?? target?.closest('g')?.querySelector(':scope > text.radarLegendText');
  if (!curve && legend) curve = parsed.curves.find((c) => c.label === legend.textContent.trim()) ?? null;
  if (curve) return [...curveItems(ctx, parsed, curve), { separator: true }, typeMenu];
  if (target?.matches('text.radarAxisLabel') && svg) {
    const position = [...svg.querySelectorAll('text.radarAxisLabel')].indexOf(target);
    if (parsed.axes[position]) return [...axisItems(ctx, parsed, position), { separator: true }, typeMenu];
  }
  return backgroundItems(ctx, parsed, true);
}

function valuesDialog(ctx, parsed, { title, label = '', values, submitLabel = 'Apply', onCurve }) {
  ctx.openDialog({
    title,
    wide: parsed.axes.length > 4,
    fields: [
      { name: 'label', label: 'Name', type: 'text', value: label },
      ...parsed.axes.map((axis, i) => ({ name: `v${i}`, label: axis.label, type: 'number', value: String(values?.[i] ?? 0), step: 'any' }))
    ],
    submitLabel,
    onSubmit: (form) => {
      if (!form.label.trim()) return 'Enter a name.';
      const numbers = parsed.axes.map((_, i) => Number(form[`v${i}`]));
      if (numbers.some((v) => !Number.isFinite(v))) return 'Enter a number for each axis.';
      return onCurve(form.label.trim(), numbers);
    }
  });
}

function curveItems(ctx, parsed, curve) {
  const { apply } = ctx;
  return [
    { heading: curve.label },
    {
      label: 'Edit…',
      onSelect: () => valuesDialog(ctx, parsed, {
        title: curve.label, label: curve.label, values: curve.values,
        onCurve: (label, values) => apply((c) => replaceLine(c, curve.index, formatCurve({ ...curve, label, values })), 'Updated the curve.')
      })
    },
    { separator: true },
    { label: 'Delete curve', disabled: parsed.curves.length <= 1, onSelect: () => apply((c) => deleteLines(c, [curve.index]), `Deleted ${curve.label}.`) }
  ];
}

function axisItems(ctx, parsed, position) {
  const { apply } = ctx;
  const axis = parsed.axes[position];
  return [
    { heading: `${axis.label} (axis)` },
    {
      label: 'Rename…',
      onSelect: () => askText(ctx, { title: 'Axis label', value: axis.label, onText: (text) => apply((c) => rewrite(c, parsed, parsed.axes.map((a, i) => (i === position ? { ...a, label: text } : a)), parsed.curves), `Renamed to “${text}”.`) })
    },
    {
      label: 'Add axis after…',
      onSelect: () => askText(ctx, {
        title: 'New axis', label: 'Label', submitLabel: 'Add', description: 'Each curve gets 0 for it; edit the curves to set their values.',
        onText: (text) => apply((c) => rewrite(c, parsed,
          parsed.axes.toSpliced(position + 1, 0, { id: slug(text, parsed.axes.map((a) => a.id)), label: text }),
          parsed.curves.map((cv) => ({ ...cv, values: cv.values.toSpliced(position + 1, 0, 0) }))
        ), `Added ${text}.`)
      })
    },
    { separator: true },
    {
      label: 'Delete axis',
      disabled: parsed.axes.length <= 3,
      title: parsed.axes.length <= 3 ? 'A radar chart needs at least three axes' : 'Its value is removed from every curve',
      onSelect: () => apply((c) => rewrite(c, parsed, parsed.axes.filter((_, i) => i !== position), parsed.curves.map((cv) => ({ ...cv, values: cv.values.filter((_, i) => i !== position) }))), `Deleted ${axis.label}.`)
    }
  ];
}

function setSetting(code, parsed, key, value) {
  const current = parsed.settings[key];
  if (current) return value === null ? deleteLines(code, [current.index]) : replaceLine(code, current.index, `${lines(code)[current.index].match(/^\s*/)[0]}${key} ${value}`);
  return value === null ? code : insertLines(code, lastContentLine(code), [`${bodyIndent(code)}${key} ${value}`]);
}

function backgroundItems(ctx, parsed, withHeading) {
  const { apply } = ctx;
  const value = (key, fallback) => parsed.settings[key]?.value ?? fallback;
  const legend = value('showLegend', 'true') !== 'false';
  const grid = value('graticule', 'circle');
  return [
    ...(withHeading ? [{ heading: 'Radar chart', background: true }] : []),
    {
      label: 'Add curve…',
      onSelect: () => valuesDialog(ctx, parsed, {
        title: 'New curve', submitLabel: 'Add', values: parsed.axes.map(() => 0),
        onCurve: (label, values) => apply((c) => insertLines(c, parsed.curves.at(-1)?.index ?? lastContentLine(c), [formatCurve({ indent: parsed.curves[0]?.indent ?? bodyIndent(c), id: slug(label, parsed.curves.map((cv) => cv.id)), label, values })]), `Added ${label}.`)
      })
    },
    {
      label: 'Add axis…',
      onSelect: () => askText(ctx, {
        title: 'New axis', label: 'Label', submitLabel: 'Add', description: 'Each curve gets 0 for it; edit the curves to set their values.',
        onText: (text) => apply((c) => rewrite(c, parsed, [...parsed.axes, { id: slug(text, parsed.axes.map((a) => a.id)), label: text }], parsed.curves.map((cv) => ({ ...cv, values: [...cv.values, 0] }))), `Added ${text}.`)
      })
    },
    { separator: true },
    {
      label: 'Scale…',
      onSelect: () => ctx.openDialog({
        title: 'Scale',
        description: 'Leave empty for automatic.',
        fields: [
          { name: 'min', label: 'Minimum', type: 'number', value: value('min', ''), step: 'any' },
          { name: 'max', label: 'Maximum', type: 'number', value: value('max', ''), step: 'any' },
          { name: 'ticks', label: 'Grid rings', type: 'number', value: value('ticks', ''), min: 1, step: 1 }
        ],
        onSubmit: ({ min, max, ticks }) => {
          if (min !== '' && max !== '' && Number(min) >= Number(max)) return 'The minimum must be less than the maximum.';
          return apply((c) => {
            let next = c;
            for (const [key, raw] of [['min', min], ['max', max], ['ticks', ticks]]) next = setSetting(next, parseRadar(next), key, raw === '' ? null : Number(raw));
            return next;
          }, 'Updated the scale.');
        }
      })
    },
    {
      label: 'Grid shape',
      items: [['circle', 'Circles'], ['polygon', 'Polygons']].map(([shape, label]) => ({ label, checked: grid === shape, onSelect: () => apply((c) => setSetting(c, parsed, 'graticule', shape === 'circle' ? null : shape), `Grid: ${label.toLowerCase()}.`) }))
    },
    { label: 'Show legend', checked: legend, onSelect: () => apply((c) => setSetting(c, parsed, 'showLegend', legend ? 'false' : null), legend ? 'Legend hidden.' : 'Legend shown.') },
    { separator: true },
    ...diagramItems(ctx, DIAGRAM)
  ];
}
