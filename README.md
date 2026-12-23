# Pegboard

69 open-source Figma tools in nine plugin suites, with no paywall, no trial counter and no account.

Each suite is one Figma plugin for one kind of job. They cover work that popular plugins charge for: image
tracing and filters, token export, contrast audits, copy round-trips, PDFs from many frames, email HTML, 3D mockups,
charts.
Everything is MIT licensed and built from one shared kit. See it at
[tanzir71.github.io/pegboard](https://tanzir71.github.io/pegboard/).

![Pegboard: the plugins you pay for, rebuilt in the open](docs/design/cover.png)

<p>
  <img src="docs/shots/image-home.png" width="240" alt="Pegboard Image start screen">
  <img src="docs/shots/image-trace.png" width="240" alt="Trace panel">
  <img src="docs/shots/image-looks.png" width="240" alt="Filters panel with every look open">
</p>

The panels follow Figma's own interface (its type, spacing and light and dark theme colours), and each one
opens on the layers, files or colours it works on. The landing page is [`docs/index.html`](docs/index.html).

## Suites

| # | Suite | Tools | Network access |
|---|---|---|---|
| 01 | **Image** | Trace, Filters, Noise, Mesh gradients, Shadows | none |
| 02 | **Tokens** | Export tokens, Import tokens, Scales, Styles to variables, Bulk edit, Modes, Usage, Rebind | none |
| 03 | **Audit** | Report, Lint, Contrast, Palette contrast, Vision, Touch targets, Type audit, Focus order, Annotations | none |
| 04 | **Copy** | Populate, Text sheet, Find and replace, Tables, Translate, Proofread, Rewrite, Right to left, Pseudo-localize | `api.anthropic.com` (Translate, Proofread and Rewrite), `sheets.googleapis.com` and `api.airtable.com` (Populate and Tables, if you connect them) |
| 05 | **Tidy** | Rename, Select similar, Make components, Instances, Fonts, Colours, Clean, Arrange | none |
| 06 | **Handoff** | Code, Inspect, Specs, Variants, Notes, Email, Asset list | none |
| 07 | **Export** | One file, Portfolio shots, Saved exports, PowerPoint to frames, Batch export, Resize, Compress, Favicons, Compare | none |
| 08 | **Assets** | Icons, Flags and logos, Emoji, Photos, Avatars, Placeholders, Mockups | `tanzir71.github.io` (Montro), `api.iconify.design`, `picsum.photos` and its image host `fastly.picsum.photos`, `api.openverse.org`, `api.pexels.com` and its image host `images.pexels.com` |
| 09 | **Draw** | Charts, Flows, Isometric, Blobs and waves, Patterns, Polygon backgrounds, QR codes | none |

Image holds 392 presets: 26 trace styles, 183 filter looks, 51 noise textures, 40 mesh gradients,
83 shadow sets and 9 long shadows. Filters also has 103 effects to stack, reorder and save as looks of your own.
Each one is drawn on the layer you have selected, and its settings stay open to change. They live in
[`plugins/image/src/presets`](plugins/image/src/presets), one line each, so adding your own takes a minute.

Icons in Assets opens on [Montro](https://github.com/tanzir71/montro), an MIT icon library: 8,523 icons in five styles
and three kinds of corner, and 713 logos. Searching it happens inside the plugin, so the words you type are not sent. Ten
other open icon sets are one click away, and the 66 icons people use most work with no connection. The icons in
Pegboard's own panels are Montro too.

Export is built around two jobs that take the most clicks by hand:

- **Many frames, one file.** Pick frames, a section or whole pages, drag them into order, and get one PDF, PowerPoint
  file, GIF, long picture or contact sheet, or one file for each section. PDFs keep their text and links, and can have an
  outline, a password, bleed and a size limit.
- **The same export again.** Save any setup under a name. The next run finds the frames again, says which are new, and
  one button runs every saved export into one zip.

It also lays screens out as shots for Dribbble and Behance, fits one design to 115 sizes for social posts, ads and app
stores, and turns a PowerPoint file into frames with text you can edit.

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
2. Pick `plugins/<suite>/manifest.json`, for example `plugins/image/manifest.json`.
3. Run the suite from **Plugins**, then **Development**. Each tool also has its own menu entry.

Repeat step 2 for every suite you want. `pnpm build image tokens` builds only the suites you name.

## Develop

| Command | What it does |
|---|---|
| `pnpm dev` | Rebuilds every suite when a file changes |
| `pnpm build [suite ...]` | Builds `plugins/<suite>/dist/code.js` and a single-file `dist/ui.html` |
| `pnpm typecheck` | Type-checks the kit and every suite |
| `pnpm test` | Runs the unit tests |
| `pnpm preview` | Serves the repo so a built panel opens in a normal browser, outside Figma |
| `pnpm shots` | Re-captures the screenshots in `docs/shots` from the built panels (needs Chrome or Edge) |

With `pnpm preview` running, open `http://localhost:4173/preview/?plugin=image&tool=filters`. The page stands in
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

## Translate, Proofread and Rewrite

These three tools in the Copy suite call the Claude API from your machine with your own key. Nothing else in
Pegboard uses a model.

- Create an API key in the [Claude Console](https://platform.claude.com) and paste it into the tool's settings.
  It is kept in Figma's client storage on your machine and sent only to `api.anthropic.com`.
- The default model is Claude Opus 5.6. Claude Sonnet 5.6 and Claude Haiku 5.5 can be picked in the panel.
- Claude Opus 5.6 needs an organisation with 30-day data retention. If yours uses zero data retention, the API
  rejects the request; pick another model in the panel.
- Server-side fallbacks are switched on for Opus and Sonnet: if a safety classifier declines a request, the API
  may answer it with another Claude model instead of failing.
- Usage is billed to your Claude Console organisation.

Google Sheets, Airtable and Pexels work the same way: they need a key or token of your own, which is kept in Figma's
client storage and sent only to that service. Without one, Populate takes a dropped or pasted file, and Photos searches
[Openverse](https://openverse.org), which allows about ten searches a day without an account.

## What is not here

| Kind of plugin | Why it stays out |
|---|---|
| Hosted generators and web capture | Design-from-prompt tools and page importers need a server or a headless browser |
| Proprietary asset libraries | The artwork is the product. Assets offers open sets with their licences shown |
| Background removal and upscaling | These need a 40 to 200 MB model, and the permissively licensed options are thin |
| Team services | Cloud or Git sync for tokens, hosted copy platforms and shared reports need a server and an account |
| Features Figma now ships | Motion, video export and text on a path are built into the editor |

Some limits come from the Plugin API itself. Exports are RGB only (no CMYK). A picture placed on the canvas can be
4,096 px a side at most. Perspective is only possible in a picture, so 3D mockups and frames laid over a photo are placed
as images, and Pegboard remembers the frame so they can be updated. Text has no direction setting, so Right to left can
align it but not mark it as Arabic or Hebrew.

## Status

Pegboard is new and has not been published to Figma Community.

<!-- status:start -->
What has been checked, as of 24 December 2026:

- Type checks, 4,328 unit tests and all nine builds pass.
- The code that reads and changes a file was run against a real Figma design file, suite by suite, on layers with mixed
  text, variables, styles, masks, turned layers, nested instances and variants. That turned up 112 bugs, now fixed.
- Of the Export suite, the three actions that put frames on the canvas were run that way: portfolio shots, resized
  designs and imported slides.
- Generated HTML, Tailwind, Vue, Svelte and email code was drawn in Chrome and compared with Figma's own picture of the
  same frames. Between 0.9% and 1.9% of pixels differ, mostly in how text is smoothed.
- Every panel was opened in a browser with sample data, in the light and dark themes.
- 67 icons, logos, flags and emoji, Montro in all five styles, were inserted as vectors and came in at the right size
  and colour.
- PowerPoint import was compared with PowerPoint itself on 46 slides from Microsoft's own templates. Charts come in as
  empty boxes with a note, and reflections, bevels and other 3D effects are left out.
- PDFs with a password open with the right one, and not with a wrong one, in MuPDF. Other readers have not been tried.

What has not been checked yet:

- The plugins have not been run inside the Figma desktop app, so expect rough edges in downloads, the clipboard,
  drag and drop, saved settings and undo.
- Translate, Proofread and Rewrite have not been tried with a live API key, nor Google Sheets, Airtable and Pexels.
- Library components, styles and variables, and very large files.
- The SwiftUI and Compose code has been read, not compiled. Vue and Svelte have not been through their own compilers.
- Emails have not been sent to a real inbox, and QR codes have not been scanned with a phone.

Known limits:

- **Tokens:** Figma has no call to reorder modes. Swapping two variables with each other in one go can leave some line
  height or indent on the old variable, on instance text that has its own colour.
- **Audit:** the low-vision views are illustrations, not a medical simulation.
- **Tidy:** order and flips inside an instance cannot be changed.
- **Handoff:** in Code, diamond gradients come out as radial ones. A gradient stroke stays a gradient only when it is
  inside the layer, even on all sides and over a solid fill; otherwise it becomes one solid colour.
- **Assets:** Openverse allows about ten searches a day without an account, and its photos are about 1,024 px wide.
- **Draw:** connectors follow their layers only while Flows is open. In charts, series after the eighth turn grey.
- **Image:** a long shadow is removed by deleting its layer.

Bug reports with the suite, the tool and what was selected are the most useful thing you can send.
<!-- status:end -->

"Pegboard" and the suite names are working names. Pegboard is independent of every plugin it is compared with
and does not match each of them feature for feature.

## Bundled libraries

| Library | Used by | Licence |
|---|---|---|
| [Preact](https://preactjs.com) | every panel | MIT |
| [fflate](https://github.com/101arrowz/fflate) | zip and PowerPoint files | MIT |
| [pdf-lib](https://pdf-lib.js.org) | Export: One file | MIT |
| [UPNG.js](https://github.com/photopea/UPNG.js) | Export: Compress, Image | MIT |
| [pako](https://github.com/nodeca/pako) | Export | MIT and Zlib |
| [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) | Draw: QR codes | MIT |
| [imagetracerjs](https://github.com/jankovicsandras/imagetracerjs) | Image: Trace | Unlicense |
| [DiceBear](https://www.dicebear.com) core and the Initials, Shapes, Thumbs, Open Peeps and Lorelei styles | Assets: Avatars | code MIT, artwork CC0 1.0 |
| [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript) | Copy: Translate, Proofread, Rewrite | Apache-2.0 |
| [Inter](https://rsms.me/inter/) | every panel | OFL-1.1 |
| [Geist Mono](https://vercel.com/font) | code in panels | OFL-1.1 |
| [Montro](https://github.com/tanzir71/montro) | panel icons, and the offline icons in Assets | MIT |

Montro icons and logos load from the library's own site. The other icon sets, flags, logos and emoji (Fluent Emoji and
Noto Emoji) come from the [Iconify](https://iconify.design) API and keep the licence of their own set, which the panel
shows. Placeholder photos come from [Lorem Picsum](https://picsum.photos). Photos finds public domain pictures through
[Openverse](https://openverse.org), or pictures from [Pexels](https://www.pexels.com) with your own key. Logos are
trademarks of their owners.

Many colours in the mesh gradients come from published palettes:
[A Dictionary of Color Combinations](https://github.com/mattdesl/dictionary-of-colour-combinations) after Sanzo Wada
(MIT, © 2020 Matt DesLauriers), [NatParksPalettes](https://github.com/kevinsblake/NatParksPalettes)
(MIT, © 2022 Kevin S. Blake), [cmocean](https://github.com/matplotlib/cmocean) (MIT, © 2015 Kristen M. Thyng) and
[Scientific colour maps](https://www.fabiocrameri.ch/colourmaps/) by Fabio Crameri (MIT). A few follow Werner's
Nomenclature of Colours (1814) and the [traditional colours of Japan](https://en.wikipedia.org/wiki/Traditional_colors_of_Japan).
Many shadows are fitted to the published steps of open design systems, such as Tailwind CSS, Material Design and Primer.

The sample photo, in the Image suite and in the pictures of the panels, is
[Summer Palace](https://www.flickr.com/photos/danielbuechele/6061409035/) by danielbuechele on Flickr, used under
[CC BY 2.0](https://creativecommons.org/licenses/by/2.0/). It was cropped and resized, and the pictures show it
traced, filtered and textured. "Halden Tours" in the sample data is made up.

## Licence

[MIT](LICENSE). Figma is a trademark of Figma, Inc., which does not endorse or sponsor this project.
