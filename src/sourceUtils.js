// Source helpers shared by every diagram type's context menu: finding the
// diagram header, and reading and writing the %%{init: {...}}%% directive that
// holds per-diagram Mermaid config.

const INIT = /^\s*%%\{\s*init\s*:\s*([\s\S]*)\}%%\s*$/;

// Index just after a leading YAML frontmatter block, or 0.
export function frontmatterEnd(lines) {
  if (lines[0]?.trim() !== '---') return 0;
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  return end < 0 ? lines.length : end + 1;
}

// The first line that isn't frontmatter, blank, a comment or a directive.
export function firstStatement(code) {
  const lines = code.split('\n');
  for (let index = frontmatterEnd(lines); index < lines.length; index += 1) {
    const text = lines[index].trim();
    if (text && !text.startsWith('%%')) return text;
  }
  return '';
}

function parseInit(text) {
  try {
    return JSON.parse(text);
  } catch {
    // Directives are often written with single quotes.
    return JSON.parse(text.replaceAll("'", '"'));
  }
}

// Returns { index, config }; index is -1 when there is no init directive.
export function readConfig(code) {
  const lines = code.split('\n');
  const index = lines.findIndex((line) => INIT.test(line));
  if (index < 0) return { index, config: {} };
  try {
    const config = parseInit(lines[index].match(INIT)[1].trim());
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error();
    return { index, config };
  } catch {
    throw new Error(`Line ${index + 1} has a %%{init}%% directive that isn't valid JSON, so settings can't be changed from the menu.`);
  }
}

// A value from the directive: configValue(code, 'layout') for a top-level
// key, configValue(code, 'mindmap', 'padding') for a key in a section.
export function configValue(code, section, key) {
  const { config } = readConfig(code);
  return (key === undefined ? config[section] : config[section]?.[key]) ?? null;
}

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isEmpty = (value) => value === null || value === undefined || value === '';

// Apply changes to the directive. Each entry is either a section, given as
// { section: { key: value } } and merged, or a top-level { key: value }.
// null or '' removes a key; empty sections, and an empty directive, are removed.
export function updateConfig(code, changes) {
  const lines = code.split('\n');
  const { index, config } = readConfig(code);
  for (const [name, change] of Object.entries(changes)) {
    if (isPlainObject(change)) {
      const section = { ...(isPlainObject(config[name]) ? config[name] : {}) };
      for (const [key, value] of Object.entries(change)) {
        if (isEmpty(value)) delete section[key];
        else section[key] = value;
      }
      if (Object.keys(section).length) config[name] = section;
      else delete config[name];
    } else if (isEmpty(change)) {
      delete config[name];
    } else {
      config[name] = change;
    }
  }
  const line = Object.keys(config).length ? `%%{init: ${JSON.stringify(config)}}%%` : null;
  if (index >= 0) {
    if (line) lines[index] = line;
    else lines.splice(index, 1);
  } else if (line) {
    lines.splice(frontmatterEnd(lines), 0, line);
  }
  return lines.join('\n');
}
