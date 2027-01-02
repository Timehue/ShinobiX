// Capture the CommonJS exports once so each compiled element can call an ES
// binding directly. Both factories and the fragment symbol retain React's identity.
import * as runtime from "react/jsx-runtime";

export const jsx = runtime.jsx;
export const jsxs = runtime.jsxs;
export const Fragment = runtime.Fragment;

// Keep frequent intrinsic names in one binding group. Independently exported
// string constants would be inlined back into every element by the bundler.
export const [
    divTag, spanTag, buttonTag, strongTag, pTag, smallTag, sectionTag, optionTag,
    labelTag, pathTag, inputTag, imgTag, selectTag, h3Tag, detailsTag, summaryTag,
    meshBasicMaterialTag, meshStandardMaterialTag, planeGeometryTag, meshTag, groupTag,
] = [
    "div", "span", "button", "strong", "p", "small", "section", "option",
    "label", "path", "input", "img", "select", "h3", "details", "summary",
    "meshBasicMaterial", "meshStandardMaterial", "planeGeometry", "mesh", "group",
] as const;

// Only the production JSX pass uses these shapes. Each element still
// receives its own props, with the same keys in the original evaluation order.
export function kindSizeProps(kind: unknown, size: unknown) {
    return { kind, size };
}

export function nameSizeProps(name: unknown, size: unknown) {
    return { name, size };
}

export function sourceAltProps(src: unknown, alt: unknown) {
    return { src, alt };
}

export function typeClassClickLabelChildProps(type: unknown, className: unknown, onClick: unknown, label: unknown, children: unknown) {
    return { type, className, onClick, "aria-label": label, children };
}

export function labelTypeValueChangeProps(label: unknown, type: unknown, value: unknown, onChange: unknown) {
    return { "aria-label": label, type, value, onChange };
}

export function argsProps(args: unknown) {
    return { args };
}

export function childProps(children: unknown) {
    return { children };
}

export function classChildProps(className: unknown, children: unknown) {
    return { className, children };
}

export function styleChildProps(style: unknown, children: unknown) {
    return { style, children };
}

export function classStyleChildProps(className: unknown, style: unknown, children: unknown) {
    return { className, style, children };
}

export function valueChildProps(value: unknown, children: unknown) {
    return { value, children };
}

export function clickChildProps(onClick: unknown, children: unknown) {
    return { onClick, children };
}

export function typeClickChildProps(type: unknown, onClick: unknown, children: unknown) {
    return { type, onClick, children };
}

export function classDisabledClickChildProps(className: unknown, disabled: unknown, onClick: unknown, children: unknown) {
    return { className, disabled, onClick, children };
}

export function disabledClickChildProps(disabled: unknown, onClick: unknown, children: unknown) {
    return { disabled, onClick, children };
}

export function classClickChildProps(className: unknown, onClick: unknown, children: unknown) {
    return { className, onClick, children };
}

export function classRoleChildProps(className: unknown, role: unknown, children: unknown) {
    return { className, role, children };
}

export function typeDisabledClickChildProps(type: unknown, disabled: unknown, onClick: unknown, children: unknown) {
    return { type, disabled, onClick, children };
}

export function typeClassClickChildProps(type: unknown, className: unknown, onClick: unknown, children: unknown) {
    return { type, className, onClick, children };
}

export function typeClassDisabledClickChildProps(type: unknown, className: unknown, disabled: unknown, onClick: unknown, children: unknown) {
    return { type, className, disabled, onClick, children };
}

export function roleChildProps(role: unknown, children: unknown) {
    return { role, children };
}

export function fallbackChildProps(fallback: unknown, children: unknown) {
    return { fallback, children };
}

export function clickDisabledChildProps(onClick: unknown, disabled: unknown, children: unknown) {
    return { onClick, disabled, children };
}

export function classTitleChildProps(className: unknown, title: unknown, children: unknown) {
    return { className, title, children };
}

export function valueChangeChildProps(value: unknown, onChange: unknown, children: unknown) {
    return { value, onChange, children };
}

export function forChildProps(htmlFor: unknown, children: unknown) {
    return { htmlFor, children };
}

export function idChildProps(id: unknown, children: unknown) {
    return { id, children };
}

export function classClickDisabledChildProps(className: unknown, onClick: unknown, disabled: unknown, children: unknown) {
    return { className, onClick, disabled, children };
}

export function clickDisabledStyleChildProps(onClick: unknown, disabled: unknown, style: unknown, children: unknown) {
    return { onClick, disabled, style, children };
}

export function classSourceAltProps(className: unknown, src: unknown, alt: unknown) {
    return { className, src, alt };
}

export function classHiddenChildProps(className: unknown, hidden: unknown, children: unknown) {
    return { className, "aria-hidden": hidden, children };
}

export function classLabelChildProps(className: unknown, label: unknown, children: unknown) {
    return { className, "aria-label": label, children };
}

export function classRoleLabelChildProps(className: unknown, role: unknown, label: unknown, children: unknown) {
    return { className, role, "aria-label": label, children };
}

export function labelValueChangeChildProps(label: unknown, value: unknown, onChange: unknown, children: unknown) {
    return { "aria-label": label, value, onChange, children };
}

export function classLabelledByChildProps(className: unknown, labelledBy: unknown, children: unknown) {
    return { className, "aria-labelledby": labelledBy, children };
}

export function hiddenChildProps(hidden: unknown, children: unknown) {
    return { "aria-hidden": hidden, children };
}

export function classHiddenProps(className: unknown, hidden: unknown) {
    return { className, "aria-hidden": hidden };
}
