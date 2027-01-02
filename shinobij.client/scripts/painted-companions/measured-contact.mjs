import { createFinContact } from "../../src/lib/pet-fin-contact.ts";
import { createCoilBrace, createCoilGroundProbe } from "../../src/lib/pet-model-ground-contact.ts";

// Match the post-mixer joints and support plane used by the painted actor.
// A swimming fin or coiled tail can change the visible outline even when
// the centre of the body stays put. Never feed a correction into a new key.
export function measuredContact(scene, origin) {
    const coil = scene.getObjectByName("tail_flex_9");
    const fins = createFinContact(scene, null);
    const brace = coil && createCoilBrace([scene]);
    const probe = coil && createCoilGroundProbe(scene);
    const base = origin.y;
    function apply(braced) {
        if (braced) brace?.apply(scene);
        fins?.apply();
        if (probe) origin.y = probe(scene, true);
        scene.updateMatrixWorld(true);
    }
    function restore() {
        fins?.restore();
        brace?.restore();
        origin.y = base;
    }
    return { apply, restore };
}
