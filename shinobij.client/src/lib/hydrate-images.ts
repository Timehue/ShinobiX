/*
 * hydrateImages, moved verbatim out of App.tsx (2026-11-30). It applies one
 * fetched image category onto the React state that shows those images. App
 * keeps a same-signature `hydrateImages(cat, images)` wrapper that passes its
 * state setters in; the body below is unchanged apart from its indentation.
 *
 * App imports this statically and nothing else may: every module it reads is
 * already in the startup download, so it adds none.
 */
import type { Character } from "../types/character";
import type { GameItem, Jutsu, SavedBloodline } from "../types/combat";
import type { CreatorAi } from "../types/creator-ai";
import type { Pet } from "../types/pet";
import type { CreatorEvent } from "../types/vn";
import type { TileCard } from "../data/tile-cards";
import { starterItems } from "../data/starter-items";
import { starterJutsus, starterSavedBloodlines } from "../data/jutsu";
import { awakeningLv2VnEvent, auraSphereLv9VnEvent, hiddenDungeonVnEvent } from "../data/vn-events";
import { builtinAis } from "./combat-ai";
import { isPresetAvatar } from "./entitlements";
import { overlayVnImages } from './vn-shared-artwork';

/** A state setter called with an updater function, as every call below does. */
type Update<T> = (update: (prev: T) => T) => void;

export type ImageHydrationSetters = {
    setSharedImages: Update<Record<string, string>>;
    setCreatorItems: Update<GameItem[]>;
    setEditablePets: Update<Pet[]>;
    setCharacter: Update<Character | null>;
    setCreatorCards: Update<TileCard[]>;
    setCreatorJutsus: Update<Jutsu[]>;
    setSavedBloodlines: Update<SavedBloodline[]>;
    setCreatorEvents: Update<CreatorEvent[]>;
    setPetEncounterVn: Update<CreatorEvent>;
    setAncientChestVn: Update<CreatorEvent>;
    setCreatorAis: Update<CreatorAi[]>;
};

