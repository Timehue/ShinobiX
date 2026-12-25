/** Initials remain visible until the thumbnail loads, including on a failed
 * request. A new URL gets a fresh image element even after a previous error. */
type PortraitProps = { src?: string; name: string; alt?: string; loading?: "eager" | "lazy" };

export function SmallPortrait({ src, name, alt = "", loading = "lazy" }: PortraitProps) {
    return (
        <>
            {src && <img key={src} src={src} className="small-portrait" alt={alt} loading={loading} decoding="async"
                onLoad={event => { event.currentTarget.dataset.ready = "true"; }} />}
            <span className="portrait-initials" aria-hidden="true">{Array.from(name).slice(0, 2).join("").toUpperCase()}</span>
        </>
    );
}
