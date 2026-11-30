import { askNumber, askText, configValue, diagramItems, headerIndex, lines, replaceLine, textAt, updateConfig } from './shared.js';

// Treemap: an indented outline of `"Name"` sections and `"Name": value` leaves.

const ITEM = /^(\s*)"((?:[^"\\]|\\.)*)"\s*(?::\s*([-\d.eE+]+))?\s*(:::.*)?$/;

export function parseTreemap(code) {
  const header = headerIndex(code);
  const items = [];
  lines(code).forEach((text, index) => {
    if (index <= header) return;
    const match = text.match(ITEM);
    if (!match) return;
    let parent = null;
    for (let i = items.length - 1; i >= 0; i -= 1) {
      if (items[i].indent < match[1].length) {
        parent = i;
        break;
      }
    }
    items.push({ number: items.length, index, indent: match[1].length, name: match[2], value: match[3] === undefined ? null : Number(match[3]), suffix: match[4] ?? '', parent, children: [] });
  });
  for (const item of items) if (item.parent !== null) items[item.parent].children.push(item.number);
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i];
    item.end = item.children.length ? items[item.children.at(-1)].end : item.index;
  }
  return items;
}

const format = (indent, name, value, suffix = '') => `${' '.repeat(indent)}"${name.replaceAll('"', "'")}"${value === null ? '' : `: ${value}`}${suffix ? ` ${suffix.trim()}` : ''}`;
const unit = (items) => {
  const child = items.find((i) => i.parent !== null);
  return child ? child.indent - items[child.parent].indent : 2;
};

export function treemapMenuItems(ctx) {
  const items = parseTreemap(ctx.code);
  if (!items.length) return null;
  const text = textAt(ctx.target, 'g.treemapSection, g.treemapNode');
  const group = ctx.target instanceof Element ? ctx.target.closest('g.treemapSection, g.treemapNode') : null;
  const name = group?.querySelector('.treemapSectionLabel, .treemapLabel')?.textContent.trim() ?? text;
  const item = group ? items.find((i) => i.name === name) : null;
  const typeMenu = { label: 'Treemap', background: true, items: backgroundItems(ctx, items, false) };
  if (item) return [...itemItems(ctx, items, item), { separator: true }, typeMenu];
  return backgroundItems(ctx, items, true);
}

function itemItems(ctx, items, item) {
  const { apply } = ctx;
  const isLeaf = !item.children.length;
  const step = unit(items);
  const insertAfter = (at, line) => (c) => { const list = lines(c); list.splice(at + 1, 0, line); return list.join('\n'); };
  return [
    { heading: isLeaf ? `${item.name}: ${item.value ?? '–'}` : item.name },
    { label: 'Rename…', onSelect: () => askText(ctx, { title: 'Name', value: item.name, onText: (t) => apply((c) => replaceLine(c, item.index, format(item.indent, t, item.value, item.suffix)), `Renamed to “${t}”.`) }) },
    ...(isLeaf
      ? [{ label: 'Set value…', onSelect: () => askNumber(ctx, { title: `Value of ${item.name}`, value: item.value ?? 0, min: 0, onNumber: (v) => apply((c) => replaceLine(c, item.index, format(item.indent, item.name, v, item.suffix)), `${item.name} is now ${v}.`) }) }]
      : []),
    { separator: true },
    {
      label: 'Add item inside…',
      title: isLeaf ? 'Turns this item into a group; its value moves to the new item' : undefined,
      onSelect: () => ctx.openDialog({
        title: `New item in ${item.name}`,
        fields: [{ name: 'name', label: 'Name', type: 'text', value: '' }, { name: 'value', label: 'Value', type: 'number', value: String(isLeaf ? item.value ?? 10 : 10), min: 0, step: 'any' }],
        submitLabel: 'Add',
        onSubmit: ({ name, value }) => {
          if (!name.trim()) return 'Enter a name.';
          const number = Number(value);
          if (!Number.isFinite(number) || number < 0) return 'Enter a value of 0 or more.';
          return apply((c) => {
            const base = isLeaf ? replaceLine(c, item.index, format(item.indent, item.name, null, item.suffix)) : c;
            return insertAfter(item.end, format(item.indent + step, name.trim(), number))(base);
          }, `Added ${name.trim()} to ${item.name}.`);
        }
      })
    },
    {
      label: 'Add item after…',
      onSelect: () => ctx.openDialog({
        title: `New item after ${item.name}`,
        fields: [{ name: 'name', label: 'Name', type: 'text', value: '' }, { name: 'value', label: 'Value', type: 'number', value: '10', min: 0, step: 'any' }],
        submitLabel: 'Add',
        onSubmit: ({ name, value }) => {
          if (!name.trim()) return 'Enter a name.';
          const number = Number(value);
          if (!Number.isFinite(number) || number < 0) return 'Enter a value of 0 or more.';
          return apply(insertAfter(item.end, format(item.indent, name.trim(), number)), `Added ${name.trim()}.`);
        }
      })
    },
    { separator: true },
    {
      label: item.children.length ? 'Delete with its contents' : 'Delete',
      disabled: items.length <= 1,
      onSelect: () => apply((c) => { const list = lines(c); list.splice(item.index, item.end - item.index + 1); return list.join('\n'); }, `Deleted ${item.name}.`)
    }
  ];
}

function backgroundItems(ctx, items, withHeading) {
  const { apply, code } = ctx;
  let showValues = true;
  try {
    showValues = configValue(code, 'treemap', 'showValues') ?? true;
  } catch {
    // Invalid directive.
  }
  const top = items.filter((i) => i.parent === null);
  return [
    ...(withHeading ? [{ heading: 'Treemap', background: true }] : []),
    {
      label: 'Add top-level item…',
      onSelect: () => askText(ctx, {
        title: 'New top-level item', label: 'Name', submitLabel: 'Add',
        onText: (t) => apply((c) => { const list = lines(c); list.splice((items.at(-1)?.end ?? headerIndex(c)) + 1, 0, format(top[0]?.indent ?? 0, t, 10)); return list.join('\n'); }, `Added ${t}.`)
      })
    },
    { label: 'Show values', checked: showValues !== false, onSelect: () => apply((c) => updateConfig(c, { treemap: { showValues: showValues !== false ? false : null } }), showValues !== false ? 'Values hidden.' : 'Values shown.') },
    { separator: true },
    ...diagramItems(ctx, {})
  ];
}
