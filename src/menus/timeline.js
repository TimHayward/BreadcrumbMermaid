import {
  askText, bodyIndent, configValue, deleteLines, diagramItems, headerIndex, indentOf, insertLines, lastContentLine, lines, replaceLine,
  statementTitle, updateConfig
} from './shared.js';

// Timeline: periods with events (`2024 : Idea : Prototype`, with further
// events on `: Event` lines), optionally grouped in sections.

const SECTION = /^(\s*)section\s+(.*)$/;
const DIAGRAM = { title: statementTitle('title') };
const norm = (text) => text.replace(/\s+/g, ' ').trim();

export function parseTimeline(code) {
  const periods = [];
  const sections = [];
  const header = headerIndex(code);
  lines(code).forEach((text, index) => {
    const trimmed = text.trim();
    if (index <= header || !trimmed || trimmed.startsWith('%%') || /^title\s/.test(trimmed)) return;
    const section = text.match(SECTION);
    if (section) {
      sections.push({ index, indent: section[1], name: section[2].trim() });
      return;
    }
    const parts = trimmed.split(/\s*:\s*/);
    if (trimmed.startsWith(':') && periods.length) {
      const period = periods.at(-1);
      parts.slice(1).forEach((event, k) => period.events.push({ index, part: k + 1, text: event }));
      period.end = index;
      return;
    }
    periods.push({
      index, end: index, indent: indentOf(text), name: parts[0],
      events: parts.slice(1).map((event, k) => ({ index, part: k + 1, text: event })),
      section: sections.at(-1) ?? null
    });
  });
  return { periods, sections };
}

// Rewrite a period as one line: `name : e1 : e2`.
const periodLine = (period, name, events) => `${period.indent}${name}${events.map((e) => ` : ${e}`).join('')}`;
function rewritePeriod(code, period, name, events) {
  const list = lines(code);
  list.splice(period.index, period.end - period.index + 1, periodLine(period, name, events));
  return list.join('\n');
}
const clean = (text) => text.replaceAll(':', ' ').trim();

export function timelineMenuItems(ctx) {
  const parsed = parseTimeline(ctx.code);
  const node = ctx.target instanceof Element ? ctx.target.closest('.timeline-node') : null;
  const text = node ? norm(node.textContent) : '';
  const typeMenu = { label: 'Timeline', background: true, items: backgroundItems(ctx, parsed, false) };
  if (node?.closest('.taskWrapper')) {
    const period = parsed.periods.find((p) => norm(p.name) === text);
    if (period) return [...periodItems(ctx, period), { separator: true }, typeMenu];
  }
  if (node?.closest('.eventWrapper')) {
    for (const period of parsed.periods) {
      const position = period.events.findIndex((e) => norm(e.text) === text);
      if (position >= 0) return [...eventItems(ctx, period, position), { separator: true }, typeMenu];
    }
  }
  const sectionText = ctx.target instanceof Element ? norm(ctx.target.closest('.section-header, g')?.textContent ?? '') : '';
  const section = node ? null : parsed.sections.find((s) => norm(s.name) === sectionText);
  if (section) return [...sectionItems(ctx, section), { separator: true }, typeMenu];
  return backgroundItems(ctx, parsed, true);
}

function periodItems(ctx, period) {
  const { apply } = ctx;
  const events = period.events.map((e) => e.text);
  return [
    { heading: period.name },
    {
      label: 'Rename…',
      onSelect: () => askText(ctx, { title: 'Period', value: period.name, description: 'Such as a year, date or phase.', onText: (text) => apply((c) => rewritePeriod(c, period, clean(text), events), `Renamed to “${text}”.`) })
    },
    {
      label: 'Add event…',
      onSelect: () => askText(ctx, { title: `New event in ${period.name}`, label: 'Event', submitLabel: 'Add', onText: (text) => apply((c) => rewritePeriod(c, period, period.name, [...events, clean(text)]), `Added “${text}”.`) })
    },
    {
      label: 'Add period after…',
      onSelect: () => askText(ctx, { title: 'New period', label: 'Period', submitLabel: 'Add', onText: (text) => apply((c) => insertLines(c, period.end, [`${period.indent}${clean(text)} : New event`]), `Added “${text}”.`) })
    },
    { separator: true },
    { label: 'Delete period', onSelect: () => apply((c) => deleteLines(c, Array.from({ length: period.end - period.index + 1 }, (_, i) => period.index + i)), `Deleted ${period.name}.`) }
  ];
}

