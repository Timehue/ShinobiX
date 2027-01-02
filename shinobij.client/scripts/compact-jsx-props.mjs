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
const alias = name => '__sj' + name[0].toUpperCase() + name.slice(1);
const tags = new Set(['div', 'span', 'button', 'strong', 'p', 'small', 'section', 'option',
    'label', 'path', 'input', 'img', 'select', 'h3', 'details', 'summary',
    'meshBasicMaterial', 'meshStandardMaterial', 'planeGeometry', 'mesh', 'group']);
const helpers = [...shapes.values(), ...[...tags].map(tag => tag + 'Tag')].map(alias);

// After JSX lowering, a few common props literals account for thousands
// of identical property names. Keep the original factory, type, key and value
// expressions. Repeated native tag names can share the very same string.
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
    const tagUses = new Map();
    function compact(props) {
        if (!props || !ts.isObjectLiteralExpression(props)) return;
        const fields = props.properties;
        if (fields.length < 1 || fields.length > 5) return;
        // JSX quotes hyphenated accessibility attributes. Accept just these
        // exact keys so punctuation in arbitrary names cannot join two fields.
        if (!fields.every(field => ts.isPropertyAssignment(field) && (ts.isIdentifier(field.name)
            || (ts.isStringLiteral(field.name) && /^(?:aria-hidden|aria-label|aria-labelledby)$/.test(field.name.text))))) return;
        const helper = shapes.get(fields.map(field => field.name.text).join(','));
        if (!helper) return;
        const local = alias(helper);
        imports.add(helper + ' as ' + local);
        // Disjoint source ranges let an inner JSX call be compacted separately.
        edits.push([props.getStart(file), fields[0].initializer.pos, '/* @__PURE__ */ ' + local + '(']);
        for (let i = 1; i < fields.length; i++) {
            edits.push([fields[i].getStart(file), fields[i].initializer.pos, '']);
        }
        edits.push([props.end - 1, props.end, ')']);
    }
    function visit(node) {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && factories.has(node.expression.text)) {
            const tag = node.arguments[0];
            if (tag && ts.isStringLiteral(tag) && tags.has(tag.text)) {
                if (!tagUses.has(tag.text)) tagUses.set(tag.text, []);
                tagUses.get(tag.text).push(tag);
            }
            compact(node.arguments[1]);
        }
        ts.forEachChild(node, visit);
    }
    visit(file);
    // A one-off literal is cheaper than another import. Reuse only repeated
    // intrinsic strings, never a component, member access or computed type.
    for (const [tag, uses] of tagUses) {
        if (uses.length < 3) continue;
        const name = tag + 'Tag';
        const local = alias(name);
        imports.add(name + ' as ' + local);
        for (const use of uses) edits.push([use.getStart(file), use.end, local]);
    }
    if (!edits.length) return null;
    edits.push([insertAt, insertAt, '\nimport { ' + [...imports].join(', ') + ' } from "/src/lib/jsx-runtime.ts";']);
    let result = '', cursor = 0;
    for (const [start, end, replacement] of edits.sort((a, b) => a[0] - b[0])) {
        result += source.slice(cursor, start) + replacement;
        cursor = end;
    }
    return result + source.slice(cursor);
}
