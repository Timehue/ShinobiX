import type { Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import * as script from '../../shared/compact-script.ts';

const TARGET = fileURLToPath(new URL('../../shared/compact-script.ts', import.meta.url)).replaceAll('\\', '/');

/** The values compact-script.ts exports, in the shape the client module reads back. */
export function compactScriptPayload() {
    return {
        story: script.COMPACT_STORY,
        dispatch: script.COMPACT_DISPATCH,
        gate: script.COMPACT_GATE_SCENE,
        final: script.COMPACT_FINAL_CONFRONTATION,
        intent: script.COMPACT_INTENT_SCENE,
    };
}

/** The client module that replaces compact-script.ts in a production build.
 *  `reader` is an expression that resolves to the payload. */
export function compactScriptModule(reader: string): string {
    return [
        'let story, dispatch, gate, final, intent, pending;',
        'export { story as COMPACT_STORY, dispatch as COMPACT_DISPATCH, gate as COMPACT_GATE_SCENE,',
        '    final as COMPACT_FINAL_CONFRONTATION, intent as COMPACT_INTENT_SCENE };',
        'export function compactScriptReady() {',
        '    return pending ??= ' + reader + '.then(d => { story = d.story; dispatch = d.dispatch; gate = d.gate; final = d.final; intent = d.intent; },',
        '        e => { pending = undefined; throw e; });',
        '}',
    ].join('\n');
}

/** Ship the Compact's fixed scenes as one content-addressed JSON asset instead
 *  of bundled code. The words are the module's own values, serialised as they
 *  are: nothing is rewritten. Dev serving keeps the TypeScript module. */
export function compactScriptJson(): Plugin {
    let serving = true;
    return {
        name: 'compact-script-json',
        enforce: 'pre',
        configResolved(config) { serving = config.command === 'serve'; },
        load(id) {
            if (serving || id.split('?')[0]!.replaceAll('\\', '/') !== TARGET) return null;
            const reference = this.emitFile({ type: 'asset', name: 'compact-script.json', source: JSON.stringify(compactScriptPayload()) });
            return compactScriptModule('fetch(import.meta.ROLLUP_FILE_URL_' + reference
                + ').then(r => { if (!r.ok) throw Error("Compact script unavailable"); return r.json(); })');
        },
    };
}
