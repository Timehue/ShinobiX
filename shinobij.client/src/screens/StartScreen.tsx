import "../styles/landing-home.css";
import { Suspense, useEffect, useRef, useState } from "react";
import { type Character } from "../App";
import { villages } from "../data/sectors";
import { GameIcon } from "../components/icons/GameIcon";
import type { GameArtIconKind } from "../components/GameArtIcon";
import { IphoneInstallGuide } from "../components/IphoneInstallGuide";
import { GameplayGallery } from "./start/GameplayGallery";
import { InkLettering } from "../components/InkLettering";
import { FlowingMist } from "../components/FlowingMist";
import { useLandingReveals } from "./start/useLandingReveals";
import { lazyWithRetry } from "../lib/lazyWithRetry";
import { LEGAL_PAGE_LINKS, legalPageForPath, type LegalPageSlug } from "../data/legal";
import { LandingImage } from './start/LandingImage';
import { LoginGate } from "./start/LoginGate";
import { rememberedShinobi } from "../lib/player-accounts";
import { DISCORD_INVITE_URL, PLAY_STORE_URL } from "../constants/game";
import { isPlayApp } from "../lib/surface";
import { captureProductEvent } from "../lib/analytics";
import type { SignupCredential } from "../lib/guest-play";
import {
    useCapabilityMutationAvailability,
    useCapabilityViewAvailability,
    useLiveCapabilities,
} from "../lib/live-capabilities-context";
import { loadPublicCapabilities } from "../lib/live-capabilities";
import {
    capabilityAdmissionOpenUntilRefused,
    playerLoginAdmissionMessage,
    registrationAdmissionMessage,
} from "../lib/live-capability-admission";

const PRODUCT_ANALYTICS_ENABLED = import.meta.env.VITE_PRODUCT_ANALYTICS_ENABLED === "1";

const CharacterCreator = lazyWithRetry(() => import("./CharacterCreator").then(m => ({ default: m.CharacterCreator })));
const LegalPage = lazyWithRetry(() => import('./LegalPage').then(m => ({ default: m.LegalPage })));
const PublicLeaderboard = lazyWithRetry(() => import("./PublicLeaderboard").then(m => ({ default: m.PublicLeaderboard })));

const GuidesLibrary = lazyWithRetry(() => import("../components/GuidesLibrary").then(m => ({ default: m.GuidesLibrary })));

type StartView = "main" | "create" | "login" | "leaderboard" | "guides" | `legal:${LegalPageSlug}`;

type BrandLockupVariant = "nav" | "hero" | "footer";

// The wordmark is artwork, but the app's NAME has to be readable as text, not
// only painted into a WebP. Google's OAuth brand verification rejected the app
// for exactly this: it compares the consent-screen app name against the name it
// can find on the home page, and a 1px-clipped span behind an aria-hidden image
// gave it nothing to match. The alt text carries the name now — which is also
// what a screen reader should have been getting all along.
export const APP_NAME = "Shinobi Journey";

function BrandLockup({ variant = "nav" }: { variant?: BrandLockupVariant }) {
    const hero = variant === "hero";
    // Both assets contain the complete ink-and-gold lockup; the former wide asset cut off
    // its top and bottom. Small placements use a separate, lighter export.
    const src = hero ? "/landing/logo-complete.webp?v=20261211-regrade" : "/landing/logo-small.webp?v=20261211-regrade";
    return (
        <span className={`landing-logo landing-logo--${variant}`}>
            <img
                className="landing-logo-art"
                src={src}
                srcSet={hero ? `/landing/logo-small.webp?v=20261211-regrade 360w, /landing/logo-medium.webp?v=20261211-regrade 640w, ${src} 1100w` : undefined}
                sizes={hero ? '(max-width: 560px) 315px, (max-width: 800px) 410px, 500px' : undefined}
                alt={APP_NAME}
                width={hero ? 1100 : 360}
                height={hero ? 607 : 199}
                loading={variant === "footer" ? "lazy" : "eager"}
                decoding="async"
                fetchPriority={hero ? "high" : "auto"}
                draggable={false}
            />
        </span>
    );
}

