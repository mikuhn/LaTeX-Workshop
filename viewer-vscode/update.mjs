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

// Translations, for the languages of package.nls.*.json: texts that the viewer of pdf.js has too
// come from its translations in viewer/locale/ where a translation is missing, so that reviewed
// ones stay. VS Code's language packs replace all of them once they have pdf-preview.
const l10nDir = path.join(dir, 'l10n')
/** The texts of pdf.js for strings of vscode.l10n.t(): its message or attribute, and its variables in the order of {0}, {1}. */
const pdfjsTexts = {
    'Fit Width': ['pdfjs-page-scale-width'],
    'Fit Page': ['pdfjs-page-scale-fit'],
    'Find': ['pdfjs-findbar-button-label'],
    'of {0}': ['pdfjs-of-pages', 'pagesCount'],
    '({0} of {1})': ['pdfjs-page-of-pages', 'pageNumber', 'pagesCount'],
    'Page': ['pdfjs-page-input.title'],
    'Zoom Out': ['pdfjs-zoom-out-button-label'],
    'Zoom': ['pdfjs-zoom-select.title'],
    'Zoom In': ['pdfjs-zoom-in-button-label'],
}
const pdfjsLocales = { 'es': 'es-ES', 'pt-br': 'pt-BR', 'zh-cn': 'zh-CN', 'zh-tw': 'zh-TW' }
const packs = { 'zh-cn': 'zh-hans', 'zh-tw': 'zh-hant', 'pt-br': 'pt-BR' }

/** The simple messages and attributes of a Fluent file of pdf.js, as `id` and `id.attribute`. */
function readFluent(file) {
    const messages = {}
    let id
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        const message = /^([\w-]+) =\s*(.*)$/.exec(line)
        const attribute = /^\s+\.(\w+) = (.*)$/.exec(line)
        if (message) {
            id = message[1]
            if (message[2]) {
                messages[id] = message[2]
            }
        } else if (attribute && id) {
            messages[`${id}.${attribute[1]}`] = attribute[2]
        }
    }
    return messages
}

console.log('\nTranslations:')
const languages = fs.readdirSync(path.join(dir, '..')).map(name => /^package\.nls\.([\w-]+)\.json$/.exec(name)?.[1]).filter(Boolean)
for (const language of languages) {
    const file = path.join(l10nDir, `bundle.l10n.${language}.json`)
    const bundle = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
    const fluent = path.join(dir, '..', 'viewer', 'locale', pdfjsLocales[language] ?? language, 'viewer.ftl')
    const messages = fs.existsSync(fluent) ? readFluent(fluent) : {}
    let fromPdfjs = 0
    for (const [key, [id, ...variables]] of Object.entries(pdfjsTexts)) {
        let text = messages[id]
        variables.forEach((variable, index) => { text = text?.replace(new RegExp(`\\{ ?\\$${variable} ?\\}`, 'g'), `{${index}}`) })
        // Not texts with other variables or Fluent syntax, such as plurals
        if (!bundle[key] && text && !/[{}]/.test(text.replace(/\{\d\}/g, ''))) {
            bundle[key] = text
            fromPdfjs++
        }
    }
    const url = `https://raw.githubusercontent.com/microsoft/vscode-loc/main/i18n/vscode-language-pack-${packs[language] ?? language}/translations/extensions/vscode.pdf-preview.i18n.json`
    const response = await fetch(url)
    const upstream = response.ok ? (await response.json()).contents?.bundle ?? {} : {}
    Object.assign(bundle, upstream)
    if (Object.keys(bundle).length) {
        fs.mkdirSync(l10nDir, { recursive: true })
        fs.writeFileSync(file, JSON.stringify(bundle, undefined, 2) + '\n')
    }
    console.log(`  ${language}: ${fromPdfjs} from pdf.js, ${response.ok ? Object.keys(upstream).length : 'none'} from VS Code's language pack, ${Object.keys(bundle).length} in all`)
}

const pdfjs = (json) => JSON.parse(json).dependencies?.['pdfjs-dist']
const ours = JSON.parse(fs.readFileSync(path.join(dir, '..', 'package.json'), 'utf8')).dependencies['pdfjs-dist']
console.log(`\npdfjs-dist: upstream ${pdfjs(fs.readFileSync(path.join(temp, 'new', 'package.json'), 'utf8'))}, LaTeX Workshop ${ours}`)
console.log(`\nUpdated ${Object.keys(copied).join(' and ')}, UPSTREAM and the translations. Port the other changes above by hand, see README.md.`)
fs.rmSync(temp, { recursive: true, force: true })
