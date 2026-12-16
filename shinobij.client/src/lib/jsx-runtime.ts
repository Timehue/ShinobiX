// Capture the CommonJS exports once so each compiled element can call an ES
// binding directly. Both factories and the fragment symbol retain React's identity.
import * as runtime from "react/jsx-runtime";

export const jsx = runtime.jsx;
export const jsxs = runtime.jsxs;
export const Fragment = runtime.Fragment;

// Only the production JSX pass uses these two shapes. Each element still
// receives its own props, with the same keys in the original evaluation order.
export function childProps(children: unknown) {
    return { children };
}

export function classChildProps(className: unknown, children: unknown) {
    return { className, children };
}
