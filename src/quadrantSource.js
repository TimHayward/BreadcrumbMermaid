// Reading and editing quadrantChart source text.
//
// Everything here is pure (source in, source out) so it can be used from the
// context menu, dialogs and the drag handler alike. Edits change only the
// lines they need to, so comments, ordering and unrelated styling survive.
//
// Syntax handled (mermaid 11):
//   title Text
//   x-axis Left --> Right          y-axis Bottom --> Top
//   quadrant-1 Text                (1 top right, 2 top left, 3 bottom left, 4 bottom right)
//   Label: [x, y]                  Label:::class: [x, y] radius: 8, color: #ff0000, ...
//   classDef name color: #ff0000, radius: 8, stroke-color: #000000, stroke-width: 2px
//   %%{init: {...}}%%              chart config and theme colours, as JSON

import { configValue, firstStatement, readConfig, updateConfig } from './sourceUtils.js';

export { configValue, readConfig, updateConfig };

export const POINT_LINE = /(:\s*)\[\s*(-?\d*\.?\d+)\s*,\s*(-?\d*\.?\d+)\s*\]/;
const POINT_PARTS = /^(\s*)(.*?)(?::::([\w-]+))?\s*:\s*\[\s*(-?\d*\.?\d+)\s*,\s*(-?\d*\.?\d+)\s*\]\s*(.*)$/;
const KEYWORD = /^(title|x-axis|y-axis|quadrant-\d|classDef|accTitle|accDescr)\b/;
const CLASSDEF = /^(\s*)classDef\s+([\w-]+)\s*(.*)$/;

export const STATEMENT_ORDER = ['title', 'x-axis', 'y-axis', 'quadrant-1', 'quadrant-2', 'quadrant-3', 'quadrant-4'];

const split = (code) => code.split('\n');
const join = (lines) => lines.join('\n');
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const isQuadrantChart = (code) => /^quadrantChart\b/.test(firstStatement(code));

const headerIndex = (lines) => lines.findIndex((line) => /^\s*quadrantChart\b/.test(line));

// Indentation used for statements under the header.
function bodyIndent(lines) {
  const header = headerIndex(lines);
  const line = lines.slice(header + 1).find((text) => text.trim());
  return line ? line.match(/^\s*/)[0] : '  ';
}

// --- Text values --------------------------------------------------------------

export const unquote = (text) => (/^".*"$/.test(text ?? '') ? text.slice(1, -1) : text ?? '');

// Plain words are written as-is; anything Mermaid's lexer might trip on is quoted.
export function quoteText(text) {
  const clean = String(text).replace(/\s+/g, ' ').trim();
  return /^[\p{L}\p{N} _.&?!-]+$/u.test(clean) ? clean : `"${clean.replaceAll('"', "'")}"`;
}

// --- Points -------------------------------------------------------------------

// Line numbers of point definitions, in source order.
export function pointLines(lines) {
  const header = headerIndex(lines);
  const result = [];
  lines.forEach((line, index) => {
    const text = line.trim();
    if (index <= header || text.startsWith('%%') || KEYWORD.test(text)) return;
    if (POINT_LINE.test(line)) result.push(index);
  });
  return result;
}

function parseStyleList(text) {
  return (text ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const colon = part.indexOf(':');
      return colon < 0 ? { key: part, value: '' } : { key: part.slice(0, colon).trim(), value: part.slice(colon + 1).trim() };
    });
}

const formatStyleList = (styles) => styles.map(({ key, value }) => `${key}: ${value}`).join(', ');

export const getStyle = (styles, key) => styles.find((style) => style.key === key)?.value ?? null;

// Set (or with null, remove) one style, keeping the order of the others.
export function setStyle(styles, key, value) {
  if (value === null || value === undefined || value === '') return styles.filter((style) => style.key !== key);
  return styles.some((style) => style.key === key)
    ? styles.map((style) => (style.key === key ? { key, value: String(value) } : style))
    : [...styles, { key, value: String(value) }];
}

export function parsePoint(line) {
  const match = line?.match(POINT_PARTS);
  if (!match) return null;
  return {
    indent: match[1],
    label: match[2].trim(),
    className: match[3] ?? null,
    x: Number(match[4]),
    y: Number(match[5]),
    xText: match[4],
    yText: match[5],
    styles: parseStyleList(match[6])
  };
}

const coordinate = (value) => (Math.round(Math.min(1, Math.max(0, value)) * 100) / 100).toFixed(2);

// Change a point's position; coordinates are kept to two decimal places.
export const movePoint = (point, x, y) => ({ ...point, x, y, xText: coordinate(x), yText: coordinate(y) });

export function formatPoint(point) {
  const styles = formatStyleList(point.styles);
  const cls = point.className ? `:::${point.className}` : '';
  return `${point.indent}${point.label}${cls}: [${point.xText}, ${point.yText}]${styles ? ` ${styles}` : ''}`;
}

const pointLabels = (lines) => new Set(pointLines(lines).map((index) => unquote(parsePoint(lines[index])?.label)));

function uniqueLabel(lines, base) {
  const used = pointLabels(lines);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}

function requirePoint(lines, index) {
  const point = parsePoint(lines[index]);
  if (!point || !pointLines(lines).includes(index)) throw new Error('That point is no longer in the source.');
  return point;
}

// Apply fn(point) => point to the point on line `index`.
export function updatePoint(code, index, fn) {
  const lines = split(code);
  lines[index] = formatPoint(fn(requirePoint(lines, index)));
  return join(lines);
}

export function deletePoint(code, index) {
  const lines = split(code);
  requirePoint(lines, index);
  lines.splice(index, 1);
  return join(lines);
}

