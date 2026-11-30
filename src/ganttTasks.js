import { useEffect } from 'react';
import { detectDiagramType, parse } from '@visimer/core';
import { firstStatement } from './sourceUtils.js';

// Gantt task bars and the source lines they come from.
//
// @visimer/core reads any `name : text` line as a task, so a link such as
// `click a1 href "https://…"` (the colon in https:) counts as one too, and its
// canvas then pairs bars with tasks by position, which fails whenever the counts
// differ. Mermaid also draws vertical markers (`vert`) after the other bars.
// Mermaid gives each bar the id `<svg id>-<task id>`, so the app pairs them by id.

const NOT_TASKS = /^\s*(click|accTitle|accDescr)\b/;
const TAGS = ['active', 'done', 'crit', 'milestone', 'vert'];

const isGantt = (code) => detectDiagramType(firstStatement(code))?.id === 'gantt';

/** The parsed Gantt chart with only real task lines in `tasks`, or null. */
export function ganttGraph(code) {
  const graph = parse(code).gantt;
  if (!graph) return null;
  const list = code.split('\n');
  return { ...graph, tasks: graph.tasks.filter((task) => !NOT_TASKS.test(list[task.lineIndex])) };
}

/** Mermaid's id for each task: its own ID, or task1, task2… for those without one. */
export function mermaidTaskIds(tasks) {
  let count = 0;
  return tasks.map((task) => {
    const parts = task.meta.split(',').map((part) => part.trim()).filter((part) => part && !TAGS.includes(part));
    if (parts.length >= 3) return parts[0];
    count += 1;
    return `task${count}`;
  });
}

/** Tag each bar and its text with its task's entity id (data-mw-entity). */
export function tagGanttBars(svg, code) {
  const graph = ganttGraph(code);
  if (!graph || !svg.id) return;
  const ids = mermaidTaskIds(graph.tasks);
  graph.tasks.forEach((task, index) => {
    for (const suffix of ['', '-text']) {
      const element = svg.querySelector(`[id="${CSS.escape(`${svg.id}-${ids[index]}${suffix}`)}"]`);
      if (element && element.getAttribute('data-mw-entity') !== task.entityId) element.setAttribute('data-mw-entity', task.entityId);
    }
  });
}

/** Keeps the editor's Gantt bars tagged after every render. */
export function useGanttTags(hostRef, code) {
  const active = isGantt(code);
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !active) return undefined;
    const sync = () => {
      const svg = host.querySelector('rect.task')?.ownerSVGElement;
      if (svg) tagGanttBars(svg, code);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(host, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [hostRef, active, code]);
}
