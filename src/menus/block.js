import { askText, bodyIndent, diagramItems, headerIndex, idFromElement, indentOf, insertLines, lastContentLine, lines, pick, replaceLine } from './shared.js';

// Block diagram: a grid (`columns N`) of blocks written several to a line
// (`a["Text"]:2 space b`) plus links (`a --> b`). Nested `block … end` groups
// are left as they are.

export const BLOCK_SHAPES = [
  ['rect', 'Rectangle', '[', ']'], ['round', 'Rounded', '(', ')'], ['stadium', 'Stadium', '([', '])'],
  ['subroutine', 'Subroutine', '[[', ']]'], ['cylinder', 'Database (cylinder)', '[(', ')]'], ['circle', 'Circle', '((', '))'],
  ['diamond', 'Decision (diamond)', '{', '}'], ['hexagon', 'Hexagon', '{{', '}}'], ['lean_r', 'Parallelogram', '[/', '/]'],
  ['trap_t', 'Trapezoid', '[/', '\\]'], ['asymmetric', 'Flag', '>', ']']
];
// Longest openers first so ([ isn't read as (.
const BY_OPEN = [...BLOCK_SHAPES].sort((a, b) => b[2].length + b[3].length - a[2].length - a[3].length);
const LINK = /^(\s*)([\w-]+)\s*(--\s*"[^"]*"\s*-->|-->|---|==>|-\.->|--x|--o)\s*([\w-]+)\s*$/;

// Split a line into tokens at spaces outside brackets and quotes.
function tokenize(text) {
  const tokens = [];
  let current = '';
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') quoted = !quoted;
    else if (!quoted && '[({'.includes(ch)) depth += 1;
    else if (!quoted && '])}'.includes(ch)) depth = Math.max(0, depth - 1);
    if (/\s/.test(ch) && !depth && !quoted) {
      if (current) tokens.push({ text: current, start });
      current = '';
      start = i + 1;
    } else {
      if (!current) start = i;
      current += ch;
    }
  }
  if (current) tokens.push({ text: current, start });
  return tokens;
}

function parseToken(text) {
  const match = text.match(/^([\w-]+)(.*?)(?::(\d+))?$/s);
  if (!match) return null;
  const [, id, body, span] = match;
  if (!body) return { id, shape: null, label: null, span: span ? Number(span) : null };
  for (const [key, , open, close] of BY_OPEN) {
    if (body.startsWith(open) && body.endsWith(close) && body.length >= open.length + close.length) {
      const inner = body.slice(open.length, body.length - close.length);
      return { id, shape: key, label: inner.replace(/^"|"$/g, ''), span: span ? Number(span) : null };
    }
  }
  return null;
}

function formatToken({ id, shape, label, span }) {
  const def = BLOCK_SHAPES.find((s) => s[0] === shape);
  const body = def && label !== null ? `${def[2]}"${label.replaceAll('"', "'")}"${def[3]}` : '';
  return `${id}${body}${span ? `:${span}` : ''}`;
}

export function parseBlock(code) {
  const header = headerIndex(code);
  const blocks = [];
  const links = [];
  let columns = null;
  let depth = 0;
  lines(code).forEach((text, index) => {
    if (index <= header || !text.trim() || text.trim().startsWith('%%')) return;
    const trimmed = text.trim();
    const cols = trimmed.match(/^columns\s+(\d+|auto)$/);
    if (cols && depth === 0) {
      columns = { index, value: cols[1] };
      return;
    }
    if (/^block\b/.test(trimmed)) depth += 1;
    if (trimmed === 'end') depth = Math.max(0, depth - 1);
    const link = text.match(LINK);
    if (link) {
      links.push({ index, from: link[2], op: link[3], to: link[4] });
      return;
    }
    for (const token of tokenize(text)) {
      const parsed = parseToken(token.text);
      if (parsed && parsed.id !== 'space' && parsed.id !== 'end' && parsed.id !== 'block' && parsed.id !== 'columns') {
        blocks.push({ ...parsed, index, start: token.start, length: token.text.length });
      }
    }
  });
  return { blocks, links, columns, header };
}

function replaceToken(code, block, text) {
  const list = lines(code);
  const line = list[block.index];
  list[block.index] = line.slice(0, block.start) + text + line.slice(block.start + block.length);
  return list.join('\n').replace(/\n[ \t]+\n/g, '\n');
}

export function blockMenuItems(ctx) {
  const parsed = parseBlock(ctx.code);
  const target = ctx.target instanceof Element ? ctx.target : null;
  const typeMenu = { label: 'Block diagram', background: true, items: backgroundItems(ctx, parsed, false) };
  const node = target?.closest('g.node');
  const id = node ? idFromElement(node, parsed.blocks.map((b) => b.id)) : null;
  // A block can appear more than once (e.g. defined, then sized); use its first definition.
  const block = parsed.blocks.find((b) => b.id === id && b.shape) ?? parsed.blocks.find((b) => b.id === id);
  if (block) return [...blockItems(ctx, parsed, block), { separator: true }, typeMenu];
  const link = target?.closest('path.flowchart-link');
  const svg = target?.closest('svg');
  if (link && svg) {
    const entry = parsed.links[[...svg.querySelectorAll('path.flowchart-link')].indexOf(link)];
    if (entry) return [...linkItems(ctx, entry), { separator: true }, typeMenu];
  }
  return backgroundItems(ctx, parsed, true);
}

