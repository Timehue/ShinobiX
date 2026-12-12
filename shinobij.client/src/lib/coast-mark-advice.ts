import type { QuestLinesList } from "./quest-lines-api";

/** Only suggest work the server has actually opened. A claimed job or a
 * zero-mark tale must never be the way past a story requirement. */
export function coastMarkAdvice(list: Pick<QuestLinesList, "marks" | "lines">): string | undefined {
    const gate = list.lines.find(line => line.state === "locked" && line.reason === "marks"
        && (line.series === "crossing-war" || line.id === "the-unmoored"));
    if (!gate) return;
    const available = list.lines.filter(line => line.world === "coast" && line.marks > 0);
    const job = (["ready", "active", "open"] as const).map(state => available.find(line => line.state === state)).find(Boolean);
    if (!job) return;
    const where = job.state === "active" ? job.stage?.place : job.offerAt;
    const location = where ? " at " + (where.name || where.sectorName) + " (" + where.sector + ")" : "";
    const next = job.state === "ready" ? "Claim " + job.title + " in your journal"
        : job.state === "active" ? "Continue " + job.title + location : "Ask " + job.giverName + " about " + job.title + location;
    return gate.title + " needs " + gate.needMarks + " marks. You have " + list.marks + ". " + next
        + " for " + job.marks + (job.marks === 1 ? " mark." : " marks.");
}