// StartScreen is now a thin router: the cinematic landing is the default view,
// with the Hall of Legends and Guides library reachable from the top nav /
// footer (each renders full-screen with its own Back button).
export function StartScreen({ onCreate, onLogin, onAdmin, onContinueAs, onCancelLogin, initialName = "", notice = "", googleSignup = null }: {
    onCreate: (character: Character, credential: SignupCredential) => void | Promise<void>;
    onLogin: (name: string, password: string) => void | Promise<void>;
    onAdmin: (prefilledPassword?: string) => void;
    /** Resume a shinobi this browser still holds a token for. */
    onContinueAs: (name: string) => void | Promise<void>;
    onCancelLogin: () => void;
    /** Set when a Google sign-in resolved to somebody with no shinobi yet. */
    googleSignup?: { suggestedName: string; signupTicket: string; nonce: string } | null;
    // Pre-filled login name + notice, set by App when a session restore failed
    // on refresh (expired token / unreachable server) so the player lands on a
    // pre-filled login with an explanation instead of a blank, silent form.
    initialName?: string;
    notice?: string;
}) {
    const playerLoginAvailability = useCapabilityViewAvailability();
    const registrationsAvailability = useCapabilityMutationAvailability("registrations");
    const playerLoginOpen = capabilityAdmissionOpenUntilRefused(playerLoginAvailability);
    // Open until the server actually refuses. Failing closed here greyed out the
    // landing call to action and printed "Checking whether new character
    // registration is available" on every cold load, for the length of one
    // capability round-trip, to every visitor — while the real gate never moved:
    // App.createPlayerAccount rechecks with fresh truth at submit, and the server
    // 503s a paused registration at the route boundary either way.
    const registrationOpen = capabilityAdmissionOpenUntilRefused(registrationsAvailability);
    const playerLoginMessage = playerLoginAdmissionMessage(playerLoginAvailability);
    const registrationMessage = playerLoginOpen
        ? registrationAdmissionMessage(registrationsAvailability)
        : playerLoginMessage;
    // Set by each door that opens the creator, and checked by the "create" view.
    // Seeded true for a Google signup because that door has no click here to gate:
    // the player is landing back from a completed OAuth round-trip, and refusing
    // them at a card — especially on a capability read that is merely still
    // "unknown" at boot — would strand an account mid-creation. Registrations are
    // still authoritatively gated where it counts, in App.createPlayerAccount,
    // which refuses the POST itself.
    const [creatorAdmissionGranted, setCreatorAdmissionGranted] = useState(() => Boolean(googleSignup));
    const [view, setView] = useState<StartView>(() => {
        const legalPage = typeof window === "undefined" ? null : legalPageForPath(window.location.pathname);
        if (legalPage) return `legal:${legalPage}`;
        // A Google sign-in with no shinobi behind it lands straight in the
        // creator — they have already committed, so asking them to find the
        // button again would be the one avoidable step in the whole flow.
        if (googleSignup) return "create";
        return initialName || notice ? "login" : "main";
    });
    // Which credential a new character will be claimed with. Google is decided
    // before the creator opens; guest is chosen from the gate.
    const [signupMode, setSignupMode] = useState<"password" | "guest">("password");
    // Does this browser hold a shinobi to come back to? Decides whether the gate
    // greets a returning player or a newcomer. Read once, same source the gate
    // itself uses, so the two halves cannot disagree.
    const [knowsSomeone] = useState(() => Boolean(initialName) || rememberedShinobi().length > 0);

    useEffect(() => {
        if (PRODUCT_ANALYTICS_ENABLED && view === "main") captureProductEvent("landing_viewed", { screenId: "landing", source: "navigation" });
    }, [view]);

    // The password signup door. Gated on the registrations capability so the
    // creator is never opened into a dead end: without this a player fills the
    // whole form and only learns registrations are paused when App refuses the
    // POST. `creatorAdmissionGranted` is what the "create" view checks, so a
    // direct navigation cannot skip the gate either.
    function openCreator(mode: "password" | "guest" = "password") {
        if (!registrationOpen) return;
        setSignupMode(mode);
        setCreatorAdmissionGranted(true);
        if (PRODUCT_ANALYTICS_ENABLED) captureProductEvent("character_creation_started", { source: "landing" });
        setView("create");
    }

    if (view.startsWith("legal:")) {
        return <Suspense fallback={<p role="status">Loading policy…</p>}><LegalPage slug={view.slice("legal:".length) as LegalPageSlug} /></Suspense>;
    }

    if (view === "leaderboard") {
        return (
            <div className="start-screen landing-subscreen">
                <Suspense fallback={<div className="card start-leaderboard"><p className="start-leaderboard-empty">Loading leaderboard…</p></div>}>
                    <PublicLeaderboard onBack={() => setView("main")} />
                </Suspense>
            </div>
        );
    }

    if (view === "guides") {
        return (
            <div className="start-screen landing-subscreen">
                <Suspense fallback={<div className="guides-root"><p className="guides-intro">Loading guides…</p></div>}>
                    <GuidesLibrary onExit={() => setView("main")} />
                </Suspense>
            </div>
        );
    }

    if (view === "create") {
        if (!creatorAdmissionGranted) {
            return (
                <div className="start-screen landing-subscreen landing-login-screen">
                    <div className="start-card" role="status" aria-live="polite">
                        <h2 className="start-card-title">Character creation is paused</h2>
                        <p className="start-hint landing-auth-notice">{registrationMessage}</p>
                        <button type="button" className="start-primary-btn" onClick={() => setView("login")}>Log in</button>
                        <button type="button" className="landing-auth-secondary" onClick={() => setView("main")}>Back</button>
                    </div>
                </div>
            );
        }
        return (
            <Suspense fallback={<div className="start-screen"><div className="start-card">Loading creator…</div></div>}>
                <CharacterCreator
                    onCreate={onCreate}
                    onBack={() => setView("main")}
                    googleSignup={googleSignup}
                    guest={signupMode === "guest"}
                />
            </Suspense>
        );
    }

    if (view === "login") {
        return (
            <div className="start-screen landing-subscreen landing-login-screen">
                <div className="landing-login-frame">
                    <button type="button" className="start-back-button landing-login-back" onClick={() => { onCancelLogin(); setView("main"); }}>Back</button>
                    <div className="landing-login-shell">
                        {/* "Your story is still moving" is a lie told to someone
                            who has never played, and this screen is reachable
                            from the landing's Log in before any character
                            exists. Both halves read the same remembered list so
                            the greeting matches who is actually standing here. */}
                        <section className="landing-login-copy" aria-label={knowsSomeone ? "Return briefing" : "Village briefing"}>
                            <p className="landing-kicker">Log in</p>
                            <h1 className="landing-login-title">
                                {knowsSomeone ? "Your shinobi story is still moving." : "The village is expecting you."}
                            </h1>
                            <p className="landing-login-lead">
                                {knowsSomeone
                                    ? "Step back into missions, rival clans, pet battles, world records, and the next chapter of your story."
                                    : "Sign in to pick up a shinobi you already have, or start a new one. Missions, rival clans, pet battles and world records are waiting either way."}
                            </p>
                            <div className="landing-login-highlights" role="group" aria-label="World activity">
                                <span><GameIcon name="sword" /> Clan wars</span>
                                <span><GameIcon name="paw" /> Pet arena</span>
                                <span><GameIcon name="medal" /> Hall records</span>
                            </div>
                        </section>
                        <LoginGate
                            onLogin={onLogin}
                            onAdmin={onAdmin}
                            onContinueAs={onContinueAs}
                            onPlayAsGuest={() => openCreator("guest")}
                            initialName={initialName}
                            notice={notice}
                            onCreateAccount={() => openCreator()}
                        />
                    </div>
                </div>
            </div>
        );
    }

    return (
        <LandingMain
            onOpenCreate={() => openCreator()}
            onPlayAsGuest={() => openCreator("guest")}
            registrationOpen={registrationOpen}
            registrationMessage={registrationMessage}
            onOpenLogin={() => {
                if (PRODUCT_ANALYTICS_ENABLED) captureProductEvent("feature_entry_clicked", { source: "landing", contentId: "login" });
                setView("login");
            }}
            onOpenGuides={() => {
                if (PRODUCT_ANALYTICS_ENABLED) captureProductEvent("feature_entry_clicked", { source: "landing", contentId: "guides" });
                setView("guides");
            }}
            onOpenLeaderboard={() => {
                if (PRODUCT_ANALYTICS_ENABLED) captureProductEvent("feature_entry_clicked", { source: "landing", contentId: "leaderboard" });
                setView("leaderboard");
            }}
        />
    );
}

