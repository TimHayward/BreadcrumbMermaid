import { MermaidWysiwygEditor } from '@visimer/core';
import { MINDMAP_COLOURS } from '../mindmapTheme.js';
import { configValue, frontmatterEnd, readConfig, updateConfig } from '../sourceUtils.js';

// Building blocks shared by the per-diagram-type context menus in this folder.
//
// Every menu receives ctx: { code, host, target, clientX, clientY, apply,
// openDialog, pickTarget } (see App.jsx) and returns menu items. Actions call
// ctx.apply(transform, message) with a function from source to new source.

export { configValue, readConfig, updateConfig };

// --- Small helpers -----------------------------------------------------------------

export const plural = (count, noun, many = `${noun}s`) => `${count} ${count === 1 ? noun : many}`;
export const lines = (code) => code.split('\n');
export const join = (list) => list.join('\n');
export const indentOf = (line) => line.match(/^\s*/)[0];

// Soft fills with matching borders, the same palette as mindmap colours.
export const PALETTE = MINDMAP_COLOURS;

// The diagram's header line index (first line that isn't frontmatter, blank,
// comment or directive).
export function headerIndex(code) {
  const list = lines(code);
  for (let index = frontmatterEnd(list); index < list.length; index += 1) {
    const text = list[index].trim();
    if (text && !text.startsWith('%%')) return index;
  }
  return -1;
}

// Indentation for statements inside the diagram (from the first indented line).
export function bodyIndent(code, fallback = '  ') {
  const list = lines(code);
  const header = headerIndex(code);
  for (let index = header + 1; index < list.length; index += 1) {
    if (list[index].trim() && !list[index].trim().startsWith('%%')) {
      const indent = indentOf(list[index]);
      if (indent) return indent;
    }
  }
  return fallback;
}

// Index of the last non-blank, non-comment line.
export function lastContentLine(code) {
  const list = lines(code);
  for (let index = list.length - 1; index >= 0; index -= 1) {
    if (list[index].trim() && !/^\s*%%\s*link:/.test(list[index])) return index;
  }
  return list.length - 1;
}

export function replaceLine(code, index, text) {
  const list = lines(code);
  if (index < 0 || index >= list.length) throw new Error('That line is no longer in the source.');
  list[index] = text;
  return join(list);
}

export function insertLines(code, after, newLines) {
  const list = lines(code);
  list.splice(after + 1, 0, ...newLines);
  return join(list);
}

export function deleteLines(code, indexes) {
  const remove = new Set(indexes);
  return join(lines(code).filter((_, index) => !remove.has(index)));
}

// Insert at the end of the diagram body, before trailing blank lines.
export const appendLines = (code, newLines) => insertLines(code, lastContentLine(code), newLines);

// Text of the SVG text-ish element under the pointer (or its closest group).
export function textAt(target, selector = 'text, foreignObject, span, p, div') {
  const element = target instanceof Element ? target.closest(selector) : null;
  return element?.textContent.replace(/\s+/g, ' ').trim() ?? '';
}

// Mermaid ids end with the diagram's own id (e.g. "mermaid-12-Client");
// returns the part after the render prefix that matches one of `ids`.
export function idFromElement(element, ids) {
  const id = element?.id ?? '';
  return [...ids].sort((a, b) => b.length - a.length).find((candidate) => id === candidate || id.endsWith(`-${candidate}`)) ?? null;
}

// --- Dialogs -----------------------------------------------------------------------

// Ask for one line of text. onText returns an error string to keep the dialog open.
export function askText(ctx, { title, label = 'Text', value = '', description, submitLabel = 'Apply', allowEmpty = false, onText }) {
  ctx.openDialog({
    title,
    description,
    fields: [{ name: 'text', label, type: 'text', value }],
    submitLabel,
    onSubmit: ({ text }) => {
      const clean = text.trim();
      if (!clean && !allowEmpty) return `Enter ${label.toLowerCase()}.`;
      return onText(clean);
    }
  });
}

export function askNumber(ctx, { title, label = 'Value', value, min, max, step = 'any', description, onNumber }) {
  ctx.openDialog({
    title,
    description,
    fields: [{ name: 'value', label, type: 'number', value: String(value ?? ''), min, max, step }],
    onSubmit: ({ value: raw }) => {
      const number = Number(raw);
      if (raw === '' || !Number.isFinite(number)) return 'Enter a number.';
      if (min !== undefined && number < min) return `Use ${min} or more.`;
      if (max !== undefined && number > max) return `Use ${max} or less.`;
      return onNumber(number);
    }
  });
}

// Pick another element on the canvas; onElement returns a message to keep picking.
export function pick(ctx, prompt, onElement) {
  ctx.pickTarget({ prompt: `${prompt} Press Esc to cancel.`, cancelMessage: 'Cancelled.', onPick: (target) => onElement(target) ?? undefined });
}

// --- Visimer edit operations -------------------------------------------------------

// Run one or more of @visimer/core's semantic ops (flowchart, sequence, state,
// class, ER, pie, Gantt) on the source. `ops` may be a function receiving the
// ids created so far, for ops that depend on an earlier op's result.
export function runOps(code, ...ops) {
  const editor = new MermaidWysiwygEditor({ code });
  const created = [];
  for (const entry of ops) {
    const op = typeof entry === 'function' ? entry(created) : entry;
    const result = editor.dispatch(op, 'api');
    if (!result) throw new Error('That change couldn’t be made to this part of the source.');
    created.push(...(result.created ?? []));
  }
  return editor.code;
}

// The Visimer entity id of the element under the pointer, e.g. "node:A".
export const entityAt = (target) =>
  (target instanceof Element ? target.closest('[data-mw-entity]')?.getAttribute('data-mw-entity') : null) ?? null;

