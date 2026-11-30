import { ganttGraph } from '../ganttTasks.js';
import {
  askText, bodyIndent, configValue, deleteLines, diagramItems, entityAt, headerIndex, indentOf, insertLines, lastContentLine,
  lines, replaceLine, runOps, statementTitle, textAt, updateConfig
} from './shared.js';

// Gantt chart: tasks (through @visimer/core's Gantt operations), sections and
// chart settings.
//
// A task line is `Name :meta`, where meta is a comma list of optional tags
// (done, active, crit, milestone) followed by [id,] [start,] end-or-length.

const TAGS = [['active', 'Active'], ['done', 'Done'], ['crit', 'Critical'], ['milestone', 'Milestone']];
// Mermaid's task tags, in the order they are written. `vert` draws a vertical marker line.
const TAG_NAMES = ['active', 'done', 'crit', 'milestone', 'vert'];

export function parseMeta(meta) {
  const parts = meta.split(',').map((part) => part.trim()).filter(Boolean);
  const tags = parts.filter((part) => TAG_NAMES.includes(part));
  const rest = parts.filter((part) => !TAG_NAMES.includes(part));
  const [id, start, end] = rest.length >= 3 ? rest : rest.length === 2 ? [null, ...rest] : [null, null, rest[0] ?? ''];
  return { tags, id, start, end };
}

export function formatMeta({ tags, id, start, end }) {
  if (id && !start) throw new Error('A task with an ID needs a start, such as a date or “after a1”.');
  return [...TAG_NAMES.filter((tag) => tags.includes(tag)), id, start, end].filter(Boolean).join(', ');
}

const sectionLines = (code) => lines(code).map((text, index) => ({ text, index })).filter(({ text }) => /^\s*section\s+/.test(text));
const DIAGRAM = { title: statementTitle('title') };

export function ganttMenuItems(ctx) {
  const graph = ganttGraph(ctx.code);
  if (!graph) return null;
  const entity = entityAt(ctx.target);
  const typeMenu = { label: 'Gantt chart', background: true, items: backgroundItems(ctx, graph, false) };
  const task = entity?.startsWith('task:') ? graph.tasks.find((t) => t.entityId === entity) : null;
  if (task) return [...taskItems(ctx, graph, task), { separator: true }, typeMenu];
  const element = ctx.target instanceof Element ? ctx.target.closest('text.sectionTitle') : null;
  if (element) {
    const name = textAt(element);
    const section = sectionLines(ctx.code).find(({ text }) => text.replace(/^\s*section\s+/, '').trim() === name);
    if (section) return [...sectionItems(ctx, graph, section, name), { separator: true }, typeMenu];
  }
  return backgroundItems(ctx, graph, true);
}

function taskItems(ctx, graph, task) {
  const { apply } = ctx;
  const meta = parseMeta(task.meta);
  const setMeta = (changes, message) => apply((c) => runOps(c, { type: 'gantt.setTaskMeta', taskId: task.entityId, meta: formatMeta({ ...meta, ...changes }) }), message);
  return [
    { heading: task.name },
    { label: 'Edit task…', title: 'Or double-click the task', onSelect: () => openTaskDialog(ctx, graph, task) },
    {
      label: 'Status',
      items: [
        ...TAGS.map(([tag, label]) => ({
          label, checked: meta.tags.includes(tag),
          onSelect: () => setMeta({ tags: meta.tags.includes(tag) ? meta.tags.filter((t) => t !== tag) : [...meta.tags.filter((t) => !(tag === 'done' && t === 'active') && !(tag === 'active' && t === 'done')), tag] }, `${meta.tags.includes(tag) ? 'Removed' : 'Marked'} ${label.toLowerCase()}.`)
        })),
        { separator: true },
        { label: 'Clear status', disabled: !meta.tags.length, onSelect: () => setMeta({ tags: [] }, 'Cleared the status.') }
      ]
    },
    { separator: true },
    {
      label: 'Add task after…',
      onSelect: () => askText(ctx, {
        title: `New task after ${task.name}`, label: 'Name', submitLabel: 'Add',
        description: meta.id ? `It starts after ${task.name} and lasts 3 days; change that with Edit task….` : 'It follows the previous task and lasts 3 days; change that with Edit task….',
        onText: (text) => apply((c) => insertLines(c, task.lineIndex, [`${indentOf(lines(c)[task.lineIndex])}${text.replaceAll(':', ' ')} :${meta.id ? `after ${meta.id}, ` : ''}3d`]), `Added “${text}”.`)
      })
    },
    { separator: true },
    { label: 'Delete', onSelect: () => apply((c) => runOps(c, { type: 'gantt.deleteTask', taskId: task.entityId }), `Deleted ${task.name}.`) }
  ];
}

