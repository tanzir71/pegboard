# Pegboard

53 open-source Figma tools in nine plugin suites, with no paywall, no trial counter and no account.

Each suite is one Figma plugin for one kind of job. They cover work that popular plugins charge for: token
export, contrast audits, copy round-trips, batch export, email HTML, charts, tracing. Everything is MIT
licensed and built from one shared kit.

![Pegboard: the plugins you pay for, rebuilt in the open](docs/design/cover.png)

<p>
  <img src="docs/shots/tokens-export.png" width="240" alt="Export tokens panel">
  <img src="docs/shots/audit-contrast.png" width="240" alt="Contrast panel">
  <img src="docs/shots/export-compress.png" width="240" alt="Compress panel">
</p>

The panels follow Figma's own interface (its type, spacing and light and dark theme colours), and each one
opens on the layers, files or colours it works on. The landing page lives in [`docs/index.html`](docs/index.html).

## Suites

| # | Suite | Tools | Network access |
|---|---|---|---|
| 01 | **Tokens** | Export tokens, Import tokens, Styles to variables, Scales, Modes, Rebind | none |
| 02 | **Audit** | Lint, Contrast, Vision, Touch targets, Type audit, Focus order | none |
| 03 | **Copy** | Populate, Text sheet, Find and replace, Tables, Translate, Proofread, Pseudo-localize | `api.anthropic.com` (Translate and Proofread only) |
| 04 | **Tidy** | Rename, Select similar, Instances, Fonts, Clean, Arrange | none |
| 05 | **Handoff** | Code, Inspect, Specs, Variants, Email, Asset list | none |
| 06 | **Export** | Compress, Batch export, PDF, Slides, Favicons, Compare | none |
| 07 | **Assets** | Icons, Avatars, Mockups, Placeholders, Flags and logos | `api.iconify.design`, `picsum.photos` and its image host `fastly.picsum.photos` |
| 08 | **Draw** | Charts, Flows, Isometric, Blobs and waves, Patterns, QR codes | none |
| 09 | **Image** | Trace, Filters, Noise, Mesh gradients, Shadows | none |

Figma blocks any request to a host that a plugin's manifest does not list, so the last column is enforced by
the editor, not by a promise.

## Install

