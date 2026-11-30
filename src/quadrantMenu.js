import { clamp, insideBounds, plotBounds, pointSourceLine, quadrantAt, quadrantGroup, round } from './quadrantDrag.js';
import {
  addPoint, classDefs, configValue, deleteClassDef, deletePoint, duplicatePoint, getStyle, movePoint, parsePoint,
  pointsUsingClass, quoteText, readAxis, readConfig, readQuadrantLabel, readTitle, setAxis, setClassDef,
  setQuadrantLabel, setStyle, setTitle, unquote, updateConfig, updatePoint, validClassName
} from './quadrantSource.js';

// Right-click menu for quadrant charts. What's offered depends on where the
// click lands: a point, a quadrant's background, or anywhere on the chart.
//
// ctx: { code, host, target, clientX, clientY, apply, openDialog }
//   apply(transform, message) runs transform(code) => code and reports message;
//   openDialog(config) shows a FormDialog.

const POSITION_NAMES = { 1: 'top right', 2: 'top left', 3: 'bottom left', 4: 'bottom right' };

const POINT_COLOURS = [
  ['Red', '#e5484d'], ['Orange', '#f76b15'], ['Amber', '#ffb224'], ['Green', '#30a46c'],
  ['Teal', '#12a594'], ['Blue', '#0090ff'], ['Indigo', '#3e63dd'], ['Purple', '#8e4ec6'],
  ['Pink', '#d6409f'], ['Grey', '#8b8d98'], ['Black', '#1c2024']
];
const FILL_COLOURS = [
  ['Red', '#ffe5e5'], ['Orange', '#ffe8d7'], ['Amber', '#fff4d5'], ['Green', '#ddf3e4'],
  ['Teal', '#d9f4ee'], ['Blue', '#dfefff'], ['Purple', '#f0e5fc'], ['Grey', '#eeeef0'], ['White', '#ffffff']
];
const TEXT_COLOURS = [
  ['Black', '#1c2024'], ['Dark grey', '#60646c'], ['Red', '#ce2c31'], ['Green', '#218358'],
  ['Blue', '#0d74ce'], ['Purple', '#8145b5'], ['White', '#ffffff']
];
const SIZES = [['Small', 3], ['Large', 8], ['Extra large', 12]];
const OUTLINES = [['Thin', '1px'], ['Medium', '2px'], ['Thick', '4px']];
const CHART_SIZES = [['Small', 400, 400], ['Default', 500, 500], ['Large', 700, 700], ['Wide', 800, 500]];

// Mermaid's quadrantChart defaults, shown as placeholders and left out of the source.
const DEFAULTS = {
  chartWidth: 500, chartHeight: 500, pointRadius: 5, titleFontSize: 20,
  quadrantLabelFontSize: 16, xAxisLabelFontSize: 16, yAxisLabelFontSize: 16, pointLabelFontSize: 12
};

const sameColour = (a, b) => Boolean(a && b) && expandHex(a).toLowerCase() === expandHex(b).toLowerCase();
const expandHex = (hex) => (/^#?[\da-f]{3}$/i.test(hex) ? `#${hex.replace('#', '').split('').map((c) => c + c).join('')}` : hex.startsWith('#') ? hex : `#${hex}`);

// Browsers may report SVG colours in any CSS form; colour inputs need #rrggbb.
let canvas;
function toHex(colour, fallback = '#000000') {
  if (!colour) return fallback;
  canvas ??= document.createElement('canvas').getContext('2d');
  canvas.fillStyle = '#000000';
  canvas.fillStyle = colour;
  return /^#[\da-f]{6}$/i.test(canvas.fillStyle) ? canvas.fillStyle : fallback;
}

// Parse a number field: blank means "default" (null); otherwise it must be in range.
function readNumber(value, label, min, max) {
  if (String(value).trim() === '') return { value: null };
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) return { error: `${label} must be between ${min} and ${max}.` };
  return { value: number };
}

