// The art build ships a WebP thumbnail for each catalog AVIF. Let the
// browser choose before loading, so a lazy image on a WebP-only device
// never enters error recovery just to display an available painting.
export function JutsuImage({ src, lazy, onError }: {
    src: string;
    lazy?: boolean;
    onError?: () => void;
}) {
    const catalog = /^\/jutsu\/(ink|global)\/[^/?]+\.avif(?:\?|$)/.test(src);
    const image = <img src={catalog ? src.replace(/\.avif(?=\?|$)/, ".avif.webp") : src}
        alt="" decoding="async" loading={lazy ? "lazy" : undefined} onError={onError} />;
    return catalog ? (
        <picture style={{ display: "contents" }}>
            <source type="image/avif" srcSet={src} />
            {image}
        </picture>
    ) : image;
}
