import {
  askText, bodyIndent, deleteLines, diagramItems, headerIndex, idFromElement, insertLines, lastContentLine, lines, pick,
  replaceLine, textAt
} from './shared.js';

// Architecture diagram: groups, services and junctions
// (`service id(icon)[Title] in group`) and edges (`a:R --> L:b`).

const ITEM = /^(\s*)(group|service|junction)\s+([\w-]+)(?:\(([^)]*)\))?(?:\[([^\]]*)\])?(?:\s+in\s+([\w-]+))?\s*$/;
const EDGE = /^(\s*)([\w-]+)(\{group\})?:([LRTB])\s*(<?)--(>?)\s*([LRTB]):([\w-]+)(\{group\})?\s*$/;
const ICONS = [['cloud', 'Cloud'], ['database', 'Database'], ['disk', 'Disk'], ['internet', 'Internet'], ['server', 'Server']];
const SIDES = [['L', 'Left'], ['R', 'Right'], ['T', 'Top'], ['B', 'Bottom']];

export function parseArchitecture(code) {
  const header = headerIndex(code);
  const items = [];
  const edges = [];
  lines(code).forEach((text, index) => {
    if (index <= header) return;
    const item = text.match(ITEM);
    if (item) {
      items.push({ index, indent: item[1], kind: item[2], id: item[3], icon: item[4] ?? '', title: item[5] ?? '', parent: item[6] ?? null });
      return;
    }
    const edge = text.match(EDGE);
    if (edge) edges.push({ index, indent: edge[1], from: edge[2], fromGroup: Boolean(edge[3]), fromSide: edge[4], arrowStart: edge[5] === '<', arrowEnd: edge[6] === '>', toSide: edge[7], to: edge[8], toGroup: Boolean(edge[9]) });
  });
  return { items, edges, header };
}

const formatItem = ({ indent, kind, id, icon, title, parent }) =>
  `${indent}${kind} ${id}${kind === 'junction' ? '' : `(${icon || 'server'})[${(title || id).replaceAll(']', ')')}]`}${parent ? ` in ${parent}` : ''}`;
const formatEdge = (e) => `${e.indent}${e.from}${e.fromGroup ? '{group}' : ''}:${e.fromSide} ${e.arrowStart ? '<' : ''}--${e.arrowEnd ? '>' : ''} ${e.toSide}:${e.to}${e.toGroup ? '{group}' : ''}`;
const newId = (items, text) => {
  const base = text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'service';
  let id = base;
  for (let n = 2; items.some((i) => i.id === id); n += 1) id = `${base}${n}`;
  return id;
};

export function architectureMenuItems(ctx) {
  const parsed = parseArchitecture(ctx.code);
  const target = ctx.target instanceof Element ? ctx.target : null;
  const typeMenu = { label: 'Architecture diagram', background: true, items: backgroundItems(ctx, parsed, false) };
  const serviceElement = target?.closest('.architecture-service, .architecture-junction');
  if (serviceElement) {
    const id = idFromElement(serviceElement, parsed.items.map((i) => `service-${i.id}`).concat(parsed.items.map((i) => `junction-${i.id}`)))?.replace(/^(service|junction)-/, '');
    const item = parsed.items.find((i) => i.id === id);
    if (item) return [...serviceItems(ctx, parsed, item), { separator: true }, typeMenu];
  }
  const edgePath = target?.closest('.architecture-edges path.edge, .architecture-edges g');
  if (edgePath) {
    const path = edgePath.matches('path') ? edgePath : edgePath.querySelector('path.edge');
    const match = path?.id.match(/L_(.+)_(\d+)$/);
    const edge = match && parsed.edges.filter((e) => match[1] === `${e.from}_${e.to}`)[0];
    if (edge) return [...edgeItems(ctx, parsed, edge), { separator: true }, typeMenu];
  }
  if (target?.closest('.architecture-groups')) {
    const text = textAt(target);
    const group = parsed.items.find((i) => i.kind === 'group' && (i.title || i.id) === text);
    if (group) return [...groupItems(ctx, parsed, group), { separator: true }, typeMenu];
  }
  return backgroundItems(ctx, parsed, true);
}

const titleOf = (parsed, id) => {
  const item = parsed.items.find((i) => i.id === id);
  return item?.title || id;
};

function serviceItems(ctx, parsed, item) {
  const { apply } = ctx;
  const groups = parsed.items.filter((i) => i.kind === 'group');
  const update = (changes, message) => apply((c) => replaceLine(c, item.index, formatItem({ ...item, ...changes })), message);
  const name = item.title || item.id;
  return [
    { heading: name },
    ...(item.kind === 'junction'
      ? []
      : [
          { label: 'Rename…', onSelect: () => askText(ctx, { title: 'Service name', value: name, onText: (t) => update({ title: t }, `Renamed to “${t}”.`) }) },
          { label: 'Icon', items: ICONS.map(([icon, label]) => ({ label, checked: item.icon === icon, onSelect: () => update({ icon }, `Icon: ${label.toLowerCase()}.`) })) }
        ]),
    {
      label: 'Group',
      disabled: !groups.length,
      items: [
        { label: 'None', checked: !item.parent, onSelect: () => update({ parent: null }, `${name} is no longer in a group.`) },
        ...groups.map((g) => ({ label: g.title || g.id, checked: item.parent === g.id, onSelect: () => update({ parent: g.id }, `${name} is now in ${g.title || g.id}.`) }))
      ]
    },
    { separator: true },
    {
      label: 'Connect to…',
      onSelect: () => pick(ctx, `Click the service to connect ${name} to.`, (picked) => {
        const element = picked instanceof Element ? picked.closest('.architecture-service, .architecture-junction') : null;
        const other = element ? idFromElement(element, parsed.items.map((i) => `service-${i.id}`).concat(parsed.items.map((i) => `junction-${i.id}`)))?.replace(/^(service|junction)-/, '') : null;
        if (!other || other === item.id) return 'Click another service, or press Esc.';
        return apply((c) => insertLines(c, parsed.edges.at(-1)?.index ?? lastContentLine(c), [formatEdge({ indent: item.indent, from: item.id, fromSide: 'R', arrowStart: false, arrowEnd: true, toSide: 'L', to: other })]), `Connected ${name} to ${titleOf(parsed, other)}. Right-click the line to change which sides it joins.`);
      })
    },
    { separator: true },
    { label: 'Delete', onSelect: () => apply((c) => deleteLines(c, [item.index, ...parsed.edges.filter((e) => e.from === item.id || e.to === item.id).map((e) => e.index)]), `Deleted ${name} and its connections.`) }
  ];
}

