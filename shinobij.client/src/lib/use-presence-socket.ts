import { useEffect, useRef } from "react";
import type { MutableRefObject } from "react";
import type { Character } from "../types/character";
import { presenceCharacter } from "./presence-character";
import { journeyTab } from './journey-tab';
import type { PresenceFrame } from "./presence-socket";
import {
    getLocalSectorTile,
    moveLiveSectorPlayer,
    moveLiveWorldPlayer,
    pushLiveSectorPlayers,
    removeLiveSectorPlayers,
    resetLiveSectorPlayers,
    upsertLiveSectorPlayer,
} from "./presence-store";
import { publishSeamMove, setSeamSocketLive } from "./world-seam-peers";

type PresenceSocketApi = typeof import("./presence-socket");

let presenceSocketApi: PresenceSocketApi | null = null;
let presenceSocketLoad: Promise<PresenceSocketApi> | null = null;

function loadPresenceSocket(): Promise<PresenceSocketApi> {
    if (!presenceSocketLoad) {
        presenceSocketLoad = import("./presence-socket").then((api) => {
            presenceSocketApi = api;
            return api;
        });
    }
    return presenceSocketLoad;
}

export function updateRealtimePresence(frame: PresenceFrame): void {
    presenceSocketApi?.updatePresence(frame);
}

export function updateRealtimeTile(tile: number): void {
    presenceSocketApi?.updatePresenceTile(tile);
}

/** True while the shared presence socket is connected (false before its chunk loads). */
export function isRealtimePresenceLive(): boolean {
    return presenceSocketApi?.isRealtimeConnected() ?? false;
}

type UsePresenceSocketOptions = {
    screenRef: MutableRefObject<string>;
    characterName?: string;
    characterRef: MutableRefObject<Character | null>;
    currentSectorRef: MutableRefObject<number>;
    heartbeatRef: MutableRefObject<() => void>;
    getPresenceBattleActive: () => boolean;
    setSocketConnected: (connected: boolean) => void;
};

export function usePresenceSocket({
    screenRef,
    characterName,
    characterRef,
    currentSectorRef,
    heartbeatRef,
    getPresenceBattleActive,
    setSocketConnected,
}: UsePresenceSocketOptions): void {
    const getPresenceBattleActiveRef = useRef(getPresenceBattleActive);

    useEffect(() => {
        getPresenceBattleActiveRef.current = getPresenceBattleActive;
    }, [getPresenceBattleActive]);

    useEffect(() => {
        if (!characterName) return;
        const char = characterRef.current;
        if (!char) return;

        const initialFrame: PresenceFrame = {
            journeyTab: journeyTab(screenRef.current),
            sector: currentSectorRef.current,
            enterTown: false, // Connecting observes position; the heartbeat sends navigation intent.
            character: presenceCharacter(char),
            travelingUntil: 0,
            inBattle: getPresenceBattleActiveRef.current(),
            displayName: char.name,
            tile: getLocalSectorTile(), continuousWorld: true,
        };
        let alive = true;
        let cleanup = () => {};

        void loadPresenceSocket().then((api) => {
            if (!alive) return;
            api.connectRealtime(initialFrame);
            const offStatus = api.onStatus((connected) => { setSocketConnected(connected); setSeamSocketLive(connected); });
            const offSector = api.onSector((sector, players) => {
                if (sector === currentSectorRef.current) pushLiveSectorPlayers(players, sector);
            });
            const offJoin = api.onJoin((sector, player) => {
                if (sector === currentSectorRef.current) upsertLiveSectorPlayer(player, sector);
            });
            const offUpdate = api.onUpdate((sector, player) => {
                if (sector === currentSectorRef.current) upsertLiveSectorPlayer(player, sector);
            });
            const offMove = api.onMove((sector, name, tile, sequence) => {
                if (sector === currentSectorRef.current) moveLiveSectorPlayer(name, tile, sector, sequence);
            });
            const offWorld = api.onWorldMove(data => {
                if (data.sector === currentSectorRef.current) moveLiveWorldPlayer(data.name, data.sector, data.worldPosition, data.sequence, data.gaitPresentation);
                // A neighbouring sector's walker within view of our border (world-seam-peers.ts).
                else publishSeamMove(data);
            });
            const offGone = api.onGone((names, sector) => {
                removeLiveSectorPlayers(names, sector);
            });
            const offKick = api.onKick(() => {
                heartbeatRef.current();
            });
            cleanup = () => {
                offStatus();
                offSector();
                offJoin();
                offUpdate();
                offMove();
                offWorld();
                offGone();
                offKick();
                api.disconnectRealtime();
            };
        }).catch(() => {
            /* Heartbeat keeps presence working if the socket chunk fails. */
        });

        return () => {
            alive = false;
            cleanup();
            resetLiveSectorPlayers();
            setSocketConnected(false);
            setSeamSocketLive(false);
        };
    }, [characterName, characterRef, currentSectorRef, heartbeatRef, screenRef, setSocketConnected]);
}
