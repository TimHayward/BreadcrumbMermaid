import {
  askText, bodyIndent, deleteLines, diagramItems, headerIndex, idFromElement, insertLines, lastContentLine, lines,
  pick, replaceLine, statementTitle
} from './shared.js';

// C4 diagrams: element macros such as Person(alias, "Label", "Description"),
// boundaries, and Rel(from, to, "Label", "Technology").

const CALL = /^(\s*)(\w+)\((.*)\)\s*(\{)?\s*$/;
// Element kinds and whether their third argument is a technology.
const ELEMENTS = [
  ['Person', 'Person'], ['Person_Ext', 'External person'],
  ['System', 'Software system'], ['System_Ext', 'External system'], ['SystemDb', 'Database'], ['SystemDb_Ext', 'External database'],
  ['SystemQueue', 'Queue'], ['SystemQueue_Ext', 'External queue'],
  ['Container', 'Container', true], ['ContainerDb', 'Container database', true], ['ContainerQueue', 'Container queue', true], ['Container_Ext', 'External container', true],
  ['Component', 'Component', true], ['ComponentDb', 'Component database', true], ['Component_Ext', 'External component', true]
];
const ELEMENT_NAMES = ELEMENTS.map(([name]) => name);
const hasTech = (macro) => Boolean(ELEMENTS.find(([name]) => name === macro)?.[2]);
const RELS = [['Rel', 'Automatic'], ['Rel_U', 'Up'], ['Rel_D', 'Down'], ['Rel_L', 'Left'], ['Rel_R', 'Right']];
const REL_ALIASES = { Rel_Up: 'Rel_U', Rel_Down: 'Rel_D', Rel_Left: 'Rel_L', Rel_Right: 'Rel_R' };
const DIAGRAM = { title: statementTitle('title'), theme: false };

function splitArgs(text) {
  const args = [];
  let current = '';
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    if (ch === ',' && !quoted) {
      args.push(current.trim());
      current = '';
    } else current += ch;
  }
  if (current.trim() || args.length) args.push(current.trim());
  return args.map((a) => a.replace(/^"|"$/g, ''));
}
const quote = (text) => `"${String(text ?? '').replaceAll('"', "'")}"`;

export function parseC4(code) {
  const header = headerIndex(code);
  const elements = [];
  const rels = [];
  const boundaries = [];
  let layout = null;
  lines(code).forEach((text, index) => {
    if (index <= header) return;
    const match = text.match(CALL);
    if (!match) return;
    const [, indent, macro, rawArgs, opens] = match;
    const args = splitArgs(rawArgs);
    if (ELEMENT_NAMES.includes(macro)) elements.push({ index, indent, macro, alias: args[0], args });
    else if (/^(Bi)?Rel(_\w+)?$/.test(macro)) rels.push({ index, indent, macro, from: args[0], to: args[1], label: args[2] ?? '', tech: args[3] ?? '', args });
    else if (/Boundary$/.test(macro) && opens) boundaries.push({ index, indent, macro, alias: args[0], label: args[1] ?? args[0] });
    else if (macro === 'UpdateLayoutConfig') layout = { index, indent, args: rawArgs };
  });
  return { elements, rels, boundaries, layout, header };
}

const formatElement = ({ indent, macro, args }) => `${indent}${macro}(${[args[0], ...args.slice(1).map(quote)].join(', ')})`;
const formatRel = ({ indent, macro, from, to, label, tech }) => `${indent}${macro}(${[from, to, quote(label), ...(tech ? [quote(tech)] : [])].join(', ')})`;

export function c4MenuItems(ctx) {
  const parsed = parseC4(ctx.code);
  const target = ctx.target instanceof Element ? ctx.target : null;
  const typeMenu = { label: 'C4 diagram', background: true, items: backgroundItems(ctx, parsed, false) };
  const node = target?.closest('g.node');
  const alias = node ? idFromElement(node, parsed.elements.map((e) => e.alias)) : null;
  const element = parsed.elements.find((e) => e.alias === alias);
  if (element) return [...elementItems(ctx, parsed, element), { separator: true }, typeMenu];
  const text = target?.closest('text')?.textContent.trim();
  const rel = text && !node ? parsed.rels.find((r) => r.label === text || (r.tech && `[${r.tech}]` === text)) : null;
  if (rel) return [...relItems(ctx, parsed, rel), { separator: true }, typeMenu];
  return backgroundItems(ctx, parsed, true);
}

const labelOf = (parsed, alias) => parsed.elements.find((e) => e.alias === alias)?.args[1] ?? alias;

