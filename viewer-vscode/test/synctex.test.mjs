/*---------------------------------------------------------------------------------------------
 *  Tests the tab-vscode viewer in headless Chrome: the page of getHtml() with its CSP, loading
 *  a PDF, forward SyncTeX (scroll and indicators) and inverse SyncTeX (Ctrl+click), with the
 *  records of `synctex view` for fixture.tex in fixture.json. See ../README.md.
 *
 *  Drives Chrome, Chromium or Edge with the DevTools protocol over `ws`, so that it needs no
 *  browser automation package. CHROME selects the binary.
 *
 *  npm run compile && npm run test-viewer-vscode
 *--------------------------------------------------------------------------------------------*/
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as http from 'node:http'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import Module, { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'

const dir = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(dir, '..', '..')
const records = JSON.parse(fs.readFileSync(path.join(dir, 'fixture.json'), 'utf8'))
const width = 900
const height = 700

function findChrome() {
    const candidates = [
        process.env.CHROME,
        'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ]
    return candidates.find(candidate => candidate && (fs.existsSync(candidate) || spawnSync(candidate, ['--version']).status === 0))
}

/** Like vscode.l10n.t() without translations. */
function format(message, ...args) {
    return message.replace(/\{(\d+)\}/g, (match, index) => args[index] ?? match)
}

/** The page of the viewer, from the compiled getHtml() with a stub of the vscode module. */
function getPage(origin) {
    const load = Module._load
    Module._load = function (request, ...args) {
        return request === 'vscode' ? { env: { language: 'en' }, l10n: { t: format } } : load.call(this, request, ...args)
    }
    try {
        const { getHtml } = createRequire(import.meta.url)(path.join(root, 'out', 'src', 'preview', 'viewer', 'vscodehtml.js'))
        return getHtml({ cspSource: origin, asWebviewUri: () => `${origin}/viewer` }, undefined)
    } finally {
        Module._load = load
    }
}

/** A DevTools protocol session with one page of the browser. */
class Browser {
    static async launch(binary) {
        const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'viewer-vscode-chrome-'))
        const process = spawn(binary, ['--headless', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'])
        const url = await new Promise((resolve, reject) => {
            let output = ''
            process.stderr.on('data', data => {
                output += data
                const match = /DevTools listening on (ws:\S+)/.exec(output)
                if (match) {
                    resolve(match[1])
                }
            })
            process.on('exit', () => reject(new Error(`${binary} exited: ${output}`)))
        })
        const socket = new WebSocket(url)
        await new Promise((resolve, reject) => socket.once('open', resolve).once('error', reject))
        const browser = new Browser(process, profile, socket)
        const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' })
        browser.sessionId = (await browser.send('Target.attachToTarget', { targetId, flatten: true })).sessionId
        return browser
    }

    constructor(process, profile, socket) {
        this.process = process
        this.profile = profile
        this.socket = socket
        this.calls = new Map()
        this.lastId = 0
        this.listeners = []
        socket.on('message', data => {
            const message = JSON.parse(data)
            const call = this.calls.get(message.id)
            if (call) {
                this.calls.delete(message.id)
                message.error ? call.reject(new Error(message.error.message)) : call.resolve(message.result)
            } else if (message.method) {
                this.listeners.forEach(listener => listener(message.method, message.params))
            }
        })
    }

    send(method, params = {}) {
        const id = ++this.lastId
        this.socket.send(JSON.stringify({ id, method, params, sessionId: this.sessionId }))
        return new Promise((resolve, reject) => this.calls.set(id, { resolve, reject }))
    }

    async evaluate(expression) {
        const { result, exceptionDetails } = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
        if (exceptionDetails) {
            throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
        }
        return result.value
    }

    async waitFor(expression, timeout = 15000) {
        for (const end = Date.now() + timeout; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 50))) {
            const value = await this.evaluate(expression)
            if (value) {
                return value
            }
        }
        throw new Error(`Timed out waiting for ${expression}`)
    }

    async ctrlClick(x, y) {
        for (const type of ['mousePressed', 'mouseReleased']) {
            await this.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, modifiers: 2 })
        }
    }

    async close() {
        this.socket.close()
        const exited = new Promise(resolve => this.process.once('exit', resolve))
        this.process.kill()
        await exited
        fs.rmSync(this.profile, { recursive: true, force: true, maxRetries: 5 })
    }
}

const chrome = findChrome()
const skip = chrome ? false : 'no Chrome, Chromium or Edge found, set CHROME'
let server, browser
const errors = []