function sectionItems(ctx, graph, section, name) {
  const { apply } = ctx;
  const sections = sectionLines(ctx.code);
  const next = sections.find((s) => s.index > section.index);
  const end = next ? next.index - 1 : lastContentLine(ctx.code);
  const tasks = graph.tasks.filter((t) => t.lineIndex > section.index && t.lineIndex <= end);
  const indent = indentOf(section.text);
  return [
    { heading: `${name} (section)` },
    {
      label: 'Rename…',
      onSelect: () => askText(ctx, {
        title: 'Section name', value: name,
        onText: (text) => apply((c) => replaceLine(c, section.index, `${indent}section ${text}`), `Renamed the section to “${text}”.`)
      })
    },
    {
      label: 'Add task…',
      onSelect: () => askText(ctx, {
        title: `New task in ${name}`, label: 'Name', submitLabel: 'Add',
        onText: (text) => {
          const last = tasks.at(-1);
          const taskIndent = last ? indentOf(lines(ctx.code)[last.lineIndex]) : `${indent}  `;
          return apply((c) => insertLines(c, last?.lineIndex ?? section.index, [`${taskIndent}${text.replaceAll(':', ' ')} :3d`]), `Added “${text}”.`);
        }
      })
    },
    { separator: true },
    {
      label: tasks.length ? `Delete section and its ${tasks.length} task${tasks.length === 1 ? '' : 's'}` : 'Delete section',
      onSelect: () => apply((c) => deleteLines(c, Array.from({ length: end - section.index + 1 }, (_, i) => section.index + i)), `Deleted ${name}.`)
    }
  ];
}

const hasLine = (code, pattern) => lines(code).findIndex((text) => pattern.test(text));
function toggleLine(code, pattern, text) {
  const index = hasLine(code, pattern);
  if (index >= 0) return deleteLines(code, [index]);
  return insertLines(code, headerIndex(code), [`${bodyIndent(code)}${text}`]);
}

function backgroundItems(ctx, graph, withHeading) {
  const { apply, code } = ctx;
  const weekends = hasLine(code, /^\s*excludes\s+.*weekends/) >= 0;
  const noToday = hasLine(code, /^\s*todayMarker\s+off\s*$/) >= 0;
  let compact = false;
  try {
    compact = configValue(code, 'gantt', 'displayMode') === 'compact';
  } catch {
    // Invalid directive.
  }
  return [
    ...(withHeading ? [{ heading: 'Gantt chart', background: true }] : []),
    {
      label: 'Add task…',
      onSelect: () => askText(ctx, {
        title: 'New task', label: 'Name', submitLabel: 'Add',
        onText: (text) => apply((c) => runOps(c, { type: 'gantt.addTask', name: text.replaceAll(':', ' '), meta: '3d' }), `Added “${text}” to the last section.`)
      })
    },
    {
      label: 'Add section…',
      onSelect: () => askText(ctx, {
        title: 'New section', label: 'Name', submitLabel: 'Add',
        onText: (text) => apply((c) => {
          const last = lastContentLine(c);
          const first = sectionLines(c)[0];
          const indent = first ? indentOf(first.text) : bodyIndent(c);
          return insertLines(c, last, [`${indent}section ${text}`, `${indent}  New task :3d`]);
        }, `Added the ${text} section with a first task.`)
      })
    },
    { separator: true },
    { label: 'Skip weekends', checked: weekends, title: 'Tasks don’t count Saturdays and Sundays', onSelect: () => apply((c) => toggleLine(c, /^\s*excludes\s+.*weekends/, 'excludes weekends'), weekends ? 'Weekends count again.' : 'Weekends are skipped.') },
    { label: 'Show today line', checked: !noToday, onSelect: () => apply((c) => toggleLine(c, /^\s*todayMarker\s+off\s*$/, 'todayMarker off'), noToday ? 'Showing today’s date.' : 'Hid today’s date.') },
    { label: 'Compact rows', checked: compact, title: 'Put tasks that don’t overlap on the same row', onSelect: () => apply((c) => updateConfig(c, { gantt: { displayMode: compact ? null : 'compact' } }), compact ? 'One task per row.' : 'Compact rows.') },
    { separator: true },
    ...diagramItems(ctx, DIAGRAM)
  ];
}

