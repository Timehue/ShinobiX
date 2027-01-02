// Source quadrants are 627 px squares, scaled together for mip generation.
// Keep all UVs inset from the cut between fur, gilding and the enamel star.
const inset = t => Math.min(.992, Math.max(.008, t)) * 512;
export const winterFur = (s, u, v) => s.face(512 + inset(u), 1140 + inset(v));
export const winterHead = (s, x, y) => s.flank(inset(x/627), 1140 + inset(y/627));
export const currentPlate = (s, u, v) => s.flank(inset(u), 1652 + inset(v));
export const starPlate = (s, u, v) => s.face(512 + inset(u), 1652 + inset(v));
