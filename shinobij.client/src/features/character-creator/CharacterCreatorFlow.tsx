import { createCharacter } from "../../lib/create-character";
import { scaleJutsuTagsForDisplay } from "../../lib/jutsu-scaling";
import { displayPlayerName } from "../../../../shared/player-name";
import { starterBloodlineOffense, starterBloodlines, starterSavedBloodlines } from "../../data/jutsu";
import { useMemo, useRef, useState, type CSSProperties } from "react";
import {
    type Character
} from "../../App";
import { villages } from "../../data/sectors";
import { BLOODLINE_PRESENTATION, CREATOR_STEPS, STARTER_AVATARS, getVillageTheme } from "./characterCreatorCopy";
import type { CreatorStep, IdentityErrors, StarterAvatarId } from "./characterCreatorTypes";
import { CreatorPanelSelect, type CreatorPanelLayers, type CreatorPanelWeather } from "./CreatorPanelSelect";
import { CreatorPreviewScene, type CreatorSceneElement } from "./CreatorPreviewScene";

// The painted layers behind each village and bloodline panel.
const V = "?v=20261211g";
function panelArt(folder: string, accent: string, weather: CreatorPanelWeather, weatherArt: string, cloth?: string, effect?: NonNullable<CreatorPanelLayers["effect"]>["kind"]): { art: string; accent: string; layers: CreatorPanelLayers } {
    return {
        art: `/creator/${folder}/bg.webp${V}`,
        accent,
        layers: {
            // A village shows one of its shinobi beside its banner. A bloodline
            // shows its element, so its painting has no figure to lift out.
            figure: cloth ? `/creator/${folder}/figure.webp${V}` : undefined,
            banner: cloth ? { pole: `/creator/banner/pole.webp${V}`, cloth: `/creator/banner/cloth-${cloth}.webp${V}` } : undefined,
            weather: { art: `/creator/fx/${weatherArt}.webp${V}`, motion: weather },
            effect: effect ? { kind: effect, art: effect === "shadow" ? `/creator/fx/shadow.webp${V}` : effect === "slam" ? `/creator/fx/dust.webp${V}` : `/creator/${folder}/mask.webp${V}`, subject: effect === "slam" ? `/creator/${folder}/fist.webp${V}` : undefined } : undefined,
        },
    };
}
const VILLAGE_PANELS: Record<string, ReturnType<typeof panelArt>> = {
    "Stormveil Village": panelArt("stormveil", "#5f7fb8", "rain", "rain", "indigo"),
    "Ashen Leaf Village": panelArt("ashenleaf", "#c2543a", "leaves", "wind-leaves", "vermilion"),
    "Frostfang Village": panelArt("frostfang", "#a9c8dc", "snow", "snow", "ice"),
    "Moonshadow Village": panelArt("moonshadow", "#8fb39a", "smoke", "mist", "jade"),
};
/** Words that exist as painted brush lettering in /creator/ink. Anything else falls back to type. */
const INK_WORDS = new Set([
    "village", "rank", "starter-bloodline", "combat-type", "academy-student",
    "stormveil-village", "ashen-leaf-village", "frostfang-village", "moonshadow-village",
    "ashen-eyes", "inferno-cataclysm", "shadow-lotus", "iron-fang",
    "genjutsu", "ninjutsu", "bukijutsu", "taijutsu",
    "blood-gaze-rupture", "crimson-hallucination", "vein-mirror-nightmare", "hematoma-veil",
    "lava-burst-coffin", "molten-rainfall", "crater-lance", "obsidian-afterglow",
    "umbra-senbon-bloom", "night-petal-cutter", "eclipse-wire-blossom", "black-petal-guard",
    "ferrous-fang-crash", "steel-maw-breaker", "magnet-knuckle-rend", "anvil-breath-guard",
]);
function InkWord({ text }: { text: string }) {
    const slug = text.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
    if (!INK_WORDS.has(slug)) return <>{text}</>;
    // The text stays for screen readers and tests; the painting is what shows.
    return <><span className="cc-ink-text">{text}</span><img className="cc-ink" src={`/creator/ink/${slug}.webp?v=20261211`} alt="" /></>;
}
/** One entry of the record, written by hand on the parchment. */
function InkFact({ label, value }: { label: string; value: string }) {
    return <div><dt><InkWord text={label} /></dt><dd><InkWord text={value} /></dd></div>;
}
const SCENE_ELEMENTS: Record<string, CreatorSceneElement> = {
    "Ashen Eyes": "blood",
    "Inferno Cataclysm": "lava",
    "Shadow Lotus": "shadow",
    "Iron Fang": "iron",
};
const BLOODLINE_PANELS: Record<string, ReturnType<typeof panelArt>> = {
    "Ashen Eyes": panelArt("ashen-eyes", "#b0453f", "mist", "mist-red", undefined, "blood"),
    "Inferno Cataclysm": panelArt("inferno-cataclysm", "#cf7440", "plume", "smoke", undefined, "lava"),
    "Shadow Lotus": panelArt("shadow-lotus", "#9d93b3", "mist", "mist-dark", undefined, "shadow"),
    "Iron Fang": panelArt("iron-fang", "#aab2ba", "dust", "dust", undefined, "slam"),
};import { hasIdentityErrors, validateIdentity } from "./characterCreatorUtils";
import { PLAYER_PASSWORD_MAX_LENGTH, PLAYER_PASSWORD_MIN_LENGTH, PLAYER_NAME_MAX_LENGTH } from "../../lib/player-auth-policy";
import type { SignupCredential } from "../../lib/guest-play";
import "./character-creator.css";

