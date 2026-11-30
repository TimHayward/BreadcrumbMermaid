import { BRANCH_COLOURS_CLASS, MINDMAP_COLOURS, MINDMAP_EMPHASIS } from './mindmapTheme.js';
import {
  SHAPES, addChild, addSibling, clearAllClasses, configValue, deleteBranch, deleteKeepChildren, demoteNode,
  displayText, moveNode, parseMindmap, promoteNode, readConfig, setClasses, siblingsOf, textStyle, updateConfig,
  updateNode, withTextStyle
} from './mindmapSource.js';
import { LINK_KINDS, addLink, brokenLinks, keepLinks, nodeName, readLinks, removeLink, removeLinks, updateLink } from './mindmapLinks.js';

// Right-click menu for mindmaps. On a node it offers editing, structure and
// styling for that node, with whole-mindmap settings in a submenu; on the
// background it offers the whole-mindmap settings directly.
//
// ctx: { code, host, target, clientX, clientY, apply, openDialog, pickTarget } (see App.jsx).

const COLOUR_NAMES = MINDMAP_COLOURS.map((c) => c.name);
const LAYOUTS = [
  { value: null, label: 'Radial', description: 'Ideas spread out around the root' },
  { value: 'dagre', label: 'Tree', description: 'Top-down hierarchy' }
];
const WIDTHS = [['Narrow', 120], ['Default', 200], ['Wide', 320]];
const PADDINGS = [['Compact', 5], ['Default', 10], ['Roomy', 20]];
const DEFAULT_WIDTH = 200;
const DEFAULT_PADDING = 10;

const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

export function mindmapMenuItems(ctx) {
  const { code, target, host } = ctx;
  try {
    readConfig(code);
  } catch (error) {
    ctx.configError = error.message;
  }
  const parsed = parseMindmap(code);
  if (!parsed.nodes.length) return null;

  const linkElement = target instanceof Element ? target.closest('.mindmap-link') : null;
  const link = linkElement && readLinks(code).find((l) => l.index === Number(linkElement.dataset.line));
  if (link) {
    return [...linkItems(ctx, link), { separator: true }, { label: 'Mindmap', background: true, items: mindmapItems(ctx, parsed, false) }];
  }

  const element = target instanceof Element ? target.closest('.nodes > .mindmap-node') : null;
  if (!element) return mindmapItems(ctx, parsed);

  const node = nodeForElement(host, parsed, element);
  if (!node) {
    return [
      { label: "This idea couldn't be matched to the source", disabled: true },
      { separator: true },
      ...mindmapItems(ctx, parsed)
    ];
  }
  return [
    ...nodeItems(ctx, parsed, node),
    { separator: true },
    { label: 'Mindmap', background: true, items: mindmapItems(ctx, parsed, false) }
  ];
}

// Mermaid numbers nodes in source order (node_0 is the root). Returns null if
// the canvas doesn't match the source (e.g. mid-render).
function nodeForElement(host, parsed, element) {
  const rendered = host.querySelectorAll('.nodes > .mindmap-node').length;
  const number = Number(element.id.match(/node_(\d+)$/)?.[1]);
  return rendered === parsed.nodes.length ? parsed.nodes[number] ?? null : null;
}

// --- A node --------------------------------------------------------------------------

function textDialog(ctx, { title, value = '', submitLabel, onText }) {
  ctx.openDialog({
    title,
    description: 'Use **double asterisks** for bold and _underscores_ for italic.',
    fields: [{ name: 'text', label: 'Text', type: 'text', value }],
    submitLabel,
    onSubmit: ({ text }) => (text.trim() ? onText(text.trim()) : 'Enter some text.')
  });
}

