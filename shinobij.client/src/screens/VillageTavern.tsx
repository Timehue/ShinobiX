import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "../styles/index/40-village-social-panels.css";
import type { Character, PlayerRecord } from "../types/character";
import type { TavernMessage as TavernMsg } from "../types/pvp-ui";
import type { Screen } from "../types/core";
import { useLegacyAvailability } from "../lib/legacy";
import { tavernGossipLine } from "../lib/legacy-rumors";
import { GuestSocialLock } from "../components/GuestSocialLock";
import { useSocialLock } from "../lib/account-status";
import { GameArtIcon } from "../components/GameArtIcon";
import { FacilityHero } from "../components/FacilityHero";
import { TavernComposer, type TavernComposerHandle } from "../components/TavernComposer";
import { TavernLine } from "../components/TavernLine";
import { TavernReadNotice } from "../components/TavernReadNotice";
import { openAvatarBanners } from "../lib/activity-spine-navigation";
import { useVillageChat } from "../lib/use-village-chat";
import { displayPlayerName } from "../../../shared/player-name";
import { GLOBAL_CHAT_ROOM } from "../../../shared/chat-push";
import { handleHorizontalTabKeyDown } from "../lib/tab-keyboard";
import { resolveOwnAvatar } from "../lib/own-avatar";
import { sharedAvatarFor } from "../lib/shared-avatar";
import { safeImageSrc } from "../lib/nindo-bbcode";
import { playerSlug } from "../lib/utils";

type Props = {
    character: Character;
    onBack: () => void;
    onNavigate: (screen: Screen) => boolean;
    sharedImages: Record<string, string>;
    onViewProfile?: (name: string) => void;
    playerRoster: PlayerRecord[];
};