// Applies fetched images into the relevant React state arrays.
// Extracted so applySnapshot can call it after the KV restore to avoid
// the race condition where applySnapshot (empty images) lands after loadCategory.
export function hydrateImagesInto(setters: ImageHydrationSetters, cat: string, images: Record<string, string>) {
    const { setSharedImages, setCreatorItems, setEditablePets, setCharacter, setCreatorCards, setCreatorJutsus, setSavedBloodlines, setCreatorEvents, setPetEncounterVn, setAncientChestVn, setCreatorAis } = setters;
    // An unchanged refresh (the periodic avatar re-check) keeps the same map, so App and every image consumer skip a re-render.
    setSharedImages(prev => Object.entries(images).every(([key, value]) => prev[key] === value) ? prev : { ...prev, ...images });
    if (cat === 'item')
        setCreatorItems(prev => {
            // Patch images on; keep a fresh inline data: image rather than clobber it with the 5-min-stale /api/img ref (same guard as the pet branch).
            const patched = prev.map(item => images['item:' + item.id] && !String(item.image ?? '').startsWith('data:') ? { ...item, image: images['item:' + item.id] } : item);
            // For starter items whose image is in KV but whose creatorItems entry
            // doesn't exist yet on this player (e.g. admin uploaded after their last
            // save), auto-create a minimal entry so getAllItems can apply the override.
            const existingIds = new Set(prev.map(i => i.id));
            const seeded: GameItem[] = [];
            for (const [key, img] of Object.entries(images)) {
                if (!key.startsWith('item:')) continue;
                const id = key.slice(5);
                if (existingIds.has(id)) continue;
                const base = starterItems.find(s => s.id === id);
                if (base) seeded.push({ ...base, image: img });
            }
            return seeded.length ? [...patched, ...seeded] : patched;
        });
    else if (cat === 'pet') {
        setEditablePets(prev => prev.map(pet => {
            const fetched = images['pet:' + pet.id];
            if (!fetched) return pet;
            // Don't clobber a freshly-set INLINE image with a cached /api/img
            // reference URL. The per-image endpoint serves a 5-min stale copy
            // (Cache-Control max-age=300), so when this hydrate ran after an
            // admin avatar change it replaced the just-made base64 with the
            // old cached URL — making the change appear to "revert". A data:
            // URL is already displayable, so keep the local edit. Reference-
            // URL images (the normal hydrated state) still refresh normally.
            if (typeof pet.image === 'string' && pet.image.startsWith('data:')) return pet;
            return { ...pet, image: fetched };
        }));
        // Also patch images onto the pets stored on each player's character.
        // cloneEncounterPet appends -Date.now() to the pool ID (e.g. "standard-1"
        // becomes "standard-1-1747482312345"), so we strip the timestamp suffix
        // (always >= 10 digits) when looking up the KV image key.
        setCharacter(prev => {
            if (!prev || !prev.pets?.length) return prev;
            const patchedPets = prev.pets.map(p => {
                const baseId = p.id.replace(/-\d{10,}$/, '');
                const img = images['pet:' + p.id] || images['pet:' + baseId];
                return img ? { ...p, image: img } : p;
            });
            return { ...prev, pets: patchedPets };
        });
    }
    else if (cat === 'card')
        setCreatorCards(prev => prev.map(card =>
            images['card:' + card.id] ? { ...card, image: images['card:' + card.id] } : card));
    else if (cat === 'jutsu') {
        setCreatorJutsus(prev => {
            // Patch images onto existing creatorJutsus entries.
            const patched = prev.map(j =>
                Object.prototype.hasOwnProperty.call(images, 'jutsu:' + j.id) && !String(j.image ?? '').startsWith('data:') ? { ...j, image: images['jutsu:' + j.id] } : j);
            // Seed starter jutsu and starter bloodline jutsu images into creatorJutsus
            // so getAllJutsus (which processes creatorJutsus last in its Map) overrides
            // the no-image global-const version. Without this, non-admin players never
            // see images on starter jutsus because the global starterJutsus array is
            // not React state and cannot be patched by hydrateImages.
            const existingIds = new Set(prev.map(j => j.id));
            const seeded: Jutsu[] = [];
            for (const [key, img] of Object.entries(images)) {
                if (!key.startsWith('jutsu:')) continue;
                const id = key.slice(6);
                if (existingIds.has(id)) continue;
                // Check starter jutsus
                const starterMatch = starterJutsus.find(j => j.id === id);
                if (starterMatch) { seeded.push({ ...starterMatch, image: img }); continue; }
                // Check starter bloodline jutsus
                for (const bl of starterSavedBloodlines) {
                    const blMatch = bl.jutsus.find(j => j.id === id);
                    if (blMatch) { seeded.push({ ...blMatch, image: img }); break; }
                }
            }
            return seeded.length ? [...patched, ...seeded] : patched;
        });
        // Also hydrate jutsu images stored inside bloodlines — the save strips base64
        // so these need the same KV lookup as creatorJutsus.
        setSavedBloodlines((prev: SavedBloodline[]) => prev.map(b => ({
            ...b,
            jutsus: b.jutsus.map(j =>
                Object.prototype.hasOwnProperty.call(images, 'jutsu:' + j.id) && !String(j.image ?? '').startsWith('data:') ? { ...j, image: images['jutsu:' + j.id] } : j),
        })));
    }
    else if (cat === 'event') {
        // Helper: apply KV images onto a single event's vnPages
        function patchEventImages(e: CreatorEvent): CreatorEvent {
            return overlayVnImages(e, e.id, images);
        }
        setCreatorEvents(prev => {
            const patched = prev.map(patchEventImages);
            // Seed builtin VN events that have KV images but are not yet in
            // creatorEvents. Without seeding, non-admin players fall through to
            // the hardcoded no-image fallback when these events trigger.
            const builtinVns = [awakeningLv2VnEvent, auraSphereLv9VnEvent, hiddenDungeonVnEvent];
            const existingIds = new Set(prev.map(e => e.id));
            const seeded: CreatorEvent[] = [];
            for (const builtin of builtinVns) {
                if (existingIds.has(builtin.id)) continue;
                // Check if KV has any image for this builtin VN
                const hasImage = Object.keys(images).some(key => key.startsWith(`vn:${builtin.id}:page:`));
                if (hasImage) seeded.push(patchEventImages(builtin));
            }
            return seeded.length ? [...patched, ...seeded] : patched;
        });
        setPetEncounterVn(prev => overlayVnImages(overlayVnImages(prev, 'pet-encounter', images), 'sys-pet-encounter', images));
        setAncientChestVn(prev => overlayVnImages(overlayVnImages(prev, 'ancient-chest', images), 'sys-ancient-chest', images));
    }
    else if (cat === 'bloodline')
        // Restore the cover image (stripped on save); keep a fresh inline data:
        // image rather than clobber it with the 5-min-stale /api/img reference.
        setSavedBloodlines((prev: SavedBloodline[]) => prev.map(b =>
            images['bloodline:' + b.id] && !String(b.image ?? '').startsWith('data:') ? { ...b, image: images['bloodline:' + b.id] } : b
        ));
    else if (cat === 'avatar')
        setCharacter(prev => {
            if (!prev) return prev;
            // A starter preset is a static bundled file — never trade it for
            // the /api/img reference (same don't-clobber guard as the
            // pet/item/bloodline branches above). See lib/own-avatar.ts.
            if (isPresetAvatar(prev.avatarImage)) return prev;
            const img = images['avatar:' + prev.name.toLowerCase()];
            // Same image: keep the object, or the periodic avatar refresh dirties the save and POSTs it.
            return img && img !== prev.avatarImage ? { ...prev, avatarImage: img } : prev;
        });
    else if (cat === 'ai')
        setCreatorAis(prev => {
            // Patch images onto existing creatorAis entries.
            const patched = prev.map(ai =>
                images['ai:' + ai.id] ? { ...ai, image: images['ai:' + ai.id] } : ai);
            // For builtin AIs whose image is in KV but for which there is no
            // creatorAis override entry yet, auto-create one so that playableAis
            // (which prefers creatorAis over builtinAis) picks up the image.
            const existingIds = new Set(prev.map(a => a.id));
            const seeded: CreatorAi[] = [];
            for (const [key, img] of Object.entries(images)) {
                if (!key.startsWith('ai:')) continue;
                const id = key.slice(3);
                if (existingIds.has(id)) continue;
                const base = builtinAis.find(b => b.id === id);
                if (base) seeded.push({ ...base, image: img });
            }
            return seeded.length ? [...patched, ...seeded] : patched;
        });
}