export function quadrantMenuItems(ctx) {
  const { code, host, target, clientX, clientY } = ctx;
  try {
    readConfig(code);
  } catch (error) {
    // Point and label edits still work; chart settings are disabled below.
    ctx.configError = error.message;
  }
  const svg = host.querySelector('g.quadrants')?.ownerSVGElement ?? null;
  const bounds = svg && plotBounds(svg);
  const items = [];

  const pointElement = target instanceof Element ? target.closest('g.data-point') : null;
  if (pointElement && svg) {
    const lines = code.split('\n');
    const index = pointSourceLine(svg, pointElement, lines);
    const point = index >= 0 ? parsePoint(lines[index]) : null;
    if (point) items.push(...pointItems(ctx, index, point, pointElement));
    else items.push({ label: "This point couldn't be matched to the source", disabled: true });
    items.push({ separator: true });
  } else if (bounds && insideBounds(bounds, clientX, clientY)) {
    const position = {
      x: round(clamp((clientX - bounds.left) / bounds.width, 0, 1)),
      y: round(clamp(1 - (clientY - bounds.top) / bounds.height, 0, 1))
    };
    items.push(...quadrantItems(ctx, quadrantAt(bounds, clientX, clientY), position, svg));
    items.push({ separator: true });
  } else if (!bounds) {
    // Nothing rendered yet (e.g. a syntax error): still allow adding a point.
    items.push(addPointItem(ctx, { x: 0.5, y: 0.5 }, 'Add point in the centre'), { separator: true });
  }

  items.push(...chartItems(ctx, svg));
  return items;
}

// --- Point --------------------------------------------------------------------

