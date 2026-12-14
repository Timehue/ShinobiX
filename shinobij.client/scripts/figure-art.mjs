// Character art shares one lighting direction across portrait, cut-out and pose work.
// Preserve pigment and metalwork. Keep the lantern light in the room.
export const FIGURE_LIGHTING = 'Use neutral, white-balanced light on the whole figure and clean dark contours. No yellow cast, gold rim light, bright fringe or halo. Preserve local colors, including gold trim and yellow fabric.';

const characters = new Set(['ai', 'avatar', 'leader', 'pet']);

export function styleWrap(prompt, label) {
    const lighting = characters.has(label.split(':')[0].toLowerCase()) ? FIGURE_LIGHTING : 'dramatic lighting';
    return `Create a polished 2D anime shinobi RPG game asset.\n\nUser request:\n${prompt}\n\nAsset label:\n${label}\n\nStyle rules:\n- original shinobi RPG fantasy style\n- clean game asset composition\n- ${lighting}\n- no text\n- no logos\n- no UI\n- no watermarks\n- high detail\n- suitable for a browser RPG`;
}

// Framing repairs and full paintings must agree on each village's mask and cloth.
export const ANBU_APPEARANCES = {
    moonshadow: 'a pale bone-white porcelain owl mask with deep violet markings, indigo-and-charcoal cloak edged in cold silver',
    stormveil: 'a slate-grey porcelain hawk mask with jade-green markings, mossy deep-green and dark slate cloak',
    ashenleaf: 'a charcoal porcelain fox mask with ember-orange markings, ash-grey and black cloak with burnt-orange embroidery',
    frostfang: 'a frost-white porcelain fanged wolf mask with pale cyan markings, frost-white and steel-blue cloak',
};
