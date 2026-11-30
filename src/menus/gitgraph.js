import {
  askText, bodyIndent, configValue, deleteLines, diagramItems, headerIndex, indentOf, insertLines, lastContentLine, lines,
  replaceLine, updateConfig
} from './shared.js';

// Git graph: a script of commit / branch / checkout / merge / cherry-pick
// statements. Commits are matched to the drawing in order: Mermaid labels each
// commit "<n>-<hash>" (or its custom id).

const OPTION = /(\w+)\s*:\s*("[^"]*"|\S+)/g;
const TYPES = [['NORMAL', 'Normal'], ['HIGHLIGHT', 'Highlight'], ['REVERSE', 'Reverse']];
const DIRECTIONS = [['LR', 'Left to right'], ['TB', 'Top to bottom'], ['BT', 'Bottom to top']];

function readOptions(text) {
  const options = {};
  for (const match of text.matchAll(OPTION)) options[match[1]] = match[2].replace(/^"|"$/g, '');
  return options;
}
const quote = (value) => `"${String(value).replaceAll('"', "'")}"`;

export function parseGitGraph(code) {
  const header = headerIndex(code);
  let main = 'main';
  try {
    main = configValue(code, 'gitGraph', 'mainBranchName') ?? 'main';
  } catch {
    // Invalid directive.
  }
  const branches = [main];
  const commits = [];
  const statements = [];
  let current = main;
  lines(code).forEach((text, index) => {
    if (index <= header) return;
    const match = text.trim().match(/^(commit|branch|checkout|switch|merge|cherry-pick)\b\s*(.*)$/);
    if (!match) return;
    const [, keyword, rest] = match;
    const name = ['branch', 'checkout', 'switch', 'merge'].includes(keyword) ? rest.split(/\s+/)[0] : null;
    const statement = { index, indent: indentOf(text), keyword, name, options: readOptions(name ? rest.slice(name.length) : rest), branch: current };
    statements.push(statement);
    if (keyword === 'branch') {
      if (!branches.includes(name)) branches.push(name);
      current = name;
    } else if (keyword === 'checkout' || keyword === 'switch') {
      current = name;
    } else {
      commits.push(statement);
    }
  });
  return { branches, commits, statements, main, header };
}

function formatStatement({ indent, keyword, name, options }) {
  const parts = [keyword];
  if (name) parts.push(name);
  for (const key of ['id', 'type', 'tag', 'parent', 'order']) {
    if (options[key] === undefined || options[key] === null || options[key] === '') continue;
    parts.push(`${key}: ${key === 'type' || key === 'order' ? options[key] : quote(options[key])}`);
  }
  return `${indent}${parts.join(' ')}`;
}

export function gitgraphMenuItems(ctx) {
  const parsed = parseGitGraph(ctx.code);
  const target = ctx.target instanceof Element ? ctx.target : null;
  const typeMenu = { label: 'Git graph', background: true, items: backgroundItems(ctx, parsed, false) };
  // Branch labels: the text is in g.branchLabel; its background rect
  // (.branchLabelBkg.labelN) sits outside it, matching .branch-labelN.
  const svg = target?.closest('svg');
  let branch = target?.closest('g.branchLabel')?.querySelector('text')?.textContent.trim() ?? null;
  const background = target?.closest('rect.branchLabelBkg');
  if (!branch && background && svg) {
    const n = [...background.classList].find((c) => /^label\d+$/.test(c))?.slice(5);
    branch = svg.querySelector(`.branch-label${n} text`)?.textContent.trim() ?? null;
  }
  if (branch && parsed.branches.includes(branch)) return [...branchItems(ctx, parsed, branch), { separator: true }, typeMenu];
  // Commits: Mermaid's key for a commit is "<n>-<hash>" (n counts from 0 in
  // source order) or its custom id; it is a class on the bullet and the label text.
  const bullet = target?.closest('.commit-bullets > *');
  const key = target?.closest('.commit-labels text, .commit-labels g')?.textContent.trim()
    ?? (bullet ? [...bullet.classList].find((c) => !/^commit(\d+|-.*)?$/.test(c)) : null);
  if (key) {
    const number = key.match(/^(\d+)-[0-9a-f]+$/)?.[1];
    const commit = number !== undefined ? parsed.commits[Number(number)] : parsed.commits.find((c) => c.options.id === key);
    if (commit) return [...commitItems(ctx, parsed, commit), { separator: true }, typeMenu];
  }
  return backgroundItems(ctx, parsed, true);
}