function pointItems(ctx, index, point, element) {
  const { apply, openDialog, code } = ctx;
  const name = unquote(point.label);
  const colour = getStyle(point.styles, 'color');
  const radius = getStyle(point.styles, 'radius');
  const strokeWidth = getStyle(point.styles, 'stroke-width');
  const strokeColour = getStyle(point.styles, 'stroke-color');
  const classes = classDefs(code);
  const renderedFill = toHex(element.querySelector('circle')?.getAttribute('fill'), '#5b5bd6');

  const restyle = (key, value, message) =>
    apply((current) => updatePoint(current, index, (p) => ({ ...p, styles: setStyle(p.styles, key, value) })), message);

  const styleDialog = () =>
    openDialog({
      title: `Style “${name}”`,
      description: point.className ? `Settings here override the ${point.className} class.` : undefined,
      fields: styleFields({ color: colour, radius, strokeWidth, strokeColour }, renderedFill),
      onSubmit: (values) => {
        const result = stylesFromValues(point.styles, values);
        if (result.error) return result.error;
        apply((current) => updatePoint(current, index, (p) => ({ ...p, styles: result.styles })), `Updated the style of ${name}.`);
      }
    });

  return [
    { heading: name },
    {
      label: 'Rename…',
      onSelect: () =>
        openDialog({
          title: 'Rename point',
          fields: [{ name: 'label', label: 'Label', type: 'text', value: name }],
          onSubmit: ({ label }) => {
            if (!label.trim()) return 'Enter a label.';
            apply((current) => updatePoint(current, index, (p) => ({ ...p, label: quoteText(label) })), `Renamed ${name} to ${label.trim()}.`);
          }
        })
    },
    {
      label: 'Set position…',
      onSelect: () =>
        openDialog({
          title: `Position of “${name}”`,
          description: 'From 0 to 1: x runs left to right, y runs bottom to top.',
          fields: [
            { name: 'x', label: 'x', type: 'number', min: 0, max: 1, step: 0.01, value: point.xText },
            { name: 'y', label: 'y', type: 'number', min: 0, max: 1, step: 0.01, value: point.yText }
          ],
          onSubmit: (values) => {
            const x = readNumber(values.x, 'x', 0, 1);
            const y = readNumber(values.y, 'y', 0, 1);
            if (x.error || y.error) return x.error || y.error;
            if (x.value === null || y.value === null) return 'Enter both x and y.';
            const moved = movePoint(point, x.value, y.value);
            apply((current) => updatePoint(current, index, (p) => movePoint(p, x.value, y.value)), `Moved ${name} to [${moved.xText}, ${moved.yText}].`);
          }
        })
    },
    { separator: true },
    {
      label: 'Colour',
      items: [
        ...POINT_COLOURS.map(([label, hex]) => ({
          label, swatch: hex, checked: sameColour(colour, hex),
          onSelect: () => restyle('color', hex, `Coloured ${name} ${label.toLowerCase()}.`)
        })),
        { separator: true },
        { label: 'Custom…', checked: Boolean(colour) && !POINT_COLOURS.some(([, hex]) => sameColour(colour, hex)), onSelect: styleDialog },
        { label: 'Default', checked: !colour, onSelect: () => restyle('color', null, `${name} uses the default colour.`) }
      ]
    },
    {
      label: 'Size',
      items: [
        ...SIZES.map(([label, value]) => ({
          label: `${label} (${value})`, checked: Number(radius) === value,
          onSelect: () => restyle('radius', value, `${name} is now ${label.toLowerCase()}.`)
        })),
        { separator: true },
        { label: 'Custom…', checked: Boolean(radius) && !SIZES.some(([, value]) => Number(radius) === value), onSelect: styleDialog },
        { label: 'Default', checked: !radius, onSelect: () => restyle('radius', null, `${name} uses the default size.`) }
      ]
    },
    {
      label: 'Outline',
      items: [
        { label: 'None', checked: !strokeWidth, onSelect: () => apply(
          (current) => updatePoint(current, index, (p) => ({ ...p, styles: setStyle(setStyle(p.styles, 'stroke-width', null), 'stroke-color', null) })),
          `Removed the outline from ${name}.`) },
        ...OUTLINES.map(([label, width]) => ({
          label: `${label} (${width})`, checked: strokeWidth === width,
          onSelect: () => apply(
            (current) => updatePoint(current, index, (p) => {
              let styles = setStyle(p.styles, 'stroke-width', width);
              // Without a colour the outline is drawn in the default point colour.
              if (!getStyle(styles, 'stroke-color')) styles = setStyle(styles, 'stroke-color', '#1c2024');
              return { ...p, styles };
            }),
            `Gave ${name} a ${label.toLowerCase()} outline.`)
        })),
        { separator: true },
        {
          label: 'Outline colour',
          disabled: !strokeWidth,
          items: [
            ...POINT_COLOURS.map(([label, hex]) => ({
              label, swatch: hex, checked: sameColour(strokeColour, hex),
              onSelect: () => restyle('stroke-color', hex, `${name}'s outline is now ${label.toLowerCase()}.`)
            })),
            { separator: true },
            { label: 'Custom…', onSelect: styleDialog }
          ]
        }
      ]
    },
    {
      label: 'Style class',
      items: [
        ...classes.map((cls) => ({
          label: cls.name, checked: point.className === cls.name,
          onSelect: () => apply((current) => updatePoint(current, index, (p) => ({ ...p, className: cls.name })), `Applied ${cls.name} to ${name}.`)
        })),
        ...(classes.length ? [{ separator: true }] : []),
        {
          label: 'None', checked: !point.className, disabled: !point.className,
          onSelect: () => apply((current) => updatePoint(current, index, (p) => ({ ...p, className: null })), `Removed the class from ${name}.`)
        },
        { separator: true },
        {
          label: 'New class from this point…',
          disabled: point.styles.length === 0,
          title: point.styles.length === 0 ? 'Style this point first' : undefined,
          onSelect: () =>
            openDialog({
              title: 'New style class',
              description: `Moves ${name}'s style into a class you can apply to other points.`,
              fields: [{ name: 'name', label: 'Class name', type: 'text', placeholder: 'e.g. highlight' }],
              onSubmit: ({ name: className }) => {
                const error = classNameError(code, className.trim());
                if (error) return error;
                // Edit the point before adding the classDef line, which may shift it down.
                return apply((current) => setClassDef(
                  updatePoint(current, index, (p) => ({ ...p, className: className.trim(), styles: [] })),
                  className.trim(),
                  point.styles
                ), `Created class ${className.trim()} from ${name}.`);
              }
            })
        }
      ]
    },
    { label: 'Edit style…', onSelect: styleDialog },
    {
      label: 'Clear style',
      disabled: point.styles.length === 0 && !point.className,
      onSelect: () => apply((current) => updatePoint(current, index, (p) => ({ ...p, styles: [], className: null })), `Cleared the style of ${name}.`)
    },
    { separator: true },
    {
      label: 'Duplicate',
      onSelect: () => {
        let label = '';
        apply((current) => {
          const result = duplicatePoint(current, index);
          label = result.label;
          return result.code;
        }, () => `Added ${label}, a copy of ${name}.`);
      }
    },
    { label: 'Delete', onSelect: () => apply((current) => deletePoint(current, index), `Deleted ${name}.`) }
  ];
}

