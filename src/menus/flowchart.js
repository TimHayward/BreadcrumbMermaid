import { parse } from '@visimer/core';
import { labelPositionItem } from '../edgeLabels.js';
import { PALETTE, askText, colourItems, configValue, diagramItems, entityAt, pick, runOps, updateConfig } from './shared.js';

// Mermaid's flowchart.nodeSpacing and rankSpacing (both 50 by default).
const DEFAULT_SPACING = 50;
const SPACINGS = [[30, 'Compact'], [50, 'Normal'], [80, 'Roomy'], [120, 'Spacious']];

// Flowchart: nodes, links and subgraphs, edited through @visimer/core's
// flowchart operations so chains (A --> B --> C), `&` groups and linkStyle
// indexes stay correct.

export const FLOW_SHAPES = [
  ['rect', 'Rectangle'], ['round', 'Rounded'], ['stadium', 'Stadium'], ['subroutine', 'Subroutine'],
  ['cylinder', 'Database (cylinder)'], ['circle', 'Circle'], ['doublecircle', 'Double circle'],
  ['diamond', 'Decision (diamond)'], ['hexagon', 'Hexagon'], ['lean_r', 'Parallelogram'],
  ['lean_l', 'Parallelogram (left)'], ['trap_t', 'Trapezoid'], ['trap_b', 'Trapezoid (inverted)'], ['odd', 'Flag']
];

const DIRECTIONS = [['TD', 'Top to bottom'], ['BT', 'Bottom to top'], ['LR', 'Left to right'], ['RL', 'Right to left']];
const CURVES = [['basis', 'Smooth'], ['natural', 'Natural'], ['linear', 'Straight']];
const LINES = [['solid', 'Solid'], ['thick', 'Thick'], ['dotted', 'Dotted'], ['invisible', 'Invisible']];
const DIAGRAM = { title: 'frontmatter', look: true };

const styleOf = (code, id) => {
  const line = code.split('\n').find((text) => new RegExp(`^\\s*style\\s+${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s`).test(text));
  return Object.fromEntries((line?.trim().split(/\s+/).slice(2).join(' ') ?? '').split(',').map((pair) => pair.split(':').map((s) => s.trim())).filter((p) => p.length === 2));
};

export function flowchartMenuItems(ctx) {
  const { code } = ctx;
  const graph = parse(code).flowchart;
  if (!graph) return null;
  const entity = entityAt(ctx.target);
  if (entity?.startsWith('node:')) {
    const node = graph.nodeById.get(entity.slice(5));
    if (node) return [...nodeItems(ctx, graph, node), { separator: true }, { label: 'Flowchart', background: true, items: backgroundItems(ctx, graph, false) }];
  }
  if (entity?.startsWith('edge:')) {
    const edge = graph.edges.find((e) => e.entityId === entity);
    if (edge) return [...edgeItems(ctx, graph, edge), { separator: true }, { label: 'Flowchart', background: true, items: backgroundItems(ctx, graph, false) }];
  }
  if (entity?.startsWith('subgraph:')) {
    const subgraph = graph.subgraphs.find((s) => s.entityId === entity);
    if (subgraph) return [...subgraphItems(ctx, subgraph), { separator: true }, { label: 'Flowchart', background: true, items: backgroundItems(ctx, graph, false) }];
  }
  return backgroundItems(ctx, graph, true);
}