// --- Task dialog (double-click a task, or Edit task… in its menu) ---------------

const DURATION = /^\d+(?:\.\d+)?(?:ms|[Mdhmswy])$/;
const ID = /^[\w-]+$/;
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const clickPattern = (id) => new RegExp(`^\\s*click\\s+${escapeRegExp(id)}\\s+href\\s+"([^"]*)"\\s*$`);

export function dateFormatOf(code) {
  return lines(code).map((text) => text.match(/^\s*dateFormat\s+(.+?)\s*$/)?.[1]).find(Boolean) ?? 'YYYY-MM-DD';
}

// "after a1 a2" / "until b1" → ['a1', 'a2'] / ['b1']; null when not that form.
const refsOf = (text, keyword) => text?.match(new RegExp(`^${keyword}\\s+(.+)$`))?.[1].trim().split(/\s+/) ?? null;

// Rewrite a task line's metadata, keeping its name and spacing.
function withMeta(line, meta) {
  const colon = line.indexOf(':');
  return `${line.slice(0, colon + 1)}${line.slice(colon + 1).match(/^\s*/)[0]}${formatMeta(meta)}`;
}

export function openTaskDialog(ctx, graph, task) {
  const { code } = ctx;
  const meta = parseMeta(task.meta);
  const format = dateFormatOf(code);
  const iso = format === 'YYYY-MM-DD';
  const dateField = { type: iso ? 'date' : 'text', placeholder: iso ? undefined : format, hint: iso ? undefined : `In the chart’s date format, ${format}.` };
  const others = graph.tasks
    .filter((t) => t !== task)
    .map((t) => ({ task: t, id: parseMeta(t.meta).id }))
    .filter(({ id }) => id);
  const taskOptions = others.map(({ task: t, id }) => ({ value: id, label: `${t.name} (${id})` }));
  const afterIds = refsOf(meta.start, 'after');
  const untilIds = refsOf(meta.end, 'until');
  const startMode = !meta.start ? 'previous' : afterIds ? 'after' : 'date';
  const endMode = untilIds ? 'until' : DURATION.test(meta.end ?? '') || !meta.end ? 'duration' : 'date';
  const url = meta.id ? lines(code).map((text) => text.match(clickPattern(meta.id))?.[1]).find((u) => u !== undefined) ?? '' : '';
  const sectionIndex = graph.sections.filter((s) => s.lineIndex < task.lineIndex).at(-1)?.lineIndex;
  const kind = meta.tags.includes('vert') ? 'vert' : meta.tags.includes('milestone') ? 'milestone' : 'task';
  const status = meta.tags.includes('done') ? 'done' : meta.tags.includes('active') ? 'active' : '';
  const noIdHint = 'Only tasks with an ID are listed; give a task an ID in its own dialog.';

  ctx.openDialog({
    title: `Edit “${task.name}”`,
    medium: true,
    submitLabel: 'Save',
    fields: [
      { type: 'heading', label: 'Task' },
      { name: 'name', label: 'Name', type: 'text', value: task.name },
      ...(graph.sections.length ? [{
        name: 'section', label: 'Section', type: 'select', value: String(sectionIndex ?? graph.sections[0].lineIndex),
        options: graph.sections.map((s) => ({ value: String(s.lineIndex), label: s.name }))
      }] : []),
      {
        name: 'kind', label: 'Shown as', type: 'select', value: kind,
        options: [{ value: 'task', label: 'Bar' }, { value: 'milestone', label: 'Milestone (diamond)' }, { value: 'vert', label: 'Vertical marker line' }]
      },
      {
        name: 'status', label: 'Status', type: 'select', value: status,
        options: [{ value: '', label: 'Not started' }, { value: 'active', label: 'In progress' }, { value: 'done', label: 'Done' }]
      },
      { name: 'crit', label: 'Critical', type: 'checkbox', value: meta.tags.includes('crit'), hint: 'Highlighted in red, such as on the critical path.' },
      { type: 'heading', label: 'Timing' },
      {
        name: 'startMode', label: 'Starts', type: 'select', value: startMode,
        options: [
          { value: 'previous', label: 'When the task above ends' },
          { value: 'date', label: 'On a date' },
          { value: 'after', label: 'After other tasks end' }
        ]
      },
      { name: 'startDate', label: 'Start date', ...dateField, value: startMode === 'date' ? meta.start : '', when: (v) => v.startMode === 'date' },
      {
        name: 'after', label: 'After', type: 'checklist', options: taskOptions, value: afterIds ?? [],
        empty: 'No other task has an ID yet.', hint: taskOptions.length ? 'It starts when the last of these ends.' : noIdHint,
        when: (v) => v.startMode === 'after'
      },
      {
        name: 'endMode', label: 'Ends', type: 'select', value: endMode,
        options: [
          { value: 'duration', label: 'After a length of time' },
          { value: 'date', label: 'On a date' },
          { value: 'until', label: 'When other tasks start' }
        ]
      },
      {
        name: 'duration', label: 'Length', type: 'text', value: endMode === 'duration' ? meta.end ?? '3d' : '3d', placeholder: '5d',
        hint: 'Such as 5d, 2w or 4h (d days, w weeks, h hours, m minutes, M months, y years).',
        when: (v) => v.endMode === 'duration'
      },
      { name: 'endDate', label: 'End date', ...dateField, value: endMode === 'date' ? meta.end : '', when: (v) => v.endMode === 'date' },
      {
        name: 'until', label: 'Until', type: 'checklist', options: taskOptions, value: untilIds ?? [],
        empty: 'No other task has an ID yet.', hint: taskOptions.length ? 'It ends when the first of these starts.' : noIdHint,
        when: (v) => v.endMode === 'until'
      },
      { type: 'heading', label: 'Links' },
      { name: 'id', label: 'ID', type: 'text', value: meta.id ?? '', placeholder: 'Optional, such as a1', hint: 'Lets other tasks start after this one.' },
      { name: 'url', label: 'Web link', type: 'text', value: url, placeholder: 'https://…', hint: 'Clicking the bar opens it. Needs an ID.' }
    ],
    onSubmit: (values) => {
      const name = values.name.replaceAll(':', ' ').replace(/\s+/g, ' ').trim();
      if (!name) return 'Enter a name.';
      const id = values.id.trim() || null;
      if (id && !ID.test(id)) return 'IDs can use letters, numbers, - and _ only.';
      if (id && others.some((o) => o.id === id)) return `Another task already has the ID ${id}.`;
      const link = values.url.trim();
      if (link && !id) return 'Give the task an ID to add a web link.';
      if (link.includes('"')) return 'The web link can’t contain quotation marks.';

      let start = null;
      if (values.startMode === 'date') {
        if (!values.startDate.trim()) return 'Choose a start date.';
        start = values.startDate.trim();
      } else if (values.startMode === 'after') {
        if (!values.after.length) return 'Tick at least one task to start after.';
        start = `after ${values.after.join(' ')}`;
      } else if (id) {
        // Mermaid needs a start when a task has an ID; following the task above is "after <its id>".
        const above = graph.tasks.filter((t) => t.lineIndex < task.lineIndex).at(-1);
        const aboveId = above && parseMeta(above.meta).id;
        if (!aboveId) return 'A task with an ID needs its own start: choose a date or other tasks to start after (the task above has no ID to follow).';
        start = `after ${aboveId}`;
      }

      let end;
      if (values.endMode === 'duration') {
        end = values.duration.trim();
        if (!DURATION.test(end)) return 'Enter a length such as 5d, 2w or 4h.';
      } else if (values.endMode === 'date') {
        end = values.endDate.trim();
        if (!end) return 'Choose an end date.';
      } else {
        if (!values.until.length) return 'Tick at least one task to end at.';
        end = `until ${values.until.join(' ')}`;
      }
      if (iso && start && values.startMode === 'date' && values.endMode === 'date' && end < start) return 'The end date is before the start date.';

      // Tasks that refer to this one's ID.
      const oldId = meta.id;
      const dependants = oldId && oldId !== id
        ? others.filter(({ task: t }) => { const m = parseMeta(t.meta); return refsOf(m.start, 'after')?.includes(oldId) || refsOf(m.end, 'until')?.includes(oldId); })
        : [];
      if (oldId && !id && dependants.length) {
        return `${dependants.map(({ task: t }) => t.name).join(', ')} ${dependants.length === 1 ? 'depends' : 'depend'} on this task’s ID, so it can’t be removed.`;
      }

      const tags = [values.status, values.crit && 'crit', values.kind !== 'task' && values.kind].filter(Boolean);
      return ctx.apply((c) => {
        const list = lines(c);
        const line = list[task.lineIndex];
        // Keep the line's own spacing, such as names padded to line up the colons.
        const colon = line.indexOf(':');
        const gap = line.slice(0, colon).match(/\s*$/)[0] || ' ';
        list[task.lineIndex] = `${indentOf(line)}${name}${gap}:${line.slice(colon + 1).match(/^\s*/)[0]}${formatMeta({ tags, id, start, end })}`;
        // Follow a changed ID in the tasks that start after or end at this one.
        for (const { task: t } of dependants) {
          const m = parseMeta(t.meta);
          const swap = (text, keyword) => {
            const refs = refsOf(text, keyword);
            return refs ? `${keyword} ${refs.map((r) => (r === oldId ? id : r)).join(' ')}` : text;
          };
          list[t.lineIndex] = withMeta(list[t.lineIndex], { ...m, start: swap(m.start, 'after'), end: swap(m.end, 'until') });
        }
        // Move to another section: after that section's last task.
        if (values.section !== undefined && Number(values.section) !== sectionIndex) {
          const target = Number(values.section);
          const next = graph.sections.find((s) => s.lineIndex > target)?.lineIndex ?? Infinity;
          const last = graph.tasks.filter((t) => t !== task && t.lineIndex > target && t.lineIndex < next).at(-1);
          const indent = last ? indentOf(list[last.lineIndex]) : `${indentOf(list[target])}  `;
          const moved = `${indent}${list[task.lineIndex].trimStart()}`;
          const at = (last?.lineIndex ?? target) + 1;
          list.splice(at, 0, moved);
          list.splice(task.lineIndex + (at <= task.lineIndex ? 1 : 0), 1);
        }
        // The web link: a `click <id> href "url"` line.
        let text = list.join('\n');
        const clickIndex = oldId ? lines(text).findIndex((l) => clickPattern(oldId).test(l)) : -1;
        const clickLine = link && `${bodyIndent(text)}click ${id} href "${link}"`;
        if (clickIndex >= 0) text = clickLine ? replaceLine(text, clickIndex, clickLine) : deleteLines(text, [clickIndex]);
        else if (clickLine) text = insertLines(text, lastContentLine(text), [clickLine]);
        return text;
      }, `Saved ${name}.`);
    }
  });
}

// Double-clicking a task opens its dialog (instead of Visimer's name-only editor).
export function ganttDoubleClick(ctx) {
  const entity = entityAt(ctx.target);
  if (!entity?.startsWith('task:')) return null;
  const graph = ganttGraph(ctx.code);
  const task = graph?.tasks.find((t) => t.entityId === entity);
  return task ? () => openTaskDialog(ctx, graph, task) : null;
}