// First-save creation seeds the starter bloodline kit at level 1.
function starterJutsuTagLabel(jutsu: Parameters<typeof scaleJutsuTagsForDisplay>[0]): string {
    return scaleJutsuTagsForDisplay(jutsu, 1).tags
        .map((tag) => tag.percent ? `${tag.name} ${tag.percent}%` : tag.name)
        .join(" · ");
}

const STEP_ORDER = CREATOR_STEPS.map((step) => step.id);
const AGE_SCREEN_KEY = "ageScreen.v1";

type TouchedFields = Record<keyof IdentityErrors, boolean>;

const EMPTY_TOUCHED: TouchedFields = {
    name: false,
    password: false,
    confirmPassword: false,
};

const ALL_TOUCHED: TouchedFields = {
    name: true,
    password: true,
    confirmPassword: true,
};

/** Carried over from a Google sign-in that resolved to somebody with no shinobi. */
export type GoogleSignupHandoff = { suggestedName: string; signupTicket: string; nonce: string };

export function CharacterCreatorFlow({ onCreate, onBack, compact = false, googleSignup = null, guest = false }: {
    onCreate: (character: Character, credential: SignupCredential) => void | Promise<void>;
    onBack?: () => void;
    compact?: boolean;
    googleSignup?: GoogleSignupHandoff | null;
    guest?: boolean;
}) {
    // How this character will be claimed. Google and guest both skip the
    // password fields entirely — there is no password on those accounts to
    // collect, and asking for one would be a lie about what protects the save.
    const signupMode: SignupCredential["mode"] = googleSignup ? "google" : guest ? "guest" : "password";
    const wantsPassword = signupMode === "password";

    const flowRef = useRef<HTMLElement>(null);
    const [step, setStep] = useState<CreatorStep>("welcome");
    const [name, setName] = useState(googleSignup?.suggestedName ?? "");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [village, setVillage] = useState(villages[0]);
    const [bloodline, setBloodline] = useState(starterBloodlines[0]);
    const [avatarId, setAvatarId] = useState<StarterAvatarId>("avatar-one");
    const [touched, setTouched] = useState<TouchedFields>(EMPTY_TOUCHED);
    const [submitting, setSubmitting] = useState(false);
    // A neutral age screen (COPPA): the year is asked without hinting at the cutoff,
    // never stored or sent, and an under-13 answer is remembered in this browser so
    // going back and picking another year does not reopen the door.
    const thisYear = new Date().getFullYear();
    const [birthYear, setBirthYear] = useState("");
    const [ageBlocked, setAgeBlocked] = useState(() => { try { return localStorage.getItem(AGE_SCREEN_KEY) === "under"; } catch { return false; } });

    const stepIndex = Math.max(0, STEP_ORDER.indexOf(step));
    const selectedAvatar = STARTER_AVATARS.find((avatar) => avatar.id === avatarId) ?? STARTER_AVATARS[0];
    const selectedBloodline = starterSavedBloodlines.find((b) => b.name === bloodline) ?? starterSavedBloodlines[0];
    const identityErrors = validateIdentity({ name, password, confirmPassword, requirePassword: wantsPassword });
    const canSubmitIdentity = !hasIdentityErrors(identityErrors);
    const selectedJutsuNames = useMemo(() => selectedBloodline.jutsus.map((jutsu) => jutsu.name), [selectedBloodline]);

    function goToStep(nextStep: CreatorStep) {
        setStep(nextStep);
        // Finish repositioning in this action. A deferred smooth scroll can
        // move the next control between pointer-down and pointer-up, even when
        // the player requested reduced motion.
        flowRef.current?.scrollIntoView({ behavior: "instant", block: "start" });
    }

    function previousStep() {
        if (submitting) return;
        if (stepIndex <= 0) {
            onBack?.();
            return;
        }
        goToStep(STEP_ORDER[stepIndex - 1]);
    }

    function nextStep() {
        if (step === "identity" && !canSubmitIdentity) {
            setTouched(ALL_TOUCHED);
            return;
        }
        const next = STEP_ORDER[Math.min(STEP_ORDER.length - 1, stepIndex + 1)];
        goToStep(next);
    }

    async function submitCharacter() {
        const errors = validateIdentity({ name, password, confirmPassword, requirePassword: wantsPassword });
        if (hasIdentityErrors(errors) || !birthYear || ageBlocked) {
            setTouched(ALL_TOUCHED);
            goToStep("identity");
            return;
        }
        if (thisYear - Number(birthYear) < 13) {
            try { localStorage.setItem(AGE_SCREEN_KEY, "under"); } catch { /* blocked for this visit */ }
            setAgeBlocked(true);
            return;
        }

        setSubmitting(true);
        try {
            // "rill" becomes "Rill": the account slug is the same either way.
            const character = createCharacter(
                displayPlayerName(name),
                village,
                starterBloodlineOffense[bloodline] ?? "Ninjutsu",
                bloodline,
            );
            const credential: SignupCredential = googleSignup
                ? { mode: "google", signupTicket: googleSignup.signupTicket, nonce: googleSignup.nonce }
                : guest
                    ? { mode: "guest" }
                    : { mode: "password", password };
            await Promise.resolve(onCreate({ ...character, avatarImage: selectedAvatar.image }, credential));
        } finally {
            setSubmitting(false);
        }
    }

    function identityErrorFor(field: keyof IdentityErrors) {
        return touched[field] ? identityErrors[field] : "";
    }

    function renderStep() {
        switch (step) {
            case "welcome":
                return (
                    <div className="cc-copy-stack cc-gate">
                        <div className="cc-gate-art" aria-hidden="true" />
                        <p className="cc-kicker">Academy Gate</p>
                        <h2>Begin as a shinobi</h2>
                        <p>
                            This is the first record in your journey: the village you answer to,
                            the name other players see, and the starter look that follows you into the world.
                        </p>
                        <div className="cc-promise-grid" aria-label="Creator steps">
                            <span><strong>Village</strong> Choose the home that fits your style.</span>
                            <span><strong>Bloodline</strong> Pick the starter jutsu kit you want. Later on you get to make your own.</span>
                            <span><strong>Avatar</strong> Pick one of two masked starter portraits.</span>
                            <span><strong>Account</strong> Pick your name and set a login so your progress is kept.</span>
                        </div>
                    </div>
                );

            case "village":
                return (
                    <div className="cc-copy-stack">
                        <p className="cc-kicker">Choose your village</p>
                        <h2>Where your record begins</h2>
                        <p>Village choice defines your origin and story flavor. It does not add hidden stat bonuses.</p>
                        <CreatorPanelSelect
                            label="Village choices"
                            optionClassName="cc-village-card"
                            chosenLabel="Your village"
                            selectedId={village}
                            onSelect={setVillage}
                            options={villages.map((v) => {
                                const theme = getVillageTheme(v);
                                const panel = VILLAGE_PANELS[v] ?? VILLAGE_PANELS["Stormveil Village"];
                                return {
                                    id: v,
                                    name: v.replace(/ Village$/, ""),
                                    kicker: "Village",
                                    art: panel.art,
                                    accent: panel.accent,
                                    layers: panel.layers,
                                    children: <span className="cc-village-card-summary">{theme.summary}</span>,
                                };
                            })}
                        />
                    </div>
                );

            case "identity":
                return (
                    <div className="cc-copy-stack">
                        <p className="cc-kicker">Shape your identity</p>
                        <h2>Name and enter the world</h2>
                        <p>
                            Your village, bloodline, and portrait are set. Add the name other players see
                            {wantsPassword ? " and the password that protects this save." : "."}
                        </p>
                        {signupMode === "google" && (
                            <p className="cc-signup-note">
                                Your Google account protects this save. There is no password to choose or forget.
                            </p>
                        )}
                        {signupMode === "guest" && (
                            <p className="cc-signup-note">
                                You are playing as a guest, so this character lives in this browser. Set a password
                                or link a Google account from Settings at any point to keep it for good. Otherwise
                                it is released after two weeks without playing.
                            </p>
                        )}

                        <div className="cc-form-grid">
                            <label className="cc-field" htmlFor="cc-name">
                                <span>Name</span>
                                <input
                                    id="cc-name"
                                    value={name}
                                    maxLength={PLAYER_NAME_MAX_LENGTH}
                                    onBlur={() => setTouched((prev) => ({ ...prev, name: true }))}
                                    onChange={(e) => setName(e.target.value)}
                                    placeholder="Enter your shinobi name"
                                    autoComplete="username"
                                    aria-invalid={Boolean(identityErrorFor("name"))}
                                    aria-describedby={identityErrorFor("name") ? "cc-name-error" : undefined}
                                />
                                {identityErrorFor("name") && <em id="cc-name-error">{identityErrorFor("name")}</em>}
                            </label>

                            <label className="cc-field" htmlFor="cc-birth-year">
                                <span>Birth year</span>
                                <select id="cc-birth-year" value={birthYear} disabled={ageBlocked}
                                    onChange={(e) => setBirthYear(e.target.value)}
                                    aria-invalid={touched.name && !birthYear}
                                    aria-describedby={touched.name && !birthYear ? "cc-birth-year-error" : undefined}>
                                    <option value="">Select</option>
                                    {Array.from({ length: 100 }, (_, i) => thisYear - i).map((year) => <option key={year}>{year}</option>)}
                                </select>
                                {touched.name && !birthYear && !ageBlocked && <em id="cc-birth-year-error">Choose your birth year.</em>}
                            </label>
                            {ageBlocked && <p className="cc-signup-note" role="alert">Sorry, you can't create an account right now.</p>}

                            {wantsPassword && <>
                            <label className="cc-field" htmlFor="cc-password">
                                <span>Password</span>
                                <span className="cc-password-wrap">
                                    <input
                                        id="cc-password"
                                        type={showPassword ? "text" : "password"}
                                        value={password}
                                        maxLength={PLAYER_PASSWORD_MAX_LENGTH}
                                        onBlur={() => setTouched((prev) => ({ ...prev, password: true }))}
                                        onChange={(e) => setPassword(e.target.value)}
                                        placeholder="Create a login password"
                                        autoComplete="new-password"
                                        aria-invalid={Boolean(identityErrorFor("password"))}
                                        aria-describedby={identityErrorFor("password")
                                            ? "cc-password-requirements cc-password-error"
                                            : "cc-password-requirements"}
                                    />
                                    <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} aria-controls="cc-password" aria-pressed={showPassword} onClick={() => setShowPassword((show) => !show)}>
                                        {showPassword ? "Hide" : "Show"}
                                    </button>
                                </span>
                                <small id="cc-password-requirements">
                                    Use {PLAYER_PASSWORD_MIN_LENGTH} to {PLAYER_PASSWORD_MAX_LENGTH} characters with at least one letter and one number.
                                </small>
                                {identityErrorFor("password") && <em id="cc-password-error">{identityErrorFor("password")}</em>}
                            </label>

                            <label className="cc-field" htmlFor="cc-confirm-password">
                                <span>Confirm Password</span>
                                <span className="cc-password-wrap">
                                    <input
                                        id="cc-confirm-password"
                                        type={showConfirmPassword ? "text" : "password"}
                                        value={confirmPassword}
                                        maxLength={PLAYER_PASSWORD_MAX_LENGTH}
                                        onBlur={() => setTouched((prev) => ({ ...prev, confirmPassword: true }))}
                                        onChange={(e) => setConfirmPassword(e.target.value)}
                                        placeholder="Retype password"
                                        autoComplete="new-password"
                                        aria-invalid={Boolean(identityErrorFor("confirmPassword"))}
                                        aria-describedby={identityErrorFor("confirmPassword") ? "cc-confirm-error" : undefined}
                                    />
                                    <button type="button" aria-label={showConfirmPassword ? "Hide confirmation password" : "Show confirmation password"} aria-controls="cc-confirm-password" aria-pressed={showConfirmPassword} onClick={() => setShowConfirmPassword((show) => !show)}>
                                        {showConfirmPassword ? "Hide" : "Show"}
                                    </button>
                                </span>
                                {identityErrorFor("confirmPassword") && <em id="cc-confirm-error">{identityErrorFor("confirmPassword")}</em>}
                            </label>
                            </>}
                        </div>
                    </div>
                );

            case "bloodline":
                return (
                    <div className="cc-copy-stack">
                        <p className="cc-kicker">Choose your bloodline</p>
                        <h2>Your first jutsu kit</h2>
                        <p>Each starter bloodline has its own element and begins with four learned jutsu. Open one to see what its jutsu do.</p>
                        <p>This is only where you start. As you get further along, you can build a bloodline of your own and give it the jutsu you want.</p>
                        <CreatorPanelSelect
                            tall
                            label="Starter bloodline choices"
                            optionClassName="cc-bloodline-card"
                            chosenLabel="Your bloodline"
                            selectedId={bloodline}
                            onSelect={setBloodline}
                            options={starterBloodlines.map((bloodlineName) => {
                                const bloodlineData = starterSavedBloodlines.find((b) => b.name === bloodlineName);
                                const copy = BLOODLINE_PRESENTATION[bloodlineName];
                                const panel = BLOODLINE_PANELS[bloodlineName] ?? BLOODLINE_PANELS["Ashen Eyes"];
                                const offense = starterBloodlineOffense[bloodlineName] ?? "Ninjutsu";
                                return {
                                    id: bloodlineName,
                                    name: bloodlineName,
                                    kicker: `${offense} · ${bloodlineData?.specialElement ?? "Element"}`,
                                    art: panel.art,
                                    accent: panel.accent,
                                    layers: panel.layers,
                                    children: (
                                        <>
                                            <span className="cc-panel-text">{copy.flavor}</span>
                                            <span className="cc-panel-moves">
                                                {(bloodlineData?.jutsus ?? []).map((jutsu) => (
                                                    <span key={jutsu.id} className="cc-panel-move">
                                                        <strong>{jutsu.name}</strong>
                                                        <em>{starterJutsuTagLabel(jutsu)}</em>
                                                        <span>{jutsu.description}</span>
                                                    </span>
                                                ))}
                                            </span>
                                        </>
                                    ),
                                };
                            })}
                        />
                    </div>
                );

            case "avatar":
                return (
                    <div className="cc-copy-stack">
                        <p className="cc-kicker">Choose your look</p>
                        <h2>Two starter shinobi portraits</h2>
                        <p>Pick how your shinobi looks. The choice is only about looks, so it changes nothing about your stats or jutsu.</p>
                        <div className="cc-avatar-grid" aria-label="Starter avatar choices">
                            {STARTER_AVATARS.map((avatar) => {
                                const selected = avatar.id === avatarId;
                                return (
                                    <button
                                        key={avatar.id}
                                        type="button"
                                        className={`cc-avatar-card ${selected ? "is-selected" : ""}`}
                                        aria-pressed={selected}
                                        onClick={() => setAvatarId(avatar.id)}
                                    >
                                        <span className="cc-avatar-frame">
                                            <img src={avatar.image} alt={avatar.alt} />
                                        </span>
                                        <span className="cc-avatar-meta">
                                            <strong>{avatar.label}</strong>
                                            <span>{avatar.stance}</span>
                                            <small>{avatar.hook}</small>
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                );

            case "preview":
                return (
                    <div className="cc-copy-stack">
                        <p className="cc-kicker">Preview your shinobi</p>
                        <h2>Check the first record</h2>
                        <p>This is your shinobi so far. Go back to change anything before you name them.</p>
                        <CreatorPreviewScene
                            villageArt={(VILLAGE_PANELS[village] ?? VILLAGE_PANELS["Stormveil Village"]).art}
                            villageWeather={(VILLAGE_PANELS[village] ?? VILLAGE_PANELS["Stormveil Village"]).layers.weather}
                            accent={(BLOODLINE_PANELS[bloodline] ?? BLOODLINE_PANELS["Ashen Eyes"]).accent}
                            figure={avatarId === "avatar-two" ? "two" : "one"}
                            element={SCENE_ELEMENTS[bloodline] ?? "blood"}
                            elementHaze={(BLOODLINE_PANELS[bloodline] ?? BLOODLINE_PANELS["Ashen Eyes"]).layers.weather?.art}
                            village={village}
                            bloodline={bloodline}
                            combatType={starterBloodlineOffense[bloodline] ?? "Ninjutsu"}
                        />
                        <dl className="cc-review-list">
                            <InkFact label="Village" value={village} />
                            <InkFact label="Rank" value="Academy Student" />
                            <InkFact label="Starter bloodline" value={bloodline} />
                            <InkFact label="Combat type" value={starterBloodlineOffense[bloodline] ?? "Ninjutsu"} />
                        </dl>
                        <section className="cc-kit is-tags" aria-label="Starter jutsu" style={{ "--cc-kit-accent": (BLOODLINE_PANELS[bloodline] ?? BLOODLINE_PANELS["Ashen Eyes"]).accent } as CSSProperties}>
                            <h3>Your four starter jutsu</h3>
                            <ol>
                                {selectedBloodline.jutsus.map((jutsu) => (
                                    <li key={jutsu.id}>
                                        <b>{jutsu.ap} AP</b>
                                        <strong><InkWord text={jutsu.name} /></strong>
                                        <em>{starterJutsuTagLabel(jutsu)}</em>
                                        <span>{jutsu.description}</span>
                                    </li>
                                ))}
                            </ol>
                        </section>
                    </div>
                );
        }
    }

    const primaryLabelByStep: Partial<Record<CreatorStep, string>> = {
        welcome: "Choose village",
        village: "Choose bloodline",
        bloodline: "Choose avatar",
        avatar: "Preview shinobi",
        // A Google or guest signup collects no password, so promising one here
        // would be the button lying about the step it opens.
        preview: wantsPassword ? "Name and password" : "Name your shinobi",
        identity: submitting ? "Creating…" : "Enter the world",
    };

    function handlePrimaryAction() {
        if (step === "identity") {
            void submitCharacter();
            return;
        }
        nextStep();
    }

    return (
        <section ref={flowRef} className={`cc-flow ${compact ? "is-compact" : ""}`}>
            <div className="cc-shell">
                <div className="cc-topline">
                    <button type="button" className="cc-back-link" onClick={previousStep} disabled={submitting}>
                        {stepIndex === 0 ? "Back to landing" : "Back"}
                    </button>
                    <div className="cc-progress" role="list" aria-label="Character creation progress">
                        {CREATOR_STEPS.map((progressStep, index) => (
                            <span
                                key={progressStep.id}
                                role="listitem"
                                className={`cc-progress-step${index <= stepIndex ? " is-active" : ""}${index < stepIndex ? " is-complete" : ""}`}
                                aria-current={index === stepIndex ? "step" : undefined}
                            >
                                <i aria-hidden="true" />
                                <span>{progressStep.label}</span>
                            </span>
                        ))}
                    </div>
                </div>

                <div className={`cc-layout${step === "village" || step === "bloodline" || step === "preview" ? " is-wide" : ""}`}>
                    <main className="cc-stage">
                        {renderStep()}
                        {step === "identity" && (
                            <p className="cc-legal-consent">
                                By creating your shinobi, you confirm you are at least 13 years old and agree to the{" "}
                                <a href="/terms" target="_blank" rel="noopener noreferrer">Terms of Service</a> and{" "}
                                <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.
                            </p>
                        )}
                        <div className="cc-actions">
                            {stepIndex > 0 && (
                                <button type="button" className="cc-secondary" onClick={previousStep} disabled={submitting}>
                                    Back
                                </button>
                            )}
                            <button type="button" className="cc-primary" onClick={handlePrimaryAction} disabled={step === "identity" && (submitting || ageBlocked)}>
                                {primaryLabelByStep[step]}
                            </button>
                        </div>
                    </main>

                    <aside className="cc-preview" aria-label="Selected shinobi preview">
                        <div className="cc-preview-art">
                            <img src={selectedAvatar.image} alt="" />
                        </div>
                        <div className="cc-preview-body">
                            <p className="cc-preview-rank">Academy Student</p>
                            <h3>{name.trim() || "Preview Shinobi"}</h3>
                            <dl>
                                <div><dt>Village</dt><dd>{village}</dd></div>
                                <div><dt>Bloodline</dt><dd>{bloodline}</dd></div>
                                <div><dt>Combat Type</dt><dd>{starterBloodlineOffense[bloodline] ?? "Ninjutsu"}</dd></div>
                                <div><dt>Starter Jutsu</dt><dd>{selectedJutsuNames.slice(0, 3).join(", ")}</dd></div>
                            </dl>
                        </div>
                    </aside>
                </div>
            </div>
        </section>
    );
}
