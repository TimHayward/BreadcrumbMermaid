import React, { useRef } from 'react';

// A vertical drag handle that resizes the pane to its left.
//
// value: the pane's width in px; onChange(width) is called while dragging,
// already clamped to [min, max]. Arrow keys move it 16px (Shift: 64px), Home
// and End jump to the limits, and a double-click restores `initial`.
export default function Splitter({ label, value, min, max, initial, onChange, className = '' }) {
  const drag = useRef(null);
  const clamp = (width) => Math.round(Math.min(Math.max(width, min), Math.max(min, max)));

  function pointerDown(event) {
    if (event.button !== 0) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Not an active pointer (e.g. synthetic); dragging still works while over the handle.
    }
    drag.current = { x: event.clientX, width: value };
    document.body.classList.add('resizing');
  }
  function pointerMove(event) {
    if (!drag.current) return;
    onChange(clamp(drag.current.width + event.clientX - drag.current.x));
  }
  function pointerUp() {
    drag.current = null;
    document.body.classList.remove('resizing');
  }
  function keyDown(event) {
    const step = event.shiftKey ? 64 : 16;
    const next = {
      ArrowLeft: value - step,
      ArrowRight: value + step,
      Home: min,
      End: max
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onChange(clamp(next));
  }

  return (
    <div
      className={`splitter ${className}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={Math.round(max)}
      tabIndex={0}
      title={`${label}. Drag, or use the arrow keys; double-click to reset.`}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={pointerUp}
      onPointerCancel={pointerUp}
      onLostPointerCapture={pointerUp}
      onKeyDown={keyDown}
      onDoubleClick={() => onChange(clamp(initial))}
    />
  );
}
