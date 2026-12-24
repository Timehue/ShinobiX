// Verbatim-moved from App.tsx (which disables this rule file-wide); effect behavior unchanged.
/* eslint-disable react-hooks/set-state-in-effect */
import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { PROFESSION_CHANGE_APPROVAL_COST } from "../../../shared/profession-change";
import type { Character, Profession } from "../App";
import type { VersionedCharacterCommit } from "../types/character";
import { GameIcon, type GameIconName } from "../components/icons/GameIcon";
import overviewArt from "../assets/professions/overview.webp";
import healerArt from "../assets/professions/healer.webp";
import vanguardArt from "../assets/professions/vanguard.webp";
import petTamerArt from "../assets/professions/pettamer.webp";
import { artBackdropStyle } from "../lib/card-art-backdrop";
import "../styles/art-backdrop.css";
import "./ProfessionPicker.css";

type Stage = "intro" | "choose" | "confirm";

type ProfessionInfo = {
    id: Profession;
    name: string;
    tagline: string;
    bullets: string[];
    accent: string;
};

const PROFESSIONS: ProfessionInfo[] = [
    {
        id: "petTamer",
        name: "Pet Tamer",
        tagline: "Fight beside your pets.",
        bullets: [
            "Pets +5–20% stronger in PvE",
            "Faster pet training",
            "Better expedition rewards",
        ],
        accent: "var(--green-300)",
    },
    {
        id: "healer",
        name: "Healer",
        tagline: "Heal the wounded.",
        bullets: [
            "Heal allies for XP (2× the % HP restored)",
            "Faster per-target heal cooldown with rank · instant free self-discharge",
            "Rank 10: see & heal injured villagers anywhere in the world",
        ],
        accent: "var(--sj-spirit-bright)",
    },
    {
        id: "vanguard",
        name: "Vanguard",
        tagline: "Fight on the front line.",
        bullets: [
            "Earn Honor Seals from PvP kills",
            "Raid enemy villages",
            "Discount jutsu training at Rank 8",
        ],
        accent: "var(--sj-warning)",
    },
];

const PROFESSION_ICON: Record<Profession, GameIconName> = {
    healer: "hp",
    vanguard: "sword",
    petTamer: "paw",
};

// Bundled defaults so the ceremony always has art. `sharedImages` (admin-set,
// same keys as before) still wins when present — these are the fallback, not a
// replacement. Same four files the Professions overview screen imports, so Vite
// emits one shared copy rather than a second set.
const PROFESSION_ART: Record<Profession, string> = {
    healer: healerArt,
    vanguard: vanguardArt,
    petTamer: petTamerArt,
};

const INTRO_LINES = [
    "The village elder eyes you carefully.",
    "\"You've grown stronger. I've noticed, and so has the village. It's time you picked a profession.\"",
    "\"There are three open to you. A Pet Tamer trains beasts and fights beside them. A Healer patches up the wounded. A Vanguard leads our attacks on the enemy.\"",
    "\"Think it over before you pick.\"",
];

// Ember drift field behind the choice — fixed, hand-tuned values so the motes
// don't march in lockstep. CSS disables the whole layer under .lite-fx and
// prefers-reduced-motion.
const EMBERS = [
    { left: "8%", dur: "17s", delay: "0s", drift: "40px" },
    { left: "19%", dur: "22s", delay: "5s", drift: "-26px" },
    { left: "31%", dur: "15s", delay: "9s", drift: "34px" },
    { left: "44%", dur: "24s", delay: "2s", drift: "-44px" },
    { left: "57%", dur: "19s", delay: "12s", drift: "28px" },
    { left: "68%", dur: "26s", delay: "7s", drift: "-32px" },
    { left: "79%", dur: "16s", delay: "15s", drift: "46px" },
    { left: "91%", dur: "21s", delay: "3s", drift: "-22px" },
];

function Embers() {
    return (
        <div className="pp-embers" aria-hidden="true">
            {EMBERS.map((e, i) => (
                <span
                    key={i}
                    className="pp-ember"
                    style={{
                        left: e.left,
                        ["--pp-dur" as string]: e.dur,
                        ["--pp-delay" as string]: e.delay,
                        ["--pp-drift" as string]: e.drift,
                    }}
                />
            ))}
        </div>
    );
}

