// React ships CommonJS. Expose stable exports as ES bindings so production
// chunks can call them directly without repeating a property lookup per hook.
// Keep the original functions, including their identity and dispatcher.
import React from 'react';
export default React;
export * from 'react';

export const useState = React.useState;
export const useRef = React.useRef;
export const useEffect = React.useEffect;
export const useMemo = React.useMemo;
export const useCallback = React.useCallback;
export const useLayoutEffect = React.useLayoutEffect;
export const useSyncExternalStore = React.useSyncExternalStore;
export const useId = React.useId;
export const useEffectEvent = React.useEffectEvent;
export const useContext = React.useContext;
export const lazy = React.lazy;
export const memo = React.memo;
