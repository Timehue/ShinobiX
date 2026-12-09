/** Feet measured from the top of the painted chunk, as a fraction of its height. */
export const worldFootOrder = (feet: number) => 1000 + Math.round(feet * 12000);