function elementItems(ctx, parsed, element) {
  const { apply } = ctx;
  const tech = hasTech(element.macro);
  const [alias, label = '', third = '', fourth = ''] = element.args;
  const description = tech ? fourth : third;
  const update = (args, message) => apply((c) => replaceLine(c, element.index, formatElement({ ...element, args })), message);
  return [
    { heading: label || alias },
    {
      label: 'Edit…',
      onSelect: () => ctx.openDialog({
        title: label || alias,
        fields: [
          { name: 'label', label: 'Name', type: 'text', value: label },
          ...(tech ? [{ name: 'tech', label: 'Technology', type: 'text', value: third }] : []),
          { name: 'description', label: 'Description', type: 'text', value: description }
        ],
        onSubmit: ({ label: l, tech: t = '', description: d }) => (l.trim() ? update(tech ? [alias, l.trim(), t.trim(), d.trim()] : [alias, l.trim(), d.trim()], 'Updated.') : 'Enter a name.')
      })
    },
    {
      label: 'Type',
      items: ELEMENTS.map(([macro, name, withTech]) => ({
        label: name, checked: element.macro === macro,
        onSelect: () => apply((c) => replaceLine(c, element.index, formatElement({ ...element, macro, args: withTech ? [alias, label, tech ? third : '', description] : [alias, label, description] })), `${label} is now shown as: ${name.toLowerCase()}.`)
      }))
    },
    { separator: true },
    {
      label: 'Add relationship to…',
      onSelect: () => pick(ctx, `Click what ${label || alias} relates to.`, (picked) => {
        const otherNode = picked instanceof Element ? picked.closest('g.node') : null;
        const other = otherNode ? idFromElement(otherNode, parsed.elements.map((e) => e.alias)) : null;
        if (!other || other === alias) return 'Click another element, or press Esc.';
        askText(ctx, {
          title: `${label} → ${labelOf(parsed, other)}`, label: 'Label', value: 'Uses', submitLabel: 'Add',
          onText: (text) => apply((c) => insertLines(c, parsed.rels.at(-1)?.index ?? lastContentLine(c), [formatRel({ indent: element.indent, macro: 'Rel', from: alias, to: other, label: text, tech: '' })]), `Added “${text}”.`)
        });
        return undefined;
      })
    },
    { separator: true },
    {
      label: 'Delete',
      onSelect: () => apply((c) => deleteLines(c, [element.index, ...parsed.rels.filter((r) => r.from === alias || r.to === alias).map((r) => r.index)]), `Deleted ${label || alias} and its relationships.`)
    }
  ];
}

function relItems(ctx, parsed, rel) {
  const { apply } = ctx;
  const bi = rel.macro.startsWith('BiRel');
  const kind = REL_ALIASES[rel.macro] ?? rel.macro.replace(/^Bi/, '');
  const update = (changes, message) => apply((c) => replaceLine(c, rel.index, formatRel({ ...rel, ...changes })), message);
  return [
    { heading: `${labelOf(parsed, rel.from)} → ${labelOf(parsed, rel.to)}` },
    {
      label: 'Edit…',
      onSelect: () => ctx.openDialog({
        title: 'Relationship',
        fields: [{ name: 'label', label: 'Label', type: 'text', value: rel.label }, { name: 'tech', label: 'Technology', type: 'text', value: rel.tech }],
        onSubmit: ({ label, tech }) => update({ label: label.trim(), tech: tech.trim() }, 'Updated the relationship.')
      })
    },
    {
      label: 'Direction',
      disabled: bi,
      items: RELS.map(([macro, label]) => ({ label, checked: kind === macro, onSelect: () => update({ macro }, `Drawn ${label.toLowerCase()}.`) }))
    },
    { label: 'Both ways', checked: bi, onSelect: () => update({ macro: bi ? 'Rel' : 'BiRel' }, bi ? 'One way.' : 'Both ways.') },
    { label: 'Reverse direction', onSelect: () => update({ from: rel.to, to: rel.from }, 'Reversed.') },
    { separator: true },
    { label: 'Delete', onSelect: () => apply((c) => deleteLines(c, [rel.index]), 'Deleted the relationship.') }
  ];
}

function backgroundItems(ctx, parsed, withHeading) {
  const { apply } = ctx;
  const taken = new Set(parsed.elements.map((e) => e.alias));
  const alias = (label) => {
    const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'item';
    let id = base;
    for (let n = 2; taken.has(id); n += 1) id = `${base}${n}`;
    return id;
  };
  const add = (macro, kind) => ({
    label: `Add ${kind}…`,
    onSelect: () => ctx.openDialog({
      title: `New ${kind}`,
      fields: [{ name: 'label', label: 'Name', type: 'text', value: '' }, { name: 'description', label: 'Description', type: 'text', value: '' }],
      submitLabel: 'Add',
      onSubmit: ({ label, description }) => {
        if (!label.trim()) return 'Enter a name.';
        const args = hasTech(macro) ? [alias(label), label.trim(), '', description.trim()] : [alias(label), label.trim(), description.trim()];
        return apply((c) => insertLines(c, parsed.elements.at(-1)?.index ?? headerIndex(c), [formatElement({ indent: parsed.elements[0]?.indent ?? bodyIndent(c), macro, args })]), `Added ${label.trim()}.`);
      }
    })
  });
  const perRow = Number(parsed.layout?.args.match(/\$c4ShapeInRow\s*=\s*"?(\d+)/)?.[1] ?? 4);
  return [
    ...(withHeading ? [{ heading: 'C4 diagram', background: true }] : []),
    add('Person', 'person'),
    add('System', 'system'),
    add('System_Ext', 'external system'),
    add('SystemDb', 'database'),
    { separator: true },
    {
      label: 'Shapes per row',
      items: [2, 3, 4, 5, 6].map((n) => ({
        label: String(n), checked: perRow === n,
        onSelect: () => apply((c) => {
          const line = `${parsed.layout?.indent ?? bodyIndent(c)}UpdateLayoutConfig($c4ShapeInRow="${n}", $c4BoundaryInRow="${parsed.layout?.args.match(/\$c4BoundaryInRow\s*=\s*"?(\d+)/)?.[1] ?? 2}")`;
          return parsed.layout ? replaceLine(c, parsed.layout.index, line) : insertLines(c, lastContentLine(c), [line]);
        }, `${n} shapes per row.`)
      }))
    },
    { separator: true },
    ...diagramItems(ctx, DIAGRAM)
  ];
}
