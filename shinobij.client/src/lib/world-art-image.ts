/** The preloader and canvas share this image. Native picture selection starts
 * exactly one request, including on browsers that cannot decode AVIF. */
export function setWorldArtSource(image: HTMLImageElement, source: string) {
    if (image.parentElement?.tagName === 'PICTURE') image.remove();
    const doc = image.ownerDocument;
    if (!doc || !source.startsWith('/sector-map/goatstone-terraces/') || !/\.avif(?:\?|$)/.test(source)) {
        image.src = source;
        return;
    }
    if (typeof HTMLPictureElement !== 'undefined') {
        const picture = doc.createElement('picture');
        const avif = doc.createElement('source');
        avif.type = 'image/avif';
        avif.srcset = source;
        picture.append(avif, image);
    }
    image.src = source.replace(/\.avif(?=\?|$)/, '.avif.webp');
}

/** The file used for delivery and the authored floor have the same gameplay identity. */
export function worldArtIdentity(image: HTMLImageElement) {
    return (image.currentSrc || image.src).replace(/\.avif\.webp(?=\?|$)/, '.avif');
}