function styleFields({ color, radius, strokeWidth, strokeColour }, fallbackFill) {
  return [
    { name: 'color', label: 'Colour', type: 'color', value: color ? expandHex(color) : null, fallback: fallbackFill },
    { name: 'radius', label: 'Size (radius)', type: 'number', min: 1, max: 50, step: 1, value: radius ?? '', placeholder: 'Default' },
    { name: 'strokeWidth', label: 'Outline width (px)', type: 'number', min: 0, max: 20, step: 1, value: strokeWidth ? parseFloat(strokeWidth) : '', placeholder: 'None' },
    { name: 'strokeColour', label: 'Outline colour', type: 'color', value: strokeColour ? expandHex(strokeColour) : null, fallback: '#1c2024' }
  ];
}

function stylesFromValues(styles, values) {
  const radius = readNumber(values.radius, 'Size', 1, 50);
  const width = readNumber(values.strokeWidth, 'Outline width', 0, 20);
  if (radius.error || width.error) return { error: radius.error || width.error };
  let next = setStyle(styles, 'color', values.color);
  next = setStyle(next, 'radius', radius.value === null ? null : Math.round(radius.value));
  next = setStyle(next, 'stroke-width', width.value ? `${Math.round(width.value)}px` : null);
  next = setStyle(next, 'stroke-color', width.value ? values.strokeColour ?? '#1c2024' : null);
  return { styles: next };
}

function classNameError(code, name) {
  if (!name) return 'Enter a class name.';
  if (!validClassName(name)) return 'Use letters, digits, - and _, starting with a letter.';
  if (classDefs(code).some((cls) => cls.name === name)) return `There is already a class called ${name}.`;
  return null;
}

// --- Quadrant background ----------------------------------------------------------

function addPointItem(ctx, position, label = 'Add point here') {
  return {
    label,
    onSelect: () => {
      let added;
      ctx.apply((current) => {
        added = addQuadrantPointAt(current, position);
        return added.code;
      }, () => `Added ${added.label} at ${added.coords}. Right-click it to rename or style it.`);
    }
  };
}

const addQuadrantPointAt = (code, { x, y }) => addPoint(code, x, y);

function quadrantItems(ctx, n, position, svg) {
  const { code, apply, openDialog } = ctx;
  const text = readQuadrantLabel(code, n);
  const where = POSITION_NAMES[n];
  const group = quadrantGroup(svg, n);
  const fillKey = `quadrant${n}Fill`;
  const textKey = `quadrant${n}TextFill`;
  const fill = ctx.configError ? null : configValue(code, 'themeVariables', fillKey);
  const textFill = ctx.configError ? null : configValue(code, 'themeVariables', textKey);
  const shownFill = toHex(group?.querySelector('rect')?.getAttribute('fill'), '#ececff');
  const shownText = toHex(group?.querySelector('text')?.getAttribute('fill'), '#1c2024');

  const setTheme = (key, value, message) => apply((current) => updateConfig(current, { themeVariables: { [key]: value } }), message);
  const colourMenu = (label, key, current, swatches, shown, noun) => ({
    label,
    disabled: Boolean(ctx.configError),
    title: ctx.configError,
    items: [
      ...swatches.map(([name, hex]) => ({
        label: name, swatch: hex, checked: sameColour(current, hex),
        onSelect: () => setTheme(key, hex, `Quadrant ${n} ${noun} is now ${name.toLowerCase()}.`)
      })),
      { separator: true },
      {
        label: 'Custom…',
        checked: Boolean(current) && !swatches.some(([, hex]) => sameColour(current, hex)),
        onSelect: () =>
          openDialog({
            title: `Quadrant ${n} ${noun}`,
            fields: [{ name: 'colour', label: 'Colour', type: 'color', value: current ? expandHex(current) : null, fallback: shown }],
            onSubmit: ({ colour }) => setTheme(key, colour, `Updated quadrant ${n} ${noun}.`)
          })
      },
      { label: 'Default', checked: !current, onSelect: () => setTheme(key, null, `Quadrant ${n} ${noun} reset to default.`) }
    ]
  });

  return [
    { heading: `Quadrant ${n} (${where})${text ? ` · ${text}` : ''}`, background: true },
    addPointItem(ctx, position),
    {
      label: text ? 'Rename quadrant…' : 'Label quadrant…',
      onSelect: () =>
        openDialog({
          title: `Quadrant ${n} (${where}) label`,
          description: 'Leave blank to remove the label.',
          fields: [{ name: 'text', label: 'Label', type: 'text', value: text }],
          onSubmit: (values) =>
            apply((current) => setQuadrantLabel(current, n, values.text), values.text.trim() ? `Quadrant ${n} is now “${values.text.trim()}”.` : `Removed the quadrant ${n} label.`)
        })
    },
    colourMenu('Background colour', fillKey, fill, FILL_COLOURS, shownFill, 'background'),
    colourMenu('Label colour', textKey, textFill, TEXT_COLOURS, shownText, 'label colour')
  ];
}