function nodeItems(ctx, parsed, node) {
  const { apply } = ctx;
  const isRoot = node.parent === null;
  const name = displayText(node.text) || 'Untitled';
  const style = textStyle(node.text);
  const colour = node.classes.find((c) => COLOUR_NAMES.includes(c)) ?? null;
  const siblings = siblingsOf(parsed, node);
  const position = siblings.indexOf(node.number);
  const parent = isRoot ? null : parsed.nodes[node.parent];
  const descendants = countDescendants(parsed, node);

  const withClasses = (fn, message) =>
    apply((current) => setClasses(current, node.number, fn(node.classes)), message);
  const toggleClass = (cls, label) => {
    const on = node.classes.includes(cls);
    withClasses((classes) => (on ? classes.filter((c) => c !== cls) : [...classes, cls]), `${on ? 'Removed' : 'Applied'} ${label.toLowerCase()} ${on ? 'from' : 'to'} ${name}.`);
  };
  const setTextStyle = (changes, message) =>
    apply((current) => updateNode(current, node.number, { text: withTextStyle(node.text, { ...style, ...changes }) }), message);

  return [
    { heading: isRoot ? `${name} (root)` : name },
    {
      label: 'Edit text…',
      onSelect: () => textDialog(ctx, {
        title: 'Edit text', value: node.text, submitLabel: 'Apply',
        onText: (text) => apply(
          (current) => keepLinks(current, (c) => updateNode(c, node.number, { text }), { from: nodeName(node), to: nodeName({ text }) }),
          `Renamed ${name} to ${displayText(text)}.`
        )
      })
    },
    {
      label: 'Add child…',
      onSelect: () => textDialog(ctx, {
        title: `New idea under “${name}”`, submitLabel: 'Add',
        onText: (text) => apply((current) => addChild(current, node.number, text), `Added ${displayText(text)} under ${name}.`)
      })
    },
    {
      label: 'Add sibling…',
      disabled: isRoot,
      onSelect: () => textDialog(ctx, {
        title: `New idea after “${name}”`, submitLabel: 'Add',
        onText: (text) => apply((current) => addSibling(current, node.number, text), `Added ${displayText(text)} after ${name}.`)
      })
    },
    { separator: true },
    ...nodeLinkItems(ctx, parsed, node),
    { separator: true },
    {
      label: 'Shape',
      items: SHAPES.map((shape) => ({
        label: shape.label,
        checked: node.shape === shape.key,
        onSelect: () => apply((current) => updateNode(current, node.number, { shape: shape.key }), `${name} is now ${shape.label.toLowerCase()}.`)
      }))
    },
    {
      label: 'Colour',
      items: [
        ...MINDMAP_COLOURS.map((c) => ({
          label: c.label, swatch: c.border, checked: colour === c.name,
          onSelect: () => withClasses((classes) => [...classes.filter((x) => !COLOUR_NAMES.includes(x)), c.name], `Coloured ${name} ${c.label.toLowerCase()}.`)
        })),
        { separator: true },
        {
          label: 'Default', checked: !colour,
          onSelect: () => withClasses((classes) => classes.filter((x) => !COLOUR_NAMES.includes(x)), `${name} uses the default colour.`)
        }
      ]
    },
    {
      label: 'Style',
      items: [
        ...MINDMAP_EMPHASIS.map((e) => ({
          label: e.label, title: e.description, checked: node.classes.includes(e.name),
          onSelect: () => toggleClass(e.name, e.label)
        })),
        { separator: true },
        { label: 'Bold text', checked: style.bold, onSelect: () => setTextStyle({ bold: !style.bold }, `${style.bold ? 'Unbolded' : 'Bolded'} ${name}.`) },
        { label: 'Italic text', checked: style.italic, onSelect: () => setTextStyle({ italic: !style.italic }, `${style.italic ? 'Removed italics from' : 'Italicised'} ${name}.`) },
        { separator: true },
        {
          label: 'Clear style',
          disabled: !node.classes.some((c) => c !== BRANCH_COLOURS_CLASS) && !style.bold && !style.italic,
          onSelect: () => apply((current) => updateNode(
            setClasses(current, node.number, node.classes.filter((c) => c === BRANCH_COLOURS_CLASS)),
            node.number,
            { text: style.plain }
          ), `Cleared the style of ${name}.`)
        }
      ]
    },
    { separator: true },
    {
      label: 'Move',
      disabled: isRoot,
      items: [
        { label: 'Up', disabled: position <= 0, onSelect: () => apply((current) => moveNode(current, node.number, -1), `Moved ${name} up.`) },
        { label: 'Down', disabled: position < 0 || position >= siblings.length - 1, onSelect: () => apply((current) => moveNode(current, node.number, 1), `Moved ${name} down.`) },
        { separator: true },
        {
          label: parent && parent.parent !== null ? `Out, next to “${displayText(parent.text)}”` : 'Out a level',
          disabled: !parent || parent.parent === null,
          onSelect: () => apply((current) => promoteNode(current, node.number), `Moved ${name} out a level.`)
        },
        {
          label: position > 0 ? `In, under “${displayText(parsed.nodes[siblings[position - 1]].text)}”` : 'In a level',
          disabled: position <= 0,
          onSelect: () => apply((current) => demoteNode(current, node.number), `Moved ${name} in a level.`)
        }
      ]
    },
    descendants
      ? {
          label: 'Delete',
          disabled: isRoot,
          items: [
            { label: `With its ${plural(descendants, 'sub-idea')}`, onSelect: () => apply((current) => keepLinks(current, (c) => deleteBranch(c, node.number)), `Deleted ${name} and ${plural(descendants, 'sub-idea')}.`) },
            { label: 'Keep its sub-ideas', onSelect: () => apply((current) => keepLinks(current, (c) => deleteKeepChildren(c, node.number)), `Deleted ${name}; its sub-ideas moved up a level.`) }
          ]
        }
      : { label: 'Delete', disabled: isRoot, onSelect: () => apply((current) => keepLinks(current, (c) => deleteBranch(c, node.number)), `Deleted ${name}.`) }
  ];
}

