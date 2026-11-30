import {
  askText, bodyIndent, deleteLines, diagramItems, headerIndex, idFromElement, insertLines, lastContentLine, lines, pick,
  replaceLine
} from './shared.js';

// Requirement diagram: requirement and element blocks (`kind name { key: value }`)
// and relationships (`a - satisfies -> b`).

const KINDS = [
  ['requirement', 'Requirement'], ['functionalRequirement', 'Functional'], ['interfaceRequirement', 'Interface'],
  ['performanceRequirement', 'Performance'], ['physicalRequirement', 'Physical'], ['designConstraint', 'Design constraint']
];
const RISKS = ['Low', 'Medium', 'High'];
const METHODS = ['Analysis', 'Inspection', 'Test', 'Demonstration'];
const RELATIONS = ['satisfies', 'verifies', 'refines', 'traces', 'derives', 'contains', 'copies'];
const DIRECTIONS = [['TB', 'Top to bottom'], ['BT', 'Bottom to top'], ['LR', 'Left to right'], ['RL', 'Right to left']];
const OPEN = /^(\s*)(requirement|functionalRequirement|interfaceRequirement|performanceRequirement|physicalRequirement|designConstraint|element)\s+("[^"]+"|\S+)\s*\{\s*$/;
const FORWARD = /^(\s*)("[^"]+"|\S+)\s+-\s*(\w+)\s*->\s*("[^"]+"|\S+)\s*$/;
const BACKWARD = /^(\s*)("[^"]+"|\S+)\s*<-\s*(\w+)\s*-\s+("[^"]+"|\S+)\s*$/;
const DIAGRAM = { title: 'frontmatter', look: true };
const unquote = (name) => name.replace(/^"|"$/g, '');

export function parseRequirements(code) {
  const header = headerIndex(code);
  const list = lines(code);
  const blocks = [];
  const relations = [];
  let direction = null;
  for (let index = header + 1; index < list.length; index += 1) {
    const text = list[index];
    const open = text.match(OPEN);
    if (open) {
      const block = { index, indent: open[1], kind: open[2], name: unquote(open[3]), fields: {}, fieldLines: {} };
      for (index += 1; index < list.length && !/^\s*\}\s*$/.test(list[index]); index += 1) {
        const field = list[index].match(/^\s*(\w+)\s*:\s*(.*)$/);
        if (field) {
          block.fields[field[1].toLowerCase()] = field[2].trim().replace(/^"|"$/g, '');
          block.fieldLines[field[1].toLowerCase()] = index;
        }
      }
      block.end = index;
      blocks.push(block);
      continue;
    }
    const forward = text.match(FORWARD);
    const backward = text.match(BACKWARD);
    if (forward) relations.push({ index, indent: forward[1], from: unquote(forward[2]), type: forward[3], to: unquote(forward[4]) });
    else if (backward) relations.push({ index, indent: backward[1], from: unquote(backward[4]), type: backward[3], to: unquote(backward[2]) });
    const dir = text.match(/^\s*direction\s+(TB|BT|LR|RL)\s*$/);
    if (dir) direction = { index, value: dir[1] };
  }
  return { blocks, relations, direction, header };
}

const nameRef = (name) => (/^[\w-]+$/.test(name) ? name : `"${name}"`);
const formatRelation = ({ indent, from, type, to }) => `${indent}${nameRef(from)} - ${type} -> ${nameRef(to)}`;
function formatBlock({ indent, kind, name, fields }) {
  const inner = `${indent}  `;
  const order = kind === 'element' ? ['type', 'docref'] : ['id', 'text', 'risk', 'verifymethod'];
  const body = order.filter((key) => fields[key]).map((key) => `${inner}${key}: ${key === 'text' && /[:"]/.test(fields[key]) ? `"${fields[key].replaceAll('"', "'")}"` : fields[key]}`);
  return [`${indent}${kind} ${nameRef(name)} {`, ...body, `${indent}}`];
}
function replaceBlock(code, block, next) {
  const list = lines(code);
  list.splice(block.index, block.end - block.index + 1, ...formatBlock({ ...block, ...next, fields: { ...block.fields, ...next.fields } }));
  return list.join('\n');
}

export function requirementMenuItems(ctx) {
  const parsed = parseRequirements(ctx.code);
  const target = ctx.target instanceof Element ? ctx.target : null;
  const typeMenu = { label: 'Requirement diagram', background: true, items: backgroundItems(ctx, parsed, false) };
  const node = target?.closest('g.node');
  const name = node ? idFromElement(node, parsed.blocks.map((b) => b.name)) : null;
  const block = parsed.blocks.find((b) => b.name === name);
  if (block) return [...blockItems(ctx, parsed, block), { separator: true }, typeMenu];
  // Relationship lines are drawn in source order, as are their labels.
  const svg = target?.closest('svg');
  const edge = target?.closest('.edgePaths > path, .edgeLabels > .edgeLabel');
  if (edge && svg) {
    const position = [...svg.querySelectorAll(edge.matches('path') ? '.edgePaths > path' : '.edgeLabels > .edgeLabel')].indexOf(edge);
    const relation = parsed.relations[position];
    if (relation) return [...relationItems(ctx, relation), { separator: true }, typeMenu];
  }
  return backgroundItems(ctx, parsed, true);
}

