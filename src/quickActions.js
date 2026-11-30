// The quick-action bar shown when a diagram element is clicked: the element's
// right-click actions as icon buttons. Icons are chosen from each action's
// label, actions sharing an icon become one button with a dropdown (all the
// "Add…" items under +, say), and ⋯ opens the full right-click menu.
//
// Icons are from Lucide (https://lucide.dev, ISC licence), as used by Visimer.

const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  pencil: svg('<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>'),
  plus: svg('<path d="M5 12h14"/><path d="M12 5v14"/>'),
  link: svg('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'),
  shapes: svg('<path d="M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z"/><rect x="3" y="14" width="7" height="7" rx="1"/><circle cx="17.5" cy="17.5" r="3.5"/>'),
  palette: svg('<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>'),
  status: svg('<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/>'),
  number: svg('<line x1="4" x2="20" y1="9" y2="9"/><line x1="4" x2="20" y1="15" y2="15"/><line x1="10" x2="8" y1="3" y2="21"/><line x1="16" x2="14" y1="3" y2="21"/>'),
  tag: svg('<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>'),
  user: svg('<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>'),
  image: svg('<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>'),
  group: svg('<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>'),
  move: svg('<path d="m21 16-4 4-4-4"/><path d="M17 20V4"/><path d="m3 8 4-4 4 4"/><path d="M7 4v16"/>'),
  reverse: svg('<path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/>'),
  copy: svg('<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>'),
  trash: svg('<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>'),
  more: svg('<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>'),
  caret: svg('<path d="m6 9 6 6 6-6"/>')
};

// First match wins. [icon, title for a grouped button, label pattern]
const RULES = [
  ['trash', 'Delete', /^(delete|remove|replace with space)/i],
  ['link', 'Connect', /^(connect|link to|relate|add relationship|add transition|merge into|send message|add flow (in|out))/i],
  ['plus', 'Add', /^(add|new|start branch)/i],
  ['pencil', 'Edit', /^(edit|rename|set position|custom id)/i],
  ['shapes', 'Shape and type', /^(shape|type|kind|shown as)\b/i],
  ['palette', 'Colour and style', /(colour|color|style|class name|outline)/i],
  ['status', 'Status', /^(status|priority|risk|score|verification|critical)\b/i],
  ['number', 'Value', /^(set value|set amount|edit values|size|width|value|amount)/i],
  ['tag', 'Tag', /^(tag|ticket|label)\b/i],
  ['user', 'People', /^(people|assign|person)/i],
  ['image', 'Icon', /^icon\b/i],
  ['group', 'Group', /^(group|move to|section|columns?)\b/i],
  ['move', 'Move', /^(move|up\b|down\b|earlier|later)/i],
  ['reverse', 'Reverse', /^(reverse|both ways|arrows)/i],
  ['copy', 'Duplicate', /^duplicate/i]
];

// Toolbar order, whatever order the menu uses.
const ORDER = ['pencil', 'plus', 'link', 'shapes', 'palette', 'status', 'number', 'tag', 'user', 'image', 'group', 'move', 'reverse', 'copy', 'trash'];
const MAX_BUTTONS = 7;

const iconFor = (item) => (item.icon ? RULES.find(([icon]) => icon === item.icon) : RULES.find(([, , pattern]) => pattern.test(item.label)));

/**
 * The element the bar sits over: the clicked shape, or for a clicked label the
 * group around it (and the node shape next to it) while that stays small.
 */
export function anchorElement(target, svg) {
  const limit = svg.getBoundingClientRect();
  const small = (element) => {
    const rect = element.getBoundingClientRect();
    return rect.width * rect.height <= limit.width * limit.height * 0.15;
  };
  let anchor = target.closest('text, foreignObject') ? target.closest('g') ?? target : target;
  if (anchor === svg || !small(anchor)) anchor = target;
  for (let parent = anchor.parentElement, step = 0; parent && parent !== svg && step < 3; parent = parent.parentElement, step += 1) {
    const own = anchor.getBoundingClientRect();
    const rect = parent.getBoundingClientRect();
    if (!small(parent) || rect.width * rect.height > Math.max(own.width * own.height, 1) * 4) break;
    anchor = parent;
  }
  return anchor;
}

/**
 * The element part of a right-click menu: the items before the diagram-wide
 * ones (marked `background`). Null when the menu is for the background, or
 * didn't start with the element's heading (e.g. "couldn't be matched").
 */
export function elementItems(items) {
  if (!items?.length || !items[0].heading || items[0].background) return null;
  const end = items.findIndex((item) => item.background);
  const part = items.slice(1, end < 0 ? undefined : end);
  while (part.at(-1)?.separator) part.pop();
  return { title: items[0].heading, items: part };
}

/**
 * Toolbar buttons for an element's items:
 *   { icon, title, onSelect }            one action
 *   { icon, title, items }               a dropdown (a submenu, or several
 *                                        actions that share an icon)
 */
export function quickButtons(items) {
  const groups = new Map();
  for (const item of items) {
    if (item.separator || item.heading || item.disabled) continue;
    const rule = iconFor(item);
    if (!rule) continue;
    const [icon, groupTitle] = rule;
    if (!groups.has(icon)) groups.set(icon, { icon, groupTitle, items: [] });
    groups.get(icon).items.push(item);
  }
  return ORDER.filter((icon) => groups.has(icon)).slice(0, MAX_BUTTONS).map((icon) => {
    const { groupTitle, items: list } = groups.get(icon);
    if (list.length > 1) return { icon, title: groupTitle, items: list, danger: icon === 'trash' };
    const [item] = list;
    const title = item.label.replace(/…$/, '');
    return item.items
      ? { icon, title, items: item.items }
      : { icon, title, onSelect: item.onSelect, danger: icon === 'trash' };
  });
}
