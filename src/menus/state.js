import { parse } from '@visimer/core';
import { labelPositionItem } from '../edgeLabels.js';
import { askText, diagramItems, entityAt, pick, runOps } from './shared.js';

// State diagram: states and transitions, edited through @visimer/core's state
// operations.

const TYPES = [['state', 'State'], ['choice', 'Choice'], ['fork', 'Fork'], ['join', 'Join']];
const DIRECTIONS = [['TB', 'Top to bottom'], ['BT', 'Bottom to top'], ['LR', 'Left to right'], ['RL', 'Right to left']];
const DIAGRAM = { title: 'frontmatter', look: true };

export function stateMenuItems(ctx) {
  const graph = parse(ctx.code).state;
  if (!graph) return null;
  const entity = entityAt(ctx.target);
  const typeMenu = { label: 'State diagram', background: true, items: backgroundItems(ctx, graph, false) };
  if (entity?.startsWith('state:')) {
    const state = graph.stateById.get(entity.slice(6));
    if (state) return [...stateItems(ctx, graph, state), { separator: true }, typeMenu];
  }
  if (entity?.startsWith('trans:')) {
    const transition = graph.transitions.find((t) => t.entityId === entity);
    if (transition) return [...transitionItems(ctx, graph, transition), { separator: true }, typeMenu];
  }
  return backgroundItems(ctx, graph, true);
}

const nameOf = (graph, id) => (id === '[*]' ? 'Start/end' : graph.stateById.get(id)?.label ?? id);

function stateItems(ctx, graph, state) {
  const { apply } = ctx;
  const name = state.label || state.id;
  const stype = state.stereotype?.replace(/[<>]/g, '') ?? 'state';
  return [
    { heading: name },
    {
      label: 'Rename…',
      onSelect: () => askText(ctx, {
        title: 'State description', value: name,
        onText: (text) => apply((c) => runOps(c, { type: 'st.setStateLabel', id: state.id, label: text }), `Renamed to “${text}”.`)
      })
    },
    {
      label: 'Add next state…',
      onSelect: () => askText(ctx, {
        title: `New state after “${name}”`, label: 'Name', submitLabel: 'Add',
        onText: (text) => apply((c) => runOps(c,
          { type: 'st.addState', label: text },
          (created) => ({ type: 'st.connect', source: state.id, target: created[0].slice(6) })
        ), `Added “${text}” after ${name}.`)
      })
    },
    {
      label: 'Add transition to…',
      onSelect: () => pick(ctx, `Click the state that “${name}” moves to.`, (target) => {
        const other = entityAt(target);
        if (!other?.startsWith('state:')) return 'Click a state, or press Esc.';
        return apply((c) => runOps(c, { type: 'st.connect', source: state.id, target: other.slice(6) }), `Added a transition from ${name} to ${nameOf(graph, other.slice(6))}.`);
      })
    },
    {
      label: 'Add transition to end',
      onSelect: () => apply((c) => runOps(c, { type: 'st.connect', source: state.id, target: '[*]' }), `${name} can now end the diagram.`)
    },
    { separator: true },
    {
      label: 'Type',
      disabled: state.isComposite,
      items: TYPES.map(([value, label]) => ({
        label, checked: stype === value,
        onSelect: () => apply((c) => runOps(c, { type: 'st.setStateType', id: state.id, stype: value }), `${name} is now a ${label.toLowerCase()}.`)
      }))
    },
    {
      label: 'Add note',
      items: [['left', 'On the left'], ['right', 'On the right']].map(([side, label]) => ({
        label,
        onSelect: () => askText(ctx, {
          title: `Note for ${name}`, label: 'Note', submitLabel: 'Add',
          onText: (text) => apply((c) => runOps(c, { type: 'st.addStateNote', id: state.id, side, text }), `Added a note to ${name}.`)
        })
      }))
    },
    {
      label: 'Group in a composite state…',
      disabled: state.isComposite || Boolean(state.parent),
      title: state.parent ? 'Already inside a composite state' : undefined,
      onSelect: () => askText(ctx, {
        title: 'New composite state', label: 'Name', value: 'Group', submitLabel: 'Group',
        description: 'Letters, numbers, - and _ only. Add more states to it in the source.',
        onText: (text) => apply((c) => runOps(c, { type: 'st.moveToComposite', id: state.id, name: text }), `Put ${name} in a composite state.`)
      })
    },
    { separator: true },
    { label: 'Delete', onSelect: () => apply((c) => runOps(c, { type: 'st.deleteState', id: state.id }), `Deleted ${name} and its transitions.`) }
  ];
}

function transitionItems(ctx, graph, transition) {
  const { apply } = ctx;
  return [
    { heading: `${nameOf(graph, transition.source)} → ${nameOf(graph, transition.target)}` },
    {
      label: transition.label ? 'Edit label…' : 'Add label…',
      onSelect: () => askText(ctx, {
        title: 'Transition label', label: 'Label', value: transition.label ?? '', allowEmpty: true,
        description: 'The event or condition that causes the change. Leave empty for none.',
        onText: (text) => apply((c) => runOps(c, { type: 'st.setTransitionLabel', transId: transition.entityId, label: text }), text ? `Labelled “${text}”.` : 'Removed the label.')
      })
    },
    {
      label: 'Reverse direction',
      disabled: transition.source === '[*]' || transition.target === '[*]',
      onSelect: () => apply((c) => runOps(c, { type: 'st.reverseTransition', transId: transition.entityId }), 'Reversed the transition.')
    },
    { separator: true },
    { label: 'Delete', onSelect: () => apply((c) => runOps(c, { type: 'st.deleteTransition', transId: transition.entityId }), 'Deleted the transition.') }
  ];
}

function backgroundItems(ctx, graph, withHeading) {
  const direction = graph.direction?.value ?? 'TB';
  return [
    ...(withHeading ? [{ heading: 'State diagram', background: true }] : []),
    {
      label: 'Add state…',
      onSelect: () => askText(ctx, {
        title: 'New state', label: 'Name', submitLabel: 'Add',
        onText: (text) => ctx.apply((c) => runOps(c, { type: 'st.addState', label: text }), `Added “${text}”. Right-click it to connect it.`)
      })
    },
    {
      label: 'Direction',
      items: DIRECTIONS.map(([value, label]) => ({
        label, checked: direction === value,
        onSelect: () => ctx.apply((c) => runOps(c, { type: 'st.setDirection', direction: value }), `Direction: ${label.toLowerCase()}.`)
      }))
    },
    labelPositionItem(ctx, ['TB', 'BT'].includes(direction)),
    { separator: true },
    ...diagramItems(ctx, DIAGRAM)
  ];
}
