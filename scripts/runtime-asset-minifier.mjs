import { transformSync } from 'esbuild';

/** Minify a standalone browser runtime script without lowering its syntax target. */
export function minifyRuntimeSource(source) {
    return transformSync(source, {
        minify: true,
        legalComments: 'none',
    }).code;
}

/** Compact generated JSON metadata without changing its parsed graph. */
export function minifyRuntimeJson(source) {
    return JSON.stringify(JSON.parse(source));
}

/** Remove explanatory template comments before the shell is copied to legal
 * pages. Keep conditional, server and email-protection directives intact. */
export function minifyRuntimeHtmlComments(source) {
    return source.replace(/<(script|style|textarea|title)\b[^>]*>[\s\S]*?<\/\1\s*>|<!--([\s\S]*?)-->/gi, (match, rawTag, body) =>
        rawTag || /^\s*(?:\[|<!\[|#|\/?email_off\b)/i.test(body) ? match : '');
}

/** Keep the human-readable source and all numeric coordinates intact. A shared
 * table names repeated joint roles and gates. The view stores their index,
 * two endpoints, a radius, a pivot and, for gated joints, the threshold. */
export function packChronicleRigs(source) {
    const { version, cards, ...metadata } = JSON.parse(source);
    if (version !== 1) throw new Error('Unexpected Chronicle rig format');
    const roles = [];
    const lookup = new Map();
    for (const card of Object.values(cards)) {
        for (const side of ['front', 'back']) {
            const { size, root, cast, bones, k, ...other } = card[side];
            if (Object.keys(other).length) throw new Error('Unrecognised Chronicle view property');
            const joints = bones.map(({ r, a, b, s, p, g, ...unknown }) => {
                if (Object.keys(unknown).length) throw new Error('Unrecognised Chronicle joint property');
                if (a.length !== 2 || b.length !== 2 || p.length !== 2 || (g && g.length !== 3))
                    throw new Error('Unexpected Chronicle joint dimensions');
                const role = g ? [r, g[0], g[1]] : [r];
                const key = JSON.stringify(role);
                if (!lookup.has(key)) lookup.set(key, roles.push(role) - 1);
                const data = [lookup.get(key), ...a, ...b, s, ...p];
                if (g) data.push(g[2]);
                return data;
            });
            const view = [size, root, cast, joints];
            if (k !== undefined) view.push(k);
            card[side] = view;
        }
    }
    return JSON.stringify({ ...metadata, version: 3, roles, rigs: cards });
}