function commitItems(ctx, parsed, commit) {
  const { apply } = ctx;
  const position = parsed.commits.indexOf(commit);
  const what = commit.keyword === 'merge' ? `Merge of ${commit.name}` : commit.keyword === 'cherry-pick' ? 'Cherry-pick' : `Commit ${commit.options.id ?? position + 1}`;
  const setOption = (key, value, message) => apply((c) => replaceLine(c, commit.index, formatStatement({ ...commit, options: { ...commit.options, [key]: value } })), message);
  const type = commit.options.type ?? 'NORMAL';
  return [
    { heading: `${what} on ${commit.branch}` },
    {
      label: commit.options.tag ? `Tag “${commit.options.tag}”…` : 'Tag…',
      onSelect: () => askText(ctx, { title: 'Tag', label: 'Tag', value: commit.options.tag ?? '', allowEmpty: true, description: 'Such as v1.0. Leave empty for none.', onText: (t) => setOption('tag', t || null, t ? `Tagged ${t}.` : 'Removed the tag.') })
    },
    {
      label: 'Type',
      disabled: commit.keyword === 'cherry-pick',
      items: TYPES.map(([value, label]) => ({ label, checked: type === value, onSelect: () => setOption('type', value === 'NORMAL' ? null : value, `${label} commit.`) }))
    },
    {
      label: 'Custom ID…',
      disabled: commit.keyword === 'cherry-pick',
      onSelect: () => askText(ctx, {
        title: 'Commit ID', label: 'ID', value: commit.options.id ?? '', allowEmpty: true, description: 'Shown instead of the generated hash. Needed to cherry-pick it.',
        onText: (t) => (parsed.commits.some((c) => c !== commit && c.options.id === t) && t ? 'Another commit already has that ID.' : setOption('id', t || null, t ? `ID set to ${t}.` : 'Removed the custom ID.'))
      })
    },
    { separator: true },
    { label: 'Add commit after', onSelect: () => apply((c) => insertLines(c, commit.index, [`${commit.indent}commit`]), `Added a commit on ${commit.branch}.`) },
    {
      label: 'Start branch here…',
      onSelect: () => askText(ctx, {
        title: `New branch from ${commit.branch}`, label: 'Branch name', submitLabel: 'Create', description: 'It gets one commit; the rest of the graph carries on as before.',
        onText: (name) => {
          if (!/^[\w./-]+$/.test(name)) return 'Use letters, numbers, ., /, - and _ only.';
          if (parsed.branches.includes(name)) return 'There is already a branch with that name.';
          return apply((c) => insertLines(c, commit.index, [`${commit.indent}branch ${name}`, `${commit.indent}commit`, `${commit.indent}checkout ${commit.branch}`]), `Created ${name}.`);
        }
      })
    },
    { separator: true },
    { label: 'Delete', disabled: parsed.commits.length <= 1, onSelect: () => apply((c) => deleteLines(c, [commit.index]), `Deleted the ${commit.keyword === 'merge' ? 'merge' : 'commit'}.`) }
  ];
}

function branchItems(ctx, parsed, branch) {
  const { apply } = ctx;
  const indent = parsed.statements[0]?.indent ?? '  ';
  const append = (newLines) => (c) => insertLines(c, lastContentLine(c), newLines.map((l) => `${indent}${l}`));
  const isMain = branch === parsed.main;
  return [
    { heading: `${branch} (branch)` },
    { label: 'Add commit', onSelect: () => apply(append([`checkout ${branch}`, 'commit']), `Added a commit on ${branch}.`) },
    {
      label: 'Merge into',
      disabled: parsed.branches.length <= 1,
      items: parsed.branches.filter((b) => b !== branch).map((other) => ({ label: other, onSelect: () => apply(append([`checkout ${other}`, `merge ${branch}`]), `Merged ${branch} into ${other}.`) }))
    },
    {
      label: 'Rename…',
      onSelect: () => askText(ctx, {
        title: 'Branch name', value: branch,
        onText: (name) => {
          if (!/^[\w./-]+$/.test(name)) return 'Use letters, numbers, ., /, - and _ only.';
          if (parsed.branches.includes(name)) return 'There is already a branch with that name.';
          return apply((c) => {
            let next = parsed.statements.filter((s) => s.name === branch).reduce((code, s) => replaceLine(code, s.index, formatStatement({ ...s, name })), c);
            if (isMain) next = updateConfig(next, { gitGraph: { mainBranchName: name === 'main' ? null : name } });
            return next;
          }, `Renamed ${branch} to ${name}.`);
        }
      })
    }
  ];
}

function backgroundItems(ctx, parsed, withHeading) {
  const { apply, code } = ctx;
  const header = lines(code)[parsed.header] ?? 'gitGraph';
  const direction = header.match(/gitGraph\s+(LR|TB|BT)\s*:/)?.[1] ?? 'LR';
  const option = (key, fallback) => {
    try {
      return configValue(code, 'gitGraph', key) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const toggle = (key, on, labelOn, labelOff) => ({ checked: on, onSelect: () => apply((c) => updateConfig(c, { gitGraph: { [key]: on ? false : null } }), on ? labelOff : labelOn) });
  const indent = parsed.statements[0]?.indent ?? bodyIndent(code);
  return [
    ...(withHeading ? [{ heading: 'Git graph', background: true }] : []),
    { label: 'Add commit', onSelect: () => apply((c) => insertLines(c, lastContentLine(c), [`${indent}commit`]), 'Added a commit.') },
    {
      label: 'Add branch…',
      onSelect: () => askText(ctx, {
        title: 'New branch', label: 'Branch name', submitLabel: 'Create', description: 'Branches from the current end of the graph, with one commit.',
        onText: (name) => {
          if (!/^[\w./-]+$/.test(name)) return 'Use letters, numbers, ., /, - and _ only.';
          if (parsed.branches.includes(name)) return 'There is already a branch with that name.';
          return apply((c) => insertLines(c, lastContentLine(c), [`${indent}branch ${name}`, `${indent}commit`]), `Created ${name}.`);
        }
      })
    },
    { separator: true },
    {
      label: 'Direction',
      items: DIRECTIONS.map(([value, label]) => ({
        label, checked: direction === value,
        onSelect: () => apply((c) => replaceLine(c, parsed.header, `${indentOf(header)}gitGraph${value === 'LR' ? '' : ` ${value}:`}`), `Direction: ${label.toLowerCase()}.`)
      }))
    },
    { label: 'Show branch names', ...toggle('showBranches', option('showBranches', true) !== false, 'Branch names shown.', 'Branch names hidden.') },
    { label: 'Show commit labels', ...toggle('showCommitLabel', option('showCommitLabel', true) !== false, 'Commit labels shown.', 'Commit labels hidden.') },
    { label: 'Slant commit labels', ...toggle('rotateCommitLabel', option('rotateCommitLabel', true) !== false, 'Commit labels slanted.', 'Commit labels level.') },
    { separator: true },
    ...diagramItems(ctx, { title: 'frontmatter' })
  ];
}