// --- Whole chart ----------------------------------------------------------------------

function chartItems(ctx, svg) {
  const { code, apply, openDialog } = ctx;
  const title = readTitle(code);
  const classes = classDefs(code);
  const configDisabled = Boolean(ctx.configError);
  const setting = (key) => (configDisabled ? null : configValue(code, 'quadrantChart', key));
  const width = setting('chartWidth') ?? DEFAULTS.chartWidth;
  const height = setting('chartHeight') ?? DEFAULTS.chartHeight;
  const yAxisRight = setting('yAxisPosition') === 'right';
  const setChart = (values, message) => apply((current) => updateConfig(current, { quadrantChart: values }), message);

  const classDialog = (cls) => {
    const styles = cls?.styles ?? [];
    const fallbackFill = toHex(svg?.querySelector('g.data-point circle')?.getAttribute('fill'), '#5b5bd6');
    openDialog({
      title: cls ? `Edit class ${cls.name}` : 'New style class',
      description: cls ? `Used by ${plural(pointsUsingClass(code, cls.name), 'point')}. A point's own style overrides its class.` : 'Apply it to points from a point’s Style class menu.',
      fields: [
        ...(cls ? [] : [{ name: 'name', label: 'Class name', type: 'text', placeholder: 'e.g. highlight' }]),
        ...styleFields({
          color: getStyle(styles, 'color'), radius: getStyle(styles, 'radius'),
          strokeWidth: getStyle(styles, 'stroke-width'), strokeColour: getStyle(styles, 'stroke-color')
        }, fallbackFill)
      ],
      submitLabel: cls ? 'Apply' : 'Create',
      onSubmit: (values) => {
        const name = cls ? cls.name : values.name.trim();
        if (!cls) {
          const error = classNameError(code, name);
          if (error) return error;
        }
        const result = stylesFromValues(styles, values);
        if (result.error) return result.error;
        if (!result.styles.length) return 'Set at least one style.';
        apply((current) => setClassDef(current, name, result.styles), cls ? `Updated class ${name}.` : `Created class ${name}.`);
      }
    });
  };

  return [
    { heading: 'Chart', background: true },
    {
      label: title ? 'Edit title…' : 'Add title…',
      onSelect: () =>
        openDialog({
          title: 'Chart title',
          description: 'Leave blank to remove the title.',
          fields: [{ name: 'title', label: 'Title', type: 'text', value: title }],
          onSubmit: (values) => apply((current) => setTitle(current, values.title), values.title.trim() ? 'Updated the title.' : 'Removed the title.')
        })
    },
    {
      label: 'Axis labels…',
      onSelect: () => {
        const x = readAxis(code, 'x-axis');
        const y = readAxis(code, 'y-axis');
        openDialog({
          title: 'Axis labels',
          description: 'Leave both ends of an axis blank to hide its labels.',
          fields: [
            { type: 'heading', label: 'X axis' },
            { name: 'xStart', label: 'Left', type: 'text', value: x.start, placeholder: 'e.g. Low effort' },
            { name: 'xEnd', label: 'Right', type: 'text', value: x.end, placeholder: 'e.g. High effort' },
            { type: 'heading', label: 'Y axis' },
            { name: 'yStart', label: 'Bottom', type: 'text', value: y.start, placeholder: 'e.g. Low value' },
            { name: 'yEnd', label: 'Top', type: 'text', value: y.end, placeholder: 'e.g. High value' }
          ],
          onSubmit: (values) => {
            if (!values.xStart.trim() && values.xEnd.trim()) return 'The x axis needs a left label before it can have a right one.';
            if (!values.yStart.trim() && values.yEnd.trim()) return 'The y axis needs a bottom label before it can have a top one.';
            apply((current) => setAxis(setAxis(current, 'x-axis', values.xStart, values.xEnd), 'y-axis', values.yStart, values.yEnd), 'Updated the axis labels.');
          }
        });
      }
    },
    {
      label: 'Quadrant labels…',
      onSelect: () =>
        openDialog({
          title: 'Quadrant labels',
          description: 'Leave a label blank to remove it.',
          fields: [2, 1, 3, 4].map((n) => ({
            name: `q${n}`, label: `${n} · ${POSITION_NAMES[n]}`, type: 'text', value: readQuadrantLabel(code, n)
          })),
          onSubmit: (values) =>
            apply((current) => [1, 2, 3, 4].reduce((next, n) => setQuadrantLabel(next, n, values[`q${n}`]), current), 'Updated the quadrant labels.')
        })
    },
    { separator: true },
    {
      label: 'Style classes',
      items: [
        ...classes.map((cls) => ({
          label: cls.name,
          items: [
            { label: 'Edit…', onSelect: () => classDialog(cls) },
            {
              label: 'Delete',
              onSelect: () => {
                const used = pointsUsingClass(code, cls.name);
                apply((current) => deleteClassDef(current, cls.name), `Deleted class ${cls.name}${used ? ` and removed it from ${plural(used, 'point')}` : ''}.`);
              }
            }
          ]
        })),
        ...(classes.length ? [{ separator: true }] : []),
        { label: 'New class…', onSelect: () => classDialog(null) }
      ]
    },
    {
      label: 'Colours…',
      disabled: configDisabled,
      title: ctx.configError,
      onSelect: () => coloursDialog(ctx, svg)
    },
    {
      label: 'Layout',
      disabled: configDisabled,
      title: ctx.configError,
      items: [
        { label: 'Y axis on the left', checked: !yAxisRight, onSelect: () => setChart({ yAxisPosition: null }, 'Y axis labels are on the left.') },
        { label: 'Y axis on the right', checked: yAxisRight, onSelect: () => setChart({ yAxisPosition: 'right' }, 'Y axis labels are on the right.') },
        { separator: true },
        ...CHART_SIZES.map(([label, w, h]) => ({
          label: `${label} (${w} × ${h})`, checked: width === w && height === h,
          onSelect: () => setChart({
            chartWidth: w === DEFAULTS.chartWidth ? null : w,
            chartHeight: h === DEFAULTS.chartHeight ? null : h
          }, `Chart size is ${w} × ${h}.`)
        })),
        {
          label: 'Custom size…',
          checked: !CHART_SIZES.some(([, w, h]) => width === w && height === h),
          onSelect: () => settingsDialog(ctx)
        }
      ]
    },
    { label: 'Chart settings…', disabled: configDisabled, title: ctx.configError, onSelect: () => settingsDialog(ctx) }
  ];
}

