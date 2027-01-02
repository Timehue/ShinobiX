import { clanWarOwnValue, type ClanWarCampaignView } from "../../../shared/clan-war-campaign";

/** Only public scores are comparable across both clans. The contributions
 * list is filtered to the viewer's own roster. */
export function CouncilCampaignCard({ clans, view, myClan }: {
    clans: [string, string];
    view: ClanWarCampaignView;
    myClan?: string;
}) {
    const timing = view.phase === "preparing"
        ? `Preparation · Fighting begins ${new Date(view.startsAt).toLocaleString()}`
        : view.phase === "active" ? `Campaign ends ${new Date(view.endsAt).toLocaleString()}`
        : "Fighting has ended · Results pending";
    function side(clan: string, right = false) {
        return (
            <div className={`council-side${right ? " council-side-right" : ""}${myClan === clan ? " council-mine" : ""}`}>
                <span className="council-village-name">{clan}</span>
                <span className="council-hp-label">{(clanWarOwnValue(view.scores, clan) ?? 0).toLocaleString()} War Points</span>
            </div>
        );
    }
    return (
        <div className="council-war-card">
            <div className="council-vs-row">
                {side(clans[0])}
                <div className="council-vs">VS</div>
                {side(clans[1], true)}
            </div>
            <div className="council-war-meta">{timing}</div>
        </div>
    );
}
