import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

type Control = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

function attribute(node: Control, name: string) {
    const attr = node.attributes.properties.find((a): a is ts.JsxAttribute =>
        ts.isJsxAttribute(a) && a.name.getText() === name);
    if (!attr?.initializer) return "";
    if (ts.isStringLiteral(attr.initializer)) return attr.initializer.text.trim();
    return attr.initializer.getText();
}

function insideLabel(node: ts.Node) {
    for (let parent = node.parent; parent; parent = parent.parent) {
        if (ts.isJsxElement(parent) && parent.openingElement.tagName.getText() === "label") return true;
    }
    return false;
}

// Check the JSX wiring even for forms behind roles or event states. The browser
// tests cover the resulting names, target focus and repeated field instances.
test("form controls have a label that survives typing", () => {
    const root = fileURLToPath(new URL(".", import.meta.url));
    const missing: string[] = [];
    for (const path of readdirSync(root, { recursive: true })) {
        if (!path.endsWith(".tsx") || /\.(test|spec)\.tsx$/.test(path)) continue;
        const source = readFileSync(join(root, path), "utf8");
        if (!/<(input|textarea|select)\b/.test(source)) continue;
        const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
        const labels = new Set<string>();
        const fields: Control[] = [];
        function visit(node: ts.Node) {
            if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
                const tag = node.tagName.getText();
                if (tag === "label") {
                    const target = attribute(node, "htmlFor");
                    if (target) labels.add(target);
                }
                if (["input", "textarea", "select"].includes(tag) && attribute(node, "type") !== "hidden") {
                    fields.push(node);
                }
            }
            ts.forEachChild(node, visit);
        }
        visit(file);
        for (const field of fields) {
            if (insideLabel(field) || labels.has(attribute(field, "id"))
                || attribute(field, "aria-label") || attribute(field, "aria-labelledby")) continue;
            const { line } = file.getLineAndCharacterOfPosition(field.getStart());
            missing.push(`${path}:${line + 1} <${field.tagName.getText()}>`);
        }
    }
    assert.deepEqual(missing, []);
});
