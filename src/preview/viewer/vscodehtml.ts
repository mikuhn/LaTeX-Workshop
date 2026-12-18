/**
 * The page of the tab-vscode viewer, kept apart from vscodepanel.ts to compare
 * it with getHtml() in src/extension.ts of VS Code's pdf-preview, see
 * viewer-vscode/README.md.
 */
import * as vscode from 'vscode'
import * as crypto from 'crypto'

export {
    getHtml
}

function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, character => `&#${character.charCodeAt(0)};`)
}

/**
 * The page of the webview, as in the preview of VS Code (MIT, Copyright (c)
 * Microsoft Corporation), but in English only.
 */
function getHtml(webview: vscode.Webview, root: vscode.Uri): string {
    const nonce = crypto.randomBytes(16).toString('hex')
    const rootUri = webview.asWebviewUri(root).toString()
    const zoomLevels = [
        { label: 'Fit Width', value: 'page-width' },
        { label: 'Fit Page', value: 'page-fit' },
        ...[0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map(scale => ({ label: `${scale * 100}%`, value: String(scale) })),
    ]
    const zoomOptions = zoomLevels.map(({ label, value }) => `<option value="${value}">${escapeHtml(label)}</option>`).join('')
    const button = (id: string, label: string, svgPath: string) => `<button id="${id}" type="button" title="${label}" aria-label="${label}"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${svgPath}"/></svg></button>`
    return `<!DOCTYPE html>
<html lang="${vscode.env.language}">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; worker-src blob:; connect-src ${webview.cspSource}; img-src ${webview.cspSource} blob: data:; style-src ${webview.cspSource}; font-src data:">
    <link rel="stylesheet" href="${rootUri}/index.css">
</head>
<body>
    <div id="viewerContainer" tabindex="0"><div class="pdfViewer"></div></div>
    <div id="toolbar" role="group" inert aria-label="Page and Zoom" data-page-count="of {1}" data-page-of-pages="({0} of {1})" data-no-page="This document has no page {0}.">
        <div id="pageError" role="alert"></div>
        <input id="pageInput" spellcheck="false" aria-describedby="pageCount" aria-label="Page">
        <span id="pageCount"></span>
        <button id="zoomOut" title="Zoom Out" aria-label="Zoom Out">&minus;</button>
        <select id="zoomSelect" title="Zoom" aria-label="Zoom"><option value="" hidden disabled></option>${zoomOptions}</select>
        <button id="zoomIn" title="Zoom In" aria-label="Zoom In">+</button>
    </div>
    <div id="message" role="alert"></div>
    <div id="findWidget" role="dialog" aria-label="Find" hidden data-matches="{0} of {1}" data-no-results="No results">
        <input id="findInput" type="text" autocomplete="off" spellcheck="false" placeholder="Find" aria-label="Find" aria-describedby="findCount">
        <span id="findCount"></span>
        ${button('findPrevious', 'Previous Match', 'M8 13V3.5M3.5 8 8 3.5 12.5 8')}
        ${button('findNext', 'Next Match', 'M8 3v9.5M3.5 8 8 12.5 12.5 8')}
        ${button('findClose', 'Close', 'M4 4l8 8M12 4l-8 8')}
    </div>
    <div id="findStatus" role="status"></div>
    <script type="module" src="${rootUri}/index.js" nonce="${nonce}"></script>
</body>
</html>`
}
