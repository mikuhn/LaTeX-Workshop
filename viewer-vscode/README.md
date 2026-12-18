# tab-vscode PDF viewer

The webview of the `tab-vscode` viewer (`latex-workshop.view.pdf.viewer`). Its extension side is `src/preview/viewer/vscodepanel.ts`.

## Source

The built-in PDF preview of VS Code, [`extensions/pdf-preview`](https://github.com/microsoft/vscode/tree/ad4307799fd2c657eea3458f380253bb56d1e5d1/extensions/pdf-preview) of microsoft/vscode, at commit `ad4307799fd2c657eea3458f380253bb56d1e5d1` (2026-12-18).

| File here | Upstream |
|---|---|
| `index.ts` | `preview-src/index.ts` |
| `index.css` | `preview-src/index.css` |
| `build.mjs` | adapted from `esbuild.webview.mts` |
| `../src/preview/viewer/vscodepanel.ts` | `getHtml()` and parts of `PdfPreview` adapted from `src/extension.ts` |

## Licenses

- Code from VS Code: MIT, Copyright (c) Microsoft Corporation, see [LICENSE.txt](LICENSE.txt). The build copies it to `out/viewer-vscode/`.
- pdf.js (`pdfjs-dist` 6.2.108, the version LaTeX Workshop already uses; upstream uses 6.4.299): Apache-2.0. The build copies its `LICENSE`, CMaps and standard fonts, with their license files, to `out/viewer-vscode/pdfjs/`.

## Changes

- `index.ts`: imports and calls `registerSyncTeX()` from `synctex.ts`. Otherwise unchanged.
- `index.css`: unchanged.
- New: `synctex.ts` and `synctex.css` (forward and inverse SyncTeX), `globals.d.ts`, `tsconfig.json`.
- `build.mjs`: copies all CMaps and standard fonts, not a subset.
- Extension side, compared to `src/extension.ts`:
  - no outline, which needs the proposed API `customEditorOutline`
  - no status bar entries, no zoom or go to page commands
  - English only, no `vscode.l10n`
  - reloads through LaTeX Workshop's PDF watcher

## Updating from upstream

Copy `preview-src/index.ts` and `index.css` again, keep the two `registerSyncTeX` lines in `index.ts`, update the commit above, and compare `getHtml()` in `src/extension.ts` with the one in `vscodepanel.ts`.
