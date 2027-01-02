import { capturePlayerSession } from "../authFetch";
import { petReleasePrompt } from "../lib/pet-release";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import sanctuaryArt from "../assets/pet-home/companion-sanctuary.webp";
import { ultraPetTraits } from "../data/pet-config";
import { activeCarriedPetIds, activeCarriedPets, maxPets } from "../lib/entitlements";
import { petDisplayName } from "../lib/pet";
import { fetchPetSanctuary, transferPetSanctuary, type PetSanctuaryFilters, type PetSanctuaryItem } from "../lib/pet-sanctuary-api";
import { petVisualVariantClass } from "../lib/pet-visual-variant";
import type { Character, VersionedCharacterCommit } from "../types/character";
import type { Pet } from "../types/pet";
import { gameConfirm } from "./GameAlert";
import { CompanionIdentity } from "./CompanionIdentity";
import { PetEggCard } from './PetEggCard';

const newerRoster = "Companion change confirmed. Your current roster is newer.";
const ELEMENTS = ["all", "Fire", "Water", "Wind", "Lightning", "Earth"] as const;
const RARITIES = ["all", "standard", "rare", "legendary", "mythic"] as const;
const ORIGINS = ["all", "starter", "wild", "bred", "event", "admin"] as const;

function title(value: string): string {
    return value ? value.charAt(0).toUpperCase() + value.slice(1) : "Unknown";
}

// Takes the grid's per-render formatter (arrivalDateFormat below) rather than
// building one per card.
function storedLabel(storedAt: number, dateFormat: Intl.DateTimeFormat): string {
    if (!storedAt) return "Safe in the preserve";
    return `Arrived ${dateFormat.format(storedAt)}`;
}

