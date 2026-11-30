import { configValue, firstStatement, readConfig, updateConfig } from './sourceUtils.js';

export { configValue, readConfig, updateConfig };

// Reading and editing mindmap source text.
//
// A mindmap is an indented outline: a node's parent is the nearest earlier
// node with less indentation. Each node line is plain text, or an optional id
// followed by text in shape brackets. A node can be followed by decoration
// lines, `:::class names` and `::icon(...)`, which belong to it whatever their
// indentation. Edits change only the lines they need to.
//
// Mermaid 11 rules this relies on:
// - plain (default-shape) text can't contain ( ) [ ] { }; Mermaid would read
//   them as a shape, so such text is written in a shape instead;
// - quoted text ("...") is only allowed inside shape brackets;
// - text is rendered as Markdown, so **bold** and _italic_ work anywhere.

export const SHAPES = [
  { key: 'default', label: 'Default', open: '', close: '' },
  { key: 'rounded', label: 'Rounded', open: '(', close: ')' },
  { key: 'rect', label: 'Rectangle', open: '[', close: ']' },
  { key: 'circle', label: 'Circle', open: '((', close: '))' },
  { key: 'hexagon', label: 'Hexagon', open: '{{', close: '}}' },
  { key: 'cloud', label: 'Cloud', open: ')', close: '(' },
  { key: 'bang', label: 'Bang', open: '))', close: '((' }
];

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Longer delimiters first, so ((circle)) isn't read as (rounded).
const SHAPE_PATTERNS = ['circle', 'bang', 'hexagon', 'cloud', 'rounded', 'rect'].map((key) => {
  const shape = SHAPES.find((s) => s.key === key);
  return { key, pattern: new RegExp(`^(.*?)${escapeRegExp(shape.open)}(.*)${escapeRegExp(shape.close)}$`) };
});

const BRACKETS = /[()[\]{}]/;
const split = (code) => code.split('\n');
const join = (lines) => lines.join('\n');
const indentOf = (line) => line.match(/^\s*/)[0].length;

export const isMindmap = (code) => /^mindmap\b/.test(firstStatement(code));

// Split a node line's body into { id, shape, text, markdown }.
export function parseNodeBody(body) {
  for (const { key, pattern } of SHAPE_PATTERNS) {
    const match = body.match(pattern);
    if (!match) continue;
    let text = match[2].trim();
    let markdown = false;
    if (/^"`[\s\S]*`"$/.test(text)) {
      text = text.slice(2, -2);
      markdown = true;
    } else if (/^"[\s\S]*"$/.test(text)) {
      text = text.slice(1, -1);
    }
    return { id: match[1].trim(), shape: key, text, markdown };
  }
  return { id: '', shape: 'default', text: body.trim(), markdown: false };
}