function nodeLinkItems(ctx, parsed, node) {
  const { code, apply, pickTarget, host } = ctx;
  const from = nodeName(node);
  const own = readLinks(code).filter((l) => l.from === from || l.to === from);
  const prompt = `Click the idea to link “${displayText(node.text)}” to, or press Esc to cancel.`;
  return [
    {
      label: 'Link to…',
      title: 'Draw a line to another idea that isn’t in this branch',
      disabled: !pickTarget,
      onSelect: () => pickTarget({
        prompt,
        cancelMessage: 'Link cancelled.',
        onPick: (target) => {
          const element = target instanceof Element ? target.closest('.nodes > .mindmap-node') : null;
          const other = element && nodeForElement(host, parsed, element);
          if (!other) return prompt;
          if (other.number === node.number) return `Pick a different idea from “${displayText(node.text)}”. ${prompt}`;
          const to = nodeName(other);
          const error = apply((current) => addLink(current, { from, to }), `Linked ${from} to ${to}. Right-click the link to label it or add an arrow.`);
          return error ? `${error} ${prompt}` : undefined;
        }
      })
    },
    ...(own.length
      ? [{
          label: own.length === 1 ? 'Remove its link' : `Remove its ${own.length} links`,
          onSelect: () => apply((current) => removeLinks(current, (l) => l.from === from || l.to === from), `Removed ${plural(own.length, 'link')} from ${from}.`)
        }]
      : [])
  ];
}

// --- A cross-link -----------------------------------------------------------------------

function linkItems(ctx, link) {
  const { apply } = ctx;
  const symbol = LINK_KINDS.find((k) => k.key === link.kind).symbol;
  const update = (changes, message) => apply((current) => updateLink(current, link.index, changes), message);
  return [
    { heading: `${link.from} ${symbol} ${link.to}` },
    {
      label: link.label ? 'Edit label…' : 'Add label…',
      onSelect: () => ctx.openDialog({
        title: 'Link label',
        description: 'Shown in the middle of the link. Leave empty for no label.',
        fields: [{ name: 'label', label: 'Label', type: 'text', value: link.label }],
        submitLabel: 'Apply',
        onSubmit: ({ label }) => {
          if (label.includes('|')) return 'A label can’t contain |.';
          return update({ label: label.trim() }, label.trim() ? `Labelled the link “${label.trim()}”.` : 'Removed the link label.');
        }
      })
    },
    {
      label: 'Ends',
      items: [
        { label: 'Plain line', checked: link.kind === 'line', onSelect: () => update({ kind: 'line' }, 'The link is now a plain line.') },
        { label: `Arrow to “${link.to}”`, checked: link.kind === 'arrow', onSelect: () => update({ kind: 'arrow' }, `The link now points to ${link.to}.`) },
        { label: `Arrow to “${link.from}”`, onSelect: () => update({ kind: 'arrow', from: link.to, to: link.from }, `The link now points to ${link.from}.`) },
        { label: 'Arrows both ways', checked: link.kind === 'both', onSelect: () => update({ kind: 'both' }, 'The link now points both ways.') }
      ]
    },
    { separator: true },
    { label: 'Remove link', onSelect: () => apply((current) => removeLink(current, link.index), `Removed the link between ${link.from} and ${link.to}.`) }
  ];
}