const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

const COLOUR_FIELDS = [
  { type: 'heading', label: 'Quadrant backgrounds' },
  ...[1, 2, 3, 4].map((n) => ({ key: `quadrant${n}Fill`, label: `${n} · ${POSITION_NAMES[n]}`, find: (svg) => quadrantGroup(svg, n)?.querySelector('rect') })),
  { type: 'heading', label: 'Quadrant labels' },
  ...[1, 2, 3, 4].map((n) => ({ key: `quadrant${n}TextFill`, label: `${n} · ${POSITION_NAMES[n]}`, find: (svg) => quadrantGroup(svg, n)?.querySelector('text') })),
  { type: 'heading', label: 'Text and lines' },
  { key: 'quadrantTitleFill', label: 'Title', find: (svg) => svg.querySelector('g.title text') },
  { key: 'quadrantXAxisTextFill', label: 'X axis labels', find: (svg) => svg.querySelector('g.labels g.label text') },
  { key: 'quadrantYAxisTextFill', label: 'Y axis labels', find: (svg) => [...svg.querySelectorAll('g.labels g.label text')].at(-1) },
  { key: 'quadrantPointTextFill', label: 'Point labels', find: (svg) => svg.querySelector('g.data-point text') },
  { key: 'quadrantExternalBorderStrokeFill', label: 'Outer border', find: (svg) => svg.querySelector('g.border line'), stroke: true },
  { key: 'quadrantInternalBorderStrokeFill', label: 'Inner dividers', find: (svg) => [...svg.querySelectorAll('g.border line')].at(-1), stroke: true }
];