// --- Frontmatter title -------------------------------------------------------------

const TITLE = /^\s*title\s*:\s*(.*)$/;
const yamlString = (text) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

export function frontmatterTitle(code) {
  const list = lines(code);
  const end = frontmatterEnd(list);
  for (let index = 1; index < end - 1; index += 1) {
    const match = list[index].match(TITLE);
    if (match) {
      const raw = match[1].trim();
      if (/^".*"$/.test(raw)) return raw.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      if (/^'.*'$/.test(raw)) return raw.slice(1, -1).replace(/''/g, "'");
      return raw;
    }
  }
  return '';
}

export function setFrontmatterTitle(code, title) {
  const list = lines(code);
  const end = frontmatterEnd(list);
  const line = title ? `title: ${yamlString(title)}` : null;
  if (end) {
    const index = list.slice(0, end).findIndex((text, i) => i > 0 && TITLE.test(text));
    if (index > 0) {
      if (line) list[index] = line;
      else list.splice(index, 1);
    } else if (line) {
      list.splice(1, 0, line);
    }
    // Drop a frontmatter block left empty.
    if (list[0].trim() === '---' && list[1]?.trim() === '---') list.splice(0, 2);
    return join(list);
  }
  return line ? join(['---', line, '---', ...list]) : code;
}

// --- The "Diagram" submenu: title, theme and look ----------------------------------

const THEMES = [
  ['default', 'Default'],
  ['neutral', 'Neutral', 'Greys; good for printing'],
  ['dark', 'Dark'],
  ['forest', 'Forest', 'Greens'],
  ['base', 'Base', 'Plain; the starting point for custom colours']
];

/**
 * Items for whole-diagram settings, shared by every type.
 * options.title: { read(code), write(code, text) } for the diagram's title, or
 *   'frontmatter' to use a frontmatter `title:`; omit for types without titles.
 * options.look: offer Classic / Hand-drawn (types Mermaid can draw sketchily).
 * options.theme: false to leave out the theme submenu.
 */
export function diagramItems(ctx, { title, look = false, theme = true } = {}) {
  const { code, apply } = ctx;
  let configError = null;
  try {
    readConfig(code);
  } catch (error) {
    configError = error.message;
  }
  const titleIo = title === 'frontmatter' ? { read: frontmatterTitle, write: setFrontmatterTitle } : title;
  const items = [];
  if (titleIo) {
    const current = titleIo.read(code);
    items.push({
      label: current ? 'Edit title…' : 'Add title…',
      onSelect: () => askText(ctx, {
        title: 'Diagram title', label: 'Title', value: current, allowEmpty: true,
        description: 'Leave empty to remove the title.',
        onText: (text) => apply((c) => titleIo.write(c, text), text ? `Title set to “${text}”.` : 'Removed the title.')
      })
    });
  }
  if (theme) {
    const currentTheme = configError ? null : configValue(code, 'theme') ?? 'default';
    items.push({
      label: 'Theme',
      disabled: Boolean(configError),
      title: configError ?? undefined,
      items: THEMES.map(([value, label, description]) => ({
        label, title: description, checked: currentTheme === value,
        onSelect: () => apply((c) => updateConfig(c, { theme: value === 'default' ? null : value }), `Theme set to ${label.toLowerCase()}.`)
      }))
    });
  }
  if (look) {
    const currentLook = configError ? null : configValue(code, 'look') ?? 'classic';
    items.push({
      label: 'Look',
      disabled: Boolean(configError),
      title: configError ?? undefined,
      items: [
        { label: 'Classic', checked: currentLook !== 'handDrawn', onSelect: () => apply((c) => updateConfig(c, { look: null }), 'Classic look.') },
        { label: 'Hand-drawn', title: 'A sketched style, for drafts', checked: currentLook === 'handDrawn', onSelect: () => apply((c) => updateConfig(c, { look: 'handDrawn' }), 'Hand-drawn look.') }
      ]
    });
  }
  return items;
}

// A "Diagram ▸" submenu, for menus opened on an element.
export const diagramSubmenu = (ctx, options) => ({ label: 'Diagram', items: diagramItems(ctx, options) });

// A titled statement inside the diagram body, such as `title Project plan`.
// `quoted` writes the text in double quotes (xychart).
export function statementTitle(keyword = 'title', { quoted = false } = {}) {
  const pattern = new RegExp(`^\\s*${keyword}\\s+(.*)$`);
  const find = (code) => {
    const list = lines(code);
    const header = headerIndex(code);
    for (let index = header + 1; index < list.length; index += 1) {
      if (pattern.test(list[index])) return index;
    }
    return -1;
  };
  return {
    read(code) {
      const index = find(code);
      if (index < 0) return '';
      const raw = lines(code)[index].match(pattern)[1].trim();
      return /^".*"$/.test(raw) ? raw.slice(1, -1) : raw;
    },
    write(code, text) {
      const index = find(code);
      const value = quoted ? `"${text.replaceAll('"', "'")}"` : text;
      if (index >= 0) {
        return text ? replaceLine(code, index, `${indentOf(lines(code)[index])}${keyword} ${value}`) : deleteLines(code, [index]);
      }
      return text ? insertLines(code, headerIndex(code), [`${bodyIndent(code)}${keyword} ${value}`]) : code;
    }
  };
}

// Swatch items for a colour choice: onColour(colour | null).
export function colourItems(current, onColour, { key = 'fill' } = {}) {
  return [
    ...PALETTE.map((colour) => ({
      label: colour.label, swatch: colour.border, checked: current?.toLowerCase() === colour[key].toLowerCase(),
      onSelect: () => onColour(colour)
    })),
    { separator: true },
    { label: 'Default', checked: !current, onSelect: () => onColour(null) }
  ];
}
