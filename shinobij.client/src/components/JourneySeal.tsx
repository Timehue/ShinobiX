/** Available on first paint, including when a missing asset triggered recovery. */
export function JourneySeal() {
    return (
        <svg className="screen-seal" width="168" height="54" viewBox="0 0 168 54" aria-hidden="true">
            <g fill="none" stroke="#b88b4f">
                <path d="M3 27H52l8-8m-40 4h25l5-5m-16 13h14l6 6M165 27H116l-8-8m40 4h-25l-5-5m16 13h-14l-6 6" />
                <circle cx="84" cy="27" r="25" strokeDasharray="42 4 27 6" />
            </g>
            <path fill="#f1cd86" d="m9 27 4-3 4 3-4 3zm142 0 4-3 4 3-4 3z" />
            <path fill="#842e23" stroke="#dc9561" d="m65 9 37-2 2 37-39 2-1-32Z" />
            <path fill="#ffda9e" d="M68 15q16 4 32-1l-3 5H71zm7 6h5l-2 16h3v3H71v-3h2zm13 0h5l2 16h2v3H87v-3h3zM70 23h28v3H70zm10 9 4-5 4 5-4 5z" />
        </svg>
    );
}
