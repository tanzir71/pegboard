# Writing a tool

Every suite is one Figma plugin in `plugins/<suite>/`. A suite holds several tools. Each tool has two halves that talk over a typed bridge:

- the **sandbox** half runs in Figma's main thread and is the only code that can read or change the file;
- the **UI** half runs in an iframe and is the only code that has a DOM, a canvas, file downloads and the network.

`plugins/tokens/` is the reference. Read `src/tools/export.main.ts`, `src/tools/export.ui.tsx`, `src/lib/format.ts` and `src/lib/format.test.ts` before you write a tool.

## Layout of a suite

```
plugins/<suite>/
  manifest.json          name, menu commands, network access
  tsconfig.json          extends the root config
  preview.json           sample answers for the browser preview (see "Preview")
  src/
    main.ts              sandbox entry: startSuite({ handlers })
    handlers.ts          merges every tool's handlers; exports type Api
    client.ts            export const client = createClient<Api>()
    ui.tsx               UI entry: mountSuite({ name, tagline, tools })
    tools/<tool>.main.ts sandbox handlers for one tool
    tools/<tool>.ui.tsx  the tool's panel (a Preact component)
    lib/*.ts             pure logic, no figma and no DOM, with *.test.ts beside it
```

Copy `manifest.json`, `tsconfig.json`, `main.ts`, `handlers.ts`, `client.ts` and `ui.tsx` from `plugins/tokens/` and change the names.

## The bridge

A handler is a function in the sandbox that takes **one** JSON-safe parameter object (or none) and returns a JSON-safe value or a promise of one. `Uint8Array` crosses the bridge too.

```ts
// tools/rename.main.ts
export const renameHandlers = {
  'rename.preview': async (p: { find: string; replace: string }): Promise<RenameRow[]> => { ... },
  'rename.apply': async (p: { find: string; replace: string }): Promise<{ changed: number }> => { ... },
};
```

Name handlers `<tool id>.<verb>`. Spread every tool's handlers into `handlers.ts`. The UI then calls them with full types:

```ts
const rows = await client.call('rename.preview', { find, replace });
```

A thrown `Error` in a handler rejects the promise in the UI with the same message, so throw plain sentences a person can act on: `throw new Error('Select a frame first.')`.

For long work, push progress from the sandbox with `emit('rename.progress', { done, total })` and listen in the UI with `client.on('rename.progress', fn)` (it returns an unsubscribe function; call it on unmount).

Base handlers every suite has: `boot`, `storage.get`, `storage.set`, `notify`, `resize`, `close`.

## Sandbox rules

The manifest sets `"documentAccess": "dynamic-page"`, so:

- use the async API only: `figma.getNodeByIdAsync`, `node.getMainComponentAsync()`, `figma.getLocalPaintStylesAsync()`, `figma.getLocalTextStylesAsync()`, `figma.variables.getLocalVariablesAsync()`, `figma.variables.getVariableByIdAsync()`, `figma.getStyleByIdAsync()`, `node.setTextStyleIdAsync()`, `node.setFillStyleIdAsync()`, `figma.setCurrentPageAsync()`;
- work on `figma.currentPage` unless the tool is explicitly file-wide. A file-wide tool must `await figma.loadAllPagesAsync()` first and say so in its UI, because it is slow on big files.

Also:

- **No DOM, no `fetch`, no `TextEncoder`, no `atob`** in the sandbox. Decode, encode, draw and download in the UI.
- Many properties can be `figma.mixed`. Check before you use them: `if (node.fontSize !== figma.mixed)`.
- Before changing a text node's characters or font properties, `await loadFonts(node)` from `@ofp/sandbox`. It returns `false` when a font is missing; skip that node and count it.
- Fills, strokes and effects are read-only arrays. Copy, change, assign back.
- Layers inside an instance cannot be restructured (`insideInstance(node)`); skip and count them.
- In long loops call `await pause()` every few hundred nodes and emit progress, so Figma stays responsive.
- After a tool changes the file, call `figma.commitUndo()` so one Ctrl+Z undoes the whole action.
- Put new top-level layers on the page with `placeOnPage(node)` and select them.
- Never drop work silently. Return counts of what was skipped and why, and show them in the UI.
- Target is ES2017 in the sandbox bundle. Avoid `Array.prototype.flat`, `Object.fromEntries`, `String.prototype.matchAll`, `replaceAll` and `structuredClone` there.

Helpers in `@ofp/sandbox`: `walk`, `scopeRoots`, `scopeOrPage`, `pause`, `isVisible`, `insideInstance`, `firstSolid`, `solidPaint`, `loadFonts`, `nodePath`, `focusNodes`, `pageOf`, `placeOnPage`, `emit`, `selectionInfo`.

