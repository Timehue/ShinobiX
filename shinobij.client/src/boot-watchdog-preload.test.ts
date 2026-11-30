import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

// Audit L6 (2026-11-29): the landing hero is skipped only when a refresh will
// restore straight into the game, which needs a saved account AND a session
// that can restore (an active player with an unexpired token).
const source = readFileSync(new URL('../public/boot-watchdog.js', import.meta.url), 'utf8')

function preloads(local: Record<string, string>, session: Record<string, string> = {}): boolean {
    const appended: unknown[] = []
    const store = (values: Record<string, string>) => ({ getItem: (key: string) => values[key] ?? null })
    const element = () => ({ setAttribute() {}, rel: '', as: '', type: '', href: '' })
    const document = {
        documentElement: { classList: { add() {} }, appendChild: (node: unknown) => appended.push(node) },
        head: { appendChild: (node: unknown) => appended.push(node) },
        createElement: element, querySelector: () => null, getElementById: () => null, addEventListener() {}, removeEventListener() {},
    }
    const window = {
        localStorage: store(local), sessionStorage: store(session), navigator: { userAgent: '' }, screen: { width: 1200, height: 800 },
        matchMedia: () => ({ matches: false }), location: { href: 'https://example.test/' },
        addEventListener() {}, removeEventListener() {}, setTimeout: () => 1, clearTimeout() {},
    }
    vm.runInNewContext(source, { window, document, URL, Date, Number, JSON, Object, isFinite })
    return appended.length > 0
}

const accounts = { 'ninjav-player-accounts-v1': JSON.stringify({ aki: {} }) }
const token = (expiresAt: number) => `v3.aki.${expiresAt}.sig`

test('a saved account with a live session skips the hero preload', () => {
    assert.equal(preloads({ ...accounts, 'shinobix:activePlayerPersist': 'aki', 'shinobix:activeTokenPersist': token(Date.now() + 60_000) }), false)
    assert.equal(preloads(accounts, { 'shinobix:activePlayer': 'aki', 'shinobix:activeToken': token(Date.now() + 60_000) }), false)
})

test('logged out, or an expired token, still preloads the hero (the start screen shows)', () => {
    assert.equal(preloads(accounts), true)
    assert.equal(preloads({ ...accounts, 'shinobix:activePlayerPersist': 'aki', 'shinobix:activeTokenPersist': token(Date.now() - 1) }), true)
    assert.equal(preloads({}), true)
})
