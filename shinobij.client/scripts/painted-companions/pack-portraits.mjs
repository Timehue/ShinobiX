// Bake each UV projection against its own pair of painted studies.
// This command writes source plates only. Delivery and evidence remain
// separate so an unreviewed portrait never changes the public model.
import { studyById, companionSculpt, paintedStudies } from "./catalog.mjs";
import { packPlates } from "./plates.mjs";

const selected = process.argv.slice(2);
const ids = selected.length ? selected : paintedStudies.filter(id => studyById(id).pet.paintedParts);
for (const id of ids) {
    const entry = studyById(id);
    if (!entry?.pet.paintedParts) throw Error("No paired artwork for "+id);
    const { pet, geometry } = companionSculpt(id, false, true);
    const low = companionSculpt(id, true, true).geometry;
    const file = await packPlates(pet, null, null, null, () => geometry);
    console.log(id, file.width, file.height, geometry.index.length/3, low.index.length/3);
}
