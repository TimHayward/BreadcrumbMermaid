import { cardinalityFromGlyph, parse } from '@visimer/core';
import { labelPositionItem } from '../edgeLabels.js';
import { askText, deleteLines, diagramItems, entityAt, pick, replaceLine, runOps } from './shared.js';

// Relationship labels with spaces or punctuation must be quoted.
const erLabel = (text) => (/^[\w-]+$/.test(text) ? text : `"${text.replaceAll('"', "'")}"`);

// Entity relationship diagram: entities, attributes and relationships, edited
// through @visimer/core's ER operations.

const CARDINALITIES = [
  ['exactly-one', 'Exactly one'], ['zero-or-one', 'Zero or one'],
  ['one-or-more', 'One or more'], ['zero-or-more', 'Zero or more']
];
const DIAGRAM = { title: 'frontmatter', look: true };

export function erMenuItems(ctx) {
  const graph = parse(ctx.code).er;
  if (!graph) return null;
  const entity = entityAt(ctx.target);
  const typeMenu = { label: 'ER diagram', background: true, items: backgroundItems(ctx, false) };
  if (entity?.startsWith('entity:')) {
    const item = graph.entityById.get(entity.slice(7));
    if (item) return [...entityItems(ctx, item), { separator: true }, typeMenu];
  }
  if (entity?.startsWith('erel:')) {
    const rel = graph.relations.find((r) => r.entityId === entity);
    if (rel) return [...relationItems(ctx, rel), { separator: true }, typeMenu];
  }
  return backgroundItems(ctx, true);
}

function entityItems(ctx, item) {
  const { apply } = ctx;
  const name = item.label || item.id;
  return [
    { heading: name },
    {
      label: 'Rename…',
      onSelect: () => askText(ctx, {
        title: 'Rename entity', value: name,
        description: 'Relationships using the entity are updated too.',
        onText: (text) => apply((c) => runOps(c, { type: 'er.renameEntity', id: item.id, name: text }), `Renamed to ${text}.`)
      })
    },
    {
      label: 'Add attribute…',
      onSelect: () => askText(ctx, {
        title: `New attribute of ${name}`, label: 'Attribute', submitLabel: 'Add',
        description: 'Type then name, such as string email, optionally followed by PK, FK or UK and a "comment".',
        onText: (text) => apply((c) => runOps(c, { type: 'er.addAttribute', id: item.id, text }), `Added ${text} to ${name}.`)
      })
    },
    {
      label: 'Attributes',
      disabled: !item.attributes.length,
      items: item.attributes.map((attribute) => ({
        label: attribute.text.trim(),
        items: [
          {
            label: 'Edit…',
            onSelect: () => askText(ctx, {
              title: 'Edit attribute', label: 'Attribute', value: attribute.text.trim(),
              onText: (text) => apply((c) => runOps(c, { type: 'er.setAttributeText', id: item.id, attrLine: attribute.lineIndex, text }), 'Updated the attribute.')
            })
          },
          { label: 'Delete', onSelect: () => apply((c) => deleteLines(c, [attribute.lineIndex]), `Deleted ${attribute.text.trim()}.`) }
        ]
      }))
    },
    { separator: true },
    {
      label: 'Relate to…',
      onSelect: () => pick(ctx, `Click the entity that ${name} relates to.`, (target) => {
        const other = entityAt(target);
        if (!other?.startsWith('entity:')) return 'Click an entity, or press Esc.';
        askText(ctx, {
          title: `${name} → ${other.slice(7)}`, label: 'Label', value: 'has', submitLabel: 'Add',
          description: 'A verb phrase, such as places or contains. Change the cardinality by right-clicking the line.',
          onText: (text) => apply((c) => runOps(c, { type: 'er.connect', source: item.id, target: other.slice(7), label: erLabel(text) }), `Related ${name} to ${other.slice(7)}.`)
        });
        return undefined;
      })
    },
    { separator: true },
    { label: 'Delete', onSelect: () => apply((c) => runOps(c, { type: 'er.deleteEntity', id: item.id }), `Deleted ${name} and its relationships.`) }
  ];
}

function relationItems(ctx, rel) {
  const { apply } = ctx;
  const { stmt } = rel;
  const side = (key, entityName) => {
    const current = cardinalityFromGlyph(key === 'left' ? stmt.leftCard : stmt.rightCard);
    return {
      label: `How many ${entityName}`,
      items: CARDINALITIES.map(([card, label]) => ({
        label, checked: current === card,
        onSelect: () => apply((c) => runOps(c, { type: 'er.setCardinality', relId: rel.entityId, side: key, card }), `${label} ${entityName}.`)
      }))
    };
  };
  return [
    { heading: `${rel.source} ${rel.label ? `${rel.label} ` : ''}${rel.target}` },
    {
      label: 'Edit label…',
      onSelect: () => askText(ctx, {
        title: 'Relationship label', label: 'Label', value: rel.label,
        onText: (text) => apply((c) => replaceLine(c, rel.lineIndex, c.split('\n')[rel.lineIndex].replace(/:\s*(?:"[^"]*"|.*)$/, `: ${erLabel(text)}`)), `Labelled “${text}”.`)
      })
    },
    side('left', rel.source),
    side('right', rel.target),
    {
      label: 'Identifying', checked: stmt.line === '--',
      title: 'Solid line: the child can’t exist without the parent. Dashed: it can.',
      onSelect: () => apply((c) => runOps(c, { type: 'er.setIdentifying', relId: rel.entityId, identifying: stmt.line !== '--' }), stmt.line === '--' ? 'Now non-identifying (dashed).' : 'Now identifying (solid).')
    },
    { separator: true },
    { label: 'Delete', onSelect: () => apply((c) => runOps(c, { type: 'er.deleteRelation', relId: rel.entityId }), 'Deleted the relationship.') }
  ];
}

function backgroundItems(ctx, withHeading) {
  return [
    ...(withHeading ? [{ heading: 'ER diagram', background: true }] : []),
    {
      label: 'Add entity…',
      onSelect: () => askText(ctx, {
        title: 'New entity', label: 'Name', submitLabel: 'Add',
        description: 'Usually a singular noun in capitals, such as CUSTOMER.',
        onText: (text) => ctx.apply((c) => runOps(c, { type: 'er.addEntity', name: text }), `Added ${text}.`)
      })
    },
    labelPositionItem(ctx, !/^\s*direction\s+(LR|RL)\s*$/m.test(ctx.code)),
    { separator: true },
    ...diagramItems(ctx, DIAGRAM)
  ];
}
