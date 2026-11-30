import { MESSAGE_OPS, PARTICIPANT_TYPES, parse } from '@visimer/core';
import { askText, diagramItems, entityAt, runOps, statementTitle } from './shared.js';

// Sequence diagram: participants, messages and notes, edited through
// @visimer/core's sequence operations.

const TYPE_LABELS = {
  participant: 'Participant (box)', actor: 'Actor (person)', boundary: 'Boundary', control: 'Control',
  entity: 'Entity', database: 'Database', collections: 'Collections', queue: 'Queue'
};
const ARROW_LABELS = {
  '->': 'Solid line, no arrow', '-->': 'Dotted line, no arrow', '->>': 'Solid arrow', '-->>': 'Dotted arrow (reply)',
  '-x': 'Solid with cross', '--x': 'Dotted with cross', '-)': 'Solid, async', '--)': 'Dotted, async'
};
const FRAGMENTS = [
  ['loop', 'Loop'], ['alt', 'Alternative (if/else)'], ['opt', 'Optional'], ['par', 'Parallel'],
  ['critical', 'Critical region'], ['break', 'Break'], ['rect', 'Highlight']
];
const DIAGRAM = { title: statementTitle('title') };

export function sequenceMenuItems(ctx) {
  const graph = parse(ctx.code).sequence;
  if (!graph) return null;
  const entity = entityAt(ctx.target);
  const typeMenu = { label: 'Sequence diagram', background: true, items: backgroundItems(ctx, graph, false) };
  if (entity?.startsWith('participant:')) {
    const participant = graph.participantById.get(entity.slice(12));
    if (participant) return [...participantItems(ctx, graph, participant), { separator: true }, typeMenu];
  }
  if (entity?.startsWith('event:')) {
    const index = graph.events.findIndex((e) => e.entityId === entity);
    if (index >= 0) return [...eventItems(ctx, graph, index), { separator: true }, typeMenu];
  }
  return backgroundItems(ctx, graph, true);
}

const labelOf = (graph, id) => graph.participantById.get(id)?.label ?? id;

// A dialog for a new message: from, to and text.
function messageDialog(ctx, graph, { from, to, afterEvent, title = 'New message' }) {
  const options = graph.participants.map((p) => ({ value: p.id, label: p.label }));
  ctx.openDialog({
    title,
    fields: [
      { name: 'from', label: 'From', type: 'select', options, value: from ?? options[0]?.value },
      { name: 'to', label: 'To', type: 'select', options, value: to ?? options[1]?.value ?? options[0]?.value },
      { name: 'text', label: 'Message', type: 'text', value: '' }
    ],
    submitLabel: 'Add',
    onSubmit: ({ from: source, to: target, text }) => {
      if (!text.trim()) return 'Enter the message text.';
      return ctx.apply((c) => runOps(c, { type: 'seq.addMessage', source, target, text: text.trim(), afterEvent }), `Added a message from ${labelOf(graph, source)} to ${labelOf(graph, target)}.`);
    }
  });
}

function participantItems(ctx, graph, participant) {
  const { apply } = ctx;
  const name = participant.label;
  return [
    { heading: name },
    {
      label: 'Rename…',
      onSelect: () => askText(ctx, {
        title: 'Rename participant', value: name,
        onText: (text) => apply((c) => runOps(c, { type: 'seq.renameParticipant', id: participant.id, name: text }), `Renamed to “${text}”.`)
      })
    },
    {
      label: 'Type',
      items: PARTICIPANT_TYPES.map((ptype) => ({
        label: TYPE_LABELS[ptype] ?? ptype, checked: participant.ptype === ptype,
        onSelect: () => apply((c) => runOps(c, { type: 'seq.setParticipantType', id: participant.id, ptype }), `${name} is now shown as ${(TYPE_LABELS[ptype] ?? ptype).toLowerCase()}.`)
      }))
    },
    { separator: true },
    {
      label: 'Send message to',
      items: graph.participants.map((other) => ({
        label: other.id === participant.id ? `${other.label} (itself)` : other.label,
        onSelect: () => askText(ctx, {
          title: `Message from ${name} to ${other.label}`, label: 'Message', submitLabel: 'Add',
          onText: (text) => apply((c) => runOps(c, { type: 'seq.addMessage', source: participant.id, target: other.id, text }), `Added a message from ${name} to ${other.label}.`)
        })
      }))
    },
    {
      label: 'Add note',
      items: [['left of', 'Left of'], ['right of', 'Right of'], ['over', 'Over']].map(([placement, label]) => ({
        label,
        onSelect: () => askText(ctx, {
          title: `Note ${placement} ${name}`, label: 'Note', submitLabel: 'Add',
          onText: (text) => apply((c) => runOps(c, { type: 'seq.addNote', participant: participant.id, placement, text }), `Added a note ${placement} ${name}.`)
        })
      }))
    },
    { separator: true },
    { label: 'Delete', onSelect: () => apply((c) => runOps(c, { type: 'seq.deleteParticipant', id: participant.id }), `Deleted ${name} and its messages.`) }
  ];
}

