import { useEffect } from 'react';
import { displayText, isMindmap, parseMindmap } from './mindmapSource.js';

// Cross-links: lines between two ideas that the mindmap outline doesn't
// connect. Mermaid's mindmap syntax has no way to express them, so they are
// stored as comment lines, which Mermaid (and every other Mermaid tool)
// ignores:
//
//   %% link: Team --> Faster delivery | supports
//
// `---` is a plain line, `-->` an arrow to the second idea and `<-->` arrows
// both ways; the `| label` part is optional. Ideas are named by their text as
// shown (Markdown markers removed). This app draws the links into the rendered
// SVG, in the editor and in SVG/PNG exports; other tools show the mindmap
// without them.

export const LINK_KINDS = [
  { key: 'line', op: '---', symbol: '—' },
  { key: 'arrow', op: '-->', symbol: '→' },
  { key: 'both', op: '<-->', symbol: '↔' }
];

const LINK_LINE = /^\s*%%\s*link:\s*(.+?)\s+(<-->|-->|---)\s+(.+?)(?:\s+\|\s*(.*?))?\s*$/;
const UNSAFE_NAME = /\||<-->|-->|---/;

// The name a link uses for a node.
export const nodeName = (node) => displayText(node.text).replace(/\s+/g, ' ').trim();

export function readLinks(code) {
  const links = [];
  code.split('\n').forEach((line, index) => {
    const match = line.match(LINK_LINE);
    if (!match) return;
    const kind = LINK_KINDS.find((k) => k.op === match[2]).key;
    links.push({ index, from: match[1], to: match[3], kind, label: match[4] ?? '' });
  });
  return links;
}

export function formatLink({ from, to, kind, label }) {
  const { op } = LINK_KINDS.find((k) => k.key === kind) ?? LINK_KINDS[0];
  const text = label?.replace(/\s+/g, ' ').trim();
  return `%% link: ${from} ${op} ${to}${text ? ` | ${text}` : ''}`;
}

