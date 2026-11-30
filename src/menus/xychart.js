import {
  askNumber, askText, bodyIndent, configValue, deleteLines, diagramItems, headerIndex, indentOf, insertLines, lastContentLine,
  lines, replaceLine, statementTitle, updateConfig
} from './shared.js';

// XY chart: `x-axis`, `y-axis`, and `bar` / `line` series of numbers.

const SERIES = /^(\s*)(bar|line)\s*(?:"([^"]*)")?\s*\[([^\]]*)\]\s*$/;
const AXIS = /^(\s*)([xy])-axis\b\s*(?:"([^"]*)"|([^\s["]+(?=\s*(?:\[|$))))?\s*(.*)$/;
const DIAGRAM = { title: statementTitle('title', { quoted: true }) };

const quoteItem = (text) => (/^[\w.-]+$/.test(text) ? text : `"${text.replaceAll('"', "'")}"`);
const splitList = (text) => (text.match(/"[^"]*"|[^,]+/g) ?? []).map((s) => s.trim().replace(/^"|"$/g, '')).filter((s) => s !== '');

export function parseXy(code) {
  const header = headerIndex(code);
  const list = lines(code);
  const series = [];
  const axes = {};
  list.forEach((text, index) => {
    if (index <= header) return;
    const s = text.match(SERIES);
    if (s) {
      series.push({ index, indent: s[1], kind: s[2], name: s[3] ?? '', values: s[4].split(',').map((v) => Number(v.trim())).filter((v) => Number.isFinite(v)) });
      return;
    }
    const a = text.match(AXIS);
    if (a) {
      const rest = a[5].trim();
      const range = rest.match(/^([-\d.]+)\s*-->\s*([-\d.]+)$/);
      const categories = rest.startsWith('[') ? splitList(rest.slice(1, rest.lastIndexOf(']'))) : null;
      axes[a[2]] = { index, indent: a[1], title: a[3] ?? a[4] ?? '', categories, min: range ? Number(range[1]) : null, max: range ? Number(range[2]) : null };
    }
  });
  const horizontal = /\bhorizontal\b/.test(list[header] ?? '');
  return { series, axes, horizontal, header };
}

const formatSeries = ({ indent, kind, name, values }) => `${indent}${kind}${name ? ` "${name.replaceAll('"', "'")}"` : ''} [${values.join(', ')}]`;
function formatAxis(indent, axis, { title, categories, min, max }) {
  const parts = [`${indent}${axis}-axis`];
  if (title) parts.push(`"${title.replaceAll('"', "'")}"`);
  if (categories?.length) parts.push(`[${categories.map(quoteItem).join(', ')}]`);
  else if (min !== null && max !== null && min !== undefined && max !== undefined) parts.push(`${min} --> ${max}`);
  return parts.join(' ');
}
function setAxis(code, parsed, axis, value) {
  const current = parsed.axes[axis];
  const text = formatAxis(current?.indent ?? bodyIndent(code), axis, value);
  if (current) return replaceLine(code, current.index, text);
  const titleLine = lines(code).findIndex((l, i) => i > parsed.header && /^\s*title\b/.test(l));
  return insertLines(code, Math.max(parsed.header, titleLine), [text]);
}

export function xychartMenuItems(ctx) {
  const parsed = parseXy(ctx.code);
  const target = ctx.target instanceof Element ? ctx.target : null;
  const plot = target?.closest('[class*="bar-plot-"], [class*="line-plot-"]');
  const typeMenu = { label: 'XY chart', background: true, items: backgroundItems(ctx, parsed, false) };
  if (plot) {
    const number = Number(plot.getAttribute('class').match(/(?:bar|line)-plot-(\d+)/)?.[1]);
    const series = parsed.series[number];
    const point = target.tagName.toLowerCase() === 'rect' ? [...plot.querySelectorAll('rect')].indexOf(target) : -1;
    if (series) return [...seriesItems(ctx, parsed, series, point), { separator: true }, typeMenu];
  }
  return backgroundItems(ctx, parsed, true);
}

function valuesDialog(ctx, { title, values = [], name = '', withName = true, onValues }) {
  ctx.openDialog({
    title,
    description: 'Numbers separated by commas, one for each category on the x-axis.',
    fields: [
      ...(withName ? [{ name: 'name', label: 'Name (optional)', type: 'text', value: name }] : []),
      { name: 'values', label: 'Values', type: 'text', value: values.join(', ') }
    ],
    onSubmit: ({ name: n = '', values: raw }) => {
      const parts = raw.split(',').map((v) => v.trim()).filter(Boolean);
      const numbers = parts.map(Number);
      if (!parts.length || numbers.some((v) => !Number.isFinite(v))) return 'Enter numbers separated by commas.';
      return onValues(numbers, n.trim());
    }
  });
}

function seriesItems(ctx, parsed, series, point) {
  const { apply } = ctx;
  const number = parsed.series.indexOf(series) + 1;
  const label = series.name || `${series.kind === 'bar' ? 'Bar' : 'Line'} series ${number}`;
  const category = parsed.axes.x?.categories?.[point];
  const update = (changes, message) => apply((c) => replaceLine(c, series.index, formatSeries({ ...series, ...changes })), message);
  return [
    { heading: label },
    ...(point >= 0 && series.values[point] !== undefined
      ? [{
          label: `Set ${category ?? `value ${point + 1}`}…`,
          onSelect: () => askNumber(ctx, { title: `${label}: ${category ?? `value ${point + 1}`}`, value: series.values[point], onNumber: (v) => update({ values: series.values.map((x, i) => (i === point ? v : x)) }, `Set to ${v}.`) })
        }]
      : []),
    { label: 'Edit values…', onSelect: () => valuesDialog(ctx, { title: label, values: series.values, name: series.name, onValues: (values, name) => update({ values, name }, 'Updated the series.') }) },
    { label: series.kind === 'bar' ? 'Show as line' : 'Show as bars', onSelect: () => update({ kind: series.kind === 'bar' ? 'line' : 'bar' }, series.kind === 'bar' ? 'Now a line.' : 'Now bars.') },
    { separator: true },
    { label: 'Delete series', disabled: parsed.series.length <= 1, onSelect: () => apply((c) => deleteLines(c, [series.index]), `Deleted ${label}.`) }
  ];
}

function backgroundItems(ctx, parsed, withHeading) {
  const { apply, code } = ctx;
  const x = parsed.axes.x ?? { title: '', categories: null, min: null, max: null };
  const y = parsed.axes.y ?? { title: '', min: null, max: null };
  const count = parsed.axes.x?.categories?.length ?? parsed.series[0]?.values.length ?? 3;
  let showLabels = false;
  try {
    showLabels = configValue(code, 'xyChart', 'showDataLabel') ?? false;
  } catch {
    // Invalid directive.
  }
  const addSeries = (kind) => valuesDialog(ctx, {
    title: `New ${kind === 'bar' ? 'bar' : 'line'} series`, values: Array(count).fill(0),
    onValues: (values, name) => apply((c) => insertLines(c, parsed.series.at(-1)?.index ?? lastContentLine(c), [formatSeries({ indent: parsed.series[0]?.indent ?? bodyIndent(c), kind, name, values })]), 'Added the series.')
  });
  return [
    ...(withHeading ? [{ heading: 'XY chart', background: true }] : []),
    { label: 'Add bar series…', onSelect: () => addSeries('bar') },
    { label: 'Add line series…', onSelect: () => addSeries('line') },
    { separator: true },
    {
      label: 'X-axis…',
      onSelect: () => ctx.openDialog({
        title: 'X-axis',
        description: 'Categories are the labels along the axis, separated by commas.',
        fields: [{ name: 'title', label: 'Title', type: 'text', value: x.title }, { name: 'categories', label: 'Categories', type: 'text', value: (x.categories ?? []).join(', ') }],
        onSubmit: ({ title, categories }) => apply((c) => setAxis(c, parsed, 'x', { title: title.trim(), categories: categories.split(',').map((s) => s.trim()).filter(Boolean), min: x.min, max: x.max }), 'Updated the x-axis.')
      })
    },
    {
      label: 'Y-axis…',
      onSelect: () => ctx.openDialog({
        title: 'Y-axis',
        description: 'Leave the range empty to fit the data.',
        fields: [
          { name: 'title', label: 'Title', type: 'text', value: y.title },
          { name: 'min', label: 'From', type: 'number', value: y.min ?? '', step: 'any' },
          { name: 'max', label: 'To', type: 'number', value: y.max ?? '', step: 'any' }
        ],
        onSubmit: ({ title, min, max }) => {
          const both = min !== '' && max !== '';
          if ((min === '') !== (max === '')) return 'Enter both ends of the range, or neither.';
          if (both && Number(min) >= Number(max)) return '“From” must be less than “To”.';
          return apply((c) => setAxis(c, parsed, 'y', { title: title.trim(), min: both ? Number(min) : null, max: both ? Number(max) : null }), 'Updated the y-axis.');
        }
      })
    },
    {
      label: 'Orientation',
      items: [['vertical', 'Vertical bars'], ['horizontal', 'Horizontal bars']].map(([value, label]) => ({
        label, checked: parsed.horizontal === (value === 'horizontal'),
        onSelect: () => apply((c) => replaceLine(c, parsed.header, `${indentOf(lines(c)[parsed.header])}${lines(c)[parsed.header].trim().replace(/\s+horizontal\b/, '')}${value === 'horizontal' ? ' horizontal' : ''}`), `${label}.`)
      }))
    },
    { label: 'Show values on bars', checked: showLabels === true, onSelect: () => apply((c) => updateConfig(c, { xyChart: { showDataLabel: showLabels ? null : true } }), showLabels ? 'Values hidden.' : 'Values shown on bars.') },
    { separator: true },
    ...diagramItems(ctx, DIAGRAM)
  ];
}
