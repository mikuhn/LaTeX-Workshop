# tab-vscode PDF viewer

The webview of the `tab-vscode` viewer (`latex-workshop.view.pdf.viewer`). Its extension side is `src/preview/viewer/vscodepanel.ts` and `vscodehtml.ts`.

## Source

The built-in PDF preview of VS Code, [`extensions/pdf-preview`](https://github.com/microsoft/vscode/tree/main/extensions/pdf-preview) of microsoft/vscode, at the release tag in [UPSTREAM](UPSTREAM).

| File here | Upstream |
|---|---|
| `index.ts` | `preview-src/index.ts` |
| `index.css` | `preview-src/index.css` |
| `build.mjs` | adapted from `esbuild.webview.mts` |
| `../src/preview/viewer/vscodehtml.ts` | `getHtml()` of `src/extension.ts` |
| `../src/preview/viewer/vscodepanel.ts` | parts of `PdfPreview` of `src/extension.ts` |

## Licenses

- Code from VS Code: MIT, Copyright (c) Microsoft Corporation, see [LICENSE.txt](LICENSE.txt). The build copies it to `out/viewer-vscode/`.
- pdf.js (`pdfjs-dist`, the version LaTeX Workshop already uses): Apache-2.0. The build copies its `LICENSE`, CMaps and standard fonts, with their license files, to `out/viewer-vscode/pdfjs/`.

## Changes

- `index.ts`: imports and calls `registerSyncTeX()` from `synctex.ts`. Otherwise unchanged.
- `index.css`: unchanged.
- New: `synctex.ts` and `synctex.css` (forward and inverse SyncTeX), `globals.d.ts`, `tsconfig.json`, `update.mjs`, `test/`, `l10n/`.
- `build.mjs`: copies all CMaps and standard fonts, not a subset.
- `vscodepanel.ts`, compared to `src/extension.ts`:
  - no outline, which needs the proposed API `customEditorOutline`
  - no status bar entries, no zoom or go to page commands
  - reloads through LaTeX Workshop's PDF watcher

## Translations

`vscodehtml.ts` and `vscodepanel.ts` use the strings of upstream with `vscode.l10n.t()`. Their translations are in `l10n/bundle.l10n.<language>.json`.

For the languages of LaTeX Workshop (`package.nls.*.json`), `update.mjs` copies missing texts that pdf.js has too (zoom, page, find) from its translations in `viewer/locale/`, and once VS Code's language packs ([microsoft/vscode-loc](https://github.com/microsoft/vscode-loc)) have pdf-preview, all of theirs; they have none yet.

Apart from German, the translations are only these copies. German has all texts: the others come from the find widget of VS Code's language packs or are written and reviewed for LaTeX Workshop. Missing texts show in English.

## Updating from upstream

1. Pick a release tag of VS Code, e.g. `1.151.0`.
2. `node viewer-vscode/update.mjs <tag>` replaces `index.ts` and `index.css` with the ones of the tag, adds the `registerSyncTeX` lines to `index.ts` again, writes the tag to `UPSTREAM`, updates the translations (see above), and shows the upstream changes since the previous tag, including the `pdfjs-dist` versions of upstream and LaTeX Workshop. It stops if `index.ts` no longer has the lines the hook goes after.
3. Port the changes it shows by hand:
   - `src/extension.ts`: `getHtml()` to `vscodehtml.ts`, message types and the rest to `vscodepanel.ts`
   - `esbuild.webview.mts` to `build.mjs`
4. `npm run compile`. If `index.ts` needs a newer pdf.js than LaTeX Workshop's, give this viewer its own version with an npm alias, e.g. `"pdfjs-dist-vscode": "npm:pdfjs-dist@<version>"`, rather than changing the one of the full viewer.
5. Add new strings of `vscode.l10n.t()` to `l10n/bundle.l10n.de.json`.
6. `npm run test-viewer-vscode`, then try the viewer with F5.
7. Update the tables above if files moved.

## Test

`npm run compile && npm run test-viewer-vscode` loads the page of `getHtml()` in headless Chrome and checks loading a PDF, SyncTeX in both directions, and the translation files, with `test/fixture.pdf` and the records of `synctex view` for it in `test/fixture.json`.

It drives an installed Chrome, Chromium or Edge with the DevTools protocol over `ws`, with no further dependency. `CHROME` selects the binary; without one, the test is skipped.

After a change to `test/fixture.tex`, build it with `pdflatex -synctex=1` and update `fixture.json` from `synctex view -i <line>:1:fixture.tex -o fixture.pdf`.