Add a `'<tool>.focus'` handler (or reuse one per suite) that calls `focusNodes(ids)` whenever a list row points at a layer, so clicking the row selects it on the canvas.

## UI rules

Panels follow Figma's own interface, the way the most used plugins do: Inter at 11 px, 24 and 32 px controls, small corners, Figma's blue for the one main action, and the host's light or dark theme. The design file's Foundations, Components and Suites pages show the target; `plugins/tokens/src/tools/export.ui.tsx` is the reference in code.

### Six rules

1. **Open on the content.** A panel opens on the real things it works on (layers, files, colours, strings), one row each, with a picture of the thing: a thumbnail, a swatch, an icon. Never open on a form of settings with a button at the bottom.
2. **One readout.** When the answer is a number (3 of 12 fail, saves 1.9 MB), set it large once at the top with `Readout`. No grids of stat tiles.
3. **Settings sit on one line.** Label, control, value: `PropertyRow`, `Slider`, a labelled `Select` or `Segmented`. Never a label stacked over a full-width select. A choice between kinds of thing is a `TilePicker` or a `Segmented`, not a dropdown.
4. **The footer carries the count.** One blue button per panel, and it says what will happen to how many: "Export 8", "Fix 3", "Rename 12". The left of the footer says what is selected or what the result will be.
5. **Results are written out.** "Pass", "Fail", "Large only", "−77%" as a `Badge` with words. Colour backs the word up; it never stands alone.
6. **Follow the host.** Every colour is a kit variable that maps to a Figma theme colour. No hex in a view, except colour that is the person's own data.

Also: a tool that makes something (a chart, a pattern, a mockup) shows a live preview in a `Stage` at the top and updates it as settings change. Lists that can be long get filter `Chips` with counts or a `SearchField`. An empty panel says in one line what to select, with an icon: `<Empty icon="frame" title="Select a frame" hint="…" />`.

### Parts

Everything comes from `@ofp/kit`.

| For | Use |
|---|---|
| Panel frame | `Body` (scrolls; `flush` lets rows run edge to edge), `Footer` (pinned; `meta` on the left, buttons on the right) |
| A row about a thing | `Row` with `lead` (`Thumb`, `Swatch`, `IconTile`), `title`, `sub`, `trail` (values, `Badge`, small buttons), `selected`, `onClick`, and `checked`/`onCheck` for a checkbox |
| A one-line status row | `ListRow` (`kind`, `label`, `sub`, `meta`, `selected`), `SwatchRow` |
| The headline number | `Readout` (`value`, `caption`, `tone`), `Meter` (a split bar), `Stats` (two to four figures on one card) |
| Filters | `Chips` (options with `count`), `Chip`, `SearchField`, `Tabs` |
| Choices | `Segmented`, `TilePicker` (icon or small drawing per option), `Cells` + `Cell` (a grid of icons, avatars, swatches), `Select` (`hint` when it has no label, `placeholder`) |
| Settings | `PropertyRow` (label · control · value), `Slider`, `Toggle`, `Checkbox`, `Field`, `NumberField`, `ColorField`, `TextArea` |
| Preview | `Stage` (`svg`, `checker`, `tag`, `height`), `Thumb`, `CodeBlock` |
| Results and state | `Badge` (`pass`, `fail`, `warn`, `info`, `neutral`, `component`), `Notice`, `Progress` (no `value` means busy), `Empty`, `Kbd` |
| Structure | `SectionHeader`, `Card`, `IconTile`, `Icon`, `Button` (`primary`, `secondary`, `quiet`, `danger`; `size="s"`), `IconButton` (`active`) |

Hooks: `useSelection()`, `useBoot()`, `useToast()`, `useStored(key, initial)`, and `selectionLabel(sel)`. File helpers: `saveFile`, `saveZip`, `saveFiles`, `copyText`, `readText`, `readBytes`, `safeName`, `bytesToCanvas`, `canvasToBytes`.

A panel is a fragment of `<Body>` and `<Footer>`:

```tsx
export function Compress() {
  const [rows, setRows] = useState<Layer[]>([]);
  const picked = rows.filter((r) => r.on);
  return (
    <>
      <Body>
        <Segmented value={format} options={FORMATS} onChange={setFormat} />
        <Slider label="Quality" value={quality} min={1} max={100} suffix="%" onInput={setQuality} />
        <div>
          {rows.map((r) => (
            <Row key={r.id} lead={<Thumb src={r.url} />} title={r.name} sub={`${kb(r.before)} → ${kb(r.after)}`} trail={<Badge kind="pass">−{r.saved}%</Badge>} checked={r.on} onCheck={(on) => pick(r.id, on)} />
          ))}
        </div>
      </Body>
      <Footer meta={`Saves ${mb(saved)}`}>
        <Button variant="primary" disabled={picked.length === 0} onClick={run}>
          Export {picked.length}
        </Button>
      </Footer>
    </>
  );
}
```

