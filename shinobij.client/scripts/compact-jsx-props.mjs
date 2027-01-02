import ts from 'typescript';

const shapes = new Map([
    ['kind,size', 'kindSizeProps'],
    ['name,size', 'nameSizeProps'],
    ['src,alt', 'sourceAltProps'],
    ['type,className,onClick,aria-label,children', 'typeClassClickLabelChildProps'],
    ['aria-label,type,value,onChange', 'labelTypeValueChangeProps'],
    ['args', 'argsProps'],
    ['children', 'childProps'],
    ['className,children', 'classChildProps'],
    ['style,children', 'styleChildProps'],
    ['className,style,children', 'classStyleChildProps'],
    ['value,children', 'valueChildProps'],
    ['onClick,children', 'clickChildProps'],
    ['type,onClick,children', 'typeClickChildProps'],
    ['className,disabled,onClick,children', 'classDisabledClickChildProps'],
    ['disabled,onClick,children', 'disabledClickChildProps'],
    ['className,onClick,children', 'classClickChildProps'],
    ['className,role,children', 'classRoleChildProps'],
    ['type,disabled,onClick,children', 'typeDisabledClickChildProps'],
    ['type,className,onClick,children', 'typeClassClickChildProps'],
    ['type,className,disabled,onClick,children', 'typeClassDisabledClickChildProps'],
    ['role,children', 'roleChildProps'],
    ['fallback,children', 'fallbackChildProps'],
    ['onClick,disabled,children', 'clickDisabledChildProps'],
    ['className,title,children', 'classTitleChildProps'],
    ['value,onChange,children', 'valueChangeChildProps'],
    ['htmlFor,children', 'forChildProps'],
    ['id,children', 'idChildProps'],
    ['className,onClick,disabled,children', 'classClickDisabledChildProps'],
    ['onClick,disabled,style,children', 'clickDisabledStyleChildProps'],
    ['className,src,alt', 'classSourceAltProps'],
    ['className,aria-hidden,children', 'classHiddenChildProps'],
    ['className,aria-label,children', 'classLabelChildProps'],
    ['className,role,aria-label,children', 'classRoleLabelChildProps'],
    ['aria-label,value,onChange,children', 'labelValueChangeChildProps'],
    ['className,aria-labelledby,children', 'classLabelledByChildProps'],
    ['aria-hidden,children', 'hiddenChildProps'],
    ['className,aria-hidden', 'classHiddenProps'],
]);
// Only frequent intrinsic elements justify adding an import to each chunk.
// Generate both sides from this list so argument order cannot drift.
const elements = new Map();
for (const [fields, names] of [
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
    for (const tag of names.split(' ')) {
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
const tags = new Set(['div', 'span', 'button', 'strong', 'p', 'small', 'section', 'option',
    'label', 'path', 'input', 'img', 'select', 'h3', 'details', 'summary',
    'meshBasicMaterial', 'meshStandardMaterial', 'planeGeometry', 'mesh', 'group']);
const helpers = [...shapes.values(), ...[...tags].map(tag => tag + 'Tag')].map(localName);

// After JSX lowering, a few common props literals account for thousands
// of identical property names. Keep the original factory, type, key and value
// expressions. Repeated native tag names can share the very same string, and
// a frequent intrinsic element with a common shape becomes one direct call.
export function compactJsxProps(source, id, intrinsic = false) {
    if ((intrinsic && source.includes('__sjJsx')) || !source.includes('react/jsx-runtime') || !source.includes('children:')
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
    const tagLiterals = [];
    const edits = [];
    const imports = new Set();
    function compact(call) {
        const [tag, props] = call.arguments;
        if (!props || !ts.isObjectLiteralExpression(props)) return;
        const fields = props.properties;
        if (fields.length < 1 || fields.length > 5) return;
        // JSX quotes hyphenated accessibility attributes. Accept just these
        // exact keys so punctuation in arbitrary names cannot join two fields.
        if (!fields.every(field => ts.isPropertyAssignment(field) && (ts.isIdentifier(field.name)
            || (ts.isStringLiteral(field.name) && /^(?:aria-hidden|aria-label|aria-labelledby)$/.test(field.name.text))))) return;
        const signature = fields.map(field => field.name.text).join(',');
        const helper = shapes.get(signature);
        if (!helper) return;
        const element = intrinsic && !call.questionDotToken && ts.isStringLiteral(tag)
            && (call.arguments.length === 2 || (call.arguments.length === 3 && !ts.isSpreadElement(call.arguments[2])))
            && elements.get(tag.text + ':' + signature);
        if (element) uses.set(element, (uses.get(element) ?? 0) + 1);
        const entry = { call, props, fields, element, helper };
        calls.push(entry);
        return entry;
    }
    function visit(node) {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && factories.has(node.expression.text)) {
            const entry = compact(node);
            const tag = node.arguments[0];
            if (tag && ts.isStringLiteral(tag) && tags.has(tag.text)) tagLiterals.push({ tag, entry });
        }
        ts.forEachChild(node, visit);
    }
    visit(file);
    for (const entry of calls) {
        const { call, props, fields, helper } = entry;
        // A single use rarely pays for a new named import in a lazy chunk.
        const element = entry.element = uses.get(entry.element) >= 3 && entry.element;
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
    // A one-off literal is cheaper than another import. Reuse only repeated
    // intrinsic strings, never a component, member access or computed type.
    // A call that became a direct element binding no longer names its tag.
    const tagUses = new Map();
    for (const { tag, entry } of tagLiterals) {
        if (entry?.element) continue;
        if (!tagUses.has(tag.text)) tagUses.set(tag.text, []);
        tagUses.get(tag.text).push(tag);
    }
    for (const [tag, literals] of tagUses) {
        if (literals.length < 3) continue;
        const name = tag + 'Tag';
        const local = localName(name);
        imports.add(name + ' as ' + local);
        for (const literal of literals) edits.push([literal.getStart(file), literal.end, local]);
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