function coloursDialog(ctx, svg) {
  const { code, apply, openDialog } = ctx;
  const current = readConfig(code).config.themeVariables ?? {};
  const shown = (field) => {
    const element = svg && field.find(svg);
    const colour = field.stroke ? element?.style.stroke : element?.getAttribute('fill');
    return toHex(colour, '#333333');
  };
  openDialog({
    title: 'Chart colours',
    description: 'Point colours are set per point or with a style class.',
    wide: true,
    fields: COLOUR_FIELDS.map((field) =>
      field.type === 'heading'
        ? field
        : { name: field.key, label: field.label, type: 'color', value: current[field.key] ? expandHex(current[field.key]) : null, fallback: shown(field) }
    ),
    extra: {
      label: 'Reset all colours',
      onSelect: () =>
        apply((source) => updateConfig(source, { themeVariables: Object.fromEntries(COLOUR_FIELDS.filter((f) => f.key).map((f) => [f.key, null])) }), 'Chart colours reset to default.')
    },
    onSubmit: (values) => {
      const changes = Object.fromEntries(COLOUR_FIELDS.filter((f) => f.key).map((f) => [f.key, values[f.key]]));
      apply((source) => updateConfig(source, { themeVariables: changes }), 'Updated the chart colours.');
    }
  });
}

const SETTINGS = [
  { key: 'chartWidth', label: 'Width (px)', min: 200, max: 3000 },
  { key: 'chartHeight', label: 'Height (px)', min: 200, max: 3000 },
  { key: 'pointRadius', label: 'Default point size', min: 1, max: 50 },
  { key: 'titleFontSize', label: 'Title text size', min: 6, max: 72 },
  { key: 'quadrantLabelFontSize', label: 'Quadrant label size', min: 6, max: 72 },
  { key: 'xAxisLabelFontSize', label: 'Axis label size', min: 6, max: 72, also: 'yAxisLabelFontSize' },
  { key: 'pointLabelFontSize', label: 'Point label size', min: 6, max: 72 }
];

function settingsDialog(ctx) {
  const { code, apply, openDialog } = ctx;
  const config = readConfig(code).config.quadrantChart ?? {};
  openDialog({
    title: 'Chart settings',
    description: 'Leave a field blank to use the default.',
    fields: [
      ...SETTINGS.map((s) => ({
        name: s.key, label: s.label, type: 'number', min: s.min, max: s.max, step: 1,
        value: config[s.key] ?? '', placeholder: String(DEFAULTS[s.key])
      })),
      {
        name: 'yAxisPosition', label: 'Y axis labels', type: 'select', value: config.yAxisPosition === 'right' ? 'right' : 'left',
        options: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }]
      }
    ],
    onSubmit: (values) => {
      const changes = {};
      for (const s of SETTINGS) {
        const result = readNumber(values[s.key], s.label, s.min, s.max);
        if (result.error) return result.error;
        const value = result.value === null || Math.round(result.value) === DEFAULTS[s.key] ? null : Math.round(result.value);
        changes[s.key] = value;
        if (s.also) changes[s.also] = value;
      }
      changes.yAxisPosition = values.yAxisPosition === 'right' ? 'right' : null;
      apply((current) => updateConfig(current, { quadrantChart: changes }), 'Updated the chart settings.');
    }
  });
}
