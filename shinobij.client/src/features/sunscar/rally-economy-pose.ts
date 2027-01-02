/** The baked contact surface in each square cell, measured from its top. */
export const RALLY_ECONOMY_CONTACT_ANCHOR = .92;

/** Rivals start behind zero; keep their running crop inside the four-frame strip. */
export function rallyEconomyRunFrame(distance: number): number {
    return ((Math.floor(distance / 5 * 4) % 4) + 4) % 4;
}

/** Keep the baked skeletal pose intact. Physics alone supplies the airborne gap. */
export function rallyEconomyPose({ groundY, spriteHeight, jumpLift }: {
    groundY: number;
    spriteHeight: number;
    jumpLift: number;
}) {
    const lift = Math.max(0, jumpLift);
    const contactY = groundY - lift;
    const airborne = Math.min(1, lift / Math.max(1, spriteHeight));
    return {
        top: contactY - spriteHeight * RALLY_ECONOMY_CONTACT_ANCHOR,
        width: spriteHeight,
        height: spriteHeight,
        contactY,
        shadowScale: 1 - airborne * .45,
        shadowOpacity: 1 - airborne * .6,
    };
}