### The look is fixed

- **Colours come from kit variables**, never hex or rgb literals: `--bg`, `--bg-secondary`, `--bg-tertiary`, `--bg-hover`, `--bg-selected`, `--bg-brand`, `--bg-brand-tertiary`, `--bg-success-tertiary`, `--bg-danger-tertiary`, `--bg-warning-tertiary`, `--bg-component-tertiary`, `--text`, `--text-secondary`, `--text-tertiary`, `--text-brand`, `--text-success`, `--text-danger`, `--text-warning`, `--text-component`, `--icon`, `--icon-secondary`, `--border`, `--border-selected`, and `--data-1` to `--data-6` for charts. Light and dark both work when you do this.
- **No dark blocks on the light theme.** Tiles, code, previews and toasts sit on `--bg-secondary` or `--bg` with `--text`. Never an inverse background behind content.
- **One blue button per panel.** Everything else is an outlined or quiet button.
- **Two fonts.** Inter for the interface, Geist Mono for code only (`CodeBlock`, `mono` fields). Numbers in lists use `k-data` (tabular figures), not the mono font. Nothing italic.
- **Sentence case** everywhere: "Export tokens", not "Export Tokens". No exclamation marks. No emoji.
- **Icons from the kit only** (`Icon`, names in `packages/kit/src/icons.ts`, generated from [Montro](https://github.com/tanzir71/montro) by `scripts/icons.mjs`). Never text glyphs such as ✓ or → as icons.
- Layout classes: `k-stack` (column with gap), `k-line` (row, centred), `k-between`, `k-grow`, `k-clip` (ellipsis), `k-grid2`, `k-grid3`, `k-divider`, `k-muted`, `k-data`, `k-strong`, `k-heading`.
- If the kit lacks something, build it in your suite under `src/components/` from the same variables. A suite may add its own CSS: `import './styles.css'` in `ui.tsx`. Prefix its classes with the suite name.
- The panel is 360 by 600 px. Nothing may scroll sideways, and the first screen should already show the content.
- Write for people: say what happened and what to do next. "3 layers skipped: they sit inside an instance."

In `ui.tsx`, give each tool a `group` so the home list reads as two or three short sections, and optionally a `home` component with a one-card readout of the file.

Tables come in and go out through `@ofp/shared`, in the panel only: `openTable(name, bytes, textToRows)` reads a dropped Excel, CSV or JSON file as rows per sheet, `textToRows` reads pasted text (CSV, tabs, JSON, Markdown), and `writeXlsx` writes a workbook. Do not import them in the sandbox.

Work that needs pixels happens in the UI: ask the sandbox for bytes (`node.exportAsync(...)` returns a `Uint8Array`), process them on a canvas, then either save a file or send bytes back for the sandbox to place with `figma.createImage(bytes)`.

## Network

A plugin can only reach hosts listed in `manifest.json` under `networkAccess.allowedDomains`, and only from the UI. A suite with no network keeps `"allowedDomains": ["none"]`. If a tool needs a host, list exactly that host and add a `reasoning` string. The iframe has a `null` origin, so the host must send `Access-Control-Allow-Origin: *`. Never send file contents anywhere without the person choosing it in that tool.

## Pure logic and tests

Anything that can be a pure function goes in `src/lib/` and gets a `*.test.ts` beside it (vitest): parsers, formatters, geometry, colour maths, layout, encoders. Handlers and components stay thin. Tests must check real values, not just that something ran.

## Preview

`plugins/<suite>/preview.json` maps handler names to sample return values. With it, the built UI opens in a normal browser:

```
node scripts/build.mjs <suite>
node scripts/preview.mjs
# http://localhost:4173/preview/?plugin=<suite>&tool=<id>,<id>&theme=dark
```

To look at every panel of a suite without opening a browser, write screenshots to a folder (light and dark, 360 by 600 at 2x):

```
node scripts/shots.mjs --suite <suite> --out <folder>
```

Give every handler that a panel calls on open a realistic sample, so each panel shows a filled state. Two keys are special: `"storage": { "find.settings": { … } }` seeds saved settings (the keys passed to `useStored`), and `"selection": { "count": 3, "names": […], "types": […], "pageName": "…" }` replaces the sample selection.

## Checks

Run these for your suite and fix everything they report:

```
npx tsc --noEmit -p plugins/<suite>/tsconfig.json
npx vitest run plugins/<suite>
node scripts/build.mjs <suite>
```
