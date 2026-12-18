/**
 * The tab-vscode PDF viewer: a webview based on the built-in PDF preview of VS Code
 * (extensions/pdf-preview of microsoft/vscode, MIT), see viewer-vscode/. Unlike
 * the full viewer, it receives the PDF and SyncTeX messages with postMessage,
 * so it needs neither the HTTP server nor a WebSocket.
 */
import * as vscode from 'vscode'
import * as path from 'path'
import { lw } from '../../lw'
import type { SyncTeXRecordToPDF, SyncTeXRecordToPDFAll } from '../../types'
import { getHtml } from './vscodehtml'

const logger = lw.log('Viewer', 'VSCode')

export {
    find,
    getPanels,
    locate,
    populate,
    refresh
}

type WebviewMessage =
    | { readonly type: 'ready' }
    | { readonly type: 'loaded', readonly load: number, readonly pageCount: number }
    | { readonly type: 'view', readonly page: number, readonly section: number, readonly scale: number }
    | { readonly type: 'password', readonly incorrect: boolean, readonly load: number }
    | { readonly type: 'findQuery', readonly query: string }
    | { readonly type: 'error' }
    | { readonly type: 'synctex', readonly page: number, readonly pos: [number, number], readonly textBeforeSelection: string, readonly textAfterSelection: string }

type ExtensionMessage =
    | { readonly type: 'load', readonly data: Uint8Array }
    | { readonly type: 'message', readonly text: string, readonly load?: number }
    | { readonly type: 'password', readonly password: string, readonly load: number }
    | { readonly type: 'find', readonly query: string, readonly previous?: boolean }
    | { readonly type: 'reveal', readonly records: SyncTeXRecordToPDF | SyncTeXRecordToPDFAll[] }
    | { readonly type: 'config', readonly synctexKeybinding: 'ctrl-click' | 'double-click' }

const panelMap = new Map<string, Set<VSCodeViewerPanel>>()
/** The tab-vscode viewer that is active, which runs the find commands. */
let activePanel: VSCodeViewerPanel | undefined
/** The last search, which the find widget shares across viewers. */
let findQuery = ''

lw.onConfigChange('view.pdf.internal.synctex.keybinding', () => {
    panelMap.forEach(panels => panels.forEach(panel => panel.sendConfig()))
})

function toKey(pdfUri: vscode.Uri): string {
    return pdfUri.toString(true).toLocaleUpperCase()
}

function getPanels(pdfUri: vscode.Uri): Set<VSCodeViewerPanel> {
    return panelMap.get(toKey(pdfUri)) ?? new Set()
}

class VSCodeViewerPanel {
    /** Whether the webview shows the current version of the PDF, so that it can reveal a SyncTeX record. */
    private loaded = false
    private pendingRecord: SyncTeXRecordToPDF | SyncTeXRecordToPDFAll[] | undefined
    private loads = 0
    private disposed = false

    constructor(readonly pdfUri: vscode.Uri, readonly webviewPanel: vscode.WebviewPanel) {
        const root = vscode.Uri.file(path.join(lw.extensionRoot, 'out', 'viewer-vscode'))
        webviewPanel.webview.options = { enableScripts: true, localResourceRoots: [root] }
        webviewPanel.webview.html = getHtml(webviewPanel.webview, root)
        webviewPanel.webview.onDidReceiveMessage((message: WebviewMessage) => this.onMessage(message))
        webviewPanel.onDidChangeViewState(() => {
            if (this.webviewPanel.visible) {
                this.flush()
            }
            this.updateActive()
        })
        webviewPanel.onDidDispose(() => {
            this.disposed = true
            this.updateActive()
        })
        this.updateActive()
    }

    private updateActive() {
        const active = !this.disposed && this.webviewPanel.active ? this : activePanel === this ? undefined : activePanel
        if (active !== activePanel) {
            activePanel = active
            void vscode.commands.executeCommand('setContext', 'latex-workshop.vscodeViewerActive', activePanel !== undefined)
        }
    }

    post(message: ExtensionMessage) {
        if (!this.disposed) {
            void this.webviewPanel.webview.postMessage(message)
        }
    }

    sendConfig() {
        const configuration = vscode.workspace.getConfiguration('latex-workshop')
        this.post({ type: 'config', synctexKeybinding: configuration.get('view.pdf.internal.synctex.keybinding', 'ctrl-click') })
    }

    /**
     * Reveals `record` once the webview shows the PDF, which may be after the
     * build that SyncTeX ran for, and after the panel was shown.
     */
    reveal(record: SyncTeXRecordToPDF | SyncTeXRecordToPDFAll[]) {
        this.pendingRecord = record
        if (!this.webviewPanel.visible) {
            this.webviewPanel.reveal(this.webviewPanel.viewColumn, true)
        }
        this.flush()
    }

