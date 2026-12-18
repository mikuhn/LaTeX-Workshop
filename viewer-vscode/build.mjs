/*---------------------------------------------------------------------------------------------
 *  Bundles the tab-vscode PDF viewer into out/viewer-vscode, after extensions/pdf-preview/esbuild.webview.mts
 *  of microsoft/vscode (MIT, Copyright (c) Microsoft Corporation).
 *
 *  node viewer-vscode/build.mjs [--watch]
 *--------------------------------------------------------------------------------------------*/
import * as esbuild from 'esbuild'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

// Not import.meta.dirname, which needs Node.js 20.11, while CONTRIBUTING.md asks for v18
const srcDir = path.dirname(fileURLToPath(import.meta.url))
const outDir = path.join(srcDir, '..', 'out', 'viewer-vscode')
const pdfjsDir = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))

/**
 * Copies the files that pdf.js loads while it runs: its worker, the CMaps and standard fonts (unlike
 * the preview of VS Code, all of them, since LaTeX documents can use any), the icons of annotations
 * and the page loading indicator. The JPEG 2000 and JBIG2 image decoders are left out, as in VS Code.
 */
function copyPdfJsFiles() {
    const copy = (from, to) => fs.cpSync(path.join(pdfjsDir, from), path.join(outDir, to), { recursive: true })
    copy('build/pdf.worker.min.mjs', 'pdfjs/pdf.worker.min.mjs')
    copy('cmaps', 'pdfjs/cmaps')
    copy('standard_fonts', 'pdfjs/standard_fonts')
    for (const file of fs.readdirSync(path.join(pdfjsDir, 'web/images')).filter(name => name.startsWith('annotation-') || name === 'loading-icon.gif')) {
        copy(`web/images/${file}`, `images/${file}`)
    }
}

const options = {
    entryPoints: { index: path.join(srcDir, 'index.ts') },
    outdir: outDir,
    bundle: true,
    format: 'esm',
    target: 'es2022',
    minify: true,
    sourcemap: true,
    // The viewer styles of pdf.js refer to images of controls that the viewer doesn't show
    external: ['*.gif', '*.png', '*.svg'],
    logLevel: 'info',
}

fs.rmSync(outDir, { recursive: true, force: true })
copyPdfJsFiles()
if (process.argv.includes('--watch')) {
    await (await esbuild.context(options)).watch()
} else {
    await esbuild.build(options)
}
