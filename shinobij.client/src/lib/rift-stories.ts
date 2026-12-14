import { riftCast, type RiftId } from '../../../shared/rift-guardians';
import { riftTechniques } from '../../../shared/rift-arena';

// Each record follows the evidence requested by the quest giver. None of the
// objects mentioned in these stories is an inventory or settlement receipt.
const riftStories: Record<RiftId, {
    epithet: string;
    lore: string;
    shrine: [string, string];
    trace: string;
    ending: string;
    floors: [string, string, string, string][];
}> = {
    'rift-legacy-echo': {
        ending: 'You rub charcoal across Senna’s paper. At the final stroke, the figure opens its hand. The stone keeps the mark.',
        epithet: 'A hand against the gate',
        lore: 'Senna left you paper and charcoal for the damaged stone. An open palm, a gate, a witness. The three marks fit across your hand.',
        shrine: ['Stone cup', 'You wash the moss from a small handprint.'],
        trace: 'Two prints appear in the chalk. One follows a step behind the other.',
        floors: [
            ['Witness Stone', 'A leaning grave stands in a ring of dry moss. Dust lifts from your last footprint.', 'The Refusal', 'Someone pressed a palm into the wet stone while the gate was still closing. On the other side, dozens of smaller prints lead out.'],
        ],
    },
    'rift-hollow-stalker': {
        ending: 'You hear the grass spring upright outside. When you pull Vessa’s survey cord tight, the seventh knot falls a full stride short of the seam.',
        epithet: 'Six strides in one night',
        lore: 'Vessa drew the boundary in charcoal. Beyond her last line all the grass lies flat, pointing into the hill.',
        shrine: ['Survey post', 'You brace a loose peg with a stone. The cord goes taut.'],
        trace: 'Two feelers brush the far side of a bamboo screen.',
        floors: [
            ['Bent Grass Cut', 'Pale stems poke through the masonry. Every tip bends toward the same corner.', 'A Scout’s Knot', 'Six knots on a piece of blue cord. A seventh has been started, then hastily undone.'],
            ['The Pulling Seam', 'A root slips into a split in the floor. From across the room you hear it snap.', 'Survey Mark', 'Claws have worn three parallel grooves through the quartered circle. The same grooves begin again on the other side.'],
        ],
    },
    'rift-beast-warren': {
        ending: 'The large shadow slips away. Nara gets up, shakes the dirt from her old collar and noses your hand twice. She knows the way home.',
        epithet: 'A familiar call',
        lore: 'Bel’s oldest companion should be home pushing the door open for breakfast. Her voice carries through every tunnel.',
        shrine: ['Feeding bowl', 'You fill a chipped bowl with clean water.'],
        trace: 'Wide paw prints skirt a second set of tracks, careful to avoid them.',
        floors: [
            ['Collar Run', 'Small tags knock together under the roots. Someone has sorted the collars by size.', 'The Breakfast Bell', 'A brass tag bears a familiar name. The inside is scratched from years of pushing a door.'],
            ['Nara’s Hollow', 'A second shape rises and falls over a sleeping animal, a breath behind.', 'An Answer', 'You tap the buckle twice. The sleeping tail taps twice in reply. The shadow keeps breathing.'],
        ],
    },
    'rift-engine-echo': {
        ending: 'One last voice asks about an orchard. You find the name in Sann’s manifest and fold the page at the corner. The bell overhead falls silent.',
        epithet: 'A cause for every name',
        lore: 'Sann kept a second copy of every arena manifest. Tonight the blank pages have begun to fill themselves.',
        shrine: ['Return valve', 'You ease the pressure until a voice becomes clear.'],
        trace: 'A wet nose print clouds the cold side of a gauge.',
        floors: [
            ['Ticket Drain', 'Damp admission slips cling to the channel walls. Each carries a final score.', 'One More Bout', 'A note on the back asks the reader to leave two seats free for the writer’s daughters.'],
            ['The Settling Tanks', 'A valve shuts. In the sudden quiet, a hundred voices try to finish the same sentence.', 'Settled and Fair', 'A clerk pressed so hard on those last three words that you can read them six pages down.'],
            ['Under the Bell', 'Above you the arena bell is still swinging. Its clapper hangs here among the pipes.', 'The Carbon Copy', 'A name appears on the wet paper. Beside it the ink spells out “to buy back our orchard”.'],
        ],
    },
    'rift-hollow-name': {
        ending: 'The figure begins the opening bow. This time it stays down. You wrap the shard bearing the Hall mark in a strip of the old banner for Oru.',
        epithet: 'The form without its keeper',
        lore: 'Oru left the condemned entry on display. The warning underneath it has been polished smooth by a thousand fingers.',
        shrine: ['Hall niche', 'You set a fallen practice mask back in its place.'],
        trace: 'A paw scuffs the dust. A paper mask turns to follow it.',
        floors: [
            ['The Empty School', 'A row of white masks faces a practice floor worn dark by one repeated step.', 'Lesson Nine', 'A drawing of two hands trails off halfway through a block. A different hand has added “Stop here”.'],
            ['Hall of the Fallen', 'A figure bows to the same torn banner at the end of every sequence.', 'The Missing Line', 'The last step of the form has no drawing. The teacher wrote, “Ask whether your opponent can stand.”'],
        ],
    },
    'rift-mirror-shard': {
        ending: 'For the first time, the hand in the glass moves when yours does. You wrap the silver rim for Nemo with the names facing inward.',
        epithet: 'A confidence sold twice',
        lore: 'Nemo needs the scratched rim of the basin. It records the names of the people who trusted the booth.',
        shrine: ['Silver basin', 'You pour out a stranger’s reflection.'],
        trace: 'A curious shape sniffs the glass from the other side.',
        floors: [
            ['Shuttered Market', 'Every stall has the same drawn curtain. One of them is damp.', 'A Receipt', 'A paper slip promises that no copy will be kept. Its reverse bears the same promise in mirror writing.'],
            ['The Other Booth', 'You lift your hand. In the far pane a gloved hand is already coming down.', 'Private Reading', 'Someone left a stool facing away from the glass. Its reflection faces you.'],
            ['The Silver Rim', 'A dark basin stands on edge. The faces in its surface take turns trying on your eyes.', 'True Names', 'The first name scratched beneath the lip is Nemo’s. A much smaller hand carved the next one.'],
        ],
    },
    'rift-gate-heir': {
        ending: 'The four pipes run dry. You free the plate from beneath the last rib. There are four village stamps on the back and a nail hole just the right size for Harrow’s board.',
        epithet: 'Four villages, one drain',
        lore: 'Harrow wants the quartered plate at the center of the body. Each village claims its pipe ends at the border.',
        shrine: ['Overflow grate', 'You lift a seal just enough to let the backed-up water through.'],
        trace: 'A small shadow flinches as four sets of footsteps fall together.',
        floors: [
            ['The Confluence', 'Four covered channels converge. Through a gap you see the same dark current in each.', 'Boundary Stones', 'The mason carved a different village seal on each face of a single stone.'],
            ['The Witness Gallery', 'A polished wall reflects the watchers in the room behind you. Their hands move when yours do.', 'One Order', 'Four copies of a work order carry four different dates. The same ink stain runs through all of them.'],
            ['The Sunken Court', 'The channels run uphill into a single body. A round plate turns behind its ribs.', 'Pressure Test', 'A line scratched beside the plate reads “Open one drain at a time”. All four handles are tied together.'],
        ],
    },
};

export const riftEnding = (id: RiftId) => riftStories[id].ending;

export function riftStory(id: RiftId, floor: number) {
    const book = riftStories[id];
    const [name, atmosphere, storyTitle, storyEcho] = book.floors[floor - 1] ?? book.floors[0]!;
    const [, sentry, , boss] = riftCast[id];
    return { name, atmosphere, storyTitle, storyEcho, epithet: book.epithet, lore: book.lore,
        shrineTitle: book.shrine[0], shrineRite: book.shrine[1], petTrace: book.trace,
        houndName: sentry, houndEpithet: boss, signature: riftTechniques[id][0] };
}
