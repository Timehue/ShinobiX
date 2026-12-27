import type { KeyboardEvent } from 'react';
import { moveFocus } from '../../lib/gamepad-navigation';
import { playPetSfx } from '../../lib/pet-sfx';

const directions = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    w: 'up', s: 'down', a: 'left', d: 'right',
} as const;

function pressKey(target: HTMLElement, key: string) {
    return !target.dispatchEvent(new KeyboardEvent('keydown', {key, code:key, bubbles:true, cancelable:true}));
}

/** Keyboard commands bubble from the fight and binding portals to this journey.
 * Keep the existing command grid, replay rules and cancellation handlers in charge. */
export function handleJourneyDuelKey(event: KeyboardEvent<HTMLElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    const target = event.target as HTMLElement;
    if (target.closest('select,input,textarea,[contenteditable=true]')) return;
    if (target.closest('.pta-muster')) return handleJourneySheetKey(event);
    const fight = target.closest('.showdown-takeover, .wild-binding-overlay');
    if (!fight || target.closest('[inert]')) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (key === 'Escape' && target.closest('.showdown-menu:not(.targeting)')) {
        const undo = fight.querySelector<HTMLButtonElement>('.showdown-undo');
        if (undo) {
            event.preventDefault();
            if (!event.repeat) undo.click();
        }
        return;
    }
    if (key === 'x' || key === 'b') {
        event.preventDefault();
        if (event.repeat) return;
        if (key === 'b') {
            const seals = document.querySelector<HTMLButtonElement>('.wild-binding-toggle[data-journey-seals]');
            if (seals && (target.closest('.pet-native-console') || target.closest('.wild-binding-overlay'))) {
                seals.focus();
                seals.click();
            }
        } else if (target.closest('.showdown-menu:not(.targeting)')) {
            fight.querySelector<HTMLButtonElement>('.showdown-undo')?.click();
        } else pressKey(target,'Escape');
        return;
    }
    if (key === 'w' || key === 'a' || key === 's' || key === 'd') {
        event.preventDefault();
        pressKey(target, { w:'ArrowUp', a:'ArrowLeft', s:'ArrowDown', d:'ArrowRight' }[key]);
        return;
    }
    if (target.closest('.showdown-menu.targeting, .pet-native-targets') && Object.hasOwn(directions, key)) {
        event.preventDefault();
        const buttons = [...fight.querySelectorAll<HTMLButtonElement>('.showdown-menu.targeting button:enabled,.pet-native-targets button:enabled')];
        const current = buttons.findIndex(button => button === target);
        const shift = key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 1;
        buttons[(current + buttons.length + shift) % buttons.length]?.focus();
        return;
    }
    handleJourneySheetKey(event);
}

export function handleJourneyStoryKey(event: KeyboardEvent<HTMLElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    if (!['e','z'].includes(event.key.toLowerCase())) return;
    const target = event.target as HTMLElement;
    if (!target.closest('[data-gamepad-mode="visual-novel"]') || target.closest('select,input,textarea,[contenteditable=true]')) return;
    event.preventDefault();
    if (event.repeat) return;
    if (target.matches('button,summary')) target.click();
    else pressKey(target,'Enter');
}

export function handleJourneySheetKey(event: KeyboardEvent<HTMLElement>, dismiss?: () => void) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const target = event.target as HTMLElement;
    const pack = target.closest('.pact-pack');
    if ((key === 'Escape' || key === 'x') && dismiss) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) dismiss();
        return;
    }
    if (pack && target.matches('.pact-quantity input')) {
        if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Enter' || key === 'z' || key === 'e') {
            event.preventDefault();
            event.stopPropagation();
            pack.querySelector<HTMLElement>(key === 'ArrowLeft' ? '[aria-pressed=true]' : '.pact-action:enabled')?.focus();
        }
        return;
    }
    if (target.matches('input, select, textarea, [contenteditable=true]')) return;
    if (key === 'Enter' && event.repeat) event.preventDefault();
    if (key === 'z' || key === 'e') {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat && target.matches('button,summary')) target.click();
        return;
    }
    if (!Object.hasOwn(directions, key)) return;
    const direction = directions[key as keyof typeof directions];
    event.preventDefault();
    event.stopPropagation();
    // The talk box moves among its own answers. A press that lands outside it goes back in, never to another button.
    const talk = event.currentTarget.querySelector('.pact-say');
    if (talk) return talk.querySelector<HTMLElement>('[data-pact-start]:enabled')?.focus();
    const list = target.closest('.pact-menu nav, .pact-pack .pact-lines');
    const column = list && getComputedStyle(list).display !== 'grid';
    if (column && (direction === 'up' || direction === 'down')) {
        const buttons = [...list.querySelectorAll<HTMLButtonElement>('button:enabled')];
        const index = buttons.findIndex(button => button === target);
        // Up from the first item in a shop or bag reaches the way out above it.
        const back = pack && direction === 'up' && !index && event.currentTarget.querySelector<HTMLElement>('.journey-back');
        (back || buttons[(index + buttons.length + (direction === 'up' ? -1 : 1)) % buttons.length])?.focus();
    } else if (column && pack && direction === 'right' && target.matches('[aria-pressed]')) {
        target.click();
    } else if (pack && target.matches('.pact-action') && direction === 'left') {
        pack.querySelector<HTMLElement>('[aria-pressed=true]:enabled')?.focus();
    } else if (pack && target.matches('.pact-action') && direction === 'up' && pack.querySelector('input:enabled')) {
        pack.querySelector<HTMLElement>('input:enabled')?.focus();
    } else if (pack && target.closest('.pact-quantity') && direction === 'down') {
        pack.querySelector<HTMLElement>('.pact-action:enabled')?.focus();
    } else moveFocus(direction);
    if (document.activeElement !== target) playPetSfx('uiMove');
}
