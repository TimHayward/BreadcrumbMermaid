// Mindmap styling that matches the other diagram types.
//
// Mermaid's default theme draws flowcharts, class diagrams and so on with a
// lavender fill (#ECECFF), purple border (#9370DB) and dark text (#333), but
// gives mindmaps a separate bright palette, thick tapered branches and an
// underline on each node. This CSS (passed to Mermaid as themeCSS, so it is in
// the editor, SVG and PNG alike) brings mindmaps in line.
//
// Mindmaps have no classDef or style statements: per-node styling is done by
// adding CSS class names with `:::`, which Mermaid leaves to the host page to
// define. The classes below are the ones the context menu offers. They only
// affect mindmap nodes, and have no effect where the .mmd is rendered by other
// Mermaid tools (the diagram then falls back to Mermaid's own look).
//
// Mermaid prefixes every selector here with the diagram's #id. Selectors start
// with .nodes / .edgePaths so they outrank Mermaid's own #id .section-N rules.

const SHAPE = ':is(rect, path, circle, polygon, ellipse)';

export const BASE = { fill: '#ECECFF', border: '#9370DB', text: '#333333', rootFill: '#DCD3F9' };

// Soft fills with a matching border, used for node colours and branch colours.
export const MINDMAP_COLOURS = [
  { name: 'blue', label: 'Blue', fill: '#E1ECFF', border: '#4C7FE0' },
  { name: 'green', label: 'Green', fill: '#DFF3E6', border: '#3A9A61' },
  { name: 'amber', label: 'Amber', fill: '#FFF1D2', border: '#CF9318' },
  { name: 'red', label: 'Red', fill: '#FDE3E3', border: '#D0494F' },
  { name: 'teal', label: 'Teal', fill: '#DBF2EF', border: '#2A9486' },
  { name: 'purple', label: 'Purple', fill: '#EEE5FB', border: '#8456CF' },
  { name: 'orange', label: 'Orange', fill: '#FFE8D9', border: '#DB7134' },
  { name: 'pink', label: 'Pink', fill: '#FBE3F1', border: '#C64A93' },
  { name: 'grey', label: 'Grey', fill: '#EDEFF2', border: '#6B7280' }
];

export const MINDMAP_EMPHASIS = [
  { name: 'highlight', label: 'Highlight', description: 'Thicker border and bold text' },
  { name: 'dashed', label: 'Dashed', description: 'Dashed border, for tentative ideas' },
  { name: 'muted', label: 'Muted', description: 'Faded, for less important ideas' }
];

// The root class that switches on colour-by-branch for the whole mindmap.
export const BRANCH_COLOURS_CLASS = 'branch-colours';

// Mermaid numbers top-level branches 0-10.
const SECTIONS = Array.from({ length: 11 }, (_, i) => i);

const branchRules = SECTIONS.map((section) => {
  const colour = MINDMAP_COLOURS[section % MINDMAP_COLOURS.length];
  return `
g:has(.${BRANCH_COLOURS_CLASS}) .nodes .mindmap-node.section-${section} > ${SHAPE} { fill: ${colour.fill}; stroke: ${colour.border}; }
g:has(.${BRANCH_COLOURS_CLASS}) .edgePaths > path.section-edge-${section} { stroke: ${colour.border}; stroke-opacity: .75; }`;
}).join('');

const colourRules = MINDMAP_COLOURS.map(
  (colour) => `
.nodes .mindmap-node.${colour.name} > ${SHAPE} { fill: ${colour.fill} !important; stroke: ${colour.border} !important; }`
).join('');

export const MINDMAP_CSS = `
.nodes .mindmap-node > ${SHAPE} { fill: ${BASE.fill}; stroke: ${BASE.border}; stroke-width: 1px; }
.nodes .mindmap-node > line { stroke-width: 0; }
.nodes .mindmap-node .nodeLabel, .nodes .mindmap-node .nodeLabel p { color: ${BASE.text}; }
.nodes .mindmap-node text { fill: ${BASE.text}; }
.nodes .mindmap-node.section-root > ${SHAPE} { fill: ${BASE.rootFill}; stroke: ${BASE.border}; stroke-width: 2px; }
.nodes .mindmap-node.section-root .nodeLabel { font-weight: 600; }
.edgePaths > path.edge[class*="section-edge"] { stroke: ${BASE.border}; stroke-opacity: .6; stroke-width: 1.5px; }
.edgePaths > path.edge.edge-depth-1 { stroke-width: 2.5px; }
${branchRules}
${colourRules}
.nodes .mindmap-node.highlight > ${SHAPE} { stroke-width: 2.5px !important; }
.nodes .mindmap-node.highlight .nodeLabel { font-weight: 600; }
.nodes .mindmap-node.dashed > ${SHAPE} { stroke-dasharray: 5 3; }
.nodes .mindmap-node.muted { opacity: .5; }
`;
