# BreadcrumbMermaid

A self-hosted diagram library for Mermaid, built on [Visimer](https://github.com/inkeep/visimer) (`@visimer/react`). Diagrams are edited as text or directly on the canvas, saved to the server as `.mmd` files, and exported as `.mmd`, SVG or PNG.

## How it fits together

| Part | What it does |
|---|---|
| `src/` | React frontend, built with Vite |
| `server.mjs` | Express server: serves the built frontend and stores diagrams in `$DATA_DIR/diagrams` |
| `Dockerfile` | Builds the frontend inside Docker, then produces the runtime image |

The API is `GET /api/diagrams`, `GET /api/diagrams/{name}.mmd`, `PUT /api/diagrams/{name}.mmd`, `DELETE /api/diagrams/{name}.mmd` and `POST /api/diagrams/{name}.mmd/move` (body `{ to, revision }`, used to rename). Saves and renames carry a revision, so a diagram changed elsewhere is not silently overwritten, and a rename never replaces another diagram.

## Saving

Diagrams save automatically, about a second after each change, and straight away when you switch to another diagram, leave the name field or switch browser tabs. The state is shown next to the name (Saved, Unsaved changes, Saving…, Not saved). **+ New diagram**, opening a saved diagram and **Import .mmd** never ask about saving.

- A new diagram that is still exactly its template (or blank) and still called "Untitled" isn't saved, so trying templates leaves nothing behind. Editing it or giving it a name saves it.
- Changing the name of a saved diagram renames its file.
- New and imported diagrams that would clash with an existing name get a number ("Untitled 2"). A name you type that's already taken is refused with a message, rather than overwriting.
- If a save fails (for example the name isn't valid, or the file was changed elsewhere), the error stays in the status line with **Retry save**, and switching away asks whether to discard the changes.

## Managing and arranging diagrams

- **Delete:** the bin button beside each saved diagram deletes it after you confirm (Cancel is focused, so Enter doesn't delete by accident). Deleting the open diagram closes it and starts a blank one.
- **Hide the diagram list:** the button at the left of the header hides or shows the **+ New diagram** and **Saved diagrams** pane.
- **Resize:** drag the edge between the diagram list and the editor, or between the Mermaid source and the canvas. With a handle focused, the arrow keys move it (Shift for bigger steps), and a double-click resets it. The canvas always keeps at least 300px.

These layout choices, and **Hide source**, are remembered per browser.

## New diagrams

**+ New diagram** offers **Start from blank** or a starter template for each diagram type the editor supports. The most used types come first under **Common**: flowchart, sequence, class, entity relationship, state, mindmap, Gantt and timeline. The rest follow alphabetically under **More**: architecture, block, C4 context, Git graph, Kanban, packet, pie, quadrant, radar, requirement, Sankey, treemap, user journey and XY chart. Templates live in `src/templates.js`, where the `COMMON` list sets which types are common and their order. ZenUML is not offered because it needs a Mermaid plugin the app does not load.

## Moving quadrant chart points

On a `quadrantChart`, hold **Ctrl** (**⌘** on Mac) and drag a point to move it. The point is kept inside the chart, its coordinates are shown in the status line while dragging, and on release the point's `[x, y]` in the source is updated to two decimal places. Anything else on the line, such as `:::class` or `radius:`, is kept. A drag without the modifier still pans the canvas as before. This is handled in `src/quadrantDrag.js`, because Visimer can relabel quadrant points but not move them.

## Linking nodes by dragging

In flowcharts, state, class and ER diagrams, hold **Ctrl** (**⌘** on Mac) and drag from one node to another to link them: a one-way arrow (`A --> B`) in a flowchart, a transition in a state diagram, an association in a class diagram and a relationship in an ER diagram. A dashed line follows the pointer, and Esc cancels. Visimer's own gesture, **Alt** (**Option**) + drag, also works, and Ctrl/⌘ + click without dragging still adds to the selection. This is in `src/connectDrag.js`.

## Link labels beside the line

Mermaid centres link labels on their line, so the line runs through the text. In flowcharts, state, class and ER diagrams, right-click the background and choose **Link labels**: **On the line** (Mermaid's default), **Above** or **Below** the line, or **Left** or **Right** of it for top-to-bottom diagrams. Each label moves sideways from its own line (matched exactly, not by distance), just far enough to clear it. If a line, a node or another label is in the way, it moves further out or slides along its line to find room; it never sits with another line between it and its own, where it would look like that line's label. Larger labels are placed first. A label goes to the other side only when there is no clear spot at all on the chosen side and the other side has one; otherwise it takes the least crowded spot on the chosen side. Only the label's thin padding may touch a line.

For crowded flowcharts, right-click the background and choose **Spacing** (compact, normal, roomy or spacious; Mermaid's `nodeSpacing` and `rankSpacing`) to give long labels more room, or shorten long labels.

Mermaid has no setting for this, so the choice is saved as a comment line, `%% link-labels: above` (or `below`, `left`, `right`), and applied by the app in the editor and in SVG and PNG exports (`src/edgeLabels.js`). Other Mermaid tools show the labels on the line.

## Canvas context menu

Every diagram type offered under **+ New diagram** has a right-click menu on the visual editor. Right-click a part of the diagram (a node, link, task, slice, commit and so on) for actions on it; right-click the background for whole-diagram actions. Menus opened on a part end with a submenu named after the diagram type, holding the background actions. Text fields such as the label editor keep the browser's normal menu. Every action edits the Mermaid source, so the result is saved and exported like a hand edit.

Actions that join two things (**Connect to…**, **Relate to…**, **Link to…**) ask you to click the second one; Esc cancels.

Most background menus end with **Theme** (default, neutral, dark, forest, base), a title where the type has one, and **Look** (classic or hand-drawn) for flowchart, class, state, ER and requirement diagrams. These are written to the `%%{init}%%` directive or to frontmatter (`title:`).

| Type | Right-click on a part | Right-click the background |
|---|---|---|
| Flowchart | Node: edit text, add connected node, connect to, duplicate, shape, fill and text colour, delete. Link: label, line (solid, thick, dotted, invisible), arrows, colour, animation, reverse, delete. Subgraph: rename | Add node, direction, link curves, spacing, link labels |
| Sequence | Participant: rename, type (actor, database, queue…), send message to, add note, delete. Message or note: edit text, arrow style, reverse, add message after, wrap in loop/alt/opt/par/critical/break/highlight, move up or down, delete | Add participant, add message, number messages |
| Class | Class: rename, add/edit/delete members, annotation (interface, abstract…), add note, relate to (inheritance, composition…), delete. Relationship: type, label, multiplicity, reverse, delete | Add class, direction |
| State | State: rename, add next state, add transition to (or to end), type (choice, fork, join), add note, group in a composite state, delete. Transition: label, reverse, delete | Add state, direction |
| Entity relationship | Entity: rename, add/edit/delete attributes, relate to, delete. Relationship: label, cardinality at each end, identifying, delete | Add entity |
| User journey | Task: rename, score (1–5), people, add task after, delete. Section: rename, add task, delete | Add section |
| Gantt | Task: edit task (see below), status (active, done, critical, milestone), add task after, delete. Section: rename, add task, delete | Add task or section, skip weekends, today line, compact rows |
| Pie | Slice: rename, set value, delete | Add slice, show values, label position |
| Quadrant | See below | See below |
| Requirement | Requirement: edit ID and text, kind, risk, verification, relate to (satisfies, verifies…), delete. Element: edit type and document reference, relate to, delete. Relationship: type, reverse, delete | Add requirement or element, direction |
| Git graph | Commit: tag, type (normal, highlight, reverse), custom ID, add commit after, start branch here, delete. Branch label: add commit, merge into, rename | Add commit or branch, direction, show branch names and commit labels, slant labels |
| C4 | Element: edit name, technology and description, type (person, system, database, container…), add relationship to, delete. Relationship label: edit, direction, both ways, reverse, delete | Add person, system, external system or database, shapes per row |
| Mindmap | See below | See below |
| Timeline | Period: rename, add event, add period after, delete. Event: edit, add event after, move, delete | Add period or section, colour each period |
| Sankey | Node: rename, add flow in or out, delete. Flow: set amount, delete | Add flow, show amounts, flow colours, node alignment |
| XY chart | Bar or line: set the clicked value, edit values, switch bar/line, delete | Add bar or line series, x-axis, y-axis, orientation, values on bars |
| Block | Block: edit text, shape, width in columns, link to, replace with space, delete. Link: label, reverse, delete | Add block or space, columns |
| Packet | Field: edit label and size, add field after, move, delete (later fields renumber to stay contiguous) | Add field, bits per row, bit numbers |
| Kanban | Card: edit text, move to column, priority, assignee, ticket, delete. Column: rename, add card, move, delete | Add column, ticket link pattern |
| Architecture | Service: rename, icon, group, connect to, delete. Connection: arrows, sides, reverse, delete. Group: rename, icon, add service, delete | Add service or group |
| Radar | Curve: edit name and values, delete. Axis label: rename, add axis after, delete | Add curve or axis, scale, grid shape, legend |
| Treemap | Item: rename, set value, add item inside or after, delete | Add top-level item, show values |

How it is built: `src/contextMenuItems.js` picks the menu from the diagram type (as detected by `@visimer/core`). Each type's menu is in `src/menus/` (the quadrant chart and mindmap have their own `…Menu.js` and `…Source.js` files in `src/`). Flowchart, sequence, class, state, ER, pie and Gantt menus use `@visimer/core`'s edit operations, which also find the clicked element (Visimer tags rendered elements with `data-mw-entity`). The other types edit their source lines directly and find the clicked element from Mermaid's SVG. Shared helpers, including the title, theme and look items, are in `src/menus/shared.js`, with `%%{init}%%` handling in `src/sourceUtils.js`.

Known limits: block diagram menus don't edit nested `block … end` groups; C4 relationships are found by their label text; Git graph actions that add commits to a branch append them to the end of the script.

### Quick actions bar

Clicking a part of a diagram shows a small bar of actions above it, like the one Visimer shows for a flowchart node. Flowchart, sequence, class, state, ER and pie diagrams use Visimer's own bar. Every other type gets the app's bar, built from that part's right-click menu:

- **Icons:** each action gets an icon from its name: edit, add, connect, shape or type, colour, status, value, tag, people, icon, group, move, reverse, duplicate and delete.
- **Grouping:** actions that share an icon become one button with a dropdown, such as all the "Add…" items under +. A submenu, such as Priority, also opens as a dropdown.
- **Everything else:** ⋯ opens the full right-click menu.

The bar follows the element while the canvas is panned or zoomed. It closes after an action, on a click on the background, or with Esc. In these types it replaces Visimer's bar, which offers only rename and delete there.

How it is built: `src/QuickBar.jsx` draws the bar with Visimer's popover styles, and `src/quickActions.js` picks the icons. The menus mark their diagram-wide items with `background: true`, which is how the bar tells an element apart from the background.

### Editing a Gantt task

Double-click a task bar (or right-click it and choose **Edit task…**) to open one dialog with everything Mermaid lets you set on a task:

- **Task:** name, section (choosing another moves the task to the end of that section), shown as a bar, a milestone or a vertical marker line, status (not started, in progress, done) and critical.
- **Starts:** when the task above ends, on a date, or after other tasks end (tick them; it starts when the last of them ends).
- **Ends:** after a length of time (such as 5d, 2w or 4h), on a date, or when other tasks start (`until`).
- **Links:** the task's ID, which other tasks use to start after it, and a web link that opens when the bar is clicked (written as a `click <id> href "…"` line).

Dates use a date picker when the chart's `dateFormat` is `YYYY-MM-DD`, and a text box in the chart's own format otherwise. Changing a task's ID also updates the tasks that start after or end at it, and an ID other tasks depend on can't be removed. A task with an ID needs its own start in Mermaid, so "when the task above ends" is written as `after <id of the task above>`.

Bars are matched to their source lines by the ids Mermaid gives them (`src/ganttTasks.js`), because `@visimer/core` reads a `click … href "https://…"` line as a task and its canvas pairs bars by position, which also breaks with vertical markers (Mermaid draws them last).

### Quadrant chart

What the menu offers depends on where you right-click. The chart section is always shown.

| Right-click on | Actions |
|---|---|
| A point | **Rename…**, **Set position…** (exact x and y), **Colour**, **Size**, **Outline** (width and colour), **Style class** (apply a `classDef`, or make a new class from this point's style), **Edit style…**, **Clear style**, **Duplicate**, **Delete** |
| A quadrant's background | **Add point here**, **Rename quadrant…**, **Background colour**, **Label colour** |
| Anywhere on the chart | **Title…**, **Axis labels…**, **Quadrant labels…**, **Style classes** (new, edit, delete), **Colours…** (quadrant backgrounds and labels, title, axis and point labels, borders), **Layout** (y-axis side, preset sizes), **Chart settings…** (size, default point size, text sizes) |

New points are named `Point 1`, `Point 2` and so on, and go after the last existing point. Labels with characters Mermaid's parser could misread are quoted. Point styles are written inline (`radius`, `color`, `stroke-color`, `stroke-width`), and a point's own style overrides its class.

Chart colours and settings are written to a `%%{init: {...}}%%` line at the top of the source, and only values that differ from Mermaid's defaults are kept; the line is removed when nothing is left. If that line already exists but isn't valid JSON, the colour and settings items are disabled rather than overwriting it.

Two Mermaid options are deliberately not offered: a default point colour (`quadrantPointFill` is ignored by Mermaid 11's themes) and the x-axis position (Mermaid moves the x-axis to the bottom whenever the chart has points).

### Mindmap

Mindmaps are drawn in the same lavender, purple and dark-grey style as the other diagram types, with slim branches and no underlines. This is done with CSS passed to Mermaid (`src/mindmapTheme.js`), so it also applies to SVG and PNG exports. The .mmd file is unchanged, so other Mermaid tools show a mindmap in Mermaid's own colours.

| Right-click on | Actions |
|---|---|
| An idea (node) | **Edit text…**, **Add child…**, **Add sibling…**, **Link to…**, **Remove its links**, **Shape** (default, rounded, rectangle, circle, hexagon, cloud, bang), **Colour** (nine colours or default), **Style** (highlight, dashed, muted, bold text, italic text, clear style), **Move** (up, down, out a level, in a level), **Delete** (with or without its sub-ideas), and the **Mindmap** submenu below |
| A link | **Add/Edit label…**, **Ends** (plain line, arrow either way, arrows both ways), **Remove link**, and the **Mindmap** submenu |
| The background | **Add main topic…**, **Colours** (standard, or a colour per branch), **Layout** (radial or top-down tree), **Text width**, **Node padding**, **Links** (remove broken links, remove all links), **Clear all node styles** |

How these are written to the source:

- **Shapes** use Mermaid's brackets, such as `id{{Text}}` for a hexagon. Text containing brackets can't be a plain node in Mermaid, so it is written quoted inside a rounded shape, which looks the same here.
- **Colours and styles** are CSS class names on a `:::` line under the node, such as `:::green highlight`. Mermaid leaves mindmap classes for the host page to define; this app defines `blue`, `green`, `amber`, `red`, `teal`, `purple`, `orange`, `pink`, `grey`, `highlight`, `dashed` and `muted`. Colour by branch is the `branch-colours` class on the root.
- **Bold and italic** are Markdown around the whole label (`**Text**`, `_Text_`).
- **Layout, text width and padding** go in the `%%{init}%%` line (`layout`, `mindmap.maxNodeWidth`, `mindmap.padding`).

#### Links between ideas

Mermaid's mindmap syntax only connects a parent to its children. To link ideas in different branches, right-click one, choose **Link to…**, then click the other (Esc cancels). Each link is stored as a comment line at the end of the source:

```
%% link: Team --> Faster delivery | supports
```

`---` is a plain line, `-->` an arrow to the second idea and `<-->` arrows both ways; `| label` is optional. Ideas are named by their text as shown, without Markdown markers, so two ideas with the same text can't be linked until one is renamed.

The app draws links (`src/mindmapLinks.js`) as dashed orange curves that bend around other ideas, in the editor and in SVG and PNG exports. Because they are comments, the file stays valid Mermaid, but other Mermaid tools show the mindmap without the links.

Renaming an idea with **Edit text…** updates its links, and deleting an idea removes them. If an idea's text is changed by typing in the source or with Visimer's label editor, its links no longer match it and aren't drawn; **Mindmap ▸ Links ▸ Remove broken links** tidies them up.

## Hiding the source

**Hide source** in the toolbar hides the Mermaid source pane so the visual editor fills the width; **Show source** brings it back. The choice is remembered in the browser.

## Exports

All exports are under the **Export** menu: **Export .mmd**, **Export SVG** and **Export PNG**, which opens a submenu of the presets below. SVG and PNG are produced in the browser. The diagram is re-rendered off-screen with Mermaid, so the files never contain the editor's selection highlights, click targets or zoom, and the result is cropped to the drawn content with a 16 px margin. A Gantt chart's "today" line is ignored when cropping, so charts dated in the past or future are not padded out to today.

| PNG preset | Scale | Background | Intended for |
|---|---|---|---|
| PowerPoint | 3x | White | Slides |
| Obsidian | 2x | White | Notes |
| Transparent | 3x | None | Placing on coloured backgrounds |

Very large diagrams are exported at a lower scale if they would exceed the browser's canvas limits; the status line says when this happens.

Use PNG rather than SVG for PowerPoint: Office does not reliably draw Mermaid's text labels from SVG.

## Build and deploy

The app is deployed as a Portainer Git stack using `docker-compose.yml`. Portainer clones the repository, builds the image from the `Dockerfile` and starts it. Diagrams are kept in the `diagrams` named volume (shown in Portainer as `<stack name>_diagrams`), so they survive redeploys.

| Portainer setting | Value |
|---|---|
| Repository reference | `refs/heads/main` |
| Compose path | `docker-compose.yml` |
| Environment variables | Optional `HOST_PORT` (default `8082`) |

The app listens on all host interfaces on `HOST_PORT`. Check it at `http://<host>:<port>/health`.

To release: change `version` in `package.json` (also shown in the page header), commit to `main`, tag the commit `v<version>`, then select **Pull and redeploy** on the stack. Each redeploy rebuilds the image because of `pull_policy: build`.

To roll back: revert the commit on `main` (or point the stack's reference at an earlier tag, for example `refs/tags/v1.0.0`) and redeploy. Do not delete the `diagrams` volume when removing or recreating the stack.

## Local development

```sh
npm ci
DATA_DIR=./data node server.mjs   # terminal 1, API on port 8080
npm run dev                       # terminal 2, frontend with live reload
```

On Windows, set the variable in the shell's own syntax for terminal 1:

```bat
:: Command Prompt
set DATA_DIR=./data&& node server.mjs
```

```powershell
# PowerShell
$env:DATA_DIR='./data'; node server.mjs
```

Then open the URL `npm run dev` prints (usually http://localhost:5173). The dev server forwards `/api` to `http://127.0.0.1:8080`; set `API_URL` to use another address.