    private flush() {
        if (this.pendingRecord && this.loaded && this.webviewPanel.visible) {
            this.post({ type: 'reveal', records: this.pendingRecord })
            this.pendingRecord = undefined
        }
    }

    async load() {
        const load = ++this.loads
        const data = await vscode.workspace.fs.readFile(this.pdfUri).then(undefined, () => new Uint8Array())
        if (load !== this.loads) {
            return
        }
        if (this.loaded && !isCompletePdf(data)) {
            // Keep showing the document while the file is being written
            return
        }
        this.loaded = false
        // A copy: a Node.js buffer would be sent as JSON
        this.post({ type: 'load', data: new Uint8Array(data) })
    }

    private async onMessage(message: WebviewMessage) {
        switch (message.type) {
            case 'ready':
                this.loaded = false
                this.sendConfig()
                await this.load()
                break
            case 'loaded': {
                this.loaded = true
                lw.event.fire(lw.event.ViewerPageLoaded)
                const configuration = vscode.workspace.getConfiguration('latex-workshop')
                if (!this.pendingRecord && configuration.get('synctex.afterBuild.enabled') as boolean) {
                    logger.log('SyncTex after build invoked.')
                    lw.locate.synctex.toPDF(this.pdfUri)
                }
                this.flush()
                break
            }
            case 'synctex': {
                const { page, pos, textBeforeSelection, textAfterSelection } = message
                await lw.locate.synctex.toTeX({ type: 'reverse_synctex', pdfFileUri: this.pdfUri.toString(true), page, pos, textBeforeSelection, textAfterSelection }, this.pdfUri)
                break
            }
            case 'findQuery':
                findQuery = message.query
                break
            case 'password': {
                const password = await vscode.window.showInputBox({
                    password: true,
                    ignoreFocusOut: true,
                    prompt: message.incorrect
                        ? vscode.l10n.t('The password is incorrect. Enter the password of {0}.', path.basename(this.pdfUri.path))
                        : vscode.l10n.t('Enter the password of {0}.', path.basename(this.pdfUri.path))
                })
                this.post(password === undefined
                    ? { type: 'message', text: vscode.l10n.t('The PDF is protected with a password.'), load: message.load }
                    : { type: 'password', password, load: message.load })
                break
            }
            case 'error':
                this.post({ type: 'message', text: vscode.l10n.t('The file is not a valid PDF document.') })
                break
            default:
                break
        }
    }
}

function populate(pdfUri: vscode.Uri, webviewPanel: vscode.WebviewPanel): VSCodeViewerPanel {
    const panel = new VSCodeViewerPanel(pdfUri, webviewPanel)
    const key = toKey(pdfUri)
    if (!panelMap.has(key)) {
        panelMap.set(key, new Set())
    }
    const panels = panelMap.get(key) as Set<VSCodeViewerPanel>
    panels.add(panel)
    webviewPanel.onDidDispose(() => {
        panels.delete(panel)
        if (panels.size === 0) {
            panelMap.delete(key)
        }
    })
    lw.watcher.pdf.add(pdfUri)
    logger.log(`Open tab-vscode PDF viewer for ${pdfUri.toString(true)}`)
    return panel
}

/**
 * Opens the find widget of the active tab-vscode viewer, or with `previous`, goes to
 * the previous or next match.
 */
function find(previous?: boolean) {
    activePanel?.post({ type: 'find', query: findQuery, previous })
}

/**
 * Reloads the tab-vscode viewers of `pdfUri`, or of all PDF files.
 */
function refresh(pdfUri?: vscode.Uri) {
    const panels = pdfUri ? [getPanels(pdfUri)] : [...panelMap.values()]
    panels.forEach(set => set.forEach(panel => void panel.load()))
}

/**
 * Reveals `record` in the tab-vscode viewers of `pdfUri`.
 *
 * @returns Whether a tab-vscode viewer of `pdfUri` is open.
 */
function locate(pdfUri: vscode.Uri, record: SyncTeXRecordToPDF | SyncTeXRecordToPDFAll[]): boolean {
    const panels = getPanels(pdfUri)
    panels.forEach(panel => panel.reveal(record))
    return panels.size > 0
}

/**
 * Whether `data` has the PDF signature in its first and the end of file
 * marker in its last 1024 bytes. A file that is still being written lacks the
 * marker.
 */
function isCompletePdf(data: Uint8Array): boolean {
    const text = (start: number, end?: number) => String.fromCharCode(...data.subarray(start, end))
    return text(0, 1024 + 5).includes('%PDF-') && text(-1024).includes('%%EOF')
}