// Insert a point after the last existing one, matching its indentation.
export function addPoint(code, x, y) {
  const lines = split(code);
  const points = pointLines(lines);
  const used = pointLabels(lines);
  let n = 1;
  while (used.has(`Point ${n}`)) n += 1;
  const label = `Point ${n}`;
  let after = points.at(-1);
  if (after === undefined) after = lines.findLastIndex((line) => line.trim());
  const indent = points.length ? lines[after].match(/^\s*/)[0] : bodyIndent(lines);
  const point = movePoint({ indent, label, className: null, styles: [] }, x, y);
  lines.splice(after + 1, 0, formatPoint(point));
  return { code: join(lines), label, coords: `[${point.xText}, ${point.yText}]` };
}

// Copy a point, with its class and styling, slightly offset so both are visible.
export function duplicatePoint(code, index) {
  const lines = split(code);
  const point = requirePoint(lines, index);
  const label = uniqueLabel(lines, `${unquote(point.label)} copy`);
  const dx = point.x > 0.9 ? -0.05 : 0.05;
  const dy = point.y < 0.1 ? 0.05 : -0.05;
  const copy = movePoint({ ...point, label: quoteText(label) }, point.x + dx, point.y + dy);
  lines.splice(index + 1, 0, formatPoint(copy));
  return { code: join(lines), label };
}

// --- Title, axes and quadrant labels -----------------------------------------

function statementIndex(lines, keyword) {
  const header = headerIndex(lines);
  const pattern = new RegExp(`^\\s*${escapeRegExp(keyword)}(\\s|$)`);
  return lines.findIndex((line, index) => index > header && pattern.test(line));
}

export function readStatement(code, keyword) {
  const lines = split(code);
  const index = statementIndex(lines, keyword);
  return index < 0 ? null : lines[index].trim().slice(keyword.length).trim();
}

// Where a new statement goes: after the nearest earlier statement in the
// conventional order, otherwise straight after the header.
function insertionIndex(lines, keyword) {
  const position = STATEMENT_ORDER.indexOf(keyword);
  const earlier = position < 0 ? STATEMENT_ORDER : STATEMENT_ORDER.slice(0, position);
  if (keyword === 'classDef') {
    const lastClass = lines.findLastIndex((line) => CLASSDEF.test(line));
    if (lastClass >= 0) return lastClass + 1;
  }
  const found = earlier.map((word) => statementIndex(lines, word)).filter((index) => index >= 0);
  return (found.length ? Math.max(...found) : headerIndex(lines)) + 1;
}

// Set a statement's text, add it if missing, or remove it when text is empty.
export function setStatement(code, keyword, text) {
  const lines = split(code);
  const index = statementIndex(lines, keyword);
  const value = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!value) {
    if (index >= 0) lines.splice(index, 1);
  } else if (index >= 0) {
    lines[index] = `${lines[index].match(/^\s*/)[0]}${keyword} ${value}`;
  } else {
    lines.splice(insertionIndex(lines, keyword), 0, `${bodyIndent(lines)}${keyword} ${value}`);
  }
  return join(lines);
}

export function readAxis(code, keyword) {
  const text = readStatement(code, keyword);
  if (!text) return { start: '', end: '' };
  const [start, end = ''] = text.split(/\s*-->\s*/);
  return { start: unquote(start.trim()), end: unquote(end.trim()) };
}

export function setAxis(code, keyword, start, end) {
  const from = start.trim();
  const to = end.trim();
  const text = from ? (to ? `${quoteText(from)} --> ${quoteText(to)}` : quoteText(from)) : '';
  return setStatement(code, keyword, text);
}

export const readQuadrantLabel = (code, n) => unquote(readStatement(code, `quadrant-${n}`) ?? '');
export const setQuadrantLabel = (code, n, text) => setStatement(code, `quadrant-${n}`, text.trim() ? quoteText(text) : '');
export const readTitle = (code) => readStatement(code, 'title') ?? '';
export const setTitle = (code, text) => setStatement(code, 'title', text);

// --- Style classes ------------------------------------------------------------

export function classDefs(code) {
  return split(code).flatMap((line, index) => {
    const match = line.match(CLASSDEF);
    return match ? [{ name: match[2], index, styles: parseStyleList(match[3]) }] : [];
  });
}

export const validClassName = (name) => /^[A-Za-z][\w-]*$/.test(name);

// Create or replace a classDef. An empty style list is not valid Mermaid, so
// a class needs at least one style.
export function setClassDef(code, name, styles) {
  if (!styles.length) throw new Error('A style class needs at least one style.');
  const lines = split(code);
  const existing = classDefs(code).find((cls) => cls.name === name);
  if (existing) {
    lines[existing.index] = `${lines[existing.index].match(/^\s*/)[0]}classDef ${name} ${formatStyleList(styles)}`;
  } else {
    lines.splice(insertionIndex(lines, 'classDef'), 0, `${bodyIndent(lines)}classDef ${name} ${formatStyleList(styles)}`);
  }
  return join(lines);
}

// Delete a classDef and take it off any points that use it.
export function deleteClassDef(code, name) {
  const lines = split(code);
  const points = new Set(pointLines(lines));
  const result = [];
  lines.forEach((line, index) => {
    const match = line.match(CLASSDEF);
    if (match && match[2] === name) return;
    const point = points.has(index) ? parsePoint(line) : null;
    result.push(point?.className === name ? formatPoint({ ...point, className: null }) : line);
  });
  return join(result);
}

export const pointsUsingClass = (code, name) => {
  const lines = split(code);
  return pointLines(lines).filter((index) => parsePoint(lines[index])?.className === name).length;
};
