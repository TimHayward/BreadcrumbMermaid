import { parse } from '@visimer/core';
import { labelPositionItem } from '../edgeLabels.js';
import { askText, diagramItems, entityAt, pick, runOps } from './shared.js';

// Class diagram: classes, members and relationships, edited through
// @visimer/core's class operations.

// Each relationship type, written pointing at the target class.
const RELATIONS = [
  ['--|>', 'Inheritance', 'is a kind of'],
  ['..|>', 'Realization', 'implements'],
  ['--*', 'Composition', 'is part of'],
  ['--o', 'Aggregation', 'belongs to'],
  ['-->', 'Association', 'uses'],
  ['..>', 'Dependency', 'depends on'],
  ['--', 'Link (solid)'],
  ['..', 'Link (dashed)']
];
const MIRROR = { '<|--': '--|>', '<|..': '..|>', '*--': '--*', 'o--': '--o', '<--': '-->', '<..': '..>' };
const ANNOTATIONS = [[null, 'None'], ['interface', 'Interface'], ['abstract', 'Abstract'], ['service', 'Service'], ['enumeration', 'Enumeration']];
const DIRECTIONS = [['TB', 'Top to bottom'], ['BT', 'Bottom to top'], ['LR', 'Left to right'], ['RL', 'Right to left']];
const DIAGRAM = { title: 'frontmatter', look: true };

export function classMenuItems(ctx) {
  const graph = parse(ctx.code).classGraph;
  if (!graph) return null;
  const entity = entityAt(ctx.target);
  const typeMenu = { label: 'Class diagram', background: true, items: backgroundItems(ctx, graph, false) };
  if (entity?.startsWith('class:')) {
    const cls = graph.classById.get(entity.slice(6));
    if (cls) return [...classItems(ctx, graph, cls), { separator: true }, typeMenu];
  }
  if (entity?.startsWith('rel:')) {
    const rel = graph.relations.find((r) => r.entityId === entity);
    if (rel) return [...relationItems(ctx, graph, rel), { separator: true }, typeMenu];
  }
  return backgroundItems(ctx, graph, true);
}

function annotationOf(code, graph, id) {
  for (const [, stmt] of graph.statements) {
    if (stmt.kind === 'annotation' && stmt.parts[1] === id) return stmt.parts[0]?.replace(/[<>]/g, '') ?? null;
  }
  // Annotation inside the class block: <<interface>>
  const cls = graph.classById.get(id);
  if (cls?.block) {
    const list = code.split('\n').slice(cls.block.open + 1, cls.block.close);
    const line = list.find((text) => /^\s*<<\w+>>\s*$/.test(text));
    if (line) return line.trim().slice(2, -2);
  }
  return null;
}

// Annotations go on their own line inside the class block (`<<interface>>`) or,
// for a class without a block, as `<<interface>> Name` after its first mention.
// (Visimer's op writes the second form inside blocks, which Mermaid reads as a member.)
function setAnnotation(code, cls, value) {
  const original = code.split('\n');
  const escaped = cls.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const outside = new RegExp(`^\\s*<<[^>]*>>\\s+${escaped}\\s*$`);
  const insideBlock = (index) => cls.block && index > cls.block.open && index < cls.block.close;
  const remove = new Set(original.map((_, i) => i).filter((i) => outside.test(original[i]) || (insideBlock(i) && /^\s*<<[^>]*>>\s*$/.test(original[i]))));
  const shifted = (line) => line - [...remove].filter((r) => r < line).length;
  const list = original.filter((_, i) => !remove.has(i));
  if (value && cls.block) {
    const open = cls.block.open;
    const member = original.slice(open + 1, cls.block.close).find((t, k) => t.trim() && !remove.has(open + 1 + k));
    const indent = member?.match(/^\s*/)[0] ?? `${original[open].match(/^\s*/)[0]}  `;
    list.splice(shifted(open) + 1, 0, `${indent}<<${value}>>`);
  } else if (value) {
    list.splice(shifted(cls.firstRefLine) + 1, 0, `${original[cls.firstRefLine].match(/^\s*/)[0]}<<${value}>> ${cls.id}`);
  }
  return list.join('\n');
}