You need [Node.js](https://nodejs.org) 20 or newer and [pnpm](https://pnpm.io) 10.

```sh
git clone https://github.com/tanzir71/pegboard
cd pegboard
pnpm install
pnpm build
```

Then, in the Figma desktop app:

1. Open **Plugins**, then **Development**, then **Import plugin from manifest**.
2. Pick `plugins/<suite>/manifest.json`, for example `plugins/tokens/manifest.json`.
3. Run the suite from **Plugins**, then **Development**. Each tool also has its own menu entry.

Repeat step 2 for every suite you want. `pnpm build tokens audit` builds only the suites you name.

## Develop

| Command | What it does |
|---|---|
| `pnpm dev` | Rebuilds every suite when a file changes |
| `pnpm build [suite ...]` | Builds `plugins/<suite>/dist/code.js` and a single-file `dist/ui.html` |
| `pnpm typecheck` | Type-checks the kit and every suite |
| `pnpm test` | Runs the unit tests |
| `pnpm preview` | Serves the repo so a built panel opens in a normal browser, outside Figma |
| `pnpm shots` | Re-captures the screenshots in `docs/shots` from the built panels (needs Chrome or Edge) |

With `pnpm preview` running, open `http://localhost:4173/preview/?plugin=tokens&tool=export`. The page stands in
for the Figma sandbox and answers the panel's calls from `plugins/<suite>/preview.json`. Add `&theme=dark` for
the dark theme.

### Layout

```
packages/shared    colour, CSV and text helpers, and the typed bridge between panel and sandbox
packages/sandbox   helpers for the code that runs inside Figma (selection, fonts, placing nodes)
packages/kit       the panel kit: components, styles, icons, file helpers
plugins/<suite>    one plugin per suite: manifest.json, src/main.ts, src/ui.tsx, src/tools, src/lib
preview            the browser harness
docs               landing page, design exports and the authoring guide
```

[`docs/authoring.md`](docs/authoring.md) explains how a suite is put together and the rules a new tool must
follow. The panels were designed in Figma first, after a study of the panels of ten widely used plugins;
exports of those designs are in [`docs/design`](docs/design).

## Translate and Proofread

These two tools in the Copy suite call the Claude API from your machine with your own key. Nothing else in
Pegboard uses a model.

- Create an API key in the [Claude Console](https://platform.claude.com) and paste it into the tool's settings.
  It is kept in Figma's client storage on your machine and sent only to `api.anthropic.com`.
- The default model is Claude Opus 5.6. Claude Sonnet 5.6 and Claude Haiku 5.5 can be picked in the panel.
- Claude Opus 5.6 needs an organisation with 30-day data retention. If yours uses zero data retention, the API
  rejects the request; pick another model in the panel.
- Server-side fallbacks are switched on for Opus and Sonnet: if a safety classifier declines a request, the API
  may answer it with another Claude model instead of failing.
- Usage is billed to your Claude Console organisation.

## What is not here

| Kind of plugin | Why it stays out |
|---|---|
| Hosted generators and web capture | Design-from-prompt tools and page importers need a server or a headless browser |
| Proprietary asset libraries | The artwork is the product. Assets offers open sets with their licences shown |
| Background removal and upscaling | These need a 40 to 200 MB model, and the permissively licensed options are thin |
| Features Figma now ships | Motion, video export and text on a path are built into the editor |

Some limits come from the Plugin API itself: exports are RGB only (no CMYK), images cap at 4,096 px a side, and
Mockups can tilt a frame but cannot apply true perspective.

## Status

Pegboard is new and has not been published to Figma Community.

<!-- status:start -->
What has been checked, as of 23 December 2026:

- Type checks, 1,671 unit tests and all nine builds pass.
- 129 of the 132 actions that read or change a file were run against a real Figma design file. That found four
  bugs, all fixed. Three small fixes to Draw came after that run and have unit tests.
- Every panel was opened in a browser with sample data, in the light and dark themes.

What has not been checked yet:

- The plugins have not been run inside the Figma desktop app, so expect rough edges in downloads, the clipboard,
  drag and drop, and undo.
- Translate and Proofread have not been tried with a live API key.
- Very large files.

Known limits: focus order badges can cover the start of a short label, and the padding bands in Specs are square even
when the frame has rounded corners.

Bug reports with the suite, the tool and what was selected are the most useful thing you can send.
<!-- status:end -->

"Pegboard" and the suite names are working names. Pegboard is independent of every plugin it is compared with
and does not match each of them feature for feature.

## Bundled libraries

| Library | Used by | Licence |
|---|---|---|
| [Preact](https://preactjs.com) | every panel | MIT |
| [fflate](https://github.com/101arrowz/fflate) | zip and PPTX output | MIT |
| [pdf-lib](https://pdf-lib.js.org) | Export: PDF | MIT |
| [UPNG.js](https://github.com/photopea/UPNG.js) | Export: Compress, Image | MIT |
| [pako](https://github.com/nodeca/pako) | Export | MIT and Zlib |
| [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) | Draw: QR codes | MIT |
| [imagetracerjs](https://github.com/jankovicsandras/imagetracerjs) | Image: Trace | Unlicense |
| [DiceBear](https://www.dicebear.com) core and the Initials, Shapes, Thumbs, Open Peeps and Lorelei styles | Assets: Avatars | code MIT, artwork CC0 1.0 |
| [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript) | Copy: Translate, Proofread | Apache-2.0 |
| [Inter](https://rsms.me/inter/) | every panel | OFL-1.1 |
| [Geist Mono](https://vercel.com/font) | code in panels | OFL-1.1 |
| [Lucide](https://lucide.dev) | panel icons | ISC |

Icons and logos fetched by the Assets suite come from the [Iconify](https://iconify.design) API and keep the
licence of their own set, which the panel shows. Placeholder photos come from
[Lorem Picsum](https://picsum.photos).

## Licence

[MIT](LICENSE). Figma is a trademark of Figma, Inc., which does not endorse or sponsor this project.
