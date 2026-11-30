import React, { useCallback, useEffect, useRef, useState } from 'react';
import mermaid from 'mermaid';
import { MermaidWysiwyg } from '@visimer/react';
import { deleteDiagram, listDiagrams, moveDiagram, openDiagram, saveDiagram } from './api.js';
import { MERMAID_CONFIG } from './mermaidConfig.js';
import { PNG_PRESETS, renderExportSvg, svgToPng } from './exportImage.js';
import { BLANK, COMMON_TEMPLATES, OTHER_TEMPLATES, TEMPLATES } from './templates.js';
import Menu from './Menu.jsx';
import ContextMenu from './ContextMenu.jsx';
import FormDialog from './FormDialog.jsx';
import Splitter from './Splitter.jsx';
import { contextMenuItems, doubleClickAction, doubleClickHint, hasContextMenu, ownsQuickBar } from './contextMenuItems.js';
import QuickBar from './QuickBar.jsx';
import { anchorElement, elementItems, quickButtons } from './quickActions.js';
import { useQuadrantDrag } from './quadrantDrag.js';
import { useConnectDrag } from './connectDrag.js';
import { isMindmap } from './mindmapSource.js';
import { drawMindmapLinks, useMindmapLinks } from './mindmapLinks.js';
import { edgeLabelDecorator, useEdgeLabels } from './edgeLabels.js';
import { useGanttTags } from './ganttTasks.js';

const STARTER = TEMPLATES[0].code;

const MAX_IMPORT_BYTES = 1_000_000;

// Autosave. A diagram is saved shortly after each change, and before another
// diagram replaces it. A new diagram that is still exactly its template (or
// blank) and still has the default name isn't saved; editing it or giving it
// a name is. Changing the name of a saved diagram renames its file.
const AUTOSAVE_DELAY = 1000;
const DEFAULT_NAME = 'Untitled';
const NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9 _-]{0,79}$/;
const NOT_SAVED = { file: null, code: null, revision: null };

// `saved` is what is on the server: { file, code, revision }, file null if never saved.
// `baseline` is the template text a new diagram started from (null otherwise),
// and `autoName` is true while the name is one the app chose.
function needsSave({ code, name, saved, baseline, autoName }) {
  if (saved.file) return code !== saved.code || `${name.trim()}.mmd` !== saved.file;
  return !(autoName && code === baseline);
}

// "Untitled", then "Untitled 2", "Untitled 3"… avoiding existing files.
function uniqueName(name, files) {
  const taken = new Set(files.map((file) => file.toLowerCase()));
  if (!taken.has(`${name}.mmd`.toLowerCase())) return name;
  const base = name.replace(/ \d+$/, '').slice(0, 74);
  for (let n = 2; ; n += 1) {
    if (!taken.has(`${base} ${n}.mmd`.toLowerCase())) return `${base} ${n}`;
  }
}

// A name the server accepts, from an imported file's name.
const safeName = (text) =>
  text.replace(/[^a-zA-Z0-9 _-]+/g, '-').replace(/^[^a-zA-Z0-9]+/, '').slice(0, 80).trim() || 'Imported';

// Layout choices remembered per browser: whether the diagram list and the
// Mermaid source are shown, and how wide they are.
const PREFIX = 'breadcrumb-mermaid:';
const LIBRARY_WIDTH = { initial: 230, min: 160, max: 480 };
const SOURCE_WIDTH = { initial: 380, min: 200 };
const PREVIEW_MIN = 300;

function usePreference(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const stored = localStorage.getItem(PREFIX + key);
      return stored === null ? initial : JSON.parse(stored);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      // Storage unavailable; the choice just isn't remembered.
    }
  }, [key, value]);
  return [value, setValue];
}