export function PetSanctuary({ character, updateCharacter, onVersionedCharacter, onServerVersion, sharedImages }: {
    character: Character;
    updateCharacter: React.Dispatch<React.SetStateAction<Character | null>>;
    onVersionedCharacter?: VersionedCharacterCommit;
    onServerVersion: (version: number) => void;
    sharedImages: Record<string, string>;
}) {
    const commitServerCharacter = (nextCharacter: Character, version: number): boolean => {
        if (onVersionedCharacter) return onVersionedCharacter(nextCharacter, version);
        onServerVersion(version); updateCharacter(nextCharacter); return true;
    };
    const [items, setItems] = useState<PetSanctuaryItem[]>([]);
    const [total, setTotal] = useState(0);
    const [nextCursor, setNextCursor] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    const [element, setElement] = useState("all");
    const [rarity, setRarity] = useState("all");
    const [origin, setOrigin] = useState("all");
    const [depositPetId, setDepositPetId] = useState(character.pets[0]?.id ?? "");
    const [loading, setLoading] = useState(true);
    const [busyPetId, setBusyPetId] = useState("");
    const [message, setMessage] = useState("");
    const requestRef = useRef(0);
    const changing = useRef(false);
    const mounted = useRef(false);
    const [reload, setReload] = useState(0);
    const [more, setMore] = useState(false);
    const [failure, setFailure] = useState("");
    const invalidateRequests = useCallback(() => { requestRef.current++; }, []);
    useLayoutEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; invalidateRequests(); };
    }, [invalidateRequests]);
    const newestHatchId = character.petBreedingHatchReceipts?.at(-1)?.petId;

    const filters = useMemo<PetSanctuaryFilters>(() => ({ search, element, rarity, origin }), [search, element, rarity, origin]);
    const carriedCapacity = maxPets(character);
    const eligibleCarried = activeCarriedPets<Pet>(character);
    const eligibleCarriedIds = new Set(activeCarriedPetIds(character));
    const preservedOverflowCount = Math.max(0, character.pets.length - eligibleCarried.length);
    const selectedDepositPetId = character.pets.some((pet) => pet.id === depositPetId)
        ? depositPetId
        : character.pets[0]?.id ?? "";
    // One arrival-date formatter per render, shared by every card. Built here
    // (not at module scope) so the current default locale/time zone resolve on
    // every render, exactly as the per-card formatter did.
    const arrivalDateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });

    const load = useCallback(async (mode: "replace" | "append", cursor?: string | null, signal?: AbortSignal) => {
        const request = ++requestRef.current;
        if (mode === "replace") setLoading(true); else setMore(true);
        setFailure("");
        try {
            const result = await fetchPetSanctuary(character.name, filters, cursor, signal);
            if (signal?.aborted || request !== requestRef.current) return;
            setItems((current) => mode === "append"
                ? [...current, ...result.items.filter((item) => !current.some((entry) => entry.pet.id === item.pet.id))]
                : result.items);
            setTotal(result.total);
            setNextCursor(result.nextCursor);
        } catch (error) {
            if (!signal?.aborted && request === requestRef.current) setFailure((error as Error).message || "Cannot load the Sanctuary.");
        } finally {
            if (request === requestRef.current) { setLoading(false); setMore(false); }
        }
    }, [character.name, filters]);

    useEffect(() => {
        invalidateRequests();
        const controller = new AbortController();
        const timer = window.setTimeout(() => void load("replace", null, controller.signal), search ? 240 : 0);
        return () => { controller.abort(); window.clearTimeout(timer); };
    }, [load, search, newestHatchId, reload, invalidateRequests]);

    // Read a fresh page after a transfer. Its removal changes the offsets of
    // following pages, and an older read must not put the companion back.
    async function changeCompanion(petId: string, run: (current: () => boolean) => Promise<string | undefined>) {
        if (changing.current) return;
        changing.current = true;
        const current = capturePlayerSession();
        setBusyPetId(petId);
        setMessage("");
        try {
            const feedback = await run(current);
            if (!feedback || !current() || !mounted.current) return;
            invalidateRequests();
            setLoading(true);
            setReload(n => n + 1);
            setMessage(feedback);
        } catch (error) {
            if (current() && mounted.current) setFailure(error instanceof Error ? error.message : "Sanctuary change unconfirmed.");
        } finally {
            changing.current = false;
            if (mounted.current) setBusyPetId("");
        }
    }

    function moveToSanctuary() {
        const pet = character.pets.find(entry => entry.id === selectedDepositPetId);
        if (!pet) return;
        return changeCompanion(pet.id, async current => {
            const result = await transferPetSanctuary({ playerName: character.name, petId: pet.id, action: "to-sanctuary" });
            if (!current()) return;
            const adopted = commitServerCharacter(result.character, result._saveVersion);
            return adopted ? `${petDisplayName(result.pet)} is resting safely in the Sanctuary.` : newerRoster;
        });
    }

    function moveToRoster(item: PetSanctuaryItem) {
        if (eligibleCarried.length >= carriedCapacity) return;
        return changeCompanion(item.pet.id, async current => {
            const result = await transferPetSanctuary({ playerName: character.name, petId: item.pet.id, action: "to-roster", storedAt: item.storedAt });
            if (!current()) return;
            const adopted = commitServerCharacter(result.character, result._saveVersion);
            return adopted ? `${petDisplayName(result.pet)} joined your carried roster.` : newerRoster;
        });
    }

    function release(item: PetSanctuaryItem) {
        return changeCompanion(item.pet.id, async current => {
            if (!await gameConfirm(petReleasePrompt(item.pet, true), { danger: true, confirmLabel: "Release" })) return;
            if (!current() || !mounted.current) return;
            const result = await transferPetSanctuary({ playerName: character.name, petId: item.pet.id, action: "release", storedAt: item.storedAt });
            if (!current()) return;
            const adopted = commitServerCharacter(result.character, result._saveVersion);
            return adopted ? `${petDisplayName(result.pet)} was released.` : newerRoster;
        });
    }

    return <section className="pet-sanctuary" aria-labelledby="pet-sanctuary-title">
        <div className="pet-sanctuary-hero" style={{ backgroundImage: `linear-gradient(90deg,rgba(3,8,18,.94),rgba(3,8,18,.38) 62%,rgba(3,8,18,.72)),linear-gradient(0deg,rgba(3,8,18,.92),transparent 55%),url(${sanctuaryArt})` }}>
            <div><span className="pet-home-kicker">Unlimited bonded-companion preserve</span><h2 id="pet-sanctuary-title">Companion Sanctuary</h2><p>Companions rest here safely. Breeding eggs incubate here for 12 hours of gameplay and hatch automatically after your current battle or event.</p></div>
            <div className="pet-sanctuary-ledger" role="group" aria-label="Companion capacity"><span><b>{eligibleCarried.length}/{carriedCapacity}</b> Combat-carried</span>{preservedOverflowCount > 0 ? <span><b>{preservedOverflowCount}</b> Preserved overflow</span> : null}<span><b>{total}</b> Sanctuary</span><strong>No ownership cap</strong></div>
        </div>
        {character.petBreeding?.state === 'egg' && <PetEggCard session={character.petBreeding} />}
        <div className="pet-sanctuary-manager">
            <div><span className="pet-home-kicker">Roster management</span><h3>Send a companion to rest</h3><p>Stored companions cannot enter PvE, Beastbound Warfront, Colosseum, training, expeditions, or breeding until returned to your carried roster. They can still travel with you in the First Pact.</p></div>
            <label><span>Owned companion</span><select value={selectedDepositPetId} onChange={(event) => setDepositPetId(event.target.value)} disabled={!character.pets.length || Boolean(busyPetId)}><option value="">No owned companions</option>{character.pets.map((pet) => <option key={pet.id} value={pet.id}>{petDisplayName(pet)} · Lv. {pet.level} · {title(pet.rarity)} · {eligibleCarriedIds.has(pet.id) ? "Carried" : "Preserved overflow"}</option>)}</select></label>
            <button type="button" className="pet-home-primary" disabled={!selectedDepositPetId || Boolean(busyPetId)} onClick={() => void moveToSanctuary()}>{busyPetId === selectedDepositPetId ? "Preparing habitat…" : "Move to Sanctuary"}</button>
        </div>
        {message && <p className="pet-sanctuary-message" role="status">{message}</p>}

        <div className="pet-sanctuary-toolbar" role="group" aria-label="Filter Sanctuary companions">
            <label className="pet-search"><span>Search</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, nickname, trait…" /></label>
            <label><span>Element</span><select value={element} onChange={(event) => setElement(event.target.value)}>{ELEMENTS.map((value) => <option key={value} value={value}>{title(value)}</option>)}</select></label>
            <label><span>Rarity</span><select value={rarity} onChange={(event) => setRarity(event.target.value)}>{RARITIES.map((value) => <option key={value} value={value}>{title(value)}</option>)}</select></label>
            <label><span>Origin</span><select value={origin} onChange={(event) => setOrigin(event.target.value)}>{ORIGINS.map((value) => <option key={value} value={value}>{title(value)}</option>)}</select></label>
        </div>
        {!loading && failure && <div className="pet-sanctuary-message" role="alert">{failure} <button type="button" disabled={Boolean(busyPetId)} onClick={() => setReload(n => n + 1)}>Refresh Sanctuary</button></div>}
        {loading ? <div className="pet-sanctuary-loading" role="status"><span /><p>Opening the habitats…</p></div> : failure && !items.length ? null : items.length ? <div className="pet-sanctuary-grid">{items.map((item) => {
            const pet = item.pet;
            const apex = pet.trait && ultraPetTraits.includes(pet.trait) ? pet.trait : null;
            const isBusy = busyPetId === pet.id;
            const rosterFull = eligibleCarried.length >= carriedCapacity;
            return <article key={pet.id} className={`pet-sanctuary-card companion-card rarity-${pet.rarity} ${petVisualVariantClass(pet)}`}>
                <CompanionIdentity pet={pet} sharedImages={sharedImages} />
                {pet.paletteVariantId && <strong className="chromatic-ribbon">Chromatic</strong>}{apex && <strong className="apex-trait-ribbon">Apex · {apex}</strong>}
                <div className="pet-sanctuary-copy"><p>{pet.trait ?? "Unrevealed trait"} · {title(item.source)} arrival</p><small>{storedLabel(item.storedAt, arrivalDateFormat)}</small></div>
                <dl><div><dt>HP</dt><dd>{pet.hp}</dd></div><div><dt>ATK</dt><dd>{pet.attack}</dd></div><div><dt>DEF</dt><dd>{pet.defense}</dd></div><div><dt>SPD</dt><dd>{pet.speed}</dd></div></dl>
                <div className="pet-sanctuary-actions"><button type="button" className="pet-home-primary" disabled={rosterFull || Boolean(busyPetId) || !!failure} title={rosterFull ? `Carried roster full (${eligibleCarried.length}/${carriedCapacity})` : undefined} onClick={() => void moveToRoster(item)}>{isBusy ? "Moving…" : rosterFull ? "Roster full" : "Add to carried"}</button><button type="button" className="pet-sanctuary-release" disabled={Boolean(busyPetId) || !!failure} onClick={() => void release(item)}>Release</button></div>
            </article>;
        })}</div> : <div className="pet-sanctuary-empty"><span>静</span><h3>{total ? "No companions match these filters" : "Every habitat is ready"}</h3><p>{total ? "Try widening your search." : "Overflow captures, hatched companions, and pets you move from your roster will appear here."}</p></div>}
        {nextCursor && !loading && !failure && <button type="button" className="pet-sanctuary-more" disabled={Boolean(busyPetId) || more} onClick={() => void load("append", nextCursor)}>Load more habitats</button>}
    </section>;
}
