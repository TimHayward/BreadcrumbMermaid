import { useEffect } from 'react';
import { detectDiagramType } from '@visimer/core';
import { firstStatement } from './sourceUtils.js';

// Link labels beside their line instead of on it.
//
// Mermaid centres each link label on its line, so the line runs through the
// text. This app can move every label to one side of its line: above or below
// (left or right, for lines that run up and down). Mermaid has no setting for
// it, so the choice is stored as a comment, which Mermaid ignores:
//
//   %% link-labels: above
//
// `above` and `left` mean the same side ("before"), as do `below` and
// `right` ("after"); the menu shows the words that suit the diagram's
// direction. Applied to the rendered SVG in the editor and in exports.

const SETTING = /^\s*%%\s*link-labels\s*:\s*(\w+)\s*$/;
const BEFORE = ['above', 'left'];
const AFTER = ['below', 'right'];
const GAP = 3; // px between the line and the label
export const LABEL_TYPES = ['flowchart', 'state', 'class', 'er'];

const typeOf = (code) => detectDiagramType(firstStatement(code))?.id;

// 'before', 'after' or null (on the line).
export function labelSide(code) {
  for (const line of code.split('\n')) {
    const value = line.match(SETTING)?.[1]?.toLowerCase();
    if (BEFORE.includes(value)) return 'before';
    if (AFTER.includes(value)) return 'after';
  }
  return null;
}

// side: 'before' | 'after' | null; word: how to write it (above, left…).
export function setLabelSide(code, word) {
  const lines = code.split('\n').filter((line) => !SETTING.test(line));
  if (word) {
    let at = lines.length;
    while (at > 0 && !lines[at - 1].trim()) at -= 1;
    lines.splice(at, 0, `%% link-labels: ${word}`);
  }
  return lines.join('\n');
}

// Screen-space centre and half-size of an element.
function screenBox(element) {
  const r = element.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, hw: r.width / 2, hh: r.height / 2 };
}

// A path's length and a function giving its points in screen space.
function pathGeometry(path) {
  const matrix = path?.getScreenCTM?.();
  let length = 0;
  try {
    length = path.getTotalLength();
  } catch {
    return null;
  }
  if (!matrix || !length) return null;
  const at = (s) => {
    const p = path.getPointAtLength(s);
    return new DOMPoint(p.x, p.y).matrixTransform(matrix);
  };
  return { path, length, at };
}

// The point on `geometry` nearest to (x, y): { s, d } plus the geometry.
function nearestOn(geometry, x, y) {
  let best = null;
  const steps = Math.max(24, Math.ceil(geometry.length / 6));
  for (let i = 0; i <= steps; i += 1) {
    const s = (geometry.length * i) / steps;
    const p = geometry.at(s);
    const d = Math.hypot(p.x - x, p.y - y);
    if (!best || d < best.d) best = { ...geometry, s, d };
  }
  return best;
}

// Points along every link line, in screen space, for collision checks; each
// remembers which line it is on.
function samplePaths(geometries) {
  const points = [];
  for (const g of geometries) {
    const steps = Math.ceil(g.length / 3);
    for (let i = 0; i <= steps; i += 1) {
      const p = g.at((g.length * i) / steps);
      points.push({ x: p.x, y: p.y, path: g.path });
    }
  }
  return points;
}

// Whether another line passes between a label's anchor on its own line (p)
// and the label's centre (x, y): then the label would look like it belongs
// to that other line.
function beyondAnotherLine(points, ownPath, p, x, y) {
  const dx = x - p.x;
  const dy = y - p.y;
  const length2 = dx * dx + dy * dy;
  if (!length2) return false;
  return points.some((q) => {
    if (q.path === ownPath) return false;
    const t = ((q.x - p.x) * dx + (q.y - p.y) * dy) / length2;
    if (t < 0.08 || t > 1) return false;
    return Math.hypot(p.x + t * dx - q.x, p.y + t * dy - q.y) < 2.5;
  });
}

