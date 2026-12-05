import "../styles/tower-boss-burst.css";

type Point = { x: number; y: number };

/** The paths use the same unscaled board coordinates as the actors. */
export function TowerBossBurst({ element, source, footprint, targets, lite }: {
    element: "Lightning" | "Earth"; source: Point; footprint: Point[]; targets: Point[]; lite: boolean;
}) {
    const storm = element === "Lightning";
    return <svg className={`tower-boss-burst ${storm ? "tempest" : "obsidian"}${lite ? " lite" : ""}`} aria-hidden="true">
        <path d={footprint.map(({ x, y }) => `M${x - 33} ${y}l16-18h34l16 18-16 18h-34Z`).join(" ")}
            fill="currentColor" fillOpacity=".09" stroke="currentColor" strokeOpacity=".23" />
        {targets.map(({ x, y }, i) => {
            const dx = x - source.x, dy = y - source.y;
            const bend = .085 * (i % 2 ? 1 : -1);
            const elbow = { x: source.x + dx * .52 - bend * dy, y: source.y + dy * .52 + bend * dx };
            const bolt = `M ${source.x} ${source.y} L ${elbow.x} ${elbow.y} l ${-dx * .06 + dy * bend * 1.7} ${-dy * .06 - dx * bend * 1.7} L ${x} ${y}`;
            return <g key={i}>
                <g className="tower-boss-burst-path" fill="none" strokeLinejoin="bevel">
                    <path d={bolt} pathLength="1" stroke="currentColor" strokeWidth={storm ? 8 : 12} />
                    <path d={bolt} pathLength="1" stroke={storm ? "#ebffff" : "#ffbd68"} strokeWidth={storm ? 2 : 3} />
                    {storm && <path d={`M ${elbow.x} ${elbow.y} l ${dx * .14 - dy * bend} ${dy * .14 + dx * bend} l ${dx * .08} ${dy * .03}`} pathLength="1" stroke="#b2b6ff" strokeWidth="3" />}
                </g>
                <g transform={`translate(${x} ${y})`}>
                    <ellipse className="tower-boss-burst-ring" rx="34" ry="17" fill="none" stroke="currentColor" strokeWidth="4" />
                    {!storm && <path className="tower-boss-burst-shards" d="M-24 4l-5-24 17 18 4-43 10 38 15-27-6 35Z" fill="#291b21" stroke="#ffae55" strokeWidth="2" />}
                </g>
            </g>;
        })}
    </svg>;
}