function downloadText(text, filename, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const shortError = (error) => String(error?.message || error).replace(/\s+/g, ' ').slice(0, 240);

export default function App() {
  const [code, setCode] = useState(STARTER);
  const [name, setName] = useState(DEFAULT_NAME);
  const [saved, setSavedState] = useState(NOT_SAVED);
  const [baseline, setBaseline] = useState(STARTER);
  const [autoName, setAutoName] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  // Saves run in the background, so they read the latest document from refs.
  const savedRef = useRef(saved);
  const docRef = useRef(null);
  docRef.current = { code, name, baseline, autoName };
  const saveChain = useRef(Promise.resolve());
  const setSaved = (next) => {
    savedRef.current = next;
    setSavedState(next);
  };
  const [files, setFiles] = useState([]);
  const [status, setStatus] = useState('Save to keep this diagram on the server.');
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(null); // 'svg' | 'png' | null
  const [download, setDownload] = useState(null);
  const exportLock = useRef(false);
  const fileInput = useRef(null);
  const previewRef = useRef(null);
  const [showSource, setShowSource] = usePreference('show-source', true);
  const [showLibrary, setShowLibrary] = usePreference('show-library', true);
  const [libraryWidth, setLibraryWidth] = usePreference('library-width', LIBRARY_WIDTH.initial);
  const [sourceWidth, setSourceWidth] = usePreference('source-width', SOURCE_WIDTH.initial);
  const editorsRef = useRef(null);
  const [contextMenu, setContextMenu] = useState(null); // { x, y, items } | null
  const [quickBar, setQuickBar] = useState(null); // { title, element, buttons, items } | null
  const closeQuickBar = useCallback(() => setQuickBar(null), []);
  const pointerStart = useRef(null);
  const closeContextMenu = useCallback(() => setContextMenu(null), []);
  const [dialog, setDialog] = useState(null); // FormDialog props | null
  const codeRef = useRef(code);
  codeRef.current = code;
  const applyError = useRef(null);
  // "Click the idea to link to" mode: { prompt, onPick(target) } | null.
  const [picking, setPicking] = useState(null);

  const baseName = name || 'diagram';
  const dirty = needsSave({ code, name, saved, baseline, autoName });

  const quadrant = useQuadrantDrag(previewRef, code, setCode, setStatus);
  const connectable = useConnectDrag(previewRef, code, setCode, setStatus);
  useMindmapLinks(previewRef, code);
  useEdgeLabels(previewRef, code);
  useGanttTags(previewRef, code);

  const refreshList = () => listDiagrams().then(setFiles);

  useEffect(() => {
    refreshList().catch((error) => setStatus(error.message));
  }, []);

  useEffect(() => {
    const warn = (event) => {
      if (dirty || saving) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, saving]);

  // Save the latest document if it needs it. Throws if it can't be saved.
  async function saveLatest() {
    const doc = { ...docRef.current, saved: savedRef.current };
    if (!needsSave(doc)) return;
    let name = doc.name.trim();
    if (!NAME_PATTERN.test(name)) {
      throw new Error('Give it a name of 1–80 letters, numbers, spaces, hyphens or underscores to save it.');
    }
    let current = doc.saved;
    if (!current.file) {
      if (doc.autoName) name = uniqueName(name, await listDiagrams());
      const file = `${name}.mmd`;
      try {
        const result = await saveDiagram(file, doc.code, null);
        current = { file, code: doc.code, revision: result.revision };
      } catch (error) {
        if (error.status === 409) throw new Error(`A diagram called “${name}” already exists. Choose another name.`);
        throw error;
      }
      if (name !== doc.name) {
        docRef.current.name = name;
        setName(name);
      }
    } else {
      const file = `${name}.mmd`;
      if (file !== current.file) {
        await moveDiagram(current.file, file, current.revision);
        current = { ...current, file };
        setSaved(current);
      }
      if (doc.code !== current.code) {
        const result = await saveDiagram(current.file, doc.code, current.revision);
        current = { file: current.file, code: doc.code, revision: result.revision };
      }
    }
    setSaved(current);
    refreshList().catch(() => {});
  }

  // Saves run one at a time, in order.
  function persist() {
    const run = saveChain.current.then(async () => {
      setSaving(true);
      try {
        await saveLatest();
        setSaveError(null);
      } catch (error) {
        setSaveError(shortError(error));
        throw error;
      } finally {
        setSaving(false);
      }
    });
    saveChain.current = run.catch(() => {});
    return run;
  }
  const persistRef = useRef(persist);
  persistRef.current = persist;

  // Autosave shortly after each change.
  useEffect(() => {
    if (!dirty || busy) return undefined;
    const timer = setTimeout(() => persistRef.current().catch(() => {}), AUTOSAVE_DELAY);
    return () => clearTimeout(timer);
  }, [code, name, saved, dirty, busy]);

  // Save straight away when the tab is hidden (switched away or closing).
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden') persistRef.current().catch(() => {});
    };
    document.addEventListener('visibilitychange', flush);
    return () => document.removeEventListener('visibilitychange', flush);
  }, []);

  // Save the current diagram before another replaces it. Only asks if it
  // can't be saved.
  async function leaveCurrent() {
    try {
      await persist();
      return true;
    } catch (error) {
      return window.confirm(`“${name}” couldn’t be saved: ${shortError(error)}\n\nDiscard it and continue? Export it first if you want to keep it.`);
    }
  }

  function startDocument({ code: text, name: title, saved: onServer = NOT_SAVED, baseline: start = null, autoName: auto }) {
    setCode(text);
    setName(title);
    setSaved(onServer);
    setBaseline(start);
    setAutoName(auto);
    setSaveError(null);
    docRef.current = { code: text, name: title, baseline: start, autoName: auto };
  }

  function confirmDelete(file) {
    const title = file.slice(0, -4);
    const isOpen = file === saved.file;
    setDialog({
      id: Date.now(),
      title: `Delete “${title}”?`,
      description: isOpen
        ? 'This diagram is open. It will be deleted from the server and closed. This can’t be undone; export it first if you might need it.'
        : 'It will be deleted from the server. This can’t be undone; export it first if you might need it.',
      submitLabel: 'Delete',
      danger: true,
      onSubmit: async () => {
        setBusy(true);
        try {
          // Let any save of this diagram finish first, so it can't recreate it.
          await saveChain.current;
          await deleteDiagram(file);
          if (savedRef.current.file === file) {
            startDocument({ code: BLANK, name: DEFAULT_NAME, baseline: BLANK, autoName: true });
          }
          setStatus(`Deleted “${title}”.`);
          await refreshList().catch(() => {});
          return undefined;
        } catch (error) {
          return shortError(error);
        } finally {
          setBusy(false);
        }
      }
    });
  }

  // A menu built for the previous source would act on stale positions.
  useEffect(() => {
    setContextMenu(null);
    setQuickBar(null);
    setPicking(null);
  }, [code]);

  // While picking, the next click on the canvas goes to onPick instead of the
  // editor. onPick returns a message to keep picking (e.g. "click an idea"),
  // or nothing when it is done. Escape cancels.
  useEffect(() => {
    const host = previewRef.current;
    if (!picking || !host) return undefined;
    const block = (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const click = (event) => {
      block(event);
      if (event.button !== 0) return;
      const message = picking.onPick(event.target);
      if (message) setStatus(message);
      else setPicking(null);
    };
    const key = (event) => {
      if (event.key !== 'Escape') return;
      setPicking(null);
      setStatus(picking.cancelMessage ?? 'Cancelled.');
    };
    const events = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick'];
    events.forEach((type) => host.addEventListener(type, block, true));
    host.addEventListener('click', click, true);
    window.addEventListener('keydown', key);
    return () => {
      events.forEach((type) => host.removeEventListener(type, block, true));
      host.removeEventListener('click', click, true);
      window.removeEventListener('keydown', key);
    };
  }, [picking]);

  // What menu and double-click actions get: the source they were built from and
  // ways to change it, ask for values and pick an element.
  function canvasContext(target, clientX, clientY) {
    const host = previewRef.current;
    const source = code;
    // Menu actions transform the source the menu was built from; if it has
    // changed since (e.g. typed while a dialog was open), refuse rather than
    // edit a line that may now be something else.
    const apply = (transform, message) => {
      let error = null;
      if (codeRef.current !== source) {
        error = 'The diagram changed, so that wasn’t applied. Please try again.';
      } else {
        try {
          setCode(transform(source));
          setStatus(typeof message === 'function' ? message() : message);
        } catch (failure) {
          error = shortError(failure);
        }
      }
      if (error) {
        setStatus(error);
        applyError.current = error;
      }
      return error ?? undefined;
    };
    // A dialog stays open showing the error if its change could not be applied.
    const openDialog = (config) =>
      setDialog({
        ...config,
        id: Date.now(),
        onSubmit: (values) => {
          applyError.current = null;
          return config.onSubmit(values) || applyError.current || undefined;
        }
      });
    const pickTarget = (config) => {
      setPicking(config);
      setStatus(config.prompt);
    };
    return { code, host, target, clientX, clientY, apply, openDialog, pickTarget };
  }

  // Some elements open a dialog on double-click (such as a Gantt task); this
  // runs in the capture phase so Visimer's in-place editor doesn't also start.
  function openDoubleClick(event) {
    if (busy || picking || event.button !== 0 || event.target.closest('input, textarea, [contenteditable="true"]')) return;
    const action = doubleClickAction(canvasContext(event.target, event.clientX, event.clientY));
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    action();
  }

  // Clicking an element opens its quick-action bar (for types where Visimer
  // doesn't show one). Runs in the capture phase, before Visimer's handlers.
  function openQuickBar(event) {
    // The bar's dropdowns are rendered inside the canvas too (as .context-menu);
    // a click in one must not count as a click on the canvas, or it would close
    // the bar before a submenu such as Colour could open.
    if (event.target.closest('.quick-bar, .mw-popover, .context-menu')) return;
    const start = pointerStart.current;
    const dragged = start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4;
    const svg = event.target.closest('svg');
    if (dragged || busy || picking || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey
      || !ownsQuickBar(code) || !svg || svg.classList.contains('connect-ghost') || event.target.closest('input, textarea, [contenteditable="true"]')) {
      setQuickBar(null);
      return;
    }
    const full = contextMenuItems(canvasContext(event.target, event.clientX, event.clientY));
    const element = elementItems(full);
    const buttons = element && quickButtons(element.items);
    if (!buttons?.length) {
      setQuickBar(null);
      return;
    }
    setQuickBar({ id: Date.now(), title: element.title, element: anchorElement(event.target, svg), buttons, items: full });
  }

  // Outline the element the bar belongs to.
  useEffect(() => {
    const element = quickBar?.element;
    if (!element) return undefined;
    element.classList.add('quick-selected');
    return () => element.classList.remove('quick-selected');
  }, [quickBar]);

  // Esc closes the bar (it follows the element through panning and zooming).
  useEffect(() => {
    if (!quickBar) return undefined;
    const key = (event) => event.key === 'Escape' && setQuickBar(null);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [quickBar]);

  function openContextMenu(event) {
    setQuickBar(null);
    // Leave the browser menu for text fields (e.g. Visimer's label editor), and
    // skip events another handler has claimed, such as macOS Ctrl+click on a point.
    if (event.defaultPrevented || busy || event.target.closest('input, textarea, [contenteditable="true"]')) return;
    if (picking) {
      event.preventDefault();
      setPicking(null);
      setStatus(picking.cancelMessage ?? 'Cancelled.');
      return;
    }
    const host = previewRef.current;
    const rect = host.getBoundingClientRect();
    // A keyboard-opened menu may report no position; use the canvas centre.
    const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
    const clientX = inside ? event.clientX : rect.left + rect.width / 2;
    const clientY = inside ? event.clientY : rect.top + rect.height / 2;
    const items = contextMenuItems(canvasContext(event.target, clientX, clientY));
    if (!items?.length) return;
    event.preventDefault();
    setContextMenu({ x: clientX, y: clientY, items });
  }

  // Release the previous export's object URL when it is replaced.
  useEffect(() => () => {
    if (download) URL.revokeObjectURL(download.url);
  }, [download]);

  async function newDiagram(template) {
    setBusy(true);
    try {
      if (!(await leaveCurrent())) return;
      const text = template ? template.code : BLANK;
      startDocument({ code: text, name: DEFAULT_NAME, baseline: text, autoName: true });
      setStatus(template
        ? `New ${template.label.toLowerCase()} from template. It's saved once you edit it or give it a name.`
        : 'New blank diagram. It\'s saved once you add to it.');
    } finally {
      setBusy(false);
    }
  }

  async function open(file) {
    setBusy(true);
    try {
      if (!(await leaveCurrent())) return;
      const result = await openDiagram(file);
      startDocument({ code: result.code, name: file.slice(0, -4), saved: { file, code: result.code, revision: result.revision }, autoName: false });
      setStatus('Opened from server. Changes are saved automatically.');
    } catch (error) {
      setStatus(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function importFile(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setStatus('Import must be smaller than 1 MB.');
      return;
    }
    setBusy(true);
    try {
      const text = await file.text();
      if (!(await leaveCurrent())) return;
      startDocument({ code: text, name: safeName(file.name.replace(/\.[^.]+$/, '')), autoName: true });
      setStatus('Imported. It is saved to the server automatically.');
    } finally {
      setBusy(false);
    }
  }

  async function exportImage(kind, presetKey) {
    if (exportLock.current) return;
    if (!code.trim()) {
      setStatus('Nothing to export yet.');
      return;
    }
    exportLock.current = true;
    setExporting(kind);
    setDownload(null);
    const label = kind.toUpperCase();
    setStatus(`Preparing ${label}… Large diagrams may take a moment.`);
    try {
      const decorate = isMindmap(code) ? (svg) => drawMindmapLinks(svg, code) : edgeLabelDecorator(code) ?? undefined;
      const rendered = await renderExportSvg(mermaid, code, { decorate });
      let blob;
      let note = '';
      if (kind === 'svg') {
        blob = new Blob([rendered.svg], { type: 'image/svg+xml;charset=utf-8' });
      } else {
        const result = await svgToPng(rendered, PNG_PRESETS[presetKey]);
        blob = result.blob;
        if (result.reducedScale) {
          note = ` The diagram is very large, so it was exported at ${result.reducedScale.toFixed(1)}x.`;
        }
      }
      setDownload({ kind, url: URL.createObjectURL(blob), filename: `${baseName}.${kind}`, source: code });
      setStatus(`${label} ready. Click Download ${label} below to save the file, or Open ${label} to view it.${note}`);
    } catch (error) {
      setStatus(`${label} export failed: ${shortError(error)}`);
    } finally {
      exportLock.current = false;
      setExporting(null);
    }
  }

  // The source can grow until the preview would be narrower than PREVIEW_MIN.
  const sourceMax = () => Math.max(SOURCE_WIDTH.min, (editorsRef.current?.clientWidth ?? 1200) - PREVIEW_MIN - 16);

  // Only offer a download that still matches what is on screen.
  const showDownload = download && download.source === code && download.filename === `${baseName}.${download.kind}`;
  const downloadLabel = download?.kind.toUpperCase();

  return (
    <div className="app">
      <header>
        <button
          className="library-toggle"
          aria-pressed={showLibrary}
          aria-controls="library"
          title={showLibrary ? 'Hide the diagram list' : 'Show the diagram list'}
          onClick={() => setShowLibrary((shown) => !shown)}
        >
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <rect x="2.5" y="3.5" width="15" height="13" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path d="M7.5 3.5v13" stroke="currentColor" strokeWidth="1.5" />
            {showLibrary && <rect x="3.5" y="4.5" width="3.5" height="11" fill="currentColor" opacity=".35" />}
          </svg>
          <span className="visually-hidden">{showLibrary ? 'Hide diagram list' : 'Show diagram list'}</span>
        </button>
        <strong>Diagram library</strong>
        <span>Visimer · Mermaid · v{__APP_VERSION__}</span>
      </header>
      <div className="workspace" style={{ '--library-width': `${libraryWidth}px` }}>
        {showLibrary && <>
        <aside id="library">
          <Menu
            className="new-menu"
            label="+ New diagram"
            disabled={busy}
            items={[
              { label: 'Start from blank', onSelect: () => newDiagram(null) },
              { separator: true },
              { heading: 'Common' },
              ...COMMON_TEMPLATES.map((template) => ({ label: template.label, onSelect: () => newDiagram(template) })),
              { separator: true },
              { heading: 'More' },
              ...OTHER_TEMPLATES.map((template) => ({ label: template.label, onSelect: () => newDiagram(template) }))
            ]}
          />
          <h2>Saved diagrams</h2>
          {files.length === 0 && <p>No saved diagrams yet.</p>}
          <ul className="files">
            {files.map((file) => (
              <li key={file} className={file === saved.file ? 'current' : undefined}>
                <button className="file" disabled={busy} aria-current={file === saved.file ? 'true' : undefined} onClick={() => open(file)}>
                  {file.slice(0, -4)}
                </button>
                <button
                  className="file-delete"
                  disabled={busy}
                  aria-label={`Delete ${file.slice(0, -4)}`}
                  title={`Delete “${file.slice(0, -4)}”`}
                  onClick={() => confirmDelete(file)}
                >
                  <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                    <path d="M4 6h12M8 6V4.5h4V6M6 6l.8 10h6.4L14 6M8.7 8.5v5M11.3 8.5v5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        </aside>
        <Splitter
          className="library-splitter"
          label="Resize the diagram list"
          value={libraryWidth}
          min={LIBRARY_WIDTH.min}
          max={LIBRARY_WIDTH.max}
          initial={LIBRARY_WIDTH.initial}
          onChange={setLibraryWidth}
        />
        </>}
        <main>
          <div className="toolbar">
            <input
              aria-label="Diagram name"
              value={name}
              disabled={busy}
              onChange={(e) => {
                setName(e.target.value);
                setAutoName(false);
              }}
              onBlur={() => dirty && persist().catch(() => {})}
            />
            <span className={saveError ? 'save-state error' : 'save-state'} title={saveError ?? undefined}>
              {saveError ? 'Not saved' : saving ? 'Saving…' : dirty ? 'Unsaved changes' : saved.file ? 'Saved' : 'Not saved yet'}
            </span>
            {saveError && <button onClick={() => persist().catch(() => {})}>Retry save</button>}
            <button disabled={busy} onClick={() => fileInput.current.click()}>Import .mmd</button>
            <Menu
              label={exporting ? `Exporting ${exporting.toUpperCase()}…` : 'Export'}
              disabled={busy || exporting !== null}
              align="right"
              items={[
                { label: 'Export .mmd', onSelect: () => downloadText(code, `${baseName}.mmd`, 'text/plain;charset=utf-8') },
                { label: 'Export SVG', onSelect: () => exportImage('svg') },
                {
                  label: 'Export PNG',
                  items: Object.entries(PNG_PRESETS).map(([key, preset]) => ({
                    label: preset.label,
                    onSelect: () => exportImage('png', key)
                  }))
                }
              ]}
            />
            <button aria-pressed={!showSource} onClick={() => setShowSource((shown) => !shown)}>
              {showSource ? 'Hide source' : 'Show source'}
            </button>
            <input ref={fileInput} type="file" accept=".mmd,.txt" hidden onChange={importFile} />
          </div>
          <p role="status" className="status">{saveError ? `Not saved: ${saveError}` : status}</p>
          {showDownload && (
            <div className="export-download">
              <strong>Your {downloadLabel} is ready</strong>
              <a href={download.url} download={download.filename}>Download {downloadLabel}</a>
              <a href={download.url} target="_blank" rel="noopener noreferrer">Open {downloadLabel}</a>
              <span>{download.filename}</span>
            </div>
          )}
          <div
            ref={editorsRef}
            className={showSource ? 'editors' : 'editors source-hidden'}
            style={{ '--source-width': `${sourceWidth}px` }}
          >
            {showSource && (
              <>
                <label className="source">
                  Mermaid source
                  <textarea spellCheck="false" value={code} disabled={busy} onChange={(e) => setCode(e.target.value)} />
                </label>
                <Splitter
                  className="source-splitter"
                  label="Resize the Mermaid source"
                  value={Math.min(sourceWidth, sourceMax())}
                  min={SOURCE_WIDTH.min}
                  max={sourceMax()}
                  initial={SOURCE_WIDTH.initial}
                  onChange={setSourceWidth}
                />
              </>
            )}
            <div className={`preview${picking ? ' picking' : ''}${ownsQuickBar(code) ? ' own-quick-bar' : ''}`} ref={previewRef} onContextMenu={openContextMenu} onDoubleClickCapture={openDoubleClick}
              onPointerDownCapture={(event) => { pointerStart.current = { x: event.clientX, y: event.clientY }; }}
              onClickCapture={openQuickBar}
            >
              {code.trim() ? (
                <MermaidWysiwyg code={code} onCodeChange={setCode} mermaid={mermaid} mermaidConfig={MERMAID_CONFIG} panZoom />
              ) : (
                <p className="preview-empty">
                  {showSource
                    ? 'Type Mermaid source on the left, or choose a template from + New diagram.'
                    : 'Choose a template from + New diagram, or use Show source to type Mermaid.'}
                </p>
              )}
              {quickBar && (
                <QuickBar
                  key={quickBar.id}
                  title={quickBar.title}
                  element={quickBar.element}
                  buttons={quickBar.buttons}
                  onClose={closeQuickBar}
                  onMore={(x, y) => setContextMenu({ x, y, items: quickBar.items })}
                />
              )}
            </div>
          </div>
          <footer>
            Zoom with +/− or Ctrl/⌘ + scroll; drag empty canvas to pan. Fit restores the overview. {doubleClickHint(code)}
            {quadrant && ' Hold Ctrl (⌘ on Mac) and drag a point to move it.'}
            {connectable && ' Hold Ctrl (⌘ on Mac) and drag from one node to another to link them.'}
            {hasContextMenu(code) && ' Click a part of the diagram for quick actions, or right-click it (or the background) for all options.'}
          </footer>
          {contextMenu && <ContextMenu {...contextMenu} onClose={closeContextMenu} />}
          {dialog && <FormDialog key={dialog.id} {...dialog} onClose={() => setDialog(null)} />}
        </main>
      </div>
    </div>
  );
}