function blockItems(ctx, parsed, block) {
  const { apply } = ctx;
  const name = block.label ?? block.id;
  const columns = Number(parsed.columns?.value) || 0;
  const update = (changes, message) => apply((c) => replaceToken(c, block, formatToken({ ...block, ...changes })), message);
  return [
    { heading: name },
    { label: 'Edit text…', onSelect: () => askText(ctx, { title: 'Block text', value: name, onText: (t) => update({ label: t, shape: block.shape ?? 'rect' }, `Renamed to “${t}”.`) }) },
    { label: 'Shape', items: BLOCK_SHAPES.map(([key, label]) => ({ label, checked: (block.shape ?? 'rect') === key, onSelect: () => update({ shape: key, label: block.label ?? block.id }, `${name} is now a ${label.toLowerCase()}.`) })) },
    {
      label: 'Width',
      items: Array.from({ length: Math.max(columns, 4) }, (_, i) => i + 1).map((n) => ({
        label: n === 1 ? '1 column' : `${n} columns`, checked: (block.span ?? 1) === n,
        onSelect: () => update({ span: n === 1 ? null : n }, `${name} spans ${n} column${n === 1 ? '' : 's'}.`)
      }))
    },
    { separator: true },
    {
      label: 'Link to…',
      onSelect: () => pick(ctx, `Click the block to link ${name} to.`, (picked) => {
        const element = picked instanceof Element ? picked.closest('g.node') : null;
        const other = element ? idFromElement(element, parsed.blocks.map((b) => b.id)) : null;
        if (!other || other === block.id) return 'Click another block, or press Esc.';
        return apply((c) => insertLines(c, lastContentLine(c), [`${bodyIndent(c)}${block.id} --> ${other}`]), `Linked ${name} to ${other}.`);
      })
    },
    { separator: true },
    {
      label: 'Replace with space',
      title: 'Keeps the grid layout; its links are removed',
      onSelect: () => apply((c) => removeLinks(replaceToken(c, block, `space${block.span ? `:${block.span}` : ''}`), parsed, block.id), `Removed ${name}.`)
    },
    {
      label: 'Delete',
      title: 'Later blocks move up to fill the gap',
      onSelect: () => apply((c) => removeLinks(replaceToken(c, block, ''), parsed, block.id), `Deleted ${name}.`)
    }
  ];
}

// Remove link lines involving id (works on the original line numbers, which a
// token edit doesn't shift unless it empties a line before them).
function removeLinks(code, parsed, id) {
  const drop = new Set(parsed.links.filter((l) => l.from === id || l.to === id).map((l) => lines(code).findIndex((text) => text.match(LINK)?.[2] === l.from && text.match(LINK)?.[4] === l.to)));
  return lines(code).filter((_, i) => !drop.has(i)).join('\n');
}

function linkItems(ctx, link) {
  const { apply } = ctx;
  const indent = indentOf(lines(ctx.code)[link.index]);
  const label = link.op.match(/"([^"]*)"/)?.[1] ?? '';
  return [
    { heading: `${link.from} → ${link.to}` },
    {
      label: label ? 'Edit label…' : 'Add label…',
      onSelect: () => askText(ctx, {
        title: 'Link label', label: 'Label', value: label, allowEmpty: true,
        onText: (t) => apply((c) => replaceLine(c, link.index, `${indent}${link.from} ${t ? `-- "${t.replaceAll('"', "'")}" -->` : '-->'} ${link.to}`), t ? `Labelled “${t}”.` : 'Removed the label.')
      })
    },
    { label: 'Reverse direction', onSelect: () => apply((c) => replaceLine(c, link.index, `${indent}${link.to} ${link.op} ${link.from}`), 'Reversed.') },
    { separator: true },
    { label: 'Delete link', onSelect: () => apply((c) => lines(c).filter((_, i) => i !== link.index).join('\n'), 'Deleted the link.') }
  ];
}

function backgroundItems(ctx, parsed, withHeading) {
  const { apply } = ctx;
  const columns = parsed.columns?.value ?? 'auto';
  const lastBlockLine = parsed.blocks.at(-1)?.index ?? parsed.columns?.index ?? parsed.header;
  const newId = (text) => {
    const base = text.replace(/[^\w]+/g, '_').replace(/^_|_$/g, '') || 'Block';
    let id = base;
    for (let n = 2; parsed.blocks.some((b) => b.id === id); n += 1) id = `${base}${n}`;
    return id;
  };
  return [
    ...(withHeading ? [{ heading: 'Block diagram', background: true }] : []),
    {
      label: 'Add block…',
      onSelect: () => askText(ctx, { title: 'New block', label: 'Text', submitLabel: 'Add', onText: (t) => apply((c) => insertLines(c, lastBlockLine, [`${bodyIndent(c)}${formatToken({ id: newId(t), shape: 'rect', label: t, span: null })}`]), `Added “${t}” at the end of the grid.`) })
    },
    { label: 'Add empty space', onSelect: () => apply((c) => insertLines(c, lastBlockLine, [`${bodyIndent(c)}space`]), 'Added a space at the end of the grid.') },
    { separator: true },
    {
      label: 'Columns',
      items: ['auto', '1', '2', '3', '4', '5', '6'].map((value) => ({
        label: value === 'auto' ? 'Automatic' : value, checked: String(columns) === value,
        onSelect: () => apply((c) => {
          const line = `${bodyIndent(c)}columns ${value}`;
          if (parsed.columns) return value === 'auto' ? lines(c).filter((_, i) => i !== parsed.columns.index).join('\n') : replaceLine(c, parsed.columns.index, line);
          return value === 'auto' ? c : insertLines(c, parsed.header, [line]);
        }, value === 'auto' ? 'Columns: automatic.' : `${value} columns.`)
      }))
    },
    { separator: true },
    ...diagramItems(ctx, {})
  ];
}
