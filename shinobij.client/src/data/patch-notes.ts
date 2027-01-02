/*
 * patch-notes — player-facing "What's New" registry, newest first.
 *
 * PatchNotesModal auto-shows the latest entry once per device (localStorage
 * version gate) to any established player, and can be re-opened anytime via the
 * "What's New" button. Add a new entry at the TOP and bump its `version`; that's
 * the only thing the modal compares.
 *
 * The three notes from the testing phase (June 29 to July 28, 2026) were removed
 * on 2026-10-13 at the owner's word. With no entry, nothing pops up and the
 * Profile "What's New" button is hidden.
 */

export type PatchNoteSection = { heading: string; body: string };

export type PatchNote = {
    /** Bump this to re-trigger the one-time popup. Compared as an opaque string. */
    version: string;
    /** Human display date. */
    date: string;
    title: string;
    intro?: string;
    sections: PatchNoteSection[];
};

export const PATCH_NOTES: PatchNote[] = [
    {
        version: "2026-12-missions",
        date: "December 2026",
        title: "New missions and world events",
        intro: "The Mission Hall has longer jobs to choose from, and something now happens in the world every day.",
        sections: [
            { heading: "Field assignments", body: "Smuggle a load past the checkpoints, track a wanted man by the marks he leaves, or steal a ledger from under the sentries. What you choose on the way changes the ending and the pay. The short field missions are still there, under Quick field work." },
            { heading: "World events", body: "Each day brings one of five events: a bandit holdout, a sealed messenger, a rift surge, a wandering master or a beast migration. They start at 00:00 UTC. The World tab shows what is on." },
            { heading: "The merchant's cart", body: "Two merchants walk every other day, at 01:00 and 02:00 UTC. One village rides in the cart to defend it while another attacks it, and the villages take turns." },
            { heading: "The weekly Operation", body: "Three linked parts take you from a stolen ledger to a crew's captain, and how well each part goes changes the next. The older weekly goals are now smaller extras beside it." },
        ],
    },
];

export const LATEST_PATCH_NOTE: PatchNote | undefined = PATCH_NOTES[0];
