// Capture the CommonJS exports once so each compiled element can call an ES
// binding directly. Both factories and the fragment symbol retain React's identity.
import * as runtime from "react/jsx-runtime";

export const jsx = runtime.jsx;
export const jsxs = runtime.jsxs;
export const Fragment = runtime.Fragment;

// Only the production JSX pass uses these shapes. Each element still
// receives its own props, with the same keys in the original evaluation order.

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

export function roleChildProps(role: unknown, children: unknown) {
    return { role, children };
}

export function classRoleChildProps(className: unknown, role: unknown, children: unknown) {
    return { className, role, children };
}

export function clickChildProps(onClick: unknown, children: unknown) {
    return { onClick, children };
}

export function classClickChildProps(className: unknown, onClick: unknown, children: unknown) {
    return { className, onClick, children };
}

export function typeClickChildProps(type: unknown, onClick: unknown, children: unknown) {
    return { type, onClick, children };
}

export function disabledClickChildProps(disabled: unknown, onClick: unknown, children: unknown) {
    return { disabled, onClick, children };
}

export function typeDisabledClickChildProps(type: unknown, disabled: unknown, onClick: unknown, children: unknown) {
    return { type, disabled, onClick, children };
}

export function typeClassClickChildProps(type: unknown, className: unknown, onClick: unknown, children: unknown) {
    return { type, className, onClick, children };
}

export function classDisabledClickChildProps(className: unknown, disabled: unknown, onClick: unknown, children: unknown) {
    return { className, disabled, onClick, children };
}

export function typeClassDisabledClickChildProps(type: unknown, className: unknown, disabled: unknown, onClick: unknown, children: unknown) {
    return { type, className, disabled, onClick, children };
}

export function classHiddenChildProps(className: unknown, hidden: unknown, children: unknown) {
    return { className, 'aria-hidden': hidden, children };
}

export function classLabelChildProps(className: unknown, label: unknown, children: unknown) {
    return { className, 'aria-label': label, children };
}

export function classRoleLabelChildProps(className: unknown, role: unknown, label: unknown, children: unknown) {
    return { className, role, 'aria-label': label, children };
}

export function classLabelledByChildProps(className: unknown, labelledBy: unknown, children: unknown) {
    return { className, 'aria-labelledby': labelledBy, children };
}

export function fallbackChildProps(fallback: unknown, children: unknown) {
    return { fallback, children };
}

export function hiddenChildProps(hidden: unknown, children: unknown) {
    return { 'aria-hidden': hidden, children };
}

export function classTitleChildProps(className: unknown, title: unknown, children: unknown) {
    return { className, title, children };
}

export function forChildProps(htmlFor: unknown, children: unknown) {
    return { htmlFor, children };
}

export function idChildProps(id: unknown, children: unknown) {
    return { id, children };
}