function slug(text) {
  const words = text.replace(/[*_`]/g, '').match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w.toLowerCase())).join('').slice(0, 24) || 'node';
}

// Write a node body. Default-shape text with brackets can't be written as
// plain text, so it becomes Rounded (which looks the same in this app).
export function formatNodeBody({ id, shape, text, markdown }) {
  const clean = text.replace(/\s+/g, ' ').trim();
  let kind = shape;
  if (kind === 'default' && BRACKETS.test(clean)) kind = 'rounded';
  if (kind === 'default') return clean;
  const { open, close } = SHAPES.find((s) => s.key === kind);
  const safe = clean.replaceAll('"', "'");
  const inner = markdown ? `"\`${safe}\`"` : BRACKETS.test(clean) || clean.includes('"') ? `"${safe}"` : clean;
  return `${id || slug(clean)}${open}${inner}${close}`;
}

// Parse the outline: { lines, nodes, unit } where nodes are in source order,
// matching the order Mermaid numbers them (node_0 is the root).
export function parseMindmap(code) {
  const lines = split(code);
  const header = lines.findIndex((line) => /^\s*mindmap\b/.test(line));
  const nodes = [];
  if (header < 0) return { lines, nodes, unit: 2 };
  for (let index = header + 1; index < lines.length; index += 1) {
    const line = lines[index];
    const text = line.trim();
    if (!text || text.startsWith('%%')) continue;
    const last = nodes.at(-1);
    if (text.startsWith(':::')) {
      if (last) {
        last.classLine = index;
        last.classes = text.slice(3).trim().split(/\s+/).filter(Boolean);
      }
      continue;
    }
    if (text.startsWith('::icon(')) {
      if (last) last.iconLine = index;
      continue;
    }
    const indent = indentOf(line);
    let parent = null;
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      if (nodes[i].indent < indent) {
        parent = i;
        break;
      }
    }
    nodes.push({
      number: nodes.length, index, indent, parent, children: [],
      classLine: null, classes: [], iconLine: null,
      ...parseNodeBody(text)
    });
  }
  for (const node of nodes) {
    if (node.parent !== null) nodes[node.parent].children.push(node.number);
    node.ownEnd = Math.max(node.index, node.classLine ?? -1, node.iconLine ?? -1);
  }
  // The last line of each node's subtree, decorations included.
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const node = nodes[i];
    node.end = node.children.length ? nodes[node.children.at(-1)].end : node.ownEnd;
  }
  const pair = nodes.find((node) => node.parent !== null && node.parent !== 0) ?? nodes.find((node) => node.parent !== null);
  const unit = pair ? Math.max(1, pair.indent - nodes[pair.parent].indent) : 2;
  return { lines, nodes, unit };
}

function requireNode(code, number) {
  const parsed = parseMindmap(code);
  const node = parsed.nodes[number];
  if (!node) throw new Error('That node is no longer in the source.');
  return { ...parsed, node };
}

// Indentation for a new child of `node`.
function childIndent(parsed, node) {
  return node.children.length ? parsed.nodes[node.children[0]].indent : node.indent + parsed.unit;
}

export const siblingsOf = (parsed, node) =>
  node.parent === null ? [node.number] : parsed.nodes[node.parent].children;

// --- Node text and shape -------------------------------------------------------------

export function updateNode(code, number, changes) {
  const { lines, node } = requireNode(code, number);
  const next = { ...node, ...changes };
  lines[node.index] = `${' '.repeat(node.indent)}${formatNodeBody(next)}`;
  return join(lines);
}

const BOLD = /^\*\*([\s\S]+)\*\*$/;
const ITALIC = /^_([\s\S]+)_$/;

// Bold and italic are whole-label Markdown: **text**, _text_ or **_text_**.
export function textStyle(text) {
  let inner = text;
  const bold = BOLD.test(inner);
  if (bold) inner = inner.match(BOLD)[1];
  const italic = ITALIC.test(inner);
  if (italic) inner = inner.match(ITALIC)[1];
  return { bold, italic, plain: inner };
}

export function withTextStyle(text, { bold, italic }) {
  const { plain } = textStyle(text);
  let result = plain;
  if (italic) result = `_${result}_`;
  if (bold) result = `**${result}**`;
  return result;
}

// Label text without Markdown markers, for menus and messages.
export const displayText = (text) => text.replace(/\*\*|__|`/g, '').replace(/(^|\s)_(\S.*?\S|\S)_(?=\s|$)/g, '$1$2').trim();

// --- Classes ------------------------------------------------------------------------

export function setClasses(code, number, classes) {
  const { lines, node } = requireNode(code, number);
  const unique = [...new Set(classes.filter(Boolean))];
  if (node.classLine !== null) {
    if (unique.length) lines[node.classLine] = `${lines[node.classLine].match(/^\s*/)[0]}:::${unique.join(' ')}`;
    else lines.splice(node.classLine, 1);
  } else if (unique.length) {
    lines.splice(node.index + 1, 0, `${' '.repeat(node.indent)}:::${unique.join(' ')}`);
  }
  return join(lines);
}

export function clearAllClasses(code, keep = []) {
  const { nodes } = parseMindmap(code);
  // Work bottom-up so earlier line numbers stay valid.
  return [...nodes].reverse().reduce((current, node) => {
    if (!node.classes.length) return current;
    return setClasses(current, node.number, node.classes.filter((name) => keep.includes(name)));
  }, code);
}

// --- Structure ----------------------------------------------------------------------

function insertNode(code, at, indent, text) {
  const lines = split(code);
  lines.splice(at, 0, `${' '.repeat(indent)}${formatNodeBody({ id: '', shape: 'default', text, markdown: false })}`);
  return join(lines);
}

export function addChild(code, number, text) {
  const parsed = requireNode(code, number);
  return insertNode(code, parsed.node.end + 1, childIndent(parsed, parsed.node), text);
}

export function addSibling(code, number, text) {
  const { node } = requireNode(code, number);
  if (node.parent === null) throw new Error('A mindmap has only one root.');
  return insertNode(code, node.end + 1, node.indent, text);
}

function shiftLines(lines, from, to, delta) {
  for (let i = from; i <= to; i += 1) {
    if (!lines[i].trim()) continue;
    const indent = indentOf(lines[i]);
    lines[i] = ' '.repeat(Math.max(0, indent + delta)) + lines[i].slice(indent);
  }
}

// Delete a node and everything under it.
export function deleteBranch(code, number) {
  const { lines, node } = requireNode(code, number);
  if (node.parent === null) throw new Error('The root can’t be deleted.');
  lines.splice(node.index, node.end - node.index + 1);
  return join(lines);
}

// Delete a node but keep its children, moving them up to its level.
export function deleteKeepChildren(code, number) {
  const parsed = requireNode(code, number);
  const { lines, node } = parsed;
  if (node.parent === null) throw new Error('The root can’t be deleted.');
  if (node.children.length) {
    shiftLines(lines, node.ownEnd + 1, node.end, node.indent - childIndent(parsed, node));
  }
  lines.splice(node.index, node.ownEnd - node.index + 1);
  return join(lines);
}

// Swap a node (with its subtree) with the sibling before or after it.
export function moveNode(code, number, direction) {
  const parsed = requireNode(code, number);
  const { lines, nodes, node } = parsed;
  const siblings = siblingsOf(parsed, node);
  const position = siblings.indexOf(node.number);
  const other = nodes[siblings[position + direction]];
  if (!other) throw new Error(direction < 0 ? 'Already the first in its group.' : 'Already the last in its group.');
  const [first, second] = direction < 0 ? [other, node] : [node, other];
  // Each block runs from its node line up to the next block (or its own end).
  const firstBlock = lines.slice(first.index, second.index);
  const secondBlock = lines.slice(second.index, second.end + 1);
  lines.splice(first.index, second.end + 1 - first.index, ...secondBlock, ...firstBlock);
  return join(lines);
}

// Move a node out one level: it becomes the next sibling of its parent.
export function promoteNode(code, number) {
  const { lines, nodes, node } = requireNode(code, number);
  const parent = node.parent === null ? null : nodes[node.parent];
  if (!parent || parent.parent === null) throw new Error('Main topics can’t move out further; the root is the only node above them.');
  const block = lines.slice(node.index, node.end + 1);
  const delta = parent.indent - node.indent;
  const moved = block.map((line) => (line.trim() ? ' '.repeat(Math.max(0, indentOf(line) + delta)) + line.slice(indentOf(line)) : line));
  // Insert after the parent's subtree, then remove the original block.
  lines.splice(parent.end + 1, 0, ...moved);
  lines.splice(node.index, block.length);
  return join(lines);
}

// Move a node in one level: it becomes the last child of the sibling before it.
export function demoteNode(code, number) {
  const parsed = requireNode(code, number);
  const { lines, nodes, node } = parsed;
  const siblings = siblingsOf(parsed, node);
  const previous = nodes[siblings[siblings.indexOf(node.number) - 1]];
  if (!previous) throw new Error('There is no idea before this one to move it under.');
  shiftLines(lines, node.index, node.end, childIndent(parsed, previous) - node.indent);
  return join(lines);
}