function countDescendants(parsed, node) {
  return node.children.reduce((sum, child) => sum + 1 + countDescendants(parsed, parsed.nodes[child]), 0);
}

// --- The whole mindmap ------------------------------------------------------------------

function mindmapItems(ctx, parsed, withHeading = true) {
  const { code, apply } = ctx;
  const root = parsed.nodes[0];
  const branchColours = root.classes.includes(BRANCH_COLOURS_CLASS);
  const configDisabled = Boolean(ctx.configError);
  const get = (section, key) => (configDisabled ? null : configValue(code, section, key));
  const layout = get('layout');
  const width = get('mindmap', 'maxNodeWidth') ?? DEFAULT_WIDTH;
  const padding = get('mindmap', 'padding') ?? DEFAULT_PADDING;
  const styled = parsed.nodes.some((n) => n.classes.some((c) => c !== BRANCH_COLOURS_CLASS));
  const setRootClasses = (classes, message) => apply((current) => setClasses(current, 0, classes), message);
  const configItem = (item) => ({ ...item, disabled: configDisabled || item.disabled, title: ctx.configError ?? item.title });

  return [
    ...(withHeading ? [{ heading: 'Mindmap', background: true }] : []),
    {
      label: 'Add main topic…',
      onSelect: () => textDialog(ctx, {
        title: 'New main topic', submitLabel: 'Add',
        onText: (text) => apply((current) => addChild(current, 0, text), `Added ${displayText(text)}.`)
      })
    },
    { separator: true },
    {
      label: 'Colours',
      items: [
        { label: 'Standard', title: 'Matches the other diagram types', checked: !branchColours, onSelect: () => setRootClasses(root.classes.filter((c) => c !== BRANCH_COLOURS_CLASS), 'Mindmap uses standard colours.') },
        { label: 'By branch', title: 'Each main topic and its ideas get their own colour', checked: branchColours, onSelect: () => setRootClasses([...root.classes, BRANCH_COLOURS_CLASS], 'Each branch now has its own colour.') }
      ]
    },
    configItem({
      label: 'Layout',
      items: LAYOUTS.map((option) => ({
        label: option.label, title: option.description, checked: layout === option.value || (!option.value && layout !== 'dagre'),
        onSelect: () => apply((current) => updateConfig(current, { layout: option.value }), `Mindmap layout is now ${option.label.toLowerCase()}.`)
      }))
    }),
    configItem({
      label: 'Text width',
      items: WIDTHS.map(([label, value]) => ({
        label: `${label} (${value}px)`, checked: width === value,
        onSelect: () => apply((current) => updateConfig(current, { mindmap: { maxNodeWidth: value === DEFAULT_WIDTH ? null : value } }), `Long text now wraps at ${value}px.`)
      }))
    }),
    configItem({
      label: 'Node padding',
      items: PADDINGS.map(([label, value]) => ({
        label, checked: padding === value,
        onSelect: () => apply((current) => updateConfig(current, { mindmap: { padding: value === DEFAULT_PADDING ? null : value } }), `Node padding is now ${label.toLowerCase()}.`)
      }))
    }),
    { separator: true },
    linksItem(ctx),
    {
      label: 'Clear all node styles',
      disabled: !styled,
      onSelect: () => apply((current) => clearAllClasses(current, [BRANCH_COLOURS_CLASS]), 'Cleared colours and styles from every idea.')
    }
  ];
}

function linksItem(ctx) {
  const { code, apply } = ctx;
  const all = readLinks(code);
  const broken = brokenLinks(code);
  const lines = new Set(broken.map((l) => l.index));
  return {
    label: 'Links',
    title: 'Lines between ideas in different branches. Right-click an idea and choose Link to… to add one.',
    items: [
      { heading: all.length ? plural(all.length, 'link') : 'No links yet' },
      {
        label: broken.length ? `Remove ${plural(broken.length, 'broken link')}` : 'No broken links',
        title: 'Links to ideas whose text no longer matches',
        disabled: !broken.length,
        onSelect: () => apply((current) => removeLinks(current, (l) => lines.has(l.index)), `Removed ${plural(broken.length, 'broken link')}.`)
      },
      {
        label: 'Remove all links',
        disabled: !all.length,
        onSelect: () => apply((current) => removeLinks(current, () => true), `Removed ${plural(all.length, 'link')}.`)
      }
    ]
  };
}
