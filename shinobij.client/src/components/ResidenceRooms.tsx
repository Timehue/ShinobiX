import { useEffect, useRef, useState } from "react";
import { displayPlayerName } from "../../../shared/player-name";
import { fetchArenaActiveFights, verifyPvpSpectatorBattle, UnavailableSpectatorBattle } from "../lib/sector-spectate";
import { visiblePoll } from "../lib/poll";
import type { ArenaSpectatorFight } from "../lib/world-state";
import { playerSlug } from "../lib/utils";
import { beastPortrait, hunterRankBadge } from "../data/hunter-art";
import { resourceSkillLevel } from "../../../shared/resource-gathering";
import { skillNames, timeText, type Choice } from "../lib/residence-scenes";
import { sameTarget, type HomeProgress } from "../../../shared/residence";

type LiveFight = ArenaSpectatorFight & { battleId: string };

function availableFights(list: ArenaSpectatorFight[], name: string, unavailable: Set<string>) {
    const seen = new Set<string>();
    const viewer = playerSlug(name);
    return list.filter((f): f is LiveFight => {
        if (!f || typeof f.battleId !== "string" || !f.battleId.trim() || seen.has(f.battleId)
            || unavailable.has(f.battleId) || !Array.isArray(f.fighters) || f.fighters.length !== 2
            || f.fighters.some(p => typeof p !== "string" || !p.trim() || playerSlug(p) === viewer)) return false;
        seen.add(f.battleId);
        return true;
    }).sort((a, b) => b.startedAt - a.startedAt);
}

export function ResidenceSpectate({ name, watch }: { name: string; watch: (id: string) => void }) {
    const [fights, setFights] = useState<LiveFight[]>();
    const [error, setError] = useState("");
    const [revision, reload] = useState(0);
    const [opening, setOpening] = useState<LiveFight>();
    const [notice, setNotice] = useState("");
    const ended = useRef(new Set<string>());
    useEffect(() => {
        const controller = new AbortController();
        const cancel = visiblePoll(async () => {
            try {
                const list = await fetchArenaActiveFights(fetch, AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]));
                if (controller.signal.aborted) return;
                setFights(availableFights(list, name, ended.current));
                setError("");
            } catch {
                if (!controller.signal.aborted) setError("Could not refresh the board. Try again.");
            }
        }, 15_000, 0.1, { immediate: true });
        return () => { cancel(); controller.abort(); };
    }, [name, revision]);

    // A board entry can outlive a battle. Open only the verified match, and
    // cancel the transition if the player has moved on to a different room.
    useEffect(() => {
        if (!opening) return;
        const controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
        void verifyPvpSpectatorBattle(opening.battleId, name, opening.fighters[0], fetch, signal).then(id => {
            if (!controller.signal.aborted) watch(id);
        }).catch(reason => {
            if (controller.signal.aborted) return;
            if (reason instanceof UnavailableSpectatorBattle) {
                ended.current.add(opening.battleId);
                setFights(prev => prev?.filter(f => f.battleId !== opening.battleId));
            }
            setOpening(undefined);
            setNotice(reason instanceof UnavailableSpectatorBattle ? reason.message : "Could not join the fight. Try again.");
        });
        return () => controller.abort();
    }, [opening, name, watch]);
    return <section className="rh-board">
        <div className="rh-line"><h3>Live fights</h3>
            <button className="rh-link" disabled={!!opening} onClick={() => { setNotice(""); reload(n => n + 1); }}>Refresh</button>
        </div>
        {(error || notice) && <p role="alert">{notice || error}</p>}
        {!error && !fights && <p>Looking for live fights…</p>}
        {fights?.length === 0 && <div className="rh-empty">
            <img src="/ui/icon-96/arena.webp" alt="" /><strong>No public fights are live.</strong>
            <p>New fights will appear here automatically.</p></div>}
        {!!fights?.length && <div className="rh-fights">
            {fights.map(f => <div key={f.battleId} className="rh-entry">
                <div>
                    <small><i className="rh-dot" />{f.mode || f.title || "PvP"}</small>
                    <strong>{displayPlayerName(f.fighters[0])} <em>vs</em> {displayPlayerName(f.fighters[1])}</strong>
                </div>
                <button className="rh-primary" disabled={!!opening} onClick={() => { setNotice(""); setOpening(f); }}>
                    {opening?.battleId === f.battleId ? "Joining…" : "Watch"}
                </button>
            </div>)}
        </div>}
        <p className="rh-footnote">Watching a fight keeps your practice going.</p>
    </section>;
}
const beasts = ["forest-hawk", "wild-boar", "frost-wolf", "ash-lizard", "shadow-panther", "ironback-bear", "ember-drake", "moon-serpent", "ancient-chakra-beast", "worldstorm-dragon"];

export function ResidenceJournal({ home, choices }: { home: HomeProgress; choices: Choice[] }) {
    const level = resourceSkillLevel(home.guide);
    return <section className="rh-journal">
        <div className="rh-line"><h3>Training journal</h3><small>{home.day} UTC</small></div>
        {!home.rows.length && <p>Your first practice today will appear here.</p>}
        {home.rows.map(row => <div className="rh-entry" key={row.skill + row.id}>
            <div><strong>{choices.find(c => sameTarget(c, row))?.label ?? skillNames[row.skill]}</strong>
                <small>{timeText(row.elapsed)} {row.levels > 0 && " · +" + row.levels + " level" + (row.levels > 1 ? "s" : "")}</small>
            </div><b>+{row.earned} XP</b>
        </div>)}
        <h3>Hunter field guide · Lv. {level}</h3>
        <p>Study tracks to fill your guide and display trophies. Hunter ranks still require materials.</p>
        <div className="rh-beasts">{beasts.map((id, index) => <figure key={id} data-locked={index >= level}>
            <img src={beastPortrait("hunt-ai-" + id)} alt={id.replaceAll("-", " ")} title={id.replaceAll("-", " ")} />
            <figcaption>Lv. {index + 1}</figcaption></figure>)}</div>
        <h3>Trophy shelf</h3>
        <div className="rh-beasts">{[2,4,6,8,10].map((tier, i) => <figure key={tier} data-locked={level < tier}>
            <img src={hunterRankBadge(i+1)} alt={level < tier ? "Locked" : "Earned"} /><figcaption>Lv. {tier}</figcaption>
        </figure>)}</div>
    </section>;
}
