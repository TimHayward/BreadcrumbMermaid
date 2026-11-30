import { parse } from '@visimer/core';
import { askNumber, askText, configValue, diagramItems, entityAt, headerIndex, lines, replaceLine, runOps, statementTitle, updateConfig } from './shared.js';

// Pie chart: slices edited through @visimer/core's pie operations; the title
// and "show values" live on the header line (`pie showData title …`).

const HEADER = /^(\s*)pie\b(\s+showData)?(?:\s+title\s+(.*?))?\s*$/;
const TITLE_LINE = statementTitle('title');

function header(code) {
  const index = headerIndex(code);
  const match = lines(code)[index]?.match(HEADER);
  return match ? { index, indent: match[1], showData: Boolean(match[2]), title: match[3] ?? '' } : null;
}

function writeHeader(code, changes) {
  const current = header(code);
  if (!current) throw new Error('The pie header line couldn’t be read.');
  const next = { ...current, ...changes };
  return replaceLine(code, current.index, `${next.indent}pie${next.showData ? ' showData' : ''}${next.title ? ` title ${next.title}` : ''}`);
}

// The title can be on the header or on its own line; edits write it to the header.
const PIE_TITLE = {
  read: (code) => header(code)?.title || TITLE_LINE.read(code),
  write: (code, text) => writeHeader(TITLE_LINE.write(code, ''), { title: text })
};

const POSITIONS = [[0.5, 'Inside, near the centre'], [0.75, 'Inside, near the edge'], [1, 'On the edge']];

export function pieMenuItems(ctx) {
  const graph = parse(ctx.code).pie;
  if (!graph) return null;
  const entity = entityAt(ctx.target);
  const slice = entity?.startsWith('slice:') ? graph.slices.find((s) => s.entityId === entity) : null;
  if (slice) return [...sliceItems(ctx, graph, slice), { separator: true }, { label: 'Pie chart', background: true, items: backgroundItems(ctx, graph, false) }];
  return backgroundItems(ctx, graph, true);
}

function sliceItems(ctx, graph, slice) {
  const { apply } = ctx;
  const total = graph.slices.reduce((sum, s) => sum + s.value, 0);
  const share = total ? Math.round((slice.value / total) * 1000) / 10 : 0;
  return [
    { heading: `${slice.label}: ${slice.value} (${share}%)` },
    {
      label: 'Rename…',
      onSelect: () => askText(ctx, {
        title: 'Slice label', value: slice.label,
        onText: (text) => apply((c) => runOps(c, { type: 'pie.setLabel', sliceId: slice.entityId, label: text.replaceAll('"', "'") }), `Renamed to “${text}”.`)
      })
    },
    {
      label: 'Set value…',
      onSelect: () => askNumber(ctx, {
        title: `Value of ${slice.label}`, value: slice.value, min: 0,
        description: 'Slices are sized relative to the total, so any positive numbers work.',
        onNumber: (value) => apply((c) => runOps(c, { type: 'pie.setValue', sliceId: slice.entityId, value }), `${slice.label} is now ${value}.`)
      })
    },
    { separator: true },
    { label: 'Delete', disabled: graph.slices.length <= 1, onSelect: () => apply((c) => runOps(c, { type: 'pie.deleteSlice', sliceId: slice.entityId }), `Deleted ${slice.label}.`) }
  ];
}

function backgroundItems(ctx, graph, withHeading) {
  const { apply, code } = ctx;
  const showData = header(code)?.showData ?? false;
  let position = 0.75;
  try {
    position = configValue(code, 'pie', 'textPosition') ?? 0.75;
  } catch {
    // Invalid directive: keep the default.
  }
  return [
    ...(withHeading ? [{ heading: 'Pie chart', background: true }] : []),
    {
      label: 'Add slice…',
      onSelect: () => ctx.openDialog({
        title: 'New slice',
        fields: [{ name: 'label', label: 'Label', type: 'text', value: '' }, { name: 'value', label: 'Value', type: 'number', value: '10', min: 0, step: 'any' }],
        submitLabel: 'Add',
        onSubmit: ({ label, value }) => {
          if (!label.trim()) return 'Enter a label.';
          const number = Number(value);
          if (value === '' || !Number.isFinite(number) || number < 0) return 'Enter a value of 0 or more.';
          return apply((c) => runOps(c, { type: 'pie.addSlice', label: label.trim().replaceAll('"', "'"), value: number }), `Added ${label.trim()}.`);
        }
      })
    },
    { separator: true },
    { label: 'Show values in legend', checked: showData, onSelect: () => apply((c) => writeHeader(c, { showData: !showData }), showData ? 'Values hidden.' : 'Values shown in the legend.') },
    {
      label: 'Label position',
      items: POSITIONS.map(([value, label]) => ({
        label, checked: position === value,
        onSelect: () => apply((c) => updateConfig(c, { pie: { textPosition: value === 0.75 ? null : value } }), `Labels: ${label.toLowerCase()}.`)
      }))
    },
    { separator: true },
    ...diagramItems(ctx, { title: PIE_TITLE })
  ];
}