// Where to try a label, nearest first: along its line (fractions of the line's
// length either side of the anchor point) and further out from the line (px).
const SLIDES = [0, 0.06, -0.06, 0.12, -0.12, 0.2, -0.2, 0.3, -0.3, 0.4, -0.4];
const EXTRAS = [0, 4, 8, 12, 18, 24, 32, 40, 50, 60, 75];
const EDGE_PAD = 2; // px of label padding allowed to touch a line
const BOX_PENALTY = 40; // a label over a node or another label counts as this many line crossings
const BEYOND_PENALTY = 60; // so does a label with another line between it and its own

// The point at length s on the path, with the unit normal pointing to the
// chosen side: "before" is up for flat lines and left for steep ones.
function normalAt(hit, s, side) {
  const p = hit.at(s);
  const a = hit.at(Math.max(0, s - 4));
  const b = hit.at(Math.min(hit.length, s + 4));
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  let nx = -dy / length;
  let ny = dx / length;
  const flat = Math.abs(dx) >= Math.abs(dy);
  if ((flat && ny > 0) || (!flat && nx > 0)) {
    nx = -nx;
    ny = -ny;
  }
  if (side === 'after') {
    nx = -nx;
    ny = -ny;
  }
  return { p, nx, ny };
}

// How many line points fall inside a label box centred at (x, y).
const crossings = (points, x, y, box) =>
  points.reduce((count, p) => count + (Math.abs(p.x - x) < box.hw && Math.abs(p.y - y) < box.hh ? 1 : 0), 0);
const overlaps = (boxes, x, y, box) =>
  boxes.reduce((count, b) => count + (Math.abs(b.x - x) < b.hw + box.hw && Math.abs(b.y - y) < b.hh + box.hh ? 1 : 0), 0);

// Each label's own line. Visimer tags labels and lines with the same entity id
// in the editor; otherwise Mermaid draws them in the same order (one label,
// possibly empty, per link). Falls back to the nearest line.
function ownPath(label, index, labels, paths) {
  const entity = label.getAttribute('data-mw-entity');
  if (entity) {
    const tagged = paths.find((p) => p.getAttribute('data-mw-entity') === entity);
    if (tagged) return tagged;
  }
  return labels.length === paths.length ? paths[index] : null;
}

/**
 * Move the link labels of a rendered diagram (in the document) to one side of
 * their lines. Idempotent: labels keep their original transform in a data
 * attribute, so this can run again on the same SVG.
 *
 * Each label goes on the chosen side of its own line, just clear of it. If a
 * line, a node or an already placed label is in the way, it tries further out,
 * then slides along its line, and otherwise takes the least crowded spot.
 * Only the text must stay clear: the box's padding (EDGE_PAD) may touch a line.
 */