export function VillageTavern({ character, onBack, onNavigate, sharedImages, onViewProfile, playerRoster }: Props) {
    const legacyAvailable = useLegacyAvailability();
    const { locked, loading: lockLoading } = useSocialLock(character.name);
    const [tab, setTab] = useState<"village" | "global">("village");
    const room = tab === "global" ? GLOBAL_CHAT_ROOM : character.village;
    const { messages, setMessages, loading, failed, retry } = useVillageChat<TavernMsg>(room, !locked && !lockLoading);
    const [seat, setSeat] = useState<{ village: string; name: string | null }>();
    const seatedKage = seat?.village === character.village ? seat.name : undefined;
    const [gossipDayBucket] = useState(() => Math.floor(Date.now() / 86_400_000));
    const gossip = useMemo(() => {
        if (!legacyAvailable) return null;
        return tavernGossipLine(character.name, gossipDayBucket);
    }, [character.name, gossipDayBucket, legacyAvailable]);
    const logRef = useRef<HTMLDivElement>(null);
    const composer = useRef<TavernComposerHandle>(null);
    const startReply = useCallback((message: TavernMsg) => composer.current?.reply(message), []);
    const viewProfile = useRef(onViewProfile);
    useLayoutEffect(() => { viewProfile.current = onViewProfile; }, [onViewProfile]);
    const openProfile = useCallback((name: string) => viewProfile.current?.(name), []);

    // Keep the roster index independent of the local character's regen ticks.
    const liveByName = useMemo(() => {
        const map = new Map<string, Character>();
        for (const p of playerRoster) {
            if (p?.name && p.character) map.set(playerSlug(p.name), p.character);
        }
        return map;
    }, [playerRoster]);
    const ownName = playerSlug(character.name);
    const ownAvatar = resolveOwnAvatar(character, sharedImages);
    const kageName = tab === "village" && seatedKage ? playerSlug(seatedKage) : null;
    const ordered = useMemo(() => messages.slice().reverse(), [messages]);
    const timeFormat = useMemo(() => new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" }), []);

    // Fetch the seated Kage once per village. Cheap (server caches the kage key
    // ~30s) and one request per visit, not per poll — Kage changes are rare.
    useEffect(() => {
        if (locked || lockLoading) return;
        let cancelled = false;
        void (async () => {
            try {
                const res = await fetch(`/api/village/kage?village=${encodeURIComponent(character.village)}`);
                if (!res.ok) return;
                const data = await res.json().catch(() => null) as { seatedKage?: unknown } | null;
                if (!cancelled && data && typeof data === "object") {
                    setSeat({ village: character.village, name: typeof data.seatedKage === "string" ? data.seatedKage : null });
                }
            } catch { /* ignore — the badge just won't show */ }
        })();
        return () => { cancelled = true; };
    }, [character.village, locked, lockLoading]);
    // Stay on the line being read if a push arrives while browsing older messages.
    const following = useRef(true);
    useLayoutEffect(() => { following.current = true; }, [room]);
    useLayoutEffect(() => {
        if (following.current) logRef.current?.scrollTo({ top: 0, behavior: "instant" });
    }, [messages]);

    return (
        <div className="card tavern-screen civic-tavern-screen">
            <FacilityHero
                facility="tavern"
                eyebrow={`${character.village} · Lantern Row`}
                title={`${character.village} Tavern`}
                description="Trade stories, pass on warnings and catch up with friends."
                onBack={onBack}
                compact
                metrics={[
                    { label: "Room", value: locked ? "Closed" : tab === "global" ? "Every village" : "Members only" },
                    { label: "Messages", value: loading || locked || (failed && !messages.length) ? "—" : messages.length.toLocaleString() },
                    { label: "Village Kage", value: seatedKage === undefined ? "—" : seatedKage ? displayPlayerName(seatedKage) : "Unseated" },
                ]}
            />
            {lockLoading && <p className="tavern-empty">Checking your standing…</p>}
            {locked && (
                <GuestSocialLock what="The tavern is closed to guest characters, so the room and its talk stay out of reach." />
            )}
            {!locked && !lockLoading && (<>
                <div className="tavern-controls">
                    <div className="tavern-tabs" role="tablist" aria-label="Tavern rooms">
                        {(["village", "global"] as const).map(id => (
                            <button key={id} id={`tavern-tab-${id}`} type="button" role="tab" aria-selected={tab === id}
                                aria-controls="tavern-log" tabIndex={tab === id ? 0 : -1} className={tab === id ? "active" : ""}
                                onKeyDown={handleHorizontalTabKeyDown} onClick={() => setTab(id)}>
                                {id === "global" ? "Global" : "Village"}
                            </button>
                        ))}
                    </div>
                    <button className="tavern-flair" type="button" onClick={() => openAvatarBanners(onNavigate)}>
                        <GameArtIcon kind="clanNotices" size={22} /> Titles &amp; banners
                    </button>
                </div>
                <div className="tavern-log" id="tavern-log" ref={logRef} role="tabpanel" aria-label={`${room} chat`} tabIndex={0}
                    onScroll={event => { following.current = event.currentTarget.scrollTop < 24; }}>
                    {legacyAvailable && gossip && (
                        <details className="tavern-gossip">
                            <summary>Overheard at the bar</summary>
                            <p>{gossip}</p>
                        </details>
                    )}
                    {loading && <p className="tavern-empty">Loading messages…</p>}
                    {failed && <TavernReadNotice cached={!!messages.length} onRetry={retry} />}
                    {!loading && !failed && !messages.length && <p className="tavern-empty">The tavern is quiet. Be the first to speak.</p>}
                    {ordered.map(m => {
                        const key = playerSlug(m.author);
                        const mine = !m.system && key === ownName;
                        const live = mine ? character : liveByName.get(key);
                        return (
                            <TavernLine key={`${m.ts}-${m.author}`} message={m} timeFormat={timeFormat}
                                avatar={mine ? ownAvatar : sharedAvatarFor(sharedImages, m.author) || safeImageSrc(live?.avatarImage)}
                                banner={live?.avatarBanner ?? m.avatarBanner}
                                level={live?.level ?? m.level} rank={live?.rankTitle ?? m.rank}
                                title={live?.customTitle ?? m.customTitle}
                                styleId={live?.customTitleStyle ?? m.customTitleStyle} icon={live?.customTitleIcon ?? m.customTitleIcon}
                                mine={mine} kage={!m.system && kageName === key ? character.village : undefined}
                                onViewProfile={onViewProfile ? openProfile : undefined} onReply={startReply} />
                        );
                    })}
                </div>
                <TavernComposer key={ownName} ref={composer} room={room} character={character} onMessages={setMessages} />
            </>)}
        </div>
    );
}
