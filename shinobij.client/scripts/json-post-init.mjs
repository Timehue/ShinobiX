import ts from 'typescript';

/*
 * Build-time compaction of the app's most repeated expression.
 *
 * `{ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(x) }`
 * is written out at several hundred fetch() call sites, and a minifier cannot
 * share an object literal between them. This rewrites exactly that literal to
 * `jsonPostInit(x)` (src/lib/json-post-init.ts), which returns the same object,
 * so each site ships a short call instead of ~80 bytes of identical text.
 *
 * It only touches a literal that is EXACTLY those three properties, in any
 * order, with nothing else beside them: a request that also sets a signal,
 * keepalive, credentials, a second header or a different method is left as
 * written. `x` is evaluated at the same point as before, and the helper builds
 * a fresh object per call just as the literal did.
 *
 * The source files are not changed, so the many tests that read a call site's
 * text keep reading what the author wrote.
 */
export const JSON_POST_INIT_MODULE = '/src/lib/json-post-init.ts';
export const JSON_POST_INIT_NAME = '__jsonPostInit';

const propertyName = (property) => ts.isPropertyAssignment(property)
    && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name) || ts.isNoSubstitutionTemplateLiteral(property.name))
    ? property.name.text : null;
const stringValue = (node) => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : null;

/** The `x` of a matching literal, or null when the node is anything else. */
function jsonPostBody(node) {
    if (!ts.isObjectLiteralExpression(node) || node.properties.length !== 3) return null;
    let method = false; let headers = false; let body = null;
    for (const property of node.properties) {
        const name = propertyName(property);
        if (name === 'method') {
            if (stringValue(property.initializer) !== 'POST') return null;
            method = true;
        } else if (name === 'headers') {
            const value = property.initializer;
            if (!ts.isObjectLiteralExpression(value) || value.properties.length !== 1) return null;
            const header = value.properties[0];
            if (propertyName(header) !== 'Content-Type' || stringValue(header.initializer) !== 'application/json') return null;
            headers = true;
        } else if (name === 'body') {
            const value = property.initializer;
            if (!ts.isCallExpression(value) || value.arguments.length !== 1 || value.typeArguments?.length
                || ts.isSpreadElement(value.arguments[0])
                || !ts.isPropertyAccessExpression(value.expression) || value.expression.questionDotToken
                || !ts.isIdentifier(value.expression.expression) || value.expression.expression.text !== 'JSON'
                || value.expression.name.text !== 'stringify') return null;
            body = value.arguments[0];
        } else return null;
    }
    return method && headers ? body : null;
}

/** Rewrite every matching literal in one module. Returns null when there is none. */
export function compactJsonPostInit(source, id) {
    if (!source.includes('application/json') || !source.includes('JSON.stringify')) return null;
    const file = ts.createSourceFile(id, source, ts.ScriptTarget.Latest, true, /\.[jt]sx$/.test(id) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    // A module that already uses the helper's local name is left alone.
    if (source.includes(JSON_POST_INIT_NAME)) return null;
    const edits = [];
    const visit = (node) => {
        const body = jsonPostBody(node);
        if (body) {
            // Recurse into the argument first so a nested match is rewritten inside it.
            const inner = rewrite(body);
            edits.push({ start: node.getStart(file), end: node.end, text: `${JSON_POST_INIT_NAME}(${inner})` });
            return;
        }
        ts.forEachChild(node, visit);
    };
    const rewrite = (node) => {
        const nested = [];
        const walk = (child) => {
            const body = jsonPostBody(child);
            if (body) { nested.push({ start: child.getStart(file), end: child.end, text: `${JSON_POST_INIT_NAME}(${rewrite(body)})` }); return; }
            ts.forEachChild(child, walk);
        };
        walk(node);
        let text = source.slice(node.getStart(file), node.end);
        for (const edit of nested.sort((a, b) => b.start - a.start)) {
            text = text.slice(0, edit.start - node.getStart(file)) + edit.text + text.slice(edit.end - node.getStart(file));
        }
        return text;
    };
    visit(file);
    if (edits.length === 0) return null;
    let code = source;
    for (const edit of edits.sort((a, b) => b.start - a.start)) code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);
    return { code: `import { jsonPostInit as ${JSON_POST_INIT_NAME} } from ${JSON.stringify(JSON_POST_INIT_MODULE)};\n${code}`, count: edits.length };
}