function edgeItems(ctx, parsed, edge) {
  const { apply } = ctx;
  const update = (changes, message) => apply((c) => replaceLine(c, edge.index, formatEdge({ ...edge, ...changes })), message);
  const arrows = [
    ['None', false, false], [`Arrow to ${titleOf(parsed, edge.to)}`, false, true], [`Arrow to ${titleOf(parsed, edge.from)}`, true, false], ['Both ends', true, true]
  ];
  return [
    { heading: `${titleOf(parsed, edge.from)} → ${titleOf(parsed, edge.to)}` },
    { label: 'Arrows', items: arrows.map(([label, arrowStart, arrowEnd]) => ({ label, checked: edge.arrowStart === arrowStart && edge.arrowEnd === arrowEnd, onSelect: () => update({ arrowStart, arrowEnd }, `Arrows: ${label.toLowerCase()}.`) })) },
    {
      label: 'Sides…',
      onSelect: () => ctx.openDialog({
        title: 'Which sides the line joins',
        fields: [
          { name: 'fromSide', label: `${titleOf(parsed, edge.from)} side`, type: 'select', value: edge.fromSide, options: SIDES.map(([value, label]) => ({ value, label })) },
          { name: 'toSide', label: `${titleOf(parsed, edge.to)} side`, type: 'select', value: edge.toSide, options: SIDES.map(([value, label]) => ({ value, label })) }
        ],
        onSubmit: ({ fromSide, toSide }) => update({ fromSide, toSide }, 'Updated the sides.')
      })
    },
    { label: 'Reverse direction', onSelect: () => update({ from: edge.to, to: edge.from, fromSide: edge.toSide, toSide: edge.fromSide, fromGroup: edge.toGroup, toGroup: edge.fromGroup }, 'Reversed.') },
    { separator: true },
    { label: 'Delete', onSelect: () => apply((c) => deleteLines(c, [edge.index]), 'Deleted the connection.') }
  ];
}

function groupItems(ctx, parsed, group) {
  const { apply } = ctx;
  const name = group.title || group.id;
  const members = parsed.items.filter((i) => i.parent === group.id);
  const update = (changes, message) => apply((c) => replaceLine(c, group.index, formatItem({ ...group, ...changes })), message);
  return [
    { heading: `${name} (group)` },
    { label: 'Rename…', onSelect: () => askText(ctx, { title: 'Group name', value: name, onText: (t) => update({ title: t }, `Renamed to “${t}”.`) }) },
    { label: 'Icon', items: ICONS.map(([icon, label]) => ({ label, checked: group.icon === icon, onSelect: () => update({ icon }, `Icon: ${label.toLowerCase()}.`) })) },
    {
      label: 'Add service…',
      onSelect: () => askText(ctx, {
        title: `New service in ${name}`, label: 'Name', submitLabel: 'Add',
        onText: (t) => apply((c) => insertLines(c, members.at(-1)?.index ?? group.index, [formatItem({ indent: group.indent, kind: 'service', id: newId(parsed.items, t), icon: 'server', title: t, parent: group.id })]), `Added ${t}.`)
      })
    },
    { separator: true },
    {
      label: 'Delete group',
      title: 'Its services stay, outside any group',
      onSelect: () => apply((c) => members.reduce((code, m) => replaceLine(code, m.index, formatItem({ ...m, parent: group.parent })), c).split('\n').filter((_, i) => i !== group.index).join('\n'), `Deleted the ${name} group.`)
    }
  ];
}

function backgroundItems(ctx, parsed, withHeading) {
  const { apply } = ctx;
  const indent = parsed.items[0]?.indent ?? bodyIndent(ctx.code);
  const lastItem = parsed.items.at(-1)?.index ?? headerIndex(ctx.code);
  return [
    ...(withHeading ? [{ heading: 'Architecture diagram', background: true }] : []),
    {
      label: 'Add service…',
      onSelect: () => askText(ctx, { title: 'New service', label: 'Name', submitLabel: 'Add', onText: (t) => apply((c) => insertLines(c, lastItem, [formatItem({ indent, kind: 'service', id: newId(parsed.items, t), icon: 'server', title: t, parent: null })]), `Added ${t}. Right-click it to connect it.`) })
    },
    {
      label: 'Add group…',
      onSelect: () => askText(ctx, { title: 'New group', label: 'Name', submitLabel: 'Add', onText: (t) => apply((c) => insertLines(c, lastItem, [formatItem({ indent, kind: 'group', id: newId(parsed.items, t), icon: 'cloud', title: t, parent: null })]), `Added the ${t} group. Move services into it from their menus.`) })
    },
    { separator: true },
    ...diagramItems(ctx, {})
  ];
}
