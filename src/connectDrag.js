import { useEffect, useRef } from 'react';
import { detectDiagramType } from '@visimer/core';
import { firstStatement } from './sourceUtils.js';
import { runOps } from './menus/shared.js';

// Hold Ctrl (⌘ on Mac) and drag from one node to another to link them.
//
// Visimer's own gesture for this is Alt (Option) + drag, which still works;
// Ctrl/⌘ + click on its own still adds to Visimer's selection. Links are
// written with the same operations as the context menus' Connect to…: a
// one-way arrow (-->) in flowcharts, a transition in state diagrams, an
// association in class diagrams and a relationship in ER diagrams.

const MIN_MOVE_PX = 4;
const TYPES = {
  flowchart: { prefix: 'node:', op: (source, target) => ({ type: 'connect', source, target, line: 'solid', arrowEnd: 'arrow' }) },
  state: { prefix: 'state:', op: (source, target) => ({ type: 'st.connect', source, target }) },
  class: { prefix: 'class:', op: (source, target) => ({ type: 'cl.connect', source, target, op: '-->' }) },
  er: { prefix: 'entity:', op: (source, target) => ({ type: 'er.connect', source, target, label: 'has' }) }
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const withModifier = (event) => event.ctrlKey || event.metaKey;

export function useConnectDrag(hostRef, code, setCode, setStatus) {
  const latest = useRef({ code, setCode, setStatus });
  latest.current = { code, setCode, setStatus };
  const type = TYPES[detectDiagramType(firstStatement(code))?.id];

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !type) return undefined;
    const entityAt = (element) => {
      const entity = element instanceof Element ? element.closest('[data-mw-entity]')?.getAttribute('data-mw-entity') : null;
      return entity?.startsWith(type.prefix) ? entity : null;
    };
    const setReady = (event) => host.classList.toggle('connect-ready', withModifier(event));
    const clearReady = () => host.classList.remove('connect-ready');

    function onPointerDown(event) {
      if (event.button !== 0 || !withModifier(event)) return;
      const source = entityAt(event.target);
      const sourceElement = source && event.target.closest('[data-mw-entity]');
      if (!source) return;
      // Keep Visimer from panning or starting its own drag. The click that
      // follows a plain Ctrl/⌘ + click (no drag) still reaches Visimer.
      event.preventDefault();
      event.stopPropagation();

      const startCode = latest.current.code;
      const box = sourceElement.getBoundingClientRect();
      const from = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      let ghost = null;
      let line = null;
      let hovered = null;

      function onMove(move) {
        if (!ghost && Math.hypot(move.clientX - event.clientX, move.clientY - event.clientY) < MIN_MOVE_PX) return;
        if (!ghost) {
          ghost = document.createElementNS(SVG_NS, 'svg');
          ghost.setAttribute('class', 'connect-ghost');
          line = document.createElementNS(SVG_NS, 'line');
          line.setAttribute('x1', from.x);
          line.setAttribute('y1', from.y);
          ghost.append(line);
          document.body.append(ghost);
          sourceElement.classList.add('connect-source');
          latest.current.setStatus('Release over another node to link them. Press Esc to cancel.');
        }
        line.setAttribute('x2', move.clientX);
        line.setAttribute('y2', move.clientY);
        const over = document.elementFromPoint(move.clientX, move.clientY)?.closest('[data-mw-entity]');
        if (over !== hovered) {
          hovered?.classList.remove('connect-target');
          hovered = over && entityAt(over) && entityAt(over) !== source ? over : null;
          hovered?.classList.add('connect-target');
        }
      }

      function finish() {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', cancel);
        window.removeEventListener('keydown', onKey, true);
        ghost?.remove();
        sourceElement.classList.remove('connect-source');
        hovered?.classList.remove('connect-target');
      }

      function onUp(up) {
        const dragged = Boolean(ghost);
        finish();
        if (!dragged) return;
        // Stop the click that follows the drag from changing Visimer's selection.
        const swallowClick = (click) => click.stopPropagation();
        window.addEventListener('click', swallowClick, true);
        setTimeout(() => window.removeEventListener('click', swallowClick, true), 0);

        const target = entityAt(document.elementFromPoint(up.clientX, up.clientY));
        const { code: current, setCode: update, setStatus: report } = latest.current;
        if (!target || target === source) {
          report('Release over another node to link them.');
          return;
        }
        if (current !== startCode) {
          report('The diagram changed during the drag, so the link was not added.');
          return;
        }
        try {
          update(runOps(current, type.op(source.slice(type.prefix.length), target.slice(type.prefix.length))));
          report(`Linked ${source.slice(type.prefix.length)} to ${target.slice(type.prefix.length)}. Right-click the link to change it.`);
        } catch (error) {
          report(error.message);
        }
      }

      function cancel() {
        finish();
      }

      function onKey(key) {
        if (key.key !== 'Escape') return;
        key.stopPropagation();
        finish();
        latest.current.setStatus('Link cancelled.');
      }

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', cancel);
      window.addEventListener('keydown', onKey, true);
    }

    // On macOS, Ctrl+click opens the context menu; don't let it over a node.
    function onContextMenu(event) {
      if (event.ctrlKey && !event.metaKey && /Mac/.test(navigator.platform) && entityAt(event.target)) event.preventDefault();
    }

    host.addEventListener('pointerdown', onPointerDown, true);
    host.addEventListener('contextmenu', onContextMenu, true);
    window.addEventListener('keydown', setReady);
    window.addEventListener('keyup', setReady);
    window.addEventListener('blur', clearReady);
    return () => {
      host.removeEventListener('pointerdown', onPointerDown, true);
      host.removeEventListener('contextmenu', onContextMenu, true);
      window.removeEventListener('keydown', setReady);
      window.removeEventListener('keyup', setReady);
      window.removeEventListener('blur', clearReady);
      clearReady();
    };
  }, [hostRef, type]);

  return Boolean(type);
}
