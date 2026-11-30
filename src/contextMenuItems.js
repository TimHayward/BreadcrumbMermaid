import { detectDiagramType } from '@visimer/core';
import { firstStatement } from './sourceUtils.js';
import { mindmapMenuItems } from './mindmapMenu.js';
import { quadrantMenuItems } from './quadrantMenu.js';
import { architectureMenuItems } from './menus/architecture.js';
import { blockMenuItems } from './menus/block.js';
import { c4MenuItems } from './menus/c4.js';
import { classMenuItems } from './menus/classDiagram.js';
import { erMenuItems } from './menus/er.js';
import { flowchartMenuItems } from './menus/flowchart.js';
import { ganttDoubleClick, ganttMenuItems } from './menus/gantt.js';
import { gitgraphMenuItems } from './menus/gitgraph.js';
import { journeyMenuItems } from './menus/journey.js';
import { kanbanMenuItems } from './menus/kanban.js';
import { packetMenuItems } from './menus/packet.js';
import { pieMenuItems } from './menus/pie.js';
import { radarMenuItems } from './menus/radar.js';
import { requirementMenuItems } from './menus/requirement.js';
import { sankeyMenuItems } from './menus/sankey.js';
import { sequenceMenuItems } from './menus/sequence.js';
import { stateMenuItems } from './menus/state.js';
import { timelineMenuItems } from './menus/timeline.js';
import { treemapMenuItems } from './menus/treemap.js';
import { xychartMenuItems } from './menus/xychart.js';

// Right-click menu items for the canvas, chosen by diagram type (the ids are
// @visimer/core's DIAGRAM_TYPES). Returns null when the type has no menu, so
// the browser's own menu appears instead. Each type's menu is in src/menus/,
// except the quadrant chart and mindmap, which have their own modules.
//
// ctx: { code, host, target, clientX, clientY, apply, openDialog, pickTarget } (see App.jsx).
const MENUS = {
  architecture: architectureMenuItems,
  block: blockMenuItems,
  c4: c4MenuItems,
  class: classMenuItems,
  er: erMenuItems,
  flowchart: flowchartMenuItems,
  gantt: ganttMenuItems,
  gitgraph: gitgraphMenuItems,
  journey: journeyMenuItems,
  kanban: kanbanMenuItems,
  mindmap: mindmapMenuItems,
  packet: packetMenuItems,
  pie: pieMenuItems,
  quadrant: quadrantMenuItems,
  radar: radarMenuItems,
  requirement: requirementMenuItems,
  sankey: sankeyMenuItems,
  sequence: sequenceMenuItems,
  state: stateMenuItems,
  timeline: timelineMenuItems,
  treemap: treemapMenuItems,
  xychart: xychartMenuItems
};

export function contextMenuItems(ctx) {
  const type = detectDiagramType(firstStatement(ctx.code));
  const menu = type && MENUS[type.id];
  return menu ? menu(ctx) : null;
}

// Whether the canvas has a right-click menu for this source's diagram type.
export function hasContextMenu(code) {
  const type = detectDiagramType(firstStatement(code));
  return Boolean(type && MENUS[type.id]);
}

// Double-click actions that replace Visimer's in-place label editor for some
// elements. Each returns a function to run, or null to leave the double-click
// to the editor. Same ctx as the menus.
const DOUBLE_CLICKS = {
  gantt: ganttDoubleClick
};

// Visimer shows its own quick-action bar for clicked elements of these types;
// for every other type with a menu the app shows one (see QuickBar.jsx), and
// hides Visimer's, which offers only rename and delete for them.
const VISIMER_BAR = ['flowchart', 'sequence', 'class', 'state', 'er', 'pie'];

export function ownsQuickBar(code) {
  const id = detectDiagramType(firstStatement(code))?.id;
  return Boolean(id && MENUS[id] && !VISIMER_BAR.includes(id));
}

export function doubleClickAction(ctx) {
  const type = detectDiagramType(firstStatement(ctx.code));
  const handler = type && DOUBLE_CLICKS[type.id];
  return handler ? handler(ctx) : null;
}

export function doubleClickHint(code) {
  return detectDiagramType(firstStatement(code))?.id === 'gantt' ? 'Double-click a task to edit all its details.' : 'Double-click labels to edit.';
}