// How many nodes have each name, so ambiguous names can be refused.
function nameCounts(code) {
  const counts = new Map();
  for (const node of parseMindmap(code).nodes) {
    const name = nodeName(node);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
}

const samePair = (a, b) => (a.from === b.from && a.to === b.to) || (a.from === b.to && a.to === b.from);

export function addLink(code, link) {
  const counts = nameCounts(code);
  for (const name of [link.from, link.to]) {
    if (!name) throw new Error('An idea with no text can’t be linked.');
    if (UNSAFE_NAME.test(name)) throw new Error(`“${name}” contains | or an arrow, so it can’t be linked. Rename it first.`);
    if ((counts.get(name) ?? 0) > 1) throw new Error(`More than one idea is called “${name}”. Rename one so the link knows which to use.`);
  }
  if (link.from === link.to) throw new Error('An idea can’t be linked to itself.');
  if (readLinks(code).some((existing) => samePair(existing, link))) throw new Error(`“${link.from}” and “${link.to}” are already linked.`);
  const lines = code.split('\n');
  // Append after the last non-blank line, keeping any trailing newline.
  let at = lines.length;
  while (at > 0 && !lines[at - 1].trim()) at -= 1;
  lines.splice(at, 0, formatLink({ kind: 'line', label: '', ...link }));
  return lines.join('\n');
}

function linkAt(code, index) {
  const link = readLinks(code).find((l) => l.index === index);
  if (!link) throw new Error('That link is no longer in the source.');
  return link;
}

export function updateLink(code, index, changes) {
  const lines = code.split('\n');
  lines[index] = formatLink({ ...linkAt(code, index), ...changes });
  return lines.join('\n');
}

export function removeLinks(code, predicate) {
  const remove = new Set(readLinks(code).filter(predicate).map((l) => l.index));
  return code.split('\n').filter((_, i) => !remove.has(i)).join('\n');
}

export const removeLink = (code, index) => (linkAt(code, index), removeLinks(code, (l) => l.index === index));

// Links whose ideas can't be found (e.g. renamed by typing in the source).
export function brokenLinks(code) {
  const counts = nameCounts(code);
  return readLinks(code).filter((l) => !counts.has(l.from) || !counts.has(l.to));
}

// Keep links pointing at the right ideas through an edit: links to a renamed
// idea follow the new name, and links to an idea that is gone are removed.
// Only names that were unique before the edit are tracked.
export function keepLinks(code, transform, renamed) {
  const before = nameCounts(code);
  let next = transform(code);
  const links = readLinks(next);
  if (!links.length) return next;
  if (renamed && before.get(renamed.from) === 1 && renamed.from !== renamed.to && !UNSAFE_NAME.test(renamed.to)) {
    const lines = next.split('\n');
    for (const link of links) {
      if (link.from !== renamed.from && link.to !== renamed.from) continue;
      const from = link.from === renamed.from ? renamed.to : link.from;
      const to = link.to === renamed.from ? renamed.to : link.to;
      lines[link.index] = formatLink({ ...link, from, to });
    }
    next = lines.join('\n');
  }
  const after = nameCounts(next);
  const gone = (name) => before.get(name) === 1 && !after.has(name);
  return removeLinks(next, (l) => gone(l.from) || gone(l.to));
}

// --- Drawing ------------------------------------------------------------------------

const SVG_NS = 'http://www.w3.org/2000/svg';
export const LINK_COLOUR = '#E8590C';
const SHAPE = ':scope > :is(rect, path, circle, polygon, ellipse)';
const ARROW_LENGTH = 9;
const ARROW_HALF_WIDTH = 4.5;

function make(doc, tag, attributes) {
  const element = doc.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

// A node's box in the coordinates of `space` (the group holding the nodes).
function boxOf(element, toSpace) {
  const shape = element.querySelector(SHAPE) ?? element;
  const matrix = shape.getCTM?.();
  if (!matrix) return null;
  const local = shape.getBBox();
  const m = toSpace.multiply(matrix);
  const points = [[local.x, local.y], [local.x + local.width, local.y], [local.x, local.y + local.height], [local.x + local.width, local.y + local.height]]
    .map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, hw: (maxX - minX) / 2, hh: (maxY - minY) / 2 };
}

// Where the line from the box centre towards (x, y) leaves the box.
function exitPoint(box, x, y, gap) {
  const dx = x - box.cx;
  const dy = y - box.cy;
  const scale = Math.min(dx ? (box.hw + gap) / Math.abs(dx) : Infinity, dy ? (box.hh + gap) / Math.abs(dy) : Infinity);
  return Number.isFinite(scale) ? { x: box.cx + dx * scale, y: box.cy + dy * scale } : { x: box.cx, y: box.cy };
}

function arrowHead(tip, from) {
  const length = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
  const ux = (tip.x - from.x) / length;
  const uy = (tip.y - from.y) / length;
  const bx = tip.x - ux * ARROW_LENGTH;
  const by = tip.y - uy * ARROW_LENGTH;
  return `M${tip.x},${tip.y} L${bx - uy * ARROW_HALF_WIDTH},${by + ux * ARROW_HALF_WIDTH} L${bx + uy * ARROW_HALF_WIDTH},${by - ux * ARROW_HALF_WIDTH} Z`;
}

const round = (n) => Math.round(n * 10) / 10;

// The curve's control point for a bend (positive bends to the left of a→b).
function controlFor(a, b, bend) {
  const length = Math.hypot(b.cx - a.cx, b.cy - a.cy) || 1;
  return {
    x: (a.cx + b.cx) / 2 - ((b.cy - a.cy) / length) * bend,
    y: (a.cy + b.cy) / 2 + ((b.cx - a.cx) / length) * bend
  };
}

// How much of the curve a→b (via control) passes under other ideas.
function overlap(a, b, control, others) {
  let hits = 0;
  for (let i = 1; i < 24; i += 1) {
    const t = i / 24;
    const x = (1 - t) ** 2 * a.cx + 2 * (1 - t) * t * control.x + t ** 2 * b.cx;
    const y = (1 - t) ** 2 * a.cy + 2 * (1 - t) * t * control.y + t ** 2 * b.cy;
    if (others.some((o) => Math.abs(x - o.cx) <= o.hw + 6 && Math.abs(y - o.cy) <= o.hh + 6)) hits += 1;
  }
  return hits;
}

// A gentle curve, so links read differently from the outline's branches,
// bent whichever way (and however far) passes under the fewest other ideas.
function bestControl(a, b, others) {
  const length = Math.hypot(b.cx - a.cx, b.cy - a.cy) || 1;
  const bend = Math.min(80, length * 0.18);
  let best = null;
  for (const factor of [1, -1, 2, -2, 3, -3]) {
    const control = controlFor(a, b, bend * factor);
    const hits = overlap(a, b, control, others);
    if (!best || hits < best.hits) best = { control, hits };
    if (!hits) break;
  }
  return best.control;
}

/**
 * Draw the source's cross-links into a rendered mindmap SVG (which must be in
 * the document, so it can be measured). Replaces links drawn earlier. With
 * `interactive`, each link gets a wide invisible stroke for right-clicking.
 */
export function drawMindmapLinks(svg, code, { interactive = false, signature = '' } = {}) {
  svg.querySelectorAll('g.mindmap-links').forEach((group) => group.remove());
  const nodesGroup = svg.querySelector('g.nodes');
  const space = nodesGroup?.parentNode;
  const spaceMatrix = space?.getCTM?.();
  if (!nodesGroup || !spaceMatrix) return;
  const doc = svg.ownerDocument;
  // Under the ideas (so lines tuck behind them), above the branches.
  const group = make(doc, 'g', { class: 'mindmap-links', 'data-signature': signature });
  space.insertBefore(group, nodesGroup);

  const links = readLinks(code);
  if (!links.length) return;
  const { nodes } = parseMindmap(code);
  const elements = new Map();
  for (const element of nodesGroup.querySelectorAll(':scope > .mindmap-node')) {
    const node = nodes[Number(element.id.match(/node_(\d+)$/)?.[1])];
    const name = node && nodeName(node);
    if (name && !elements.has(name)) elements.set(name, element);
  }
  const toSpace = spaceMatrix.inverse();
  const boxes = new Map([...new Set(elements.values())].map((element) => [element, boxOf(element, toSpace)]));
  // Every idea, including ones with duplicate names, counts as an obstacle.
  const obstacles = [...nodesGroup.querySelectorAll(':scope > .mindmap-node')].map((element) => boxes.get(element) ?? boxOf(element, toSpace)).filter(Boolean);
  const font = getComputedStyle(svg).fontFamily || '"trebuchet ms", verdana, arial, sans-serif';

  for (const link of links) {
    const fromElement = elements.get(link.from);
    const toElement = elements.get(link.to);
    if (!fromElement || !toElement) continue;
    const a = boxes.get(fromElement);
    const b = boxes.get(toElement);
    if (!a || !b) continue;
    const control = bestControl(a, b, obstacles.filter((o) => o !== a && o !== b));
    const start = exitPoint(a, control.x, control.y, link.kind === 'both' ? 3 : 1);
    const end = exitPoint(b, control.x, control.y, link.kind === 'line' ? 1 : 3);
    const d = `M${round(start.x)},${round(start.y)} Q${round(control.x)},${round(control.y)} ${round(end.x)},${round(end.y)}`;

    const item = make(doc, 'g', { class: 'mindmap-link', 'data-line': link.index });
    const title = make(doc, 'title', {});
    title.textContent = `${link.from} ${LINK_KINDS.find((k) => k.key === link.kind).symbol} ${link.to}${link.label ? `: ${link.label}` : ''}`;
    item.append(title);
    if (interactive) {
      item.append(make(doc, 'path', { class: 'mindmap-link-hit', d, fill: 'none', stroke: 'transparent', 'stroke-width': 14, 'pointer-events': 'stroke' }));
    }
    item.append(make(doc, 'path', {
      class: 'mindmap-link-line', d, fill: 'none', stroke: LINK_COLOUR, 'stroke-width': 1.75,
      'stroke-dasharray': '6 4', 'stroke-linecap': 'round', 'pointer-events': 'none'
    }));
    const head = { fill: LINK_COLOUR, 'pointer-events': 'none', class: 'mindmap-link-head' };
    if (link.kind !== 'line') item.append(make(doc, 'path', { ...head, d: arrowHead(end, control) }));
    if (link.kind === 'both') item.append(make(doc, 'path', { ...head, d: arrowHead(start, control) }));
    if (link.label) {
      // Midpoint of the curve.
      const x = 0.25 * start.x + 0.5 * control.x + 0.25 * end.x;
      const y = 0.25 * start.y + 0.5 * control.y + 0.25 * end.y;
      const text = make(doc, 'text', {
        x: round(x), y: round(y), 'text-anchor': 'middle', 'dominant-baseline': 'central',
        'font-size': 12, 'font-family': font, fill: '#333333',
        stroke: '#ffffff', 'stroke-width': 4, 'stroke-linejoin': 'round', 'paint-order': 'stroke',
        'pointer-events': interactive ? 'all' : 'none', class: 'mindmap-link-label'
      });
      text.textContent = link.label;
      item.append(text);
    }
    group.append(item);
  }
}

// A cheap fingerprint of the source, so a redraw is skipped when the links
// drawn in the current SVG already match it.
function fingerprint(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return `${text.length}:${hash}`;
}

/** Keep the editor canvas's mindmap showing the source's cross-links. */
export function useMindmapLinks(hostRef, code) {
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !isMindmap(code)) return undefined;
    const signature = fingerprint(code);
    // Visimer replaces the SVG on every render; draw into each new one.
    const sync = () => {
      const svg = host.querySelector('g.nodes > .mindmap-node')?.ownerSVGElement;
      if (!svg || svg.querySelector('g.mindmap-links')?.getAttribute('data-signature') === signature) return;
      drawMindmapLinks(svg, code, { interactive: true, signature });
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(host, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [hostRef, code]);
}
