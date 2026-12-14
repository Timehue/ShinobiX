import { project } from './projection';

const bearings = ([
    ['Move left', -1, 0], ['Move up', 0, -1], ['Move down', 0, 1], ['Move right', 1, 0],
] as const).map(([label, dx, dy]) => {
    const { x, y } = project(dx, dy);
    return { label, dx, dy, turn: 'rotate(' + Math.atan2(y, x) * 180 / Math.PI + ' 12 12)' };
});

/** The arrow points to the neighbouring tile as seen on screen. The step
 * still uses the same board coordinates as the keyboard and controller. */
export function ExpeditionDirections({ className, disabled, move }: {
    className: 'hg-dpad' | 'stronghold-dpad' | 'cr-directions';
    disabled: boolean;
    move: (dx: number, dy: number) => void;
}) {
    return <div className={className} role="group" aria-label="Movement controls">
        {bearings.map(({ label, dx, dy, turn }) =>
            <button type="button" key={label} aria-label={label} disabled={disabled} onClick={() => move(dx, dy)}>
                <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24">
                    <path transform={turn} d="M3 12H21M14 5L21 12L14 19" fill="none" stroke="currentColor"
                        strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
            </button>)}
    </div>;
}