export function ProfessionPicker({
    character,
    onVersionedCharacter,
    sharedImages = {},
}: {
    character: Character;
    onVersionedCharacter: VersionedCharacterCommit;
    sharedImages?: Record<string, string>;
}) {
    const backdropImage = sharedImages["profession:backdrop"] ?? overviewArt;
    // Falls back to the crossroad vista, which is a scene plate rather than a
    // portrait — so it stays decorative unless an admin sets a real elder image.
    const [failedArt, setFailedArt] = useState<string[]>([]);
    const sharedArt = (key: string) => {
        const src = sharedImages[key];
        return src && !failedArt.includes(src) ? src : undefined;
    };
    const artError = (custom?: string) => (event: SyntheticEvent<HTMLImageElement>) => {
        if (custom) setFailedArt(previous => previous.includes(custom) ? previous : [...previous, custom]);
        else event.currentTarget.style.display = "none";
    };
    const sharedElder = sharedArt("profession:elder-portrait");
    const elderImage = sharedElder ?? overviewArt;
    const [stage, setStage] = useState<Stage>("intro");
    const [pending, setPending] = useState<Profession | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const lastChoice = useRef<Profession | null>(null);

    useEffect(() => {
        const title = heading.current;
        const dialog = title?.closest("dialog");
        if (!title || !dialog?.open) return;
        if (stage === "choose" && lastChoice.current) {
            const choice = dialog.querySelector<HTMLButtonElement>(`[data-path="${lastChoice.current}"]`);
            if (choice) {
                choice.focus();
                choice.closest("article")?.scrollIntoView({ block: "nearest" });
                return;
            }
        }
        dialog.scrollTop = 0;
        title.focus({ preventScroll: true });
    }, [stage]);

    // Recovery effect for "stage=confirm but pending was cleared somehow":
    // bounce back to the choose screen. Previously this lived inside the
    // confirm render branch as a direct setStage() call, which React warns
    // about (setState during render) and can loop. Lives here at the top
    // level so it doesn't violate the Rules of Hooks across the early
    // returns for "intro" / "choose" / "confirm".
    useEffect(() => {
        if (stage === "confirm" && !PROFESSIONS.some(p => p.id === pending)) {
            setStage("choose");
        }
    }, [stage, pending]);

    async function commit() {
        if (!pending || submitting) return;
        setSubmitting(true);
        setError(null);
        try {
            const res = await fetch("/api/profession/choose", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    playerName: character.name,
                    profession: pending,
                }),
            });
            const data = await res.json().catch(() => null) as { error?: string; character?: Character; _saveVersion?: number } | null;
            if (!res.ok || !data?.character) {
                setError(data?.error ?? `Could not confirm your profession (${res.status}). Please retry.`);
                return;
            }
            // Adopt the complete server record, including the choice timestamp
            // used to fence future scroll retries, through the shared save authority.
            if (!onVersionedCharacter(data.character, data._saveVersion)) {
                setError("A newer character record is already active. Refresh to see your profession.");
            }
        } catch {
            setError("Network error. Try again.");
        } finally {
            setSubmitting(false);
        }
    }

    // The establishing shot + veil + embers, shared by all three stages so the
    // scene never cuts to a different backdrop mid-ceremony.
    const scene = (
        <>
            <div className="pp-bg" style={{ ["--pp-bg-image" as string]: `url(${backdropImage})` }} aria-hidden="true" />
            <div className="pp-bg-veil" aria-hidden="true" />
            <Embers />
        </>
    );

    if (stage === "intro") {
        return (
            <div className="pp-root">
                {scene}
                <div className="pp-scroll">
                    <p className="pp-kicker">A Crossroad</p>
                    <h2 ref={heading} tabIndex={-1} className="pp-scroll-title">The Elder Summons You</h2>
                    {elderImage && (
                        <div className={`pp-elder-art${sharedElder ? " pp-portrait-art art-backdrop" : ""}`} style={artBackdropStyle(sharedElder)}>
                            <img
                                key={elderImage}
                                src={elderImage}
                                alt={sharedElder ? "Village elder" : ""}
                                onError={artError(sharedElder)}
                            />
                        </div>
                    )}
                    <div className="pp-lines">
                        {INTRO_LINES.map((line, i) => (
                            <p
                                key={i}
                                className={`pp-line${line.startsWith("\"") ? " pp-line-speech" : ""}`}
                                style={{ ["--pp-i" as string]: i }}
                            >
                                {line}
                            </p>
                        ))}
                    </div>
                    <div className="pp-actions pp-actions-end">
                        <button
                            type="button"
                            className="pp-btn pp-btn-seal"
                            style={{ ["--pp-accent" as string]: "#caa04a" }}
                            onClick={() => setStage("choose")}
                        >
                            Continue ▸
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    if (stage === "choose") {
        return (
            <div className="pp-root">
                {scene}
                <div className="pp-shell">
                    <header className="pp-head">
                        <p className="pp-kicker">Choose your path</p>
                        <h2 ref={heading} tabIndex={-1} className="pp-title">What kind of shinobi will you become?</h2>
                        <div className="pp-warn-band">
                            <p className="pp-warn">
                                <span className="pp-warn-mark" aria-hidden="true" />
                                Changing from level 20 consumes a Profession Change Scroll from the Grand Marketplace (base {PROFESSION_CHANGE_APPROVAL_COST} Fate Shards) and resets profession rank, XP, and mastery.
                            </p>
                        </div>
                    </header>
                    <div className="pp-choices">
                        {PROFESSIONS.map((p, i) => {
                            const sharedPortrait = sharedArt(`profession:portrait-${p.id}`);
                            const portrait = sharedPortrait ?? PROFESSION_ART[p.id];
                            return (
                                <article
                                    key={p.id}
                                    className="pp-card"
                                    style={{ ["--pp-accent" as string]: p.accent, ["--pp-i" as string]: i }}
                                >
                                    <div className={`pp-card-art${sharedPortrait ? " pp-portrait-art art-backdrop" : ""}`} style={artBackdropStyle(sharedPortrait)}>
                                        {portrait && (
                                            <img
                                                key={portrait}
                                                src={portrait}
                                                alt=""
                                                onError={artError(sharedPortrait)}
                                            />
                                        )}
                                        <div className="pp-card-head">
                                            <span className="pp-emblem" aria-hidden="true">
                                                <GameIcon name={PROFESSION_ICON[p.id]} size={28} />
                                            </span>
                                            <div>
                                                <h3 className="pp-card-name">{p.name}</h3>
                                                <span className="pp-card-tag">{p.tagline}</span>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="pp-card-body">
                                        <ul className="pp-perks">
                                            {p.bullets.map((b) => <li key={b}>{b}</li>)}
                                        </ul>
                                    </div>
                                    {/* Stretched-link CTA: the whole plate is clickable, but the
                                        focus ring and accessible name stay on this one control. */}
                                    <button
                                        type="button"
                                        className="pp-card-cta"
                                        data-path={p.id}
                                        onClick={() => { lastChoice.current = p.id; setPending(p.id); setStage("confirm"); }}
                                    >
                                        <span>Walk the {p.name}'s path</span>
                                        <span className="pp-cta-arrow" aria-hidden="true">▸</span>
                                    </button>
                                    <span className="pp-sheen" aria-hidden="true" />
                                    <span className="pp-corner pp-corner-tl" aria-hidden="true" />
                                    <span className="pp-corner pp-corner-tr" aria-hidden="true" />
                                    <span className="pp-corner pp-corner-bl" aria-hidden="true" />
                                    <span className="pp-corner pp-corner-br" aria-hidden="true" />
                                </article>
                            );
                        })}
                    </div>
                </div>
            </div>
        );
    }

    // stage === "confirm"
    const info = PROFESSIONS.find(p => p.id === pending);
    // NOTE: the recovery effect for "confirm with no info" lives at
    // the top of this component (just below the useState calls) so
    // it doesn't violate the Rules of Hooks across the earlier
    // returns for "intro" and "choose".
    if (!info) return null;
    const sharedConfirmArt = sharedArt(`profession:portrait-${info.id}`);
    const confirmArt = sharedConfirmArt ?? PROFESSION_ART[info.id];
    return (
        <div className="pp-root">
            {scene}
            <div className="pp-confirm" style={{ ["--pp-accent" as string]: info.accent }}>
                {confirmArt && (
                    <div className={`pp-confirm-art${sharedConfirmArt ? " pp-portrait-art art-backdrop" : ""}`} style={artBackdropStyle(sharedConfirmArt)}>
                        <img
                            key={confirmArt}
                            src={confirmArt}
                            alt=""
                            onError={artError(sharedConfirmArt)}
                        />
                    </div>
                )}
                <div className="pp-confirm-inner">
                    <span className="pp-emblem" aria-hidden="true">
                        <GameIcon name={PROFESSION_ICON[info.id]} size={32} />
                    </span>
                    <p className="pp-kicker">Confirm your path</p>
                    <h2 ref={heading} tabIndex={-1} className="pp-confirm-title">Become a {info.name}?</h2>
                    <p className="pp-confirm-copy">
                        This becomes your profession now. Changes from level 20 require a Profession Change Scroll from the Grand Marketplace;
                        its base price is {PROFESSION_CHANGE_APPROVAL_COST} Fate Shards, with any discount shown in the Marketplace. Each change consumes the scroll and resets profession rank, XP, and mastery.
                    </p>
                    {error && (
                        <p className="pp-error" role="alert">
                            {error}
                        </p>
                    )}
                    <div className="pp-actions">
                        <button
                            type="button"
                            className="pp-btn pp-btn-ghost"
                            onClick={() => { setPending(null); setStage("choose"); setError(null); }}
                            disabled={submitting}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            className="pp-btn pp-btn-seal"
                            onClick={() => void commit()}
                            disabled={submitting}
                        >
                            {submitting ? "Confirming…" : "Yes, I'm sure"}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