function eventItems(ctx, graph, index) {
  const { apply } = ctx;
  const event = graph.events[index];
  const { stmt } = event;
  const isMessage = event.kind === 'message';
  const heading = isMessage ? `${labelOf(graph, stmt.source)} → ${labelOf(graph, stmt.target)}` : `Note ${stmt.placement} ${stmt.targets.map((t) => labelOf(graph, t)).join(', ')}`;
  const move = (afterEvent, message) => apply((c) => runOps(c, { type: 'seq.moveEvent', eventId: event.entityId, afterEvent }), message);
  return [
    { heading: stmt.text ? `${heading}: ${stmt.text}` : heading },
    {
      label: 'Edit text…',
      onSelect: () => askText(ctx, {
        title: isMessage ? 'Message text' : 'Note text', value: stmt.text, allowEmpty: isMessage,
        onText: (text) => apply((c) => runOps(c, { type: 'seq.setEventText', eventId: event.entityId, text }), 'Updated the text.')
      })
    },
    ...(isMessage
      ? [
          {
            label: 'Arrow',
            items: MESSAGE_OPS.map(({ op }) => ({
              label: ARROW_LABELS[op] ?? op, checked: stmt.op === op,
              onSelect: () => apply((c) => runOps(c, { type: 'seq.setMessageOp', eventId: event.entityId, op }), `Arrow: ${(ARROW_LABELS[op] ?? op).toLowerCase()}.`)
            }))
          },
          { label: 'Reverse direction', onSelect: () => apply((c) => runOps(c, { type: 'seq.reverseMessage', eventId: event.entityId }), 'Reversed the message.') }
        ]
      : []),
    {
      label: 'Add message after…',
      onSelect: () => messageDialog(ctx, graph, isMessage ? { from: stmt.target, to: stmt.source, afterEvent: event.entityId } : { afterEvent: event.entityId })
    },
    { separator: true },
    {
      label: 'Wrap in',
      items: FRAGMENTS.map(([kind, label]) => ({
        label, onSelect: () => apply((c) => runOps(c, { type: 'seq.wrapInFragment', eventId: event.entityId, kind }), `Wrapped in ${label.toLowerCase()}. Edit its condition in the source.`)
      }))
    },
    {
      label: 'Move',
      items: [
        { label: 'Up', disabled: index === 0, onSelect: () => move(index >= 2 ? graph.events[index - 2].entityId : null, 'Moved up.') },
        { label: 'Down', disabled: index === graph.events.length - 1, onSelect: () => move(graph.events[index + 1]?.entityId, 'Moved down.') }
      ]
    },
    { separator: true },
    { label: 'Delete', onSelect: () => apply((c) => runOps(c, { type: 'seq.deleteEvent', eventId: event.entityId }), isMessage ? 'Deleted the message.' : 'Deleted the note.') }
  ];
}

function backgroundItems(ctx, graph, withHeading) {
  const { apply } = ctx;
  return [
    ...(withHeading ? [{ heading: 'Sequence diagram', background: true }] : []),
    {
      label: 'Add participant',
      items: PARTICIPANT_TYPES.map((ptype) => ({
        label: TYPE_LABELS[ptype] ?? ptype,
        onSelect: () => askText(ctx, {
          title: `New ${(TYPE_LABELS[ptype] ?? ptype).toLowerCase()}`, label: 'Name', submitLabel: 'Add',
          onText: (text) => apply((c) => runOps(c, { type: 'seq.addParticipant', ptype, name: text }), `Added ${text}.`)
        })
      }))
    },
    { label: 'Add message…', disabled: !graph.participants.length, onSelect: () => messageDialog(ctx, graph, {}) },
    { separator: true },
    {
      label: 'Number messages', checked: graph.autonumber.enabled,
      onSelect: () => apply((c) => runOps(c, { type: 'seq.toggleAutonumber' }), graph.autonumber.enabled ? 'Messages are no longer numbered.' : 'Messages are numbered.')
    },
    { separator: true },
    ...diagramItems(ctx, DIAGRAM)
  ];
}