function nodeItems(ctx, graph, node) {
  const { apply } = ctx;
  const name = node.label || node.id;
  const style = styleOf(ctx.code, node.id);
  return [
    { heading: name },
    {
      label: 'Edit text…',
      onSelect: () => askText(ctx, {
        title: 'Edit text', value: node.label,
        onText: (text) => apply((c) => runOps(c, { type: 'renameNode', id: node.id, label: text }), `Renamed to “${text}”.`)
      })
    },
    {
      label: 'Add connected node…',
      onSelect: () => askText(ctx, {
        title: `New node after “${name}”`, submitLabel: 'Add',
        onText: (text) => apply((c) => runOps(c,
          { type: 'addNode', label: text },
          (created) => ({ type: 'connect', source: node.id, target: created[0].slice(5) })
        ), `Added “${text}” after ${name}.`)
      })
    },
    {
      label: 'Connect to…',
      onSelect: () => pick(ctx, `Click the node to connect “${name}” to.`, (target) => {
        const other = entityAt(target);
        if (!other?.startsWith('node:')) return `Click a node to connect “${name}” to, or press Esc.`;
        const id = other.slice(5);
        return apply((c) => runOps(c, { type: 'connect', source: node.id, target: id }), `Connected ${name} to ${graph.nodeById.get(id)?.label ?? id}.`);
      })
    },
    { label: 'Duplicate', onSelect: () => apply((c) => runOps(c, { type: 'duplicateNode', id: node.id }), `Duplicated ${name}.`) },
    { separator: true },
    {
      label: 'Shape',
      items: FLOW_SHAPES.map(([shape, label]) => ({
        label, checked: node.shape === shape,
        onSelect: () => apply((c) => runOps(c, { type: 'setNodeShape', id: node.id, shape }), `${name} is now a ${label.toLowerCase()}.`)
      }))
    },
    {
      label: 'Colour',
      items: colourItems(style.fill, (colour) => apply((c) => runOps(c,
        { type: 'setNodeColor', id: node.id, prop: 'fill', value: colour?.fill ?? null },
        { type: 'setNodeColor', id: node.id, prop: 'stroke', value: colour?.border ?? null }
      ), colour ? `Coloured ${name} ${colour.label.toLowerCase()}.` : `${name} uses the default colour.`))
    },
    {
      label: 'Text colour',
      items: [
        ...[['Dark', '#333333'], ['White', '#ffffff'], ...PALETTE.map((p) => [p.label, p.border])].map(([label, colour]) => ({
          label, swatch: colour, checked: style.color?.toLowerCase() === colour.toLowerCase(),
          onSelect: () => apply((c) => runOps(c, { type: 'setNodeColor', id: node.id, prop: 'color', value: colour }), `Changed the text colour of ${name}.`)
        })),
        { separator: true },
        { label: 'Default', checked: !style.color, onSelect: () => apply((c) => runOps(c, { type: 'setNodeColor', id: node.id, prop: 'color', value: null }), `${name} uses the default text colour.`) }
      ]
    },
    { separator: true },
    { label: 'Delete', onSelect: () => apply((c) => runOps(c, { type: 'deleteNode', id: node.id }), `Deleted ${name} and its links.`) }
  ];
}

function edgeItems(ctx, graph, edge) {
  const { apply } = ctx;
  const from = graph.nodeById.get(edge.source)?.label ?? edge.source;
  const to = graph.nodeById.get(edge.target)?.label ?? edge.target;
  const { seg } = edge;
  const set = (changes, message) => apply((c) => runOps(c, { type: 'setEdgeStyle', edgeId: edge.entityId, ...changes }), message);
  const ends = [
    ['Arrow at end', { arrowEnd: 'arrow', arrowStart: 'open' }],
    ['Arrows at both ends', { arrowEnd: 'arrow', arrowStart: 'arrow' }],
    ['No arrows', { arrowEnd: 'open', arrowStart: 'open' }],
    ['Circle at end', { arrowEnd: 'circle', arrowStart: 'open' }],
    ['Cross at end', { arrowEnd: 'cross', arrowStart: 'open' }]
  ];
  return [
    { heading: `${from} → ${to}` },
    {
      label: edge.label ? 'Edit label…' : 'Add label…',
      onSelect: () => askText(ctx, {
        title: 'Link label', label: 'Label', value: edge.label ?? '', allowEmpty: true,
        description: 'Leave empty for no label.',
        onText: (text) => apply((c) => runOps(c, { type: 'setEdgeLabel', edgeId: edge.entityId, label: text }), text ? `Labelled the link “${text}”.` : 'Removed the link label.')
      })
    },
    {
      label: 'Line',
      items: LINES.map(([line, label]) => ({ label, checked: seg.line === line, onSelect: () => set({ line }, `The link is now ${label.toLowerCase()}.`) }))
    },
    {
      label: 'Arrows',
      items: ends.map(([label, value]) => ({
        label, checked: seg.arrowEnd === value.arrowEnd && seg.arrowStart === value.arrowStart,
        onSelect: () => set(value, `${label}.`)
      }))
    },
    {
      label: 'Colour',
      items: colourItems(null, (colour) => apply((c) => runOps(c, { type: 'setEdgeColor', edgeId: edge.entityId, value: colour?.border ?? null }), colour ? `Coloured the link ${colour.label.toLowerCase()}.` : 'The link uses the default colour.'), { key: 'border' })
    },
    {
      label: 'Animation',
      items: [['none', 'None'], ['slow', 'Slow flow'], ['fast', 'Fast flow']].map(([value, label]) => ({
        label, onSelect: () => apply((c) => runOps(c, { type: 'setEdgeAnimation', edgeId: edge.entityId, value }), value === 'none' ? 'Stopped the animation.' : `Animated the link (${label.toLowerCase()}).`)
      }))
    },
    { label: 'Reverse direction', onSelect: () => apply((c) => runOps(c, { type: 'reverseEdge', edgeId: edge.entityId }), `The link now goes from ${to} to ${from}.`) },
    { separator: true },
    { label: 'Delete link', onSelect: () => apply((c) => runOps(c, { type: 'deleteEdge', edgeId: edge.entityId }), `Deleted the link from ${from} to ${to}.`) }
  ];
}