function classItems(ctx, graph, cls) {
  const { apply } = ctx;
  const name = cls.label || cls.id;
  const annotation = annotationOf(ctx.code, graph, cls.id);
  const members = cls.members.filter((m) => !/^<<.*>>$/.test(m.text.trim()));
  return [
    { heading: name },
    {
      label: 'Rename…',
      onSelect: () => askText(ctx, {
        title: 'Rename class', value: name,
        description: 'Relationships and notes that use the class name are updated too.',
        onText: (text) => apply((c) => runOps(c, { type: 'cl.renameClass', id: cls.id, name: text }), `Renamed to ${text}.`)
      })
    },
    {
      label: 'Add member…',
      onSelect: () => askText(ctx, {
        title: `New member of ${name}`, label: 'Member', submitLabel: 'Add',
        description: 'An attribute such as +String name, or a method such as +placeOrder() bool. Prefix with + public, - private, # protected or ~ package.',
        onText: (text) => apply((c) => runOps(c, { type: 'cl.addMember', id: cls.id, text }), `Added ${text} to ${name}.`)
      })
    },
    {
      label: 'Members',
      disabled: !members.length,
      items: members.map((member) => ({
        label: member.text.trim(),
        items: [
          {
            label: 'Edit…',
            onSelect: () => askText(ctx, {
              title: 'Edit member', label: 'Member', value: member.text.trim(),
              onText: (text) => apply((c) => runOps(c, { type: 'cl.setMemberText', id: cls.id, memberLine: member.lineIndex, text }), 'Updated the member.')
            })
          },
          { label: 'Delete', onSelect: () => apply((c) => runOps(c, { type: 'cl.deleteMember', id: cls.id, memberLine: member.lineIndex }), `Deleted ${member.text.trim()}.`) }
        ]
      }))
    },
    {
      label: 'Annotation',
      items: ANNOTATIONS.map(([value, label]) => ({
        label: value ? `«${label}»` : label, checked: (annotation ?? null) === value,
        onSelect: () => apply((c) => setAnnotation(c, cls, value), value ? `${name} is marked «${value}».` : `Removed the annotation from ${name}.`)
      }))
    },
    {
      label: 'Add note…',
      onSelect: () => askText(ctx, {
        title: `Note for ${name}`, label: 'Note', submitLabel: 'Add',
        onText: (text) => apply((c) => runOps(c, { type: 'cl.addNoteFor', id: cls.id, text }), `Added a note to ${name}.`)
      })
    },
    { separator: true },
    {
      label: 'Relate to',
      items: RELATIONS.map(([op, label, verb]) => ({
        label: verb ? `${label} (${verb}…)` : `${label}…`,
        onSelect: () => pick(ctx, `Click the class that ${name} ${verb ?? 'links to'}.`, (target) => {
          const other = entityAt(target);
          if (!other?.startsWith('class:')) return `Click a class, or press Esc.`;
          return apply((c) => runOps(c, { type: 'cl.connect', source: cls.id, target: other.slice(6), op }), `Added ${label.toLowerCase()} from ${name} to ${other.slice(6)}.`);
        })
      }))
    },
    { separator: true },
    { label: 'Delete', onSelect: () => apply((c) => runOps(c, { type: 'cl.deleteClass', id: cls.id }), `Deleted ${name} and its relationships.`) }
  ];
}

function relationItems(ctx, graph, rel) {
  const { apply } = ctx;
  const { stmt } = rel;
  const current = MIRROR[stmt.op] ?? stmt.op;
  const cardinality = () => ctx.openDialog({
    title: 'Multiplicity',
    description: 'Such as 1, 0..1, 1..*, * or many. Leave empty for none.',
    fields: [
      { name: 'source', label: `At ${rel.source}`, type: 'text', value: stmt.sourceCard ?? '' },
      { name: 'target', label: `At ${rel.target}`, type: 'text', value: stmt.targetCard ?? '' }
    ],
    onSubmit: ({ source, target }) => apply((c) => runOps(c,
      { type: 'cl.setCardinality', relId: rel.entityId, side: 'source', value: source.trim() || null },
      { type: 'cl.setCardinality', relId: rel.entityId, side: 'target', value: target.trim() || null }
    ), 'Updated the multiplicity.')
  });
  return [
    { heading: `${rel.source} → ${rel.target}` },
    {
      label: 'Type',
      items: RELATIONS.map(([op, label]) => ({
        label, checked: current === op,
        onSelect: () => apply((c) => runOps(c, { type: 'cl.setRelationType', relId: rel.entityId, op }), `Changed to ${label.toLowerCase()}.`)
      }))
    },
    {
      label: rel.label ? 'Edit label…' : 'Add label…',
      onSelect: () => askText(ctx, {
        title: 'Relationship label', label: 'Label', value: rel.label ?? '', allowEmpty: true,
        onText: (text) => apply((c) => runOps(c, { type: 'cl.setRelationLabel', relId: rel.entityId, label: text }), text ? `Labelled “${text}”.` : 'Removed the label.')
      })
    },
    { label: 'Multiplicity…', onSelect: cardinality },
    { label: 'Reverse direction', onSelect: () => apply((c) => runOps(c, { type: 'cl.reverseRelation', relId: rel.entityId }), 'Reversed the relationship.') },
    { separator: true },
    { label: 'Delete', onSelect: () => apply((c) => runOps(c, { type: 'cl.deleteRelation', relId: rel.entityId }), 'Deleted the relationship.') }
  ];
}

function backgroundItems(ctx, graph, withHeading) {
  const direction = graph.direction?.value ?? 'TB';
  return [
    ...(withHeading ? [{ heading: 'Class diagram', background: true }] : []),
    {
      label: 'Add class…',
      onSelect: () => askText(ctx, {
        title: 'New class', label: 'Name', submitLabel: 'Add',
        onText: (text) => ctx.apply((c) => runOps(c, { type: 'cl.addClass', name: text }), `Added ${text}.`)
      })
    },
    {
      label: 'Direction',
      items: DIRECTIONS.map(([value, label]) => ({
        label, checked: direction === value,
        onSelect: () => ctx.apply((c) => runOps(c, { type: 'cl.setDirection', direction: value }), `Direction: ${label.toLowerCase()}.`)
      }))
    },
    labelPositionItem(ctx, ['TB', 'BT'].includes(direction)),
    { separator: true },
    ...diagramItems(ctx, DIAGRAM)
  ];
}