const companionTraits = [
    ["worldMap", "Expeditions"],
    ["training", "Training"],
    ["petTamer", "Pet arena"],
    ["crown", "Ranked ladder"],
] as const satisfies ReadonlyArray<readonly [GameArtIconKind, string]>;

function LandingMain({ onOpenCreate, onPlayAsGuest, onOpenLogin, onOpenGuides, onOpenLeaderboard, registrationOpen, registrationMessage }: {
    onOpenCreate: () => void;
    /** The same guest door the login gate offers: the creator in guest mode. */
    onPlayAsGuest: () => void;
    onOpenLogin: () => void;
    onOpenGuides: () => void;
    onOpenLeaderboard: () => void;
    registrationOpen: boolean;
    registrationMessage: string;
}) {
    const menuButtonRef = useRef<HTMLButtonElement>(null);
    const landingRef = useLandingReveals();
    const [menuOpen, setMenuOpen] = useState(false);
    const year = new Date().getFullYear();
    // Guest play is offered here only when the server says it is open, exactly
    // as the login gate decides it. Without SESSION_SECRET the server reports
    // guestPlay unavailable (a guest would have no way back in), so the button
    // stays hidden instead of leading to a refused signup.
    const { snapshot: capabilitySnapshot } = useLiveCapabilities();
    const guestReady = capabilitySnapshot.capabilities?.guestPlay?.state === "available";
    useEffect(() => {
        void loadPublicCapabilities();
    }, []);
    useEffect(() => {
        if (menuOpen) document.getElementById('landing-navigation')?.querySelector<HTMLButtonElement>('button')?.focus();
    }, [menuOpen]);
    const scrollTo = (id: string) => {
        setMenuOpen(false);
        const destination = document.getElementById(id);
        destination?.focus({ preventScroll: true });
        destination?.scrollIntoView({
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
            block: 'start',
        });
    };
    const playProps = {
        onClick: onOpenCreate,
        disabled: !registrationOpen,
        title: !registrationOpen ? registrationMessage : undefined,
    };

    return (
        <div className="landing-root" id="landing-home" tabIndex={-1} ref={landingRef}>
            <a className="landing-skip" href="#landing-discover">Skip to content</a>
            <header className="landing-topbar" onKeyDown={(event) => {
                if (event.key === 'Escape' && menuOpen) { setMenuOpen(false); menuButtonRef.current?.focus(); }
            }}>
                <div className="landing-topbar-inner">
                    <button type="button" className="landing-brand" onClick={() => scrollTo('landing-home')} aria-label="Shinobi Journey home">
                        <BrandLockup variant="nav" />
                    </button>
                    <nav className={`landing-topnav${menuOpen ? ' is-open' : ''}`} id="landing-navigation" aria-label="Primary navigation">
                        <button type="button" className="landing-navlink" onClick={() => scrollTo('landing-discover')}>The World</button>
                        <button type="button" className="landing-navlink" onClick={() => scrollTo('landing-gameplay')}>Gameplay</button>
                        <button type="button" className="landing-navlink" onClick={onOpenGuides}>Guides</button>
                        <button type="button" className="landing-navlink" onClick={onOpenLeaderboard}>Leaderboard</button>
                        <a className="landing-navlink" href={DISCORD_INVITE_URL} target="_blank" rel="noopener noreferrer">Discord</a>
                    </nav>
                    <div className="landing-nav-actions">
                        <button type="button" className="landing-cta landing-cta--ghost landing-desktop-login" onClick={onOpenLogin}>Log in</button>
                        <button type="button" className="landing-cta landing-cta--primary landing-nav-play" {...playProps}>Play for free</button>
                        <button type="button" ref={menuButtonRef} className="landing-menu-toggle" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={menuOpen} aria-controls="landing-navigation" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? '✕' : <GameIcon name="menu" />}</button>
                    </div>
                </div>
            </header>

            <section className="landing-hero" aria-label="Welcome to Shinobi Journey">
                {/* Mist that drifts across the painted village, far and near. */}
                <div className="landing-hero-fx" aria-hidden="true">
                    <span /><span />
                    <FlowingMist />
                </div>
                <div className="landing-hero-inner">
                    <div className="landing-hero-copy">
                        <h1 className="landing-title"><BrandLockup variant="hero" /></h1>
                        <p className="landing-hero-hook"><InkLettering text="Create a shinobi and fight for your village" lines={["Create a shinobi and", "fight for your village"]} /></p>
                        <p className="landing-tagline">
                            Join one of {villages.length} rival villages, learn jutsu, and battle other players for control of the map. <strong>{APP_NAME}</strong> is a free role-playing game you play in your browser.
                        </p>
                        <div className="landing-hero-actions">
                            <button type="button" className="landing-cta landing-cta--primary" data-testid="start-create" {...playProps}>Play for free</button>
                            <button type="button" className="landing-cta landing-cta--ghost" onClick={() => scrollTo('landing-gameplay')}>See gameplay</button>
                        </div>
                        {!registrationOpen && <p className="landing-cta-note" role="status">{registrationMessage}</p>}
                        <div className="landing-install-row">
                            {/* Guest play skips the name and password steps.
                                It sits outside the two hero buttons so their
                                phone layout is unchanged. */}
                            {guestReady && registrationOpen && (
                                <button type="button" className="landing-play-store" data-testid="start-guest" onClick={onPlayAsGuest}>Play as a guest</button>
                            )}
                            <IphoneInstallGuide />
                            {!isPlayApp() && (
                                <a className="landing-play-store" href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer">Get it on Google Play</a>
                            )}
                        </div>
                    </div>
                </div>
            </section>

            <section className="landing-features" id="landing-discover" aria-labelledby="landing-world-title" tabIndex={-1}>
                <div className="landing-section-head" data-landing-reveal>
                    <h2 id="landing-world-title" className="landing-section-title"><InkLettering text="Four villages at war" /></h2>
                    <p className="landing-section-sub">Every mission, clan war and ranked fight you win helps your village take and hold territory on the world map.</p>
                </div>
                <div className="landing-feature-grid">
                    <button type="button" className="landing-feature-card landing-feature-card--world" data-landing-reveal="card" onClick={() => scrollTo('landing-story')}>
                        <LandingImage src="/landing/card-village.webp" alt="Ink painting: the timber gate of a walled village with four banners along its wall" loading="lazy" width="800" height="800" />
                        <div className="landing-feature-text"><h3><InkLettering text="Choose your village" /></h3><p>Take missions for your village and help it control territory on the world map.</p><span className="landing-text-link">Read the story</span></div>
                    </button>
                    <button type="button" className="landing-feature-card" data-landing-reveal="card" onClick={() => scrollTo('landing-companions')}>
                        <LandingImage src="/landing/card-clan.webp" alt="Ink painting: five shinobi of one clan gathered under a red war banner on a hillside" loading="lazy" width="800" height="800" />
                        <div className="landing-feature-text"><h3><InkLettering text="Join a clan" /></h3><p>Team up with other players in clan wars, and raise a pet that fights with you.</p><span className="landing-text-link">Meet the companions</span></div>
                    </button>
                    <button type="button" className="landing-feature-card" data-landing-reveal="card" onClick={() => scrollTo('landing-gameplay')}>
                        <LandingImage src="/landing/card-duel.webp" alt="Ink painting: two shinobi duel on the plank floor of an arena" loading="lazy" width="800" height="800" />
                        <div className="landing-feature-text"><h3><InkLettering text="Climb the rankings" /></h3><p>Improve your jutsu, win ranked PvP matches, and get your name on the leaderboard.</p><span className="landing-text-link">See the battles</span></div>
                    </button>
                </div>
            </section>

            <GameplayGallery />

            <section className="landing-clan landing-story" id="landing-story" aria-labelledby="landing-story-title" tabIndex={-1}>
                <div className="landing-clan-inner">
                    <div className="landing-clan-copy" data-landing-reveal><h2 id="landing-story-title" className="landing-section-title"><InkLettering text="A story for each village" /></h2><p>Each village has its own story, told in illustrated chapters. The choices you make change what happens later.</p><button type="button" className="landing-text-link" onClick={onOpenGuides}>Read the starter guide</button></div>
                    <figure className="landing-clan-media" data-landing-reveal><LandingImage src="/landing/story.webp" alt="Actual gameplay: the What Came Back epilogue in a snow-dusted village" loading="lazy" width="1366" height="768" /><figcaption>In-game capture from the What Came Back epilogue.</figcaption></figure>
                </div>
            </section>

            <section className="landing-clan landing-clan--reverse" id="landing-companions" aria-labelledby="landing-companion-title" tabIndex={-1}>
                <div className="landing-clan-inner">
                    <div className="landing-companion-art" data-landing-reveal><LandingImage src="/landing/companion-ink.webp" alt="Ink painting: a kneeling shinobi ties a message to a fox companion's collar" loading="lazy" width="800" height="1200" /></div>
                    <div className="landing-clan-copy" data-landing-reveal>
                        <h2 id="landing-companion-title" className="landing-section-title"><InkLettering text="Raise a pet companion" /></h2>
                        <p>Train your pet, send it on expeditions, and battle other players' pets in the arena.</p>
                        <div className="landing-companion-traits">
                            {companionTraits.map(([icon, label]) => (
                                <span key={icon}>
                                    <img src={`/ui/icon-96/${icon}.webp?v=20261212-ink`} alt="" width={28} height={28} loading="lazy" />
                                    {label}
                                </span>
                            ))}
                        </div>
                        <button type="button" className="landing-text-link" onClick={onOpenGuides}>Open the guides</button>
                    </div>
                </div>
            </section>

            <section className="landing-begin" aria-labelledby="landing-begin-title">
                <div className="landing-begin-inner" data-landing-reveal><h2 id="landing-begin-title" className="landing-section-title"><InkLettering text="Start playing for free" /></h2><p>Create your shinobi, pick a village, and play your first mission.</p><button type="button" className="landing-cta landing-cta--primary" {...playProps}>Play for free</button><p className="landing-cta-note" role={!registrationOpen ? 'status' : undefined}>{registrationOpen ? 'Runs on desktop and phone.' : registrationMessage}</p></div>
            </section>

            <footer className="landing-footer">
                <div className="landing-community"><div><h2><InkLettering text="Join the community on Discord" /></h2></div><a className="landing-cta landing-cta--ghost" href={DISCORD_INVITE_URL} target="_blank" rel="noopener noreferrer">Join the Discord</a></div>
                <div className="landing-footer-inner"><div className="landing-footer-brand"><BrandLockup variant="footer" /><p>A free browser-based shinobi RPG.</p></div><nav className="landing-footer-links" aria-label="Footer navigation"><button type="button" {...playProps}>Play for free</button><button type="button" onClick={onOpenGuides}>Guides</button><button type="button" onClick={onOpenLeaderboard}>Leaderboard</button><button type="button" onClick={onOpenLogin}>Log in</button></nav></div>
                <div className="landing-footer-legal"><p>© {year} Shinobi Journey.</p><nav className="landing-footer-policy-links" aria-label="Legal and player policies">{LEGAL_PAGE_LINKS.map((link) => <a key={link.slug} href={`/${link.slug}`}>{link.label}</a>)}</nav></div>
            </footer>
        </div>
    );
}
