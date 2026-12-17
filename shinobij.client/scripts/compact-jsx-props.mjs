import ts from 'typescript';

const helpers = ['__sjChildProps', '__sjClassChildProps'];

// After JSX lowering, two very common props literals account for thousands
// of identical property names. Keep the original factory, type, key and value
// expressions. Only replace the punctuation around those expressions.
export function compactJsxProps(source, id) {
    if (!source.includes('react/jsx-runtime') || !source.includes('children:')
        || helpers.some(name => source.includes(name))) return null;
    const file = ts.createSourceFile(id, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
    if (file.parseDiagnostics.length) return null;
    const factories = new Set();
    let insertAt = 0;
    for (const statement of file.statements) {
        if (!ts.isImportDeclaration(statement) || statement.moduleSpecifier.text !== 'react/jsx-runtime') continue;
        const bindings = statement.importClause?.namedBindings;
        if (!bindings || !ts.isNamedImports(bindings)) continue;
        for (const spec of bindings.elements) {
            const name = (spec.propertyName ?? spec.name).text;
            if (name === 'jsx' || name === 'jsxs') factories.add(spec.name.text);
        }
        insertAt = statement.end;
    }
    if (!factories.size) return null;

    const edits = [];
    const imports = new Set();
    function compact(props) {
        if (!props || !ts.isObjectLiteralExpression(props)) return;
        const fields = props.properties;
        if (fields.length < 1 || fields.length > 2) return;
        const styled = fields.length === 2;
        if (!fields.every((field, i) => ts.isPropertyAssignment(field) && ts.isIdentifier(field.name)
            && field.name.text === (styled && !i ? 'className' : 'children'))) return;
        const local = helpers[fields.length - 1];
        imports.add((styled ? 'classChildProps' : 'childProps') + ' as ' + local);
        // Disjoint source ranges let an inner JSX call be compacted separately.
        edits.push([props.getStart(file), fields[0].initializer.pos, '/* @__PURE__ */ ' + local + '(']);
        if (styled) edits.push([fields[1].getStart(file), fields[1].initializer.pos, '']);
        edits.push([props.end - 1, props.end, ')']);
    }
    function visit(node) {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && factories.has(node.expression.text)) {
            compact(node.arguments[1]);
        }
        ts.forEachChild(node, visit);
    }
    visit(file);
    if (!edits.length) return null;
    edits.push([insertAt, insertAt, '\nimport { ' + [...imports].join(', ') + ' } from "/src/lib/jsx-runtime.ts";']);
    let result = '', cursor = 0;
    for (const [start, end, replacement] of edits.sort((a, b) => a[0] - b[0])) {
        result += source.slice(cursor, start) + replacement;
        cursor = end;
    }
    return result + source.slice(cursor);
}
