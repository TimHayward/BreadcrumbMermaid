import { askNumber, askText, configValue, deleteLines, diagramItems, headerIndex, lastContentLine, lines, replaceLine, updateConfig } from './shared.js';

// Sankey: CSV rows `source,target,value` (fields with commas or quotes are quoted).

function parseRow(text) {
  const fields = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { fields.push(field); field = ''; }
    else field += ch;
  }
  fields.push(field);
  return fields.map((f) => f.trim());
}
const csv = (value) => (/[",]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
const formatRow = (indent, { source, target, value }) => `${indent}${csv(source)},${csv(target)},${value}`;

export function parseSankey(code) {
  const header = headerIndex(code);
  const flows = [];
  lines(code).forEach((text, index) => {
    if (index <= header || !text.trim() || text.trim().startsWith('%%')) return;
    const fields = parseRow(text.trim());
    if (fields.length !== 3 || !Number.isFinite(Number(fields[2]))) return;
    flows.push({ index, indent: text.match(/^\s*/)[0], source: fields[0], target: fields[1], value: Number(fields[2]) });
  });
  const names = [];
  for (const flow of flows) for (const name of [flow.source, flow.target]) if (!names.includes(name)) names.push(name);
  return { flows, names };
}

const ALIGNMENTS = [['justify', 'Justify'], ['left', 'Left'], ['right', 'Right'], ['center', 'Centre']];
const LINK_COLOURS = [['gradient', 'Gradient'], ['source', 'Source colour'], ['target', 'Target colour']];

export function sankeyMenuItems(ctx) {
  const parsed = parseSankey(ctx.code);
  if (!parsed.flows.length) return backgroundItems(ctx, parsed, true);
  const target = ctx.target instanceof Element ? ctx.target : null;
  const svg = target?.ownerSVGElement ?? target?.closest('svg');
  const typeMenu = { label: 'Sankey', background: true, items: backgroundItems(ctx, parsed, false) };
  const link = target?.closest('g.link');
  if (link && svg) {
    const position = [...svg.querySelectorAll('g.links > g.link')].indexOf(link);
    const flow = parsed.flows[position];
    if (flow) return [...flowItems(ctx, flow), { separator: true }, typeMenu];
  }
  let name = null;
  const node = target?.closest('g.node');
  if (node && svg) {
    const position = [...svg.querySelectorAll('g.nodes > g.node')].indexOf(node);
    name = svg.querySelectorAll('g.node-labels > text')[position]?.textContent.split('\n')[0].trim() ?? null;
  } else if (target?.closest('g.node-labels')) {
    name = target.closest('text')?.textContent.split('\n')[0].trim() ?? null;
  }
  if (name && parsed.names.includes(name)) return [...nodeItems(ctx, parsed, name), { separator: true }, typeMenu];
  return backgroundItems(ctx, parsed, true);
}

const flowDialog = (ctx, { title, source = '', target = '', value = 10, onFlow }) => ctx.openDialog({
  title,
  fields: [
    { name: 'source', label: 'From', type: 'text', value: source },
    { name: 'target', label: 'To', type: 'text', value: target },
    { name: 'value', label: 'Amount', type: 'number', value: String(value), min: 0, step: 'any' }
  ],
  submitLabel: 'Add',
  onSubmit: ({ source: s, target: t, value: v }) => {
    if (!s.trim() || !t.trim()) return 'Enter where the flow comes from and goes to.';
    if (s.trim() === t.trim()) return 'A flow needs two different nodes.';
    const number = Number(v);
    if (!Number.isFinite(number) || number <= 0) return 'Enter an amount above 0.';
    return onFlow({ source: s.trim(), target: t.trim(), value: number });
  }
});

function nodeItems(ctx, parsed, name) {
  const { apply } = ctx;
  const related = parsed.flows.filter((f) => f.source === name || f.target === name);
  const total = Math.max(
    parsed.flows.filter((f) => f.target === name).reduce((s, f) => s + f.value, 0),
    parsed.flows.filter((f) => f.source === name).reduce((s, f) => s + f.value, 0)
  );
  const indent = parsed.flows[0].indent;
  return [
    { heading: `${name} (${total})` },
    {
      label: 'Rename…',
      onSelect: () => askText(ctx, {
        title: 'Node name', value: name,
        onText: (text) => apply((c) => related.reduce((code, f) => replaceLine(code, f.index, formatRow(f.indent, { source: f.source === name ? text : f.source, target: f.target === name ? text : f.target, value: f.value })), c), `Renamed to “${text}”.`)
      })
    },
    { label: 'Add flow out…', onSelect: () => flowDialog(ctx, { title: `New flow from ${name}`, source: name, onFlow: (flow) => apply((c) => lines(c).toSpliced(lastContentLine(c) + 1, 0, formatRow(indent, flow)).join('\n'), `Added ${flow.source} → ${flow.target}.`) }) },
    { label: 'Add flow in…', onSelect: () => flowDialog(ctx, { title: `New flow into ${name}`, target: name, onFlow: (flow) => apply((c) => lines(c).toSpliced(lastContentLine(c) + 1, 0, formatRow(indent, flow)).join('\n'), `Added ${flow.source} → ${flow.target}.`) }) },
    { separator: true },
    { label: `Delete with its ${related.length} flow${related.length === 1 ? '' : 's'}`, onSelect: () => apply((c) => deleteLines(c, related.map((f) => f.index)), `Deleted ${name}.`) }
  ];
}

function flowItems(ctx, flow) {
  const { apply } = ctx;
  return [
    { heading: `${flow.source} → ${flow.target}: ${flow.value}` },
    { label: 'Set amount…', onSelect: () => askNumber(ctx, { title: 'Flow amount', value: flow.value, min: 0, onNumber: (value) => apply((c) => replaceLine(c, flow.index, formatRow(flow.indent, { ...flow, value })), `The flow is now ${value}.`) }) },
    { separator: true },
    { label: 'Delete flow', onSelect: () => apply((c) => deleteLines(c, [flow.index]), 'Deleted the flow.') }
  ];
}

function backgroundItems(ctx, parsed, withHeading) {
  const { apply, code } = ctx;
  let showValues = true;
  let linkColor = 'gradient';
  let nodeAlignment = 'justify';
  try {
    showValues = configValue(code, 'sankey', 'showValues') ?? true;
    linkColor = configValue(code, 'sankey', 'linkColor') ?? 'gradient';
    nodeAlignment = configValue(code, 'sankey', 'nodeAlignment') ?? 'justify';
  } catch {
    // Invalid directive.
  }
  const indent = parsed.flows[0]?.indent ?? '';
  return [
    ...(withHeading ? [{ heading: 'Sankey', background: true }] : []),
    { label: 'Add flow…', onSelect: () => flowDialog(ctx, { title: 'New flow', onFlow: (flow) => apply((c) => lines(c).toSpliced(lastContentLine(c) + 1, 0, formatRow(indent, flow)).join('\n'), `Added ${flow.source} → ${flow.target}.`) }) },
    { separator: true },
    { label: 'Show amounts', checked: showValues !== false, onSelect: () => apply((c) => updateConfig(c, { sankey: { showValues: showValues !== false ? false : null } }), showValues !== false ? 'Amounts hidden.' : 'Amounts shown.') },
    {
      label: 'Flow colours',
      items: LINK_COLOURS.map(([value, label]) => ({ label, checked: linkColor === value, onSelect: () => apply((c) => updateConfig(c, { sankey: { linkColor: value === 'gradient' ? null : value } }), `Flows: ${label.toLowerCase()}.`) }))
    },
    {
      label: 'Node alignment',
      items: ALIGNMENTS.map(([value, label]) => ({ label, checked: nodeAlignment === value, onSelect: () => apply((c) => updateConfig(c, { sankey: { nodeAlignment: value === 'justify' ? null : value } }), `Nodes aligned: ${label.toLowerCase()}.`) }))
    },
    { separator: true },
    ...diagramItems(ctx, {})
  ];
}
