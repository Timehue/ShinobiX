import { DataIcon } from "../components/GameArtIcon";
import { useLayoutEffect, useRef, type Dispatch, type SetStateAction } from "react";
import type { RelicImageJob, RelicImageTask } from "./admin-panel/use-relic-image-job";
import { craftDungeonEvents } from "../data/vn-events";
import { deleteSharedImage, prepareGeneratedImage, prepareImageFile, publishSharedImage } from "../lib/shared-images";
import { gameConfirm } from "../components/GameAlert";
import { adminCompactRow, adminCoverImage } from "../lib/admin-panel-styles";

type Dungeon = typeof craftDungeonEvents[number];

type Props = {
    sharedImages: Record<string, string>;
    setSharedImages: Dispatch<SetStateAction<Record<string, string>>>;
    job: RelicImageJob;
};

export default function AdminRelicDungeonImagesPanel({ sharedImages, setSharedImages, job }: Props) {
    const { disabled, progress } = job;
    type SlotDef = { slot: string; label: string; hint: string; promptTemplate: (biome: string, dungeonName: string) => string };
    const slotTypes: SlotDef[] = [
        {
            slot: "backdrop",
            label: "VN Backdrop",
            hint: "Wide scene art (1024×512+) shown at the dungeon entrance (Seal 1). With no upload, players see the built-in entrance art. The pre-rebuild entrance uploads are retired and never shown.",
            promptTemplate: (biome, dungeonName) => `${biome} hidden dungeon entrance, sealed stone stairwell descending into ancient ruins, atmospheric ${biome} environment, ${dungeonName}, fantasy RPG landscape art, dramatic lighting`,
        },
        {
            slot: "warden",
            label: "Dungeon Warden",
            hint: "Boss portrait (~512×512) shown on the right-hand VN side and in the Seal 1 arena battle.",
            promptTemplate: (biome, dungeonName) => `Dungeon Warden of the ${dungeonName}, masked ${biome}-themed shinobi boss portrait, ominous mask and robes, glowing eyes, ${biome} chakra aura, dark fantasy RPG character art, square portrait`,
        },
        {
            slot: "tilescene",
            label: "Tile Game Scene",
            hint: "Banner image shown above the Seal 2 card-game board.",
            promptTemplate: (biome, dungeonName) => `Ancient ${biome} shrine altar covered with glowing stone tiles and ${biome}-themed cards floating above it, ${dungeonName} tile-shrine ritual scene, mystical fantasy RPG art, wide banner composition`,
        },
        {
            slot: "pet",
            label: "Rare Beast (Seal 3)",
            hint: "Pet portrait (~512×512) shown for the final pet battle. Stats stay rolled from the random rare pool.",
            promptTemplate: (biome, dungeonName) => `Rare chakra-beast spirit boss of the ${dungeonName}, ${biome}-themed mystical creature, glowing eyes, ${biome} aura, fantasy RPG pet boss portrait, square composition`,
        },
    ];

    const question = useRef<AbortController | null>(null);
    useLayoutEffect(() => () => { question.current?.abort(); }, []);

    async function confirmChange(task: RelicImageTask, message: string, confirmLabel: string) {
        const active = new AbortController();
        question.current = active;
        const signal = AbortSignal.any([active.signal, task.signal]);
        try {
            return await gameConfirm(message, { danger: true, confirmLabel, signal }) && !signal.aborted;
        } finally {
            if (question.current === active) question.current = null;
        }
    }

    function verifySlot(task: RelicImageTask, key: string) {
        task.signal.throwIfAborted();
        if (task.imageAt(key) !== sharedImages[key]) throw new Error("This slot changed. Check the newer image before retrying.");
    }

    async function saveImage(task: RelicImageTask, key: string, img: string) {
        verifySlot(task, key);
        const signal = AbortSignal.any([task.signal, AbortSignal.timeout(30_000)]);
        const saved = img ? await publishSharedImage(key, img, signal) : await deleteSharedImage(key, signal);
        if (!saved) throw new Error("Image update unconfirmed. Check the saved slot before retrying.");
        task.signal.throwIfAborted();
        setSharedImages(prev => {
            if (prev[key] !== sharedImages[key]) return prev;
            const next = { ...prev };
            if (img) next[key] = img;
            else delete next[key];
            return next;
        });
    }

    function uploadDungeonImage(dungeon: Dungeon, slot: SlotDef, file: File) {
        return job.run(async task => {
            const key = `event:${dungeon.id}:${slot.slot}`;
            const label = `${dungeon.name} · ${slot.label}`;
            task.progress({ current: 1, total: 1, label });
            const img = await prepareImageFile(file, 1024);
            await saveImage(task, key, img);
            return `${label} saved.`;
        });
    }

    function clearDungeonImage(dungeon: Dungeon, slot: SlotDef) {
        return job.run(async task => {
            const label = `${dungeon.name} · ${slot.label}`;
            if (!await confirmChange(task, `Remove the image for ${label}?`, "Remove")) return;
            task.progress({ current: 1, total: 1, label });
            await saveImage(task, `event:${dungeon.id}:${slot.slot}`, "");
            return `${label} removed.`;
        });
    }

    async function generateSlot(task: RelicImageTask, dungeon: Dungeon, slot: SlotDef, key: string) {
        verifySlot(task, key);
        const response = await fetch("/api/generate-image", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: AbortSignal.any([task.signal, AbortSignal.timeout(45_000)]),
            body: JSON.stringify({ prompt: slot.promptTemplate(dungeon.biome, dungeon.name), label: `Relic Dungeon ${slot.label}` }),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(data?.error || `Generation failed (HTTP ${response.status}).`);
        verifySlot(task, key);
        await saveImage(task, key, await prepareGeneratedImage(data?.image, 1024));
    }

    function generate(dungeons: readonly Dungeon[], slots: SlotDef[], overwrite: boolean) {
        return job.run(async task => {
            const total = dungeons.length * slots.length;
            if (overwrite) {
                const scope = dungeons.length === 1 ? dungeons[0].name : "all dungeons";
                const question = slots.length === 1
                    ? `Replace the saved ${slots[0].label} image for ${scope}?`
                    : `Regenerate ${total} images for ${scope}? This overwrites existing images.`;
                if (!await confirmChange(task, question, "Regenerate")) return;
            }
            let current = 0, saved = 0, skipped = 0;
            const failures: string[] = [];
            for (const dungeon of dungeons) {
                for (const slot of slots) {
                    task.signal.throwIfAborted();
                    current++;
                    const key = `event:${dungeon.id}:${slot.slot}`;
                    const label = `${dungeon.name} · ${slot.label}`;
                    if (!overwrite && task.imageAt(key)) {
                        skipped++;
                        continue;
                    }
                    task.progress({ current, total, label });
                    try {
                        await generateSlot(task, dungeon, slot, key);
                        saved++;
                    } catch (error) {
                        task.signal.throwIfAborted();
                        failures.push(`${label} — ${error instanceof Error ? error.message : "Generation failed."}`);
                    }
                }
            }
            return [`${saved} saved, ${skipped} already filled, ${failures.length} failed.`, ...failures].join("\n");
        });
    }

    return (
        <div className="admin-subpanel">
            <div className="admin-panel-heading">
                <h3>🗝 Relic Dungeons — Image Slots</h3>
                <p className="hint">
                    The entrance, Warden, tile game and final beast each have an image. Still images are
                    resized to a maximum edge of 1,024 pixels. The preview changes after the server accepts
                    the image. Removing an image restores the built-in artwork.
                </p>
            </div>

            <section className="summary-box" style={{ marginBottom: 16 }}>
                <h4 style={{ margin: "0 0 6px" }}>🎨 Batch AI Image Generation</h4>
                <p className="hint" style={{ marginTop: 0, fontSize: "0.8rem" }}>
                    Generate missing images to leave existing artwork in place. Each generation uses credits.
                    There are <strong>{craftDungeonEvents.length * slotTypes.length}</strong> slots across all dungeons.
                </p>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                    <button
                        style={{ background: "linear-gradient(135deg, #4f46e5, #818cf8)", color: "#fff", fontWeight: 600 }}
                        disabled={disabled}
                        onClick={() => void generate(craftDungeonEvents, slotTypes, false)}
                    >
                        🎨 Generate Missing (all 5 dungeons)
                    </button>
                    <button
                        className="danger-button"
                        disabled={disabled}
                        onClick={() => void generate(craftDungeonEvents, slotTypes, true)}
                    >
                        ♻ Regenerate ALL (overwrite)
                    </button>
                </div>
                {job.message && <p role="status" style={{ whiteSpace: "pre-line" }}>{job.message}</p>}
                {progress && (
                    <p style={{ marginTop: 10, color: "#facc15", fontSize: "0.85rem" }}>
                        ⏳ {progress.current}/{progress.total} · {progress.label}
                    </p>
                )}
            </section>

            <div style={{ display: "grid", gap: 20 }}>
                {craftDungeonEvents.map(dungeon => {
                    const filled = slotTypes.filter(s => sharedImages[`event:${dungeon.id}:${s.slot}`]).length;
                    return (
                    <section key={dungeon.id} className="summary-box">
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                            <div>
                                <h4 style={{ marginTop: 0, marginBottom: 4 }}><DataIcon value={dungeon.icon} /> {dungeon.name}</h4>
                                <p className="hint" style={{ marginTop: 0 }}>
                                    Biome: <strong>{dungeon.biome}</strong> · Level Req: <strong>{dungeon.levelReq}</strong> · Event ID: <code>{dungeon.id}</code> · Slots filled: <strong>{filled}/{slotTypes.length}</strong>
                                </p>
                            </div>
                            <div style={adminCompactRow}>
                                <button
                                    style={{ background: "linear-gradient(135deg, #4f46e5, #818cf8)", color: "#fff", fontWeight: 600, fontSize: "0.78rem", padding: "4px 10px" }}
                                    disabled={disabled}
                                    onClick={() => void generate([dungeon], slotTypes, false)}
                                >
                                    🎨 Generate Missing
                                </button>
                                <button
                                    className="danger-button"
                                    style={{ fontSize: "0.78rem", padding: "4px 10px" }}
                                    disabled={disabled}
                                    onClick={() => void generate([dungeon], slotTypes, true)}
                                >
                                    ♻ Regenerate All
                                </button>
                            </div>
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 10 }}>
                            {slotTypes.map(slotDef => {
                                const key = `event:${dungeon.id}:${slotDef.slot}`;
                                const currentImage = sharedImages[key];
                                return (
                                    <div key={key} className="summary-box" style={{ display: "grid", gridTemplateColumns: "90px 1fr", gap: 10, alignItems: "center" }}>
                                        <div style={{ width: 90, height: 90, background: "rgba(0,0,0,0.45)", border: "1px dashed rgba(250,204,21,0.4)", borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", position: "relative" }}>
                                            {currentImage
                                                ? <img src={currentImage} alt={slotDef.label} style={adminCoverImage} />
                                                : <span style={{ color: "#facc15", fontSize: 11, textAlign: "center", padding: 4 }}>No image</span>}
                                            {currentImage && (
                                                <span
                                                    title="Published image"
                                                    style={{ position: "absolute", top: 2, right: 2, background: "rgba(20,83,45,0.92)", color: "#86efac", fontSize: 10, padding: "1px 5px", borderRadius: 3, fontWeight: 700 }}
                                                >
                                                    ✓ Saved
                                                </span>
                                            )}
                                        </div>
                                        <div>
                                            <strong style={{ fontSize: "0.9rem" }}>{slotDef.label}</strong>
                                            <p className="hint" style={{ margin: "2px 0 6px", fontSize: "0.72rem" }}>{slotDef.hint}</p>
                                            <div style={adminCompactRow}>
                                                <label style={{ cursor: disabled ? "not-allowed" : "pointer", padding: "4px 10px", background: "linear-gradient(135deg, #ca8a04, #facc15)", borderRadius: 4, color: "#1c1917", fontSize: "0.78rem", fontWeight: 600, opacity: disabled ? 0.5 : 1 }}>
                                                    {currentImage ? "Replace" : "Upload"}
                                                    <input
                                                        type="file"
                                                        accept="image/*"
                                                        style={{ display: "none" }}
                                                        disabled={disabled}
                                                        onChange={(e) => {
                                                            const file = e.target.files?.[0];
                                                            e.target.value = "";
                                                            if (file) void uploadDungeonImage(dungeon, slotDef, file);
                                                        }}
                                                    />
                                                </label>
                                                <button
                                                    style={{ padding: "4px 10px", fontSize: "0.78rem", background: "linear-gradient(135deg, #4f46e5, #818cf8)", color: "#fff" }}
                                                    disabled={disabled}
                                                    onClick={() => void generate([dungeon], [slotDef], !!currentImage)}
                                                >
                                                    🎨 AI
                                                </button>
                                                {currentImage && (
                                                    <button
                                                        className="danger-button"
                                                        style={{ padding: "4px 10px", fontSize: "0.78rem" }}
                                                        disabled={disabled}
                                                        onClick={() => void clearDungeonImage(dungeon, slotDef)}
                                                    >
                                                        Remove
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </section>
                    );
                })}
            </div>
        </div>
    );
}
