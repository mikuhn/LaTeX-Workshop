import * as vscode from 'vscode'
import { lw } from '../../lw'
import type { ViewerMode } from '../../types'
import { insert } from './pdfviewermanager'
import { populate } from './pdfviewerpanel'
import * as vscodeViewer from './vscodepanel'

export {
    hook
}

class PdfViewerHookProvider implements vscode.CustomReadonlyEditorProvider {
    openCustomDocument(uri: vscode.Uri) {
        return {
            uri,
            dispose: () => {}
        }
    }

    async resolveCustomEditor(document: vscode.CustomDocument, webviewPanel: vscode.WebviewPanel) {
        const configuration = vscode.workspace.getConfiguration('latex-workshop')
        const viewerLocation = configuration.get<ViewerMode>('view.pdf.viewer', 'tab')
        if (viewerLocation === 'tab') {
            webviewPanel.webview.options = {
                ...webviewPanel.webview.options,
                enableScripts: true
            }
            const pdfPanel = await populate(document.uri, webviewPanel)
            void insert(pdfPanel)
        } else if (viewerLocation === 'tab-vscode') {
            vscodeViewer.populate(document.uri, webviewPanel)
        } else {
            webviewPanel.onDidChangeViewState(e => { e.webviewPanel.dispose() })
            if (document.uri === undefined || !document.uri.fsPath.toLocaleLowerCase().endsWith('.pdf')) {
                return
            }
            void lw.viewer.viewInWebviewPanel(document.uri, 'current', false)
        }
    }
}

const hook = new PdfViewerHookProvider()