export function placeEdgeLabels(svg, side) {
  const labels = [...svg.querySelectorAll('g.edgeLabels > g.edgeLabel, g.edgeLabels > g > g.edgeLabel')];
  const paths = [...svg.querySelectorAll('g.edgePaths > path')].filter((p) => !p.hasAttribute('data-mw-hit-overlay'));
  // Reset first, so measurements are of Mermaid's own positions.
  for (const label of labels) {
    if (!label.hasAttribute('data-base-transform')) label.setAttribute('data-base-transform', label.getAttribute('transform') ?? '');
    const base = label.getAttribute('data-base-transform');
    if (base) label.setAttribute('transform', base);
    else label.removeAttribute('transform');
    label.setAttribute('data-label-side', side ?? 'on');
  }
  if (!side) return;
  const geometries = paths.map(pathGeometry).filter(Boolean);
  const points = samplePaths(geometries);
  const obstacles = [...svg.querySelectorAll('g.node')].map(screenBox).filter((b) => b.hw && b.hh);

  // Biggest labels first: they are hardest to fit, and smaller ones can fit around them.
  const order = labels
    .map((label, index) => ({ label, index, box: screenBox(label) }))
    .filter(({ label, box }) => label.textContent.trim() && box.hw && box.hh)
    .sort((a, b) => b.box.hw * b.box.hh - a.box.hw * a.box.hh);
  order.forEach(({ label, index, box }) => {
    const own = pathGeometry(ownPath(label, index, labels, paths));
    const hit = own
      ? nearestOn(own, box.x, box.y)
      : geometries.map((g) => nearestOn(g, box.x, box.y)).sort((a, b) => a.d - b.d)[0];
    if (!hit || (!own && hit.d > Math.max(box.hw, box.hh) + 20)) return;

    const textBox = { hw: Math.max(1, box.hw - EDGE_PAD), hh: Math.max(1, box.hh - EDGE_PAD) };
    const search = (towards) => {
      let found = null;
      for (const slide of SLIDES) {
        const s = hit.s + slide * hit.length;
        if (s < 0 || s > hit.length) continue;
        const { p, nx, ny } = normalAt(hit, s, towards);
        const clear = box.hw * Math.abs(nx) + box.hh * Math.abs(ny) + GAP;
        for (const extra of EXTRAS) {
          const x = p.x + nx * (clear + extra);
          const y = p.y + ny * (clear + extra);
          const score = crossings(points, x, y, textBox)
            + BOX_PENALTY * overlaps(obstacles, x, y, textBox)
            + (beyondAnotherLine(points, hit.path, p, x, y) ? BEYOND_PENALTY : 0);
          if (!found || score < found.score) found = { x, y, score };
          if (!score) return found;
        }
      }
      return found;
    };
    // The chosen side, unless nowhere on it is clear and the other side is.
    let best = search(side);
    if (best.score > 0) {
      const other = search(side === 'before' ? 'after' : 'before');
      if (other.score === 0) best = other;
    }
    obstacles.push({ x: best.x, y: best.y, hw: box.hw, hh: box.hh });

    // Convert the screen offset into the label's parent coordinates.
    const toParent = label.parentNode.getScreenCTM?.()?.inverse();
    if (!toParent) return;
    const origin = new DOMPoint(box.x, box.y).matrixTransform(toParent);
    const moved = new DOMPoint(best.x, best.y).matrixTransform(toParent);
    const base = label.getAttribute('data-base-transform');
    const shift = `translate(${(moved.x - origin.x).toFixed(1)}, ${(moved.y - origin.y).toFixed(1)})`;
    label.setAttribute('transform', base ? `${shift} ${base}` : shift);
  });
}

/** Keep the editor canvas's link labels on the chosen side as it re-renders. */
export function useEdgeLabels(hostRef, code) {
  const side = LABEL_TYPES.includes(typeOf(code)) ? labelSide(code) : null;
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const wanted = side ?? 'on';
    const sync = () => {
      const svg = host.querySelector('g.edgeLabels')?.ownerSVGElement;
      if (!svg) return;
      const labels = svg.querySelectorAll('g.edgeLabel');
      if ([...labels].every((label) => label.getAttribute('data-label-side') === wanted)) return;
      placeEdgeLabels(svg, side);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(host, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [hostRef, side, code]);
}

// For exports: the decorate step, or null when labels stay on the line.
export function edgeLabelDecorator(code) {
  const side = LABEL_TYPES.includes(typeOf(code)) ? labelSide(code) : null;
  return side ? (svg) => placeEdgeLabels(svg, side) : null;
}

// --- Menu item ---------------------------------------------------------------------

/**
 * "Link labels" submenu. `vertical` is true for top-to-bottom layouts, where
 * the sides are left and right; otherwise above and below.
 */
export function labelPositionItem(ctx, vertical) {
  const side = labelSide(ctx.code);
  const [before, after] = vertical ? ['left', 'right'] : ['above', 'below'];
  const option = (value, word, label) => ({
    label, checked: side === value,
    onSelect: () => ctx.apply((c) => setLabelSide(c, word), value ? `Link labels sit ${word === 'above' || word === 'below' ? word : `to the ${word} of`} their lines.` : 'Link labels sit on their lines.')
  });
  return {
    label: 'Link labels',
    title: 'Move link text off the line so the line isn’t hidden. Shown in this app and its exports.',
    items: [
      option(null, null, 'On the line'),
      option('before', before, before === 'above' ? 'Above the line' : 'Left of the line'),
      option('after', after, after === 'below' ? 'Below the line' : 'Right of the line')
    ]
  };
}