function relateItems(ctx, parsed, block) {
  return RELATIONS.map((type) => ({
    label: `${block.name} ${type}…`,
    onSelect: () => pick(ctx, `Click what “${block.name}” ${type}.`, (picked) => {
      const otherNode = picked instanceof Element ? picked.closest('g.node') : null;
      const other = otherNode ? idFromElement(otherNode, parsed.blocks.map((b) => b.name)) : null;
      if (!other || other === block.name) return 'Click another requirement or element, or press Esc.';
      return ctx.apply((c) => insertLines(c, parsed.relations.at(-1)?.index ?? lastContentLine(c), [formatRelation({ indent: block.indent, from: block.name, type, to: other })]), `${block.name} ${type} ${other}.`);
    })
  }));
}

function blockItems(ctx, parsed, block) {
  const { apply } = ctx;
  const isElement = block.kind === 'element';
  const set = (fields, message) => apply((c) => replaceBlock(c, block, { fields }), message);
  const choose = (key, options, current) => options.map((option) => ({ label: option, checked: (current ?? '').toLowerCase() === option.toLowerCase(), onSelect: () => set({ [key]: option }, `${key === 'risk' ? 'Risk' : 'Verification'}: ${option.toLowerCase()}.`) }));
  return [
    { heading: block.name },
    {
      label: 'Edit…',
      onSelect: () => ctx.openDialog({
        title: block.name,
        fields: isElement
          ? [{ name: 'type', label: 'Type', type: 'text', value: block.fields.type ?? '' }, { name: 'docref', label: 'Document reference', type: 'text', value: block.fields.docref ?? '' }]
          : [{ name: 'id', label: 'ID', type: 'text', value: block.fields.id ?? '' }, { name: 'text', label: 'Text', type: 'text', value: block.fields.text ?? '' }],
        onSubmit: (values) => set(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()])), 'Updated.')
      })
    },
    ...(isElement
      ? []
      : [
          { label: 'Kind', items: KINDS.map(([kind, label]) => ({ label, checked: block.kind === kind, onSelect: () => apply((c) => replaceBlock(c, block, { kind }), `Now a ${label.toLowerCase()} requirement.`) })) },
          { label: 'Risk', items: choose('risk', RISKS, block.fields.risk) },
          { label: 'Verification', items: choose('verifymethod', METHODS, block.fields.verifymethod) }
        ]),
    { separator: true },
    { label: 'Relate to', items: relateItems(ctx, parsed, block) },
    { separator: true },
    {
      label: 'Delete',
      onSelect: () => apply((c) => deleteLines(c, [
        ...Array.from({ length: block.end - block.index + 1 }, (_, i) => block.index + i),
        ...parsed.relations.filter((r) => r.from === block.name || r.to === block.name).map((r) => r.index)
      ]), `Deleted ${block.name} and its relationships.`)
    }
  ];
}

function relationItems(ctx, relation) {
  const { apply } = ctx;
  const update = (changes, message) => apply((c) => replaceLine(c, relation.index, formatRelation({ ...relation, ...changes })), message);
  return [
    { heading: `${relation.from} ${relation.type} ${relation.to}` },
    { label: 'Type', items: RELATIONS.map((type) => ({ label: type, checked: relation.type === type, onSelect: () => update({ type }, `${relation.from} ${type} ${relation.to}.`) })) },
    { label: 'Reverse direction', onSelect: () => update({ from: relation.to, to: relation.from }, 'Reversed.') },
    { separator: true },
    { label: 'Delete', onSelect: () => apply((c) => deleteLines(c, [relation.index]), 'Deleted the relationship.') }
  ];
}

function backgroundItems(ctx, parsed, withHeading) {
  const { apply } = ctx;
  const taken = new Set(parsed.blocks.map((b) => b.name));
  const add = (kind, label) => ({
    label: `Add ${label}…`,
    onSelect: () => askText(ctx, {
      title: `New ${label}`, label: 'Name', submitLabel: 'Add', description: 'Letters, numbers, - and _ only.',
      onText: (name) => {
        if (!/^[\w-]+$/.test(name)) return 'Use letters, numbers, - and _ only.';
        if (taken.has(name)) return 'That name is already used.';
        const fields = kind === 'element' ? { type: 'system' } : { id: String(parsed.blocks.filter((b) => b.kind !== 'element').length + 1), text: 'Describe the requirement', risk: 'Medium', verifymethod: 'Test' };
        const after = parsed.blocks.at(-1)?.end ?? headerIndex(ctx.code);
        return apply((c) => insertLines(c, after, formatBlock({ indent: parsed.blocks[0]?.indent ?? bodyIndent(c), kind, name, fields })), `Added ${name}. Right-click it to fill it in.`);
      }
    })
  });
  const direction = parsed.direction?.value ?? 'TB';
  return [
    ...(withHeading ? [{ heading: 'Requirement diagram', background: true }] : []),
    add('requirement', 'requirement'),
    add('element', 'element'),
    { separator: true },
    {
      label: 'Direction',
      items: DIRECTIONS.map(([value, label]) => ({
        label, checked: direction === value,
        onSelect: () => apply((c) => {
          const line = `${bodyIndent(c)}direction ${value}`;
          if (parsed.direction) return value === 'TB' ? deleteLines(c, [parsed.direction.index]) : replaceLine(c, parsed.direction.index, line);
          return value === 'TB' ? c : insertLines(c, parsed.header, [line]);
        }, `Direction: ${label.toLowerCase()}.`)
      }))
    },
    { separator: true },
    ...diagramItems(ctx, DIAGRAM)
  ];
}