before(async () => {
    if (skip) {
        return
    }
    server = http.createServer((request, response) => {
        const url = decodeURIComponent(request.url.split('?')[0])
        const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' }
        let file
        if (url === '/') {
            response.writeHead(200, { 'content-type': 'text/html' })
            response.end(getPage(`http://localhost:${server.address().port}`))
            return
        } else if (url === '/fixture.pdf') {
            file = path.join(dir, 'fixture.pdf')
        } else if (url.startsWith('/viewer/')) {
            file = path.join(root, 'out', 'viewer-vscode', url.slice('/viewer/'.length))
        }
        fs.readFile(file ?? '', (error, data) => {
            response.writeHead(error ? 404 : 200, { 'content-type': types[path.extname(file ?? '')] ?? 'application/octet-stream' })
            response.end(data)
        })
    }).listen(0)
    browser = await Browser.launch(chrome)
    browser.listeners.push((method, params) => {
        if (method === 'Runtime.exceptionThrown') {
            errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text)
        } else if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
            errors.push(params.args.map(arg => arg.value ?? arg.description).join(' '))
        } else if (method === 'Log.entryAdded' && params.entry.level === 'error' && !params.entry.url?.endsWith('/favicon.ico')) {
            // Such as violations of the CSP
            errors.push(params.entry.text)
        }
    })
    await Promise.all(['Page.enable', 'Runtime.enable', 'Log.enable'].map(method => browser.send(method)))
    await browser.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: `
        window.messages = []
        let state
        window.acquireVsCodeApi = () => ({ postMessage: message => window.messages.push(message), getState: () => state, setState: value => (state = value) })
    ` })
    await browser.send('Page.navigate', { url: `http://localhost:${server.address().port}/` })
})

after(async () => {
    await browser?.close()
    server?.close()
})

/** Waits for a message of `type` from the viewer, and returns it. */
function message(type) {
    return browser.waitFor(`window.messages.find(message => message.type === ${JSON.stringify(type)})`)
}

/** The box of the last element that matches `selector`, once there is one. */
function boundingBox(selector) {
    return browser.waitFor(`(() => {
        const element = [...document.querySelectorAll(${JSON.stringify(selector)})].at(-1)
        const { x, y, width, height } = element?.getBoundingClientRect() ?? {}
        return element && { x, y, width, height }
    })()`)
}

/** Ctrl+clicks at (`x`, `y`) in the window, and returns the SyncTeX message of the viewer. */
async function ctrlClick(x, y) {
    await browser.evaluate('window.messages.length = 0')
    await browser.ctrlClick(x, y)
    return message('synctex')
}

function post(message) {
    return browser.evaluate(`window.postMessage(${JSON.stringify(message)})`)
}

/** Reveals `records`, without the indicators of earlier reveals, which are still fading out. */
async function reveal(records) {
    await browser.evaluate('document.querySelectorAll(".synctex-indicator").forEach(indicator => indicator.remove())')
    await post({ type: 'reveal', records })
}

test('loads the PDF', { skip }, async () => {
    await message('ready')
    await post({ type: 'config', synctexKeybinding: 'ctrl-click' })
    await browser.evaluate(`fetch('/fixture.pdf').then(response => response.arrayBuffer()).then(data => window.postMessage({ type: 'load', data: new Uint8Array(data) }))`)
    assert.equal((await message('loaded')).pageCount, 3)
})

for (const [line, record] of Object.entries(records)) {
    test(`line ${line}: a point goes to 40% of the view, and a click on it returns it`, { skip }, async () => {
        await reveal({ page: record.page, x: record.x, y: record.y, indicator: true })
        const box = await boundingBox('.synctex-indicator.circle')
        const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
        assert.ok(Math.abs(y - height * 0.4) <= 2, `y = ${y}`)
        const { page, pos } = await ctrlClick(x, y)
        assert.equal(page, record.page)
        assert.ok(Math.abs(pos[0] - record.x) <= 1 && Math.abs(pos[1] - record.y) <= 1, `${pos} instead of ${record.x},${record.y}`)
    })

    test(`line ${line}: a box shows where SyncTeX puts it`, { skip }, async () => {
        await reveal([{ ...record, indicator: true }])
        const box = await boundingBox('.synctex-indicator.rectangle')
        const { pos } = await ctrlClick(box.x + box.width / 2, box.y + box.height / 2)
        const [centerX, centerY] = [record.h + record.W / 2, record.v - record.H / 2]
        assert.ok(Math.abs(pos[0] - centerX) <= 1 && Math.abs(pos[1] - centerY) <= 1, `${pos} instead of ${centerX},${centerY}`)
    })
}

test('the translations have only strings of vscode.l10n.t(), and German all of them', () => {
    const sources = ['vscodehtml.ts', 'vscodepanel.ts'].map(file => fs.readFileSync(path.join(root, 'src', 'preview', 'viewer', file), 'utf8')).join('')
    const strings = [...sources.matchAll(/l10n\.t\('((?:[^'\\]|\\.)*)'/g)].map(match => match[1])
    assert.ok(strings.length > 0)
    for (const file of fs.readdirSync(path.join(dir, '..', 'l10n'))) {
        const bundle = JSON.parse(fs.readFileSync(path.join(dir, '..', 'l10n', file), 'utf8'))
        assert.deepEqual(Object.keys(bundle).filter(key => !strings.includes(key)), [], file)
        if (file.endsWith('.de.json')) {
            assert.deepEqual(strings.filter(string => !bundle[string]), [], file)
        }
    }
})

test('indicators fade out, without errors', { skip }, async () => {
    await browser.waitFor('!document.querySelector(".synctex-indicator")', 5000)
    assert.deepEqual(errors, [])
})
