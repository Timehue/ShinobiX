import { useId } from "react";

const emblems: Record<string, { enamel: string; mark: string }> = {
    "Stormveil Village": {
        enamel: "#245678",
        mark: "M-15 3Q-8 2-4-6Q3-17 13-7Q4-10 5-4Q8 1 15-2Q10 6 2 0Q-2-3-5 1Q-8 5-15 3ZM-12 7Q-4 3 2 5T13 4Q8 11 0 8Q-5 6-12 7Z",
    },
    "Ashen Leaf Village": {
        enamel: "#2c624b",
        mark: "M-9 7Q-15-5 11-13Q14 6-4 9L4-3L-8 11L-12 13L-10 9L4-6Z",
    },
    "Moonshadow Village": {
        enamel: "#594781",
        mark: "M1-12A12 12 0 1 0 12 3A10 10 0 0 1 1-12ZM8-12L9-8L13-7L9-6L8-2L7-6L3-7L7-8Z",
    },
    "Frostfang Village": {
        enamel: "#30667b",
        mark: "M0-14L3-8L1-9V-2L7-6L5-8L13-7L10-1L9-4L3 0L9 4L10 1L13 7L5 8L7 6L1 2V9L3 8L0 14L-3 8L-1 9V2L-7 6L-5 8L-13 7L-10 1L-9 4L-3 0L-9-4L-10-1L-13-7L-5-8L-7-6L-1-2V-9L-3-8Z",
    },
    "Cinderhold Village": {
        enamel: "#863f30",
        mark: "M-2-14Q1-7-6-1L-8-6Q-17 7-3 12Q-7 7 1 1Q0 6 5 7L4 12Q16 5 7-7L6-2Q5-9-2-14Z",
    },
};

// The lettering scales with the frame. The shield carries the same village
// motif as the destination tiles, with mirrored cloud scrolls on both sides.
export function VillageSafetySeal({ village }: { village: string }) {
    const uid = useId();
    const { enamel, mark } = emblems[village] ?? emblems["Frostfang Village"];
    const gold = `url(#${uid}-gold)`;
    const shield = "M0-22Q9-17 20-16C20 6 15 18 0 26C-15 18-20 6-20-16Q-9-17 0-22Z";
    return <div className="village-safe-zone" role="img" aria-label="Safe zone">
        <svg viewBox="0 0 342 64" aria-hidden="true" focusable="false">
            <defs>
                <linearGradient id={uid + "-gold"} x2="0" y2="1">
                    <stop stopColor="#fff2c2" />
                    <stop offset=".32" stopColor="#ce9750" />
                    <stop offset=".55" stopColor="#fff0b8" />
                    <stop offset="1" stopColor="#ad6f32" />
                </linearGradient>
                <linearGradient id={uid + "-ink"} x2="0" y2="1">
                    <stop stopColor="#30384a" />
                    <stop offset=".5" stopColor="#131d2c" />
                    <stop offset="1" stopColor="#0a101b" />
                </linearGradient>
                <clipPath id={uid + "-shield"}><path d={shield} /></clipPath>
                <g id={uid + "-cloud"} strokeLinejoin="round">
                    <path fill={enamel} stroke="#17171d" strokeWidth="3"
                        d="M85 19L43 17Q25 17 13 9L23 24L2 20L19 34L9 36L28 42L20 50L79 45Z" />
                    <path fill={gold} d="M77 21Q24 21 13 9Q25 25 53 25ZM3 20Q18 34 56 33L65 28Q27 31 3 20ZM10 36L31 41L60 36ZM22 49L68 45L67 39Z" />
                    <path fill="#172130" stroke={gold} strokeWidth="2"
                        d="M74 22Q56 2 44 16C33 14 29 27 39 30Q28 39 42 43C39 55 56 54 63 45L78 40Z" />
                    <path fill="none" stroke={gold} strokeWidth="2.6" strokeLinecap="round"
                        d="M66 25C55 9 37 24 49 31C56 36 61 25 53 26M64 34Q51 34 48 43Q58 43 62 39" />
                </g>
            </defs>
            <use href={`#${uid}-cloud`} />
            <use href={`#${uid}-cloud`} transform="translate(342 0) scale(-1 1)" />
            <path d="M62 32L75 12H267L280 32L267 52H75Z" fill={`url(#${uid}-ink)`} stroke="#100f13" strokeWidth="6" />
            <path d="M62 32L75 12H267L280 32L267 52H75Z" fill="none" stroke={gold} strokeWidth="2" />
            <path d="M71 32L79 17H263L271 32L263 47H79Z" fill="none" stroke="#c6975f" strokeWidth=".9" />
            <path d="M74 32L78 27L82 32L78 37ZM268 32L264 27L260 32L264 37Z" fill={gold} />
            <g fill="#ffedbf" fontFamily="var(--font-display)" fontSize="18" fontWeight="700" letterSpacing="2" textAnchor="middle">
                <text x="114" y="39">SAFE</text>
                <text x="228" y="39">ZONE</text>
            </g>
            <g transform="translate(171 30)" strokeLinejoin="round">
                <path d="M0-28Q10-21 25-20C25 5 22 21 0 32C-22 21-25 5-25-20Q-10-21 0-28Z" fill={gold} stroke="#17141a" strokeWidth="2.8" />
                <path d={shield} fill={enamel} stroke="#241d20" strokeWidth="2.5" />
                <path d="M0-20Q-8-15-18-14C-18 3-13 16 0 23Z" fill="#fff" opacity=".09" />
                <path d={mark} fill="#fff4d1" />
                <path d="M-10 13L0 17L10 13L0 21Z" fill={gold} />
                <g clipPath={`url(#${uid}-shield)`}>
                    <path className="village-seal-reflection" fill="#e0f5ff" opacity="0"
                        d="M6-26H15L-6 28H-15ZM19-26H22L1 28H-2Z" />
                </g>
            </g>
        </svg>
    </div>;
}
