/*---------------------------------------------------------------------------------------------
 *  Updates the files copied from extensions/pdf-preview of microsoft/vscode to a release tag,
 *  and shows how upstream changed since the tag in UPSTREAM. See README.md.
 *
 *  node viewer-vscode/update.mjs <tag>
 *--------------------------------------------------------------------------------------------*/
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const dir = path.dirname(fileURLToPath(import.meta.url))
const upstreamFile = path.join(dir, 'UPSTREAM')

/** Copied files, with the upstream path of each. */
const copied = { 'index.ts': 'preview-src/index.ts', 'index.css': 'preview-src/index.css' }
/** Upstream files that LaTeX Workshop adapted by hand: only their changes are shown. */
const adapted = ['src/extension.ts', 'esbuild.webview.mts', 'package.json']

/** The lines that index.ts gets, after the line that each follows or precedes. */
const hooks = [
    { after: "import './index.css';\n", line: "import { registerSyncTeX } from './synctex';\n" },
    { before: "vscode.postMessage({ type: 'ready' });\n", line: 'registerSyncTeX(vscode, viewer, container);\n\n' },
]

async function download(tag, file) {
    const url = `https://raw.githubusercontent.com/microsoft/vscode/${tag}/extensions/pdf-preview/${file}`
    const response = await fetch(url)
    if (!response.ok) {
        throw new Error(`${url}: ${response.status} ${response.statusText}`)
    }
    return response.text()
}

function addHooks(source) {
    for (const { after, before, line } of hooks) {
        const anchor = after ?? before
        if (!source.includes(anchor)) {
            throw new Error(`index.ts no longer contains ${JSON.stringify(anchor)}: add the SyncTeX hook by hand`)
        }
        source = source.replace(anchor, after ? anchor + line : line + anchor)
    }
    return source
}

const tag = process.argv[2]
if (!tag) {
    console.error('Usage: node viewer-vscode/update.mjs <tag>, e.g. 1.151.0')
    process.exit(1)
}
const oldTag = fs.readFileSync(upstreamFile, 'utf8').trim()

// Upstream before and after, to compare
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'viewer-vscode-'))
for (const [version, ref] of [['old', oldTag], ['new', tag]]) {
    for (const file of [...Object.values(copied), ...adapted]) {
        const target = path.join(temp, version, file)
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.writeFileSync(target, await download(ref, file))
    }
}

for (const [local, file] of Object.entries(copied)) {
    const source = fs.readFileSync(path.join(temp, 'new', file), 'utf8')
    fs.writeFileSync(path.join(dir, local), local === 'index.ts' ? addHooks(source) : source)
}
fs.writeFileSync(upstreamFile, `${tag}\n`)

console.log(`Upstream changes from ${oldTag} to ${tag}:\n`)
spawnSync('git', ['--no-pager', 'diff', '--no-index', '--stat', 'old', 'new'], { cwd: temp, stdio: 'inherit' })
spawnSync('git', ['--no-pager', 'diff', '--no-index', 'old', 'new'], { cwd: temp, stdio: 'inherit' })

const pdfjs = (json) => JSON.parse(json).dependencies?.['pdfjs-dist']
const ours = JSON.parse(fs.readFileSync(path.join(dir, '..', 'package.json'), 'utf8')).dependencies['pdfjs-dist']
console.log(`\npdfjs-dist: upstream ${pdfjs(fs.readFileSync(path.join(temp, 'new', 'package.json'), 'utf8'))}, LaTeX Workshop ${ours}`)
console.log(`\nUpdated ${Object.keys(copied).join(' and ')} and UPSTREAM. Port the other changes above by hand, see README.md.`)
fs.rmSync(temp, { recursive: true, force: true })
