import React, { useEffect, useRef, useState } from 'react';
import ContextMenu from './ContextMenu.jsx';
import { ICONS } from './quickActions.js';

const GAP = 8;

// The floating bar of quick actions above a clicked diagram element. It uses
// Visimer's popover classes so it matches the bar Visimer shows for flowchart
// nodes. It follows `element` (the canvas can re-fit or pan under it) and
// closes if a re-render replaces it.
// Buttons come from quickButtons(); a dropdown opens as a menu under its button.
export default function QuickBar({ title, element, buttons, onMore, onClose }) {
  const bar = useRef(null);
  const [place, setPlace] = useState({ left: 0, top: 0, below: false, ready: false });
  const [dropdown, setDropdown] = useState(null); // { x, y, items, index }
  // The dropdown closes itself on the pointerdown that precedes a click on its
  // own button; remember it so that click doesn't open it again.
  const justClosed = useRef(null);

  // Centre above the element; keep inside the canvas and flip below when
  // there's no room above. Checked every frame while open.
  useEffect(() => {
    let frameId = 0;
    let last = '';
    const follow = () => {
      const own = bar.current;
      const container = own?.offsetParent;
      if (!element.isConnected) {
        onClose();
        return;
      }
      if (container) {
        const anchor = element.getBoundingClientRect();
        const frame = container.getBoundingClientRect();
        const top = anchor.top - frame.top - container.clientTop;
        const centre = anchor.left - frame.left - container.clientLeft + anchor.width / 2;
        const half = own.offsetWidth / 2;
        const left = Math.min(Math.max(centre, half + 4), Math.max(half + 4, container.clientWidth - half - 4));
        const below = top - GAP - own.offsetHeight < 4;
        const next = { left, top: below ? top + anchor.height + GAP : top - GAP, below, ready: true };
        const key = `${next.left},${next.top},${below}`;
        if (key !== last) {
          last = key;
          setPlace(next);
        }
      }
      frameId = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frameId);
  }, [element, onClose]);

  // Choosing anything in a dropdown also closes the bar.
  const closing = (items) => items.map((item) => (item.items
    ? { ...item, items: closing(item.items) }
    : item.onSelect ? { ...item, onSelect: () => { onClose(); item.onSelect(); } } : item));

  function open(event, items, index) {
    const recent = justClosed.current;
    if (dropdown?.index === index || (recent && recent.index === index && performance.now() - recent.time < 400)) {
      setDropdown(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setDropdown({ x: rect.left, y: rect.bottom + 4, items: closing(items), index });
  }

  return (
    <>
      <div
        ref={bar}
        className={`mw-popover quick-bar${place.below ? ' mw-popover-below' : ''}`}
        role="toolbar"
        aria-label={title}
        style={{ left: place.left, top: place.top, visibility: place.ready ? undefined : 'hidden' }}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
        }}
      >
        {buttons.map((button, index) => (
          <button
            key={button.icon}
            type="button"
            title={button.title}
            aria-label={button.title}
            aria-haspopup={button.items ? 'menu' : undefined}
            aria-expanded={button.items ? dropdown?.index === index : undefined}
            className={`mw-popover-btn${button.items ? ' has-panel' : ''}${button.danger ? ' danger' : ''}`}
            onClick={(event) => {
              if (button.items) open(event, button.items, index);
              else {
                onClose();
                button.onSelect();
              }
            }}
          >
            <span className="quick-icon" dangerouslySetInnerHTML={{ __html: ICONS[button.icon] }} />
            {button.items && <span className="mw-caret" dangerouslySetInnerHTML={{ __html: ICONS.caret }} />}
          </button>
        ))}
        <button
          type="button"
          title="More options"
          aria-label="More options"
          className="mw-popover-btn"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            onClose();
            onMore(rect.left, rect.bottom + 4);
          }}
        >
          <span className="quick-icon" dangerouslySetInnerHTML={{ __html: ICONS.more }} />
        </button>
      </div>
      {dropdown && (
        <ContextMenu
          x={dropdown.x}
          y={dropdown.y}
          items={dropdown.items}
          onClose={() => {
            justClosed.current = { index: dropdown.index, time: performance.now() };
            setDropdown(null);
          }}
        />
      )}
    </>
  );
}
