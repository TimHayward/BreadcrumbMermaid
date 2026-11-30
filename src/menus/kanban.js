import {
  askText, bodyIndent, configValue, diagramItems, headerIndex, idFromElement, lastContentLine, lines, replaceLine, updateConfig
} from './shared.js';

// Kanban: columns (least indented) holding cards (indented under them).
// A line is `id[Text]` with optional metadata `@{ assigned: 'x', ticket: X-1, priority: 'High' }`.

const NODE = /^(\s*)([\w-]*)\s*(?:\[(.*)\])?\s*(@\{.*\})?\s*$/;
const PRIORITIES = ['Very High', 'High', 'Low', 'Very Low'];

function parseMeta(raw) {
  const meta = {};
  if (!raw) return meta;
  const body = raw.slice(2, -1);
  for (const part of body.match(/(?:[^,'"]+|'[^']*'|"[^"]*")+/g) ?? []) {
    const [key, ...rest] = part.split(':');
    const value = rest.join(':').trim().replace(/^['"]|['"]$/g, '');
    if (key.trim()) meta[key.trim()] = value;
  }
  return meta;
}
const formatMeta = (meta) => {
  const entries = Object.entries(meta).filter(([, v]) => v);
  return entries.length ? `@{ ${entries.map(([k, v]) => `${k}: '${String(v).replaceAll("'", '’')}'`).join(', ')} }` : '';
};

export function parseKanban(code) {
  const header = headerIndex(code);
  const nodes = [];
  lines(code).forEach((text, index) => {
    if (index <= header || !text.trim() || text.trim().startsWith('%%')) return;
    const match = text.match(NODE);
    if (!match || (!match[2] && match[3] === undefined)) return;
    nodes.push({ index, indent: match[1].length, id: match[2], text: match[3] ?? match[2], meta: parseMeta(match[4]) });
  });
  const columnIndent = Math.min(...nodes.map((n) => n.indent));
  const columns = [];
  for (const node of nodes) {
    if (node.indent === columnIndent) columns.push({ ...node, cards: [] });
    else columns.at(-1)?.cards.push({ ...node, column: columns.at(-1) });
  }
  for (const column of columns) column.end = column.cards.at(-1)?.index ?? column.index;
  return { columns, cards: columns.flatMap((c) => c.cards) };
}

const formatNode = (indent, { id, text, meta }) => `${' '.repeat(indent)}${id}[${text.replaceAll(']', ')')}]${meta && formatMeta(meta) ? formatMeta(meta) : ''}`;
const cardIndent = (parsed, column) => column.cards[0]?.indent ?? parsed.cards[0]?.indent ?? column.indent + 2;
function newId(parsed, prefix) {
  const taken = new Set([...parsed.columns, ...parsed.cards].map((n) => n.id));
  let n = 1;
  while (taken.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

export function kanbanMenuItems(ctx) {
  const parsed = parseKanban(ctx.code);
  if (!parsed.columns.length) return null;
  const target = ctx.target instanceof Element ? ctx.target : null;
  const typeMenu = { label: 'Kanban board', background: true, items: backgroundItems(ctx, parsed, false) };
  const cardElement = target?.closest('.items > .node, g.node');
  if (cardElement) {
    const id = idFromElement(cardElement, parsed.cards.map((c) => c.id).filter(Boolean));
    const card = parsed.cards.find((c) => c.id && c.id === id) ?? parsed.cards.find((c) => c.text === cardElement.textContent.trim());
    if (card) return [...cardItems(ctx, parsed, card), { separator: true }, typeMenu];
  }
  const columnElement = target?.closest('.cluster');
  if (columnElement) {
    const id = idFromElement(columnElement, parsed.columns.map((c) => c.id).filter(Boolean));
    const column = parsed.columns.find((c) => c.id && c.id === id);
    if (column) return [...columnItems(ctx, parsed, column), { separator: true }, typeMenu];
  }
  return backgroundItems(ctx, parsed, true);
}

function cardItems(ctx, parsed, card) {
  const { apply } = ctx;
  const update = (changes, message) => apply((c) => replaceLine(c, card.index, formatNode(card.indent, { ...card, ...changes })), message);
  const setMeta = (key, value, message) => update({ meta: { ...card.meta, [key]: value } }, message);
  const moveTo = (column) => apply((c) => {
    const list = lines(c);
    const [line] = list.splice(card.index, 1);
    const at = column.end >= card.index ? column.end : column.end + 1;
    list.splice(at, 0, `${' '.repeat(cardIndent(parsed, column))}${line.trim()}`);
    return list.join('\n');
  }, `Moved to ${column.text}.`);
  return [
    { heading: card.text },
    { label: 'Edit text…', onSelect: () => askText(ctx, { title: 'Card text', value: card.text, onText: (text) => update({ text, id: card.id || newId(parsed, 'c') }, 'Updated the card.') }) },
    {
      label: 'Move to',
      items: parsed.columns.map((column) => ({ label: column.text, checked: column === card.column, disabled: column === card.column, onSelect: () => moveTo(column) }))
    },
    {
      label: 'Priority',
      items: [
        ...PRIORITIES.map((priority) => ({ label: priority, checked: card.meta.priority === priority, onSelect: () => setMeta('priority', priority, `Priority: ${priority.toLowerCase()}.`) })),
        { separator: true },
        { label: 'None', checked: !card.meta.priority, onSelect: () => setMeta('priority', null, 'Removed the priority.') }
      ]
    },
    { label: card.meta.assigned ? `Assigned to ${card.meta.assigned}…` : 'Assign…', onSelect: () => askText(ctx, { title: 'Assigned to', label: 'Person', value: card.meta.assigned ?? '', allowEmpty: true, onText: (text) => setMeta('assigned', text || null, text ? `Assigned to ${text}.` : 'Unassigned.') }) },
    { label: card.meta.ticket ? `Ticket ${card.meta.ticket}…` : 'Ticket…', onSelect: () => askText(ctx, { title: 'Ticket', label: 'Ticket', value: card.meta.ticket ?? '', allowEmpty: true, description: 'A ticket number, such as MC-2038. Set the ticket link pattern from the board menu.', onText: (text) => setMeta('ticket', text || null, text ? `Ticket ${text}.` : 'Removed the ticket.') }) },
    { separator: true },
    { label: 'Delete', onSelect: () => apply((c) => { const list = lines(c); list.splice(card.index, 1); return list.join('\n'); }, `Deleted “${card.text}”.`) }
  ];
}

function columnItems(ctx, parsed, column) {
  const { apply } = ctx;
  const position = parsed.columns.indexOf(column);
  const swapWith = (other) => apply((c) => {
    const list = lines(c);
    const [first, second] = position < parsed.columns.indexOf(other) ? [column, other] : [other, column];
    const a = list.slice(first.index, second.index);
    const b = list.slice(second.index, second.end + 1);
    list.splice(first.index, second.end + 1 - first.index, ...b, ...a);
    return list.join('\n');
  }, `Moved ${column.text}.`);
  return [
    { heading: `${column.text} (column)` },
    { label: 'Rename…', onSelect: () => askText(ctx, { title: 'Column name', value: column.text, onText: (text) => apply((c) => replaceLine(c, column.index, formatNode(column.indent, { ...column, text, id: column.id || newId(parsed, 'col') })), `Renamed to “${text}”.`) }) },
    {
      label: 'Add card…',
      onSelect: () => askText(ctx, {
        title: `New card in ${column.text}`, label: 'Text', submitLabel: 'Add',
        onText: (text) => apply((c) => { const list = lines(c); list.splice(column.end + 1, 0, formatNode(cardIndent(parsed, column), { id: newId(parsed, 'c'), text })); return list.join('\n'); }, `Added “${text}”.`)
      })
    },
    {
      label: 'Move',
      items: [
        { label: 'Left', disabled: position === 0, onSelect: () => swapWith(parsed.columns[position - 1]) },
        { label: 'Right', disabled: position === parsed.columns.length - 1, onSelect: () => swapWith(parsed.columns[position + 1]) }
      ]
    },
    { separator: true },
    {
      label: column.cards.length ? `Delete column and its ${column.cards.length} card${column.cards.length === 1 ? '' : 's'}` : 'Delete column',
      disabled: parsed.columns.length <= 1,
      onSelect: () => apply((c) => { const list = lines(c); list.splice(column.index, column.end - column.index + 1); return list.join('\n'); }, `Deleted ${column.text}.`)
    }
  ];
}

function backgroundItems(ctx, parsed, withHeading) {
  const { apply, code } = ctx;
  let ticketUrl = '';
  try {
    ticketUrl = configValue(code, 'kanban', 'ticketBaseUrl') ?? '';
  } catch {
    // Invalid directive.
  }
  return [
    ...(withHeading ? [{ heading: 'Kanban board', background: true }] : []),
    {
      label: 'Add column…',
      onSelect: () => askText(ctx, {
        title: 'New column', label: 'Name', submitLabel: 'Add',
        onText: (text) => apply((c) => {
          const list = lines(c);
          const indent = parsed.columns[0]?.indent ?? bodyIndent(c).length;
          list.splice(lastContentLine(c) + 1, 0, formatNode(indent, { id: newId(parsed, 'col'), text }));
          return list.join('\n');
        }, `Added the ${text} column.`)
      })
    },
    {
      label: 'Ticket links…',
      onSelect: () => askText(ctx, {
        title: 'Ticket links', label: 'Link pattern', value: ticketUrl, allowEmpty: true,
        description: 'A URL with #TICKET# where the ticket number goes, such as https://example.atlassian.net/browse/#TICKET#.',
        onText: (text) => apply((c) => updateConfig(c, { kanban: { ticketBaseUrl: text || null } }), text ? 'Tickets now link to your tracker.' : 'Removed ticket links.')
      })
    },
    { separator: true },
    ...diagramItems(ctx, {})
  ];
}
