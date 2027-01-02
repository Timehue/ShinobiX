import ts from 'typescript';

// Keep these ordered shapes in sync with the small production factories in jsx-runtime.
const shapes = new Map([
    ['children', 'childProps'],
    ['className,children', 'classChildProps'],
    ['style,children', 'styleChildProps'],
    ['className,style,children', 'classStyleChildProps'],
    ['value,children', 'valueChildProps'],
    ['role,children', 'roleChildProps'],
    ['className,role,children', 'classRoleChildProps'],
    ['onClick,children', 'clickChildProps'],
    ['className,onClick,children', 'classClickChildProps'],
    ['type,onClick,children', 'typeClickChildProps'],
    ['disabled,onClick,children', 'disabledClickChildProps'],
    ['type,disabled,onClick,children', 'typeDisabledClickChildProps'],
    ['type,className,onClick,children', 'typeClassClickChildProps'],
    ['className,disabled,onClick,children', 'classDisabledClickChildProps'],
    ['type,className,disabled,onClick,children', 'typeClassDisabledClickChildProps'],
    ['className,aria-hidden,children', 'classHiddenChildProps'],
    ['className,aria-label,children', 'classLabelChildProps'],
    ['className,role,aria-label,children', 'classRoleLabelChildProps'],
    ['className,aria-labelledby,children', 'classLabelledByChildProps'],
    ['fallback,children', 'fallbackChildProps'],
    ['aria-hidden,children', 'hiddenChildProps'],
    ['className,title,children', 'classTitleChildProps'],
    ['htmlFor,children', 'forChildProps'],
    ['id,children', 'idChildProps'],
]);
// Only frequent intrinsic elements justify adding an import to each chunk.
// Generate both sides from this list so argument order cannot drift.
const elements = new Map();
for (const [fields, tags] of [
    ['children', 'strong p span div small h3 h2 b'],
    ['className,children', 'div span p section'],
    ['style,children', 'div span'],
    ['value,children', 'option'],
    ['role,children', 'p'],
    ['onClick,children', 'button'],
    ['disabled,onClick,children', 'button'],
    ['type,onClick,children', 'button'],
    ['type,disabled,onClick,children', 'button'],
]) {
    for (const tag of tags.split(' ')) {
        const name = 'jsx_' + tag + '_' + shapes.get(fields);
        elements.set(tag + ':' + fields, { name, tag, fields });
    }
}

export function intrinsicBindings() {
    return Array.from(elements.values(), ({ name, tag, fields }) =>
        'export function ' + name + '(' + fields + ',key){return jsx' +
        '("' + tag + '",{' + fields + '},key);}'
    ).join('\n');
}

const localName = name => '__sj' + name[0].toUpperCase() + name.slice(1);
const helpers = Array.from(shapes.values(), localName);

// After JSX lowering, common props literals account for thousands
// of identical property names. Keep the original factory, type, key and value
// expressions. Only replace the punctuation around those expressions.
export function compactJsxProps(source, id, intrinsic = false) {
    if ((intrinsic && source.includes('__sjJsx')) || !source.includes('react/jsx-runtime') || !source.includes('children')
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

    const uses = new Map();
    const calls = [];
    const edits = [];
    const imports = new Set();
    function compact(call) {
        const [tag, props] = call.arguments;
        if (!props || !ts.isObjectLiteralExpression(props)) return;
        const fields = props.properties;
        if (!fields.length || fields.length > 5) return;
        const names = [];
        for (const field of fields) {
            if (!ts.isPropertyAssignment(field) || !(ts.isIdentifier(field.name) || ts.isStringLiteral(field.name))
                || field.name.text.includes(',')) return;
            names.push(field.name.text);
        }
        const signature = names.join(',');
        const helper = shapes.get(signature);
        if (!helper) return;
        const element = intrinsic && !call.questionDotToken && ts.isStringLiteral(tag)
            && (call.arguments.length === 2 || (call.arguments.length === 3 && !ts.isSpreadElement(call.arguments[2])))
            && elements.get(tag.text + ':' + signature);
        if (element) uses.set(element, (uses.get(element) ?? 0) + 1);
        calls.push({ call, props, fields, element, helper });
    }
    function visit(node) {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && factories.has(node.expression.text)) {
            compact(node);
        }
        ts.forEachChild(node, visit);
    }
    visit(file);
    for (const entry of calls) {
        const { call, props, fields, helper } = entry;
        // A single use rarely pays for a new named import in a lazy chunk.
        const element = uses.get(entry.element) >= 3 && entry.element;
        const local = localName(element ? element.name : helper);
        imports.add((element ? element.name : helper) + ' as ' + local);
        // Disjoint source ranges let an inner JSX call be compacted separately.
        if (element) {
            // Retain the compiler's purity annotation and any key after the props.
            edits.push([call.getStart(file), fields[0].initializer.pos, local + '(']);
            edits.push([fields.at(-1).end, props.end, '']);
        } else {
            edits.push([props.getStart(file), fields[0].initializer.pos, '/* @__PURE__ */ ' + local + '(']);
            edits.push([props.end - 1, props.end, ')']);
        }
        for (const field of fields.slice(1)) edits.push([field.getStart(file), field.initializer.pos, '']);
    }
    if (!edits.length) return null;
    edits.unshift([insertAt, insertAt, '\nimport { ' + [...imports].join(', ') + ' } from "/src/lib/jsx-runtime.ts";']);
    let result = '', cursor = 0;
    for (const [start, end, replacement] of edits.sort((a, b) => a[0] - b[0])) {
        result += source.slice(cursor, start) + replacement;
        cursor = end;
    }
    return result + source.slice(cursor);
}
