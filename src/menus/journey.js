import {
  askText, bodyIndent, deleteLines, diagramItems, entityAt, indentOf, insertLines, lastContentLine, lines, replaceLine,
  statementTitle, textAt
} from './shared.js';

// User journey: sections of tasks, each `Task name: score: Person, Person`.

const TASK = /^(\s*)([^:]+?)\s*:\s*(\d+)\s*(?::\s*(.*))?$/;
const SECTION = /^(\s*)section\s+(.*)$/;
const SCORES = [[5, 'Very happy'], [4, 'Happy'], [3, 'Neutral'], [2, 'Unhappy'], [1, 'Very unhappy']];
const DIAGRAM = { title: statementTitle('title') };

export function parseJourney(code) {
  const sections = [];
  const tasks = [];
  lines(code).forEach((text, index) => {
    const section = text.match(SECTION);
    if (section) {
      sections.push({ index, indent: section[1], name: section[2].trim(), tasks: [] });
      return;
    }
    const task = text.match(TASK);
    if (task && !/^\s*title\s/.test(text)) {
      const item = { index, indent: task[1], name: task[2].trim(), score: Number(task[3]), people: (task[4] ?? '').split(',').map((p) => p.trim()).filter(Boolean), section: sections.at(-1) ?? null };
      tasks.push(item);
      sections.at(-1)?.tasks.push(item);
    }
  });
  return { sections, tasks };
}

const formatTask = ({ indent, name, score, people }) => `${indent}${name.replaceAll(':', ' ')}: ${score}${people.length ? `: ${people.join(', ')}` : ''}`;
const sectionEnd = (code, section) => section.tasks.at(-1)?.index ?? section.index;

export function journeyMenuItems(ctx) {
  const parsed = parseJourney(ctx.code);
  const entity = entityAt(ctx.target);
  let line = entity?.startsWith('item:') ? Number(entity.slice(5)) : null;
  if (line === null) {
    const text = textAt(ctx.target);
    line = parsed.tasks.find((t) => t.name === text)?.index ?? parsed.sections.find((s) => s.name === text)?.index ?? null;
  }
  const typeMenu = { label: 'User journey', background: true, items: backgroundItems(ctx, parsed, false) };
  const task = parsed.tasks.find((t) => t.index === line);
  if (task) return [...taskItems(ctx, parsed, task), { separator: true }, typeMenu];
  const section = parsed.sections.find((s) => s.index === line);
  if (section) return [...sectionItems(ctx, section), { separator: true }, typeMenu];
  return backgroundItems(ctx, parsed, true);
}

function peopleDialog(ctx, title, value, onPeople) {
  askText(ctx, {
    title, label: 'People', value, allowEmpty: true,
    description: 'Who takes part, separated by commas.',
    onText: (text) => onPeople(text.split(',').map((p) => p.trim()).filter(Boolean))
  });
}

function taskItems(ctx, parsed, task) {
  const { apply } = ctx;
  const update = (changes, message) => apply((c) => replaceLine(c, task.index, formatTask({ ...task, ...changes })), message);
  return [
    { heading: `${task.name} (${task.score}/5)` },
    {
      label: 'Rename…',
      onSelect: () => askText(ctx, { title: 'Task name', value: task.name, onText: (text) => update({ name: text }, `Renamed to “${text}”.`) })
    },
    {
      label: 'Score',
      items: SCORES.map(([score, label]) => ({ label: `${score} – ${label}`, checked: task.score === score, onSelect: () => update({ score }, `${task.name} scores ${score}.`) }))
    },
    { label: 'People…', onSelect: () => peopleDialog(ctx, `Who does ${task.name}?`, task.people.join(', '), (people) => update({ people }, 'Updated the people.')) },
    { separator: true },
    {
      label: 'Add task after…',
      onSelect: () => askText(ctx, {
        title: `New task after ${task.name}`, label: 'Name', submitLabel: 'Add',
        onText: (text) => apply((c) => insertLines(c, task.index, [formatTask({ ...task, name: text, score: 3 })]), `Added “${text}”.`)
      })
    },
    { label: 'Delete', onSelect: () => apply((c) => deleteLines(c, [task.index]), `Deleted ${task.name}.`) }
  ];
}

function sectionItems(ctx, section) {
  const { apply } = ctx;
  return [
    { heading: `${section.name} (section)` },
    {
      label: 'Rename…',
      onSelect: () => askText(ctx, { title: 'Section name', value: section.name, onText: (text) => apply((c) => replaceLine(c, section.index, `${section.indent}section ${text}`), `Renamed to “${text}”.`) })
    },
    {
      label: 'Add task…',
      onSelect: () => askText(ctx, {
        title: `New task in ${section.name}`, label: 'Name', submitLabel: 'Add',
        onText: (text) => apply((c) => insertLines(c, sectionEnd(c, section), [formatTask({ indent: section.tasks[0]?.indent ?? `${section.indent}  `, name: text, score: 3, people: section.tasks[0]?.people ?? [] })]), `Added “${text}”.`)
      })
    },
    { separator: true },
    {
      label: section.tasks.length ? `Delete section and its ${section.tasks.length} task${section.tasks.length === 1 ? '' : 's'}` : 'Delete section',
      onSelect: () => apply((c) => deleteLines(c, [section.index, ...section.tasks.map((t) => t.index)]), `Deleted ${section.name}.`)
    }
  ];
}

function backgroundItems(ctx, parsed, withHeading) {
  const { apply } = ctx;
  return [
    ...(withHeading ? [{ heading: 'User journey', background: true }] : []),
    {
      label: 'Add section…',
      onSelect: () => askText(ctx, {
        title: 'New section', label: 'Name', submitLabel: 'Add',
        onText: (text) => apply((c) => {
          const indent = parsed.sections[0]?.indent ?? bodyIndent(c);
          const people = parsed.tasks[0]?.people ?? ['Me'];
          return insertLines(c, lastContentLine(c), [`${indent}section ${text}`, formatTask({ indent: `${indent}  `, name: 'New task', score: 3, people })]);
        }, `Added the ${text} section with a first task.`)
      })
    },
    { separator: true },
    ...diagramItems(ctx, DIAGRAM)
  ];
}