function subgraphItems(ctx, subgraph) {
  const name = subgraph.title ?? subgraph.id;
  return [
    { heading: `${name} (subgraph)` },
    {
      label: 'Rename…',
      onSelect: () => askText(ctx, {
        title: 'Rename subgraph', value: name,
        onText: (text) => ctx.apply((c) => runOps(c, { type: 'renameSubgraph', id: subgraph.id, title: text }), `Renamed the subgraph to “${text}”.`)
      })
    }
  ];
}

function backgroundItems(ctx, graph, withHeading) {
  const { apply, code } = ctx;
  const direction = (graph.direction ?? 'TD').replace('TB', 'TD');
  let curve = 'basis';
  let spacing = DEFAULT_SPACING;
  let configError = null;
  try {
    curve = configValue(code, 'flowchart', 'curve') ?? 'basis';
    spacing = configValue(code, 'flowchart', 'rankSpacing') ?? DEFAULT_SPACING;
  } catch (error) {
    configError = error.message;
  }
  // Written with updateConfig rather than Visimer's setFlowCurve, which
  // replaces the whole %%{init}%% line (dropping theme, look and spacing).
  const setFlowchart = (changes, message) => apply((c) => updateConfig(c, { flowchart: changes }), message);
  return [
    ...(withHeading ? [{ heading: 'Flowchart', background: true }] : []),
    {
      label: 'Add node…',
      onSelect: () => askText(ctx, {
        title: 'New node', submitLabel: 'Add',
        onText: (text) => apply((c) => runOps(c, { type: 'addNode', label: text }), `Added “${text}”. Right-click it to connect it.`)
      })
    },
    { separator: true },
    {
      label: 'Direction',
      items: DIRECTIONS.map(([value, label]) => ({
        label, checked: direction === value,
        onSelect: () => apply((c) => runOps(c, { type: 'setDirection', direction: value }), `Direction: ${label.toLowerCase()}.`)
      }))
    },
    {
      label: 'Link curves',
      disabled: Boolean(configError),
      title: configError ?? undefined,
      items: CURVES.map(([value, label]) => ({
        label, checked: curve === value,
        onSelect: () => setFlowchart({ curve: value === 'basis' ? null : value }, `Links are now ${label.toLowerCase()}.`)
      }))
    },
    {
      label: 'Spacing',
      disabled: Boolean(configError),
      title: configError ?? 'Room between nodes; more room helps long link labels fit',
      items: SPACINGS.map(([value, label]) => ({
        label, checked: spacing === value,
        onSelect: () => setFlowchart({ nodeSpacing: value === DEFAULT_SPACING ? null : value, rankSpacing: value === DEFAULT_SPACING ? null : value }, `Spacing: ${label.toLowerCase()}.`)
      }))
    },
    labelPositionItem(ctx, ['TD', 'BT'].includes(direction)),
    { separator: true },
    ...diagramItems(ctx, DIAGRAM)
  ];
}
