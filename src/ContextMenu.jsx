import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

const EDGE = 8;
const ITEM = 'button[data-item]:not(:disabled)';

// A menu opened at a screen position, for right-clicks on the canvas.
//
// Items are any of:
//   { label, onSelect, disabled }           an action
//   { label, onSelect, checked }            an option, shown with a tick when checked
//   { label, onSelect, swatch: '#hex' }     an action shown with a colour sample
//   { label, items: [...] }                 a submenu (may nest)
//   { heading: 'Text' }                     a non-interactive caption
//   { separator: true }
//
// Closes on outside click, Escape, Tab, scroll, resize, window blur or after a
// selection. Up/Down move within a menu, Right/Enter open a submenu, Left or
// Escape close it.
export default function ContextMenu({ x, y, items, onClose }) {
  const root = useRef(null);
  const [path, setPath] = useState([]); // open submenu index at each depth
  const [position, setPosition] = useState({ left: x, top: y });

  // Keep the menu inside the window, flipping it left or up near an edge.
  useLayoutEffect(() => {
    const { width, height } = root.current.getBoundingClientRect();
    const left = x + width > window.innerWidth - EDGE ? Math.max(EDGE, x - width) : x;
    const top = y + height > window.innerHeight - EDGE ? Math.max(EDGE, window.innerHeight - EDGE - height, y - height) : y;
    setPosition({ left, top });
    root.current.querySelector(ITEM)?.focus();
  }, [x, y]);

  useEffect(() => {
    const outside = (event) => {
      if (!root.current.contains(event.target)) onClose();
    };
    const dismiss = () => onClose();
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', dismiss);
    window.addEventListener('blur', dismiss);
    window.addEventListener('wheel', dismiss, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('blur', dismiss);
      window.removeEventListener('wheel', dismiss);
    };
  }, [onClose]);

  function openSubmenu(depth, index, focus) {
    setPath((current) => [...current.slice(0, depth), index]);
    if (focus) {
      requestAnimationFrame(() => root.current?.querySelector(`[data-depth="${depth + 1}"] ${ITEM}`)?.focus());
    }
  }

  function closeSubmenu(list) {
    const depth = Number(list.dataset.depth);
    setPath((current) => current.slice(0, depth - 1));
    list.parentElement.querySelector(':scope > button[data-item]')?.focus();
  }

  function onKeyDown(event) {
    const list = event.target.closest('[role="menu"]');
    if (!list) return;
    const depth = Number(list.dataset.depth);
    const entries = [...list.querySelectorAll(`:scope > li > ${ITEM}`)];
    const index = entries.indexOf(event.target);
    if (event.key === 'Escape' || (event.key === 'ArrowLeft' && depth > 0)) {
      event.preventDefault();
      if (depth > 0) closeSubmenu(list);
      else onClose();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      entries[(index + step + entries.length) % entries.length]?.focus();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      onClose();
    }
  }

  function select(item) {
    onClose();
    item.onSelect();
  }

  return (
    <div className="context-menu" ref={root} style={position} onKeyDown={onKeyDown} onContextMenu={(e) => e.preventDefault()}>
      <MenuList items={items} depth={0} path={path} openSubmenu={openSubmenu} setPath={setPath} select={select} />
    </div>
  );
}

function MenuList({ items, depth, path, openSubmenu, setPath, select, label }) {
  const list = useRef(null);
  const [placement, setPlacement] = useState({ flip: false, shift: 0 });
  const hasChecks = items.some((item) => 'checked' in item);

  // Submenus open to the right, or to the left when there's no room, and move
  // up when they would run off the bottom of the window.
  useLayoutEffect(() => {
    if (depth === 0) return;
    const rect = list.current.getBoundingClientRect();
    const flip = rect.right > window.innerWidth - EDGE;
    const shift = Math.min(0, window.innerHeight - EDGE - rect.bottom);
    setPlacement({ flip, shift });
  }, [depth]);

  return (
    <ul
      ref={list}
      role="menu"
      aria-label={depth === 0 ? 'Diagram actions' : label}
      data-depth={depth}
      className={`menu-list ${depth === 0 ? 'context-root' : `menu-sub context-sub${placement.flip ? ' context-sub-left' : ''}`}`}
      style={depth === 0 ? undefined : { marginTop: placement.shift }}
    >
      {items.map((item, index) => {
        if (item.separator) return <li key={index} role="separator" className="menu-separator" />;
        if (item.heading) {
          return (
            <li key={index} role="presentation" className="menu-heading">
              {item.heading}
            </li>
          );
        }
        const content = (
          <>
            {hasChecks && <span aria-hidden="true" className="menu-check">{item.checked ? '✓' : ''}</span>}
            {item.swatch && <span aria-hidden="true" className="menu-swatch" style={{ background: item.swatch }} />}
            <span className="menu-label">{item.label}</span>
          </>
        );
        if (item.items) {
          const expanded = path[depth] === index;
          return (
            <li key={index} onMouseEnter={() => !item.disabled && openSubmenu(depth, index, false)}>
              <button
                type="button"
                role="menuitem"
                data-item
                aria-haspopup="menu"
                aria-expanded={expanded}
                disabled={item.disabled}
                onClick={() => openSubmenu(depth, index, true)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowRight' || event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    event.stopPropagation();
                    openSubmenu(depth, index, true);
                  }
                }}
              >
                {content}
                <span aria-hidden="true" className="menu-chevron">›</span>
              </button>
              {expanded && (
                <MenuList
                  items={item.items}
                  depth={depth + 1}
                  path={path}
                  openSubmenu={openSubmenu}
                  setPath={setPath}
                  select={select}
                  label={item.label}
                />
              )}
            </li>
          );
        }
        return (
          <li key={index} onMouseEnter={() => setPath((current) => current.slice(0, depth))}>
            <button
              type="button"
              role={'checked' in item ? 'menuitemradio' : 'menuitem'}
              aria-checked={'checked' in item ? Boolean(item.checked) : undefined}
              data-item
              disabled={item.disabled}
              title={item.title}
              onClick={() => select(item)}
            >
              {content}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