function eventItems(ctx, period, position) {
  const { apply } = ctx;
  const events = period.events.map((e) => e.text);
  const event = events[position];
  return [
    { heading: `${event} (${period.name})` },
    {
      label: 'Edit…',
      onSelect: () => askText(ctx, { title: 'Event', value: event, onText: (text) => apply((c) => rewritePeriod(c, period, period.name, events.map((e, i) => (i === position ? clean(text) : e))), 'Updated the event.') })
    },
    {
      label: 'Add event after…',
      onSelect: () => askText(ctx, { title: `New event in ${period.name}`, label: 'Event', submitLabel: 'Add', onText: (text) => apply((c) => rewritePeriod(c, period, period.name, [...events.slice(0, position + 1), clean(text), ...events.slice(position + 1)]), `Added “${text}”.`) })
    },
    {
      label: 'Move',
      items: [
        { label: 'Earlier', disabled: position === 0, onSelect: () => apply((c) => rewritePeriod(c, period, period.name, swap(events, position, position - 1)), 'Moved earlier.') },
        { label: 'Later', disabled: position === events.length - 1, onSelect: () => apply((c) => rewritePeriod(c, period, period.name, swap(events, position, position + 1)), 'Moved later.') }
      ]
    },
    { separator: true },
    { label: 'Delete event', onSelect: () => apply((c) => rewritePeriod(c, period, period.name, events.filter((_, i) => i !== position)), `Deleted “${event}”.`) }
  ];
}

const swap = (list, a, b) => {
  const copy = [...list];
  [copy[a], copy[b]] = [copy[b], copy[a]];
  return copy;
};

function sectionItems(ctx, section) {
  return [
    { heading: `${section.name} (section)` },
    {
      label: 'Rename…',
      onSelect: () => askText(ctx, { title: 'Section name', value: section.name, onText: (text) => ctx.apply((c) => replaceLine(c, section.index, `${section.indent}section ${text}`), `Renamed to “${text}”.`) })
    },
    { label: 'Remove section heading', title: 'Its periods stay', onSelect: () => ctx.apply((c) => deleteLines(c, [section.index]), `Removed the ${section.name} heading.`) }
  ];
}

function backgroundItems(ctx, parsed, withHeading) {
  const { apply, code } = ctx;
  let multicolour = true;
  try {
    multicolour = !configValue(code, 'timeline', 'disableMulticolor');
  } catch {
    // Invalid directive.
  }
  const indent = parsed.periods[0]?.indent ?? bodyIndent(code);
  return [
    ...(withHeading ? [{ heading: 'Timeline', background: true }] : []),
    {
      label: 'Add period…',
      onSelect: () => askText(ctx, { title: 'New period', label: 'Period', submitLabel: 'Add', description: 'Such as a year, date or phase.', onText: (text) => apply((c) => insertLines(c, lastContentLine(c), [`${indent}${clean(text)} : New event`]), `Added “${text}”.`) })
    },
    {
      label: 'Add section…',
      onSelect: () => askText(ctx, { title: 'New section', label: 'Name', submitLabel: 'Add', description: 'Periods added after it belong to it.', onText: (text) => apply((c) => insertLines(c, lastContentLine(c), [`${indent}section ${text}`, `${indent}  New period : New event`]), `Added the ${text} section.`) })
    },
    { separator: true },
    { label: 'Colour each period', checked: multicolour, onSelect: () => apply((c) => updateConfig(c, { timeline: { disableMulticolor: multicolour ? true : null } }), multicolour ? 'Periods share one colour.' : 'Each period has its own colour.') },
    { separator: true },
    ...diagramItems(ctx, DIAGRAM)
  ];
}
