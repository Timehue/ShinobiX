import type { ArenaSlot } from "./pet-arena-sim";
import type { CoopWarfrontMatch } from "./pet-coop-warfront";
import { playerSlug } from "./utils";

type Position = { team: "blue" | "red"; slot: 0 | 1 };
type Seat = Position & { name: string | null; ready: boolean; petCount: number; isYou: boolean };
export type PublicLobby = {
    code: string;
    host: string;
    state: "lobby" | "running";
    invited: string[];
    you: Position;
    yourPetIds: string[];
    seats: Seat[];
    match: CoopWarfrontMatch | null;
    createdAt: number;
};
export type ArenaInvite = { id: string; host: string; room: string; detail?: string };
type LobbyReply = { lobby?: PublicLobby; ok?: boolean; invitations?: ArenaInvite[] };

const roomCode = (s: unknown) => typeof s === "string" && /^[A-Z0-9]{4}$/.test(s);
const text = (s: unknown) => typeof s === "string" && s.length > 0;
const names = (v: unknown): v is string[] => Array.isArray(v) && v.every(text);
const roles = new Set(["defender", "tracker", "assassin", "sage"]);

function playable({ role, pet }: ArenaSlot) {
    // Older replays can rely on the slot's role and an empty move list.
    return roles.has(role) && text(pet?.id) && text(pet.name) && (!pet.role || roles.has(pet.role))
        && [pet.level, pet.hp, pet.attack, pet.speed].every(v => Number.isFinite(v) && v > 0)
        && Number.isFinite(pet.defense) && pet.defense >= 0
        && (pet.jutsus == null || (Array.isArray(pet.jutsus) && pet.jutsus.every(move =>
            text(move?.name) && text(move.kind) && Number.isFinite(move.power) && Number.isFinite(move.cooldown))));
}

function seated(lobby: PublicLobby, viewer: string) {
    if (!roomCode(lobby.code) || !text(lobby.host) || !Number.isFinite(lobby.createdAt) || !lobby.you
        || !names(lobby.invited) || !names(lobby.yourPetIds) || !Array.isArray(lobby.seats) || lobby.seats.length !== 4) return false;
    const players = new Set<string>();
    // The server always emits blue 0/1 then red 0/1, matching the replay order.
    for (const [i, seat] of lobby.seats.entries()) {
        if (seat?.team !== (i < 2 ? "blue" : "red") || seat.slot !== i % 2
            || (i === 0 && seat.name !== lobby.host) || typeof seat.ready !== "boolean"
            || seat.petCount !== (seat.ready ? 2 : 0) || seat.isYou !== (seat.name === viewer)) return false;
        if (seat.name === null) {
            if (seat.ready) return false;
            continue;
        }
        if (!text(seat.name) || players.has(seat.name) || (lobby.state === "running" && !seat.ready)) return false;
        players.add(seat.name);
        if (seat.isYou && (lobby.you.team !== seat.team || lobby.you.slot !== seat.slot || lobby.yourPetIds.length !== seat.petCount)) return false;
    }
    if (!players.has(viewer)) return false;
    if (lobby.state === "lobby") return lobby.match === null;
    const match = lobby.match;
    if (lobby.state !== "running" || !match || !Number.isInteger(match.seed) || match.seed < 1) return false;
    return [match.blue, match.red].every(side => Array.isArray(side) && side.length === 4 && side.every(slot => slot && playable(slot)))
        && lobby.yourPetIds.every((id, i) => match[lobby.you.team][lobby.you.slot * 2 + i].pet.id === id);
}

export function readLobbyReply(data: unknown, name: string, action: string, request: Record<string, unknown>): LobbyReply {
    const reply = data as LobbyReply | null;
    if (action === "invitations" || action === "decline") {
        if (Array.isArray(reply?.invitations) && reply.invitations.every(invite => text(invite?.id)
            && text(invite.host) && roomCode(invite.room) && (invite.detail === undefined || typeof invite.detail === "string"))) return reply;
    } else if (action === "leave") {
        if (reply?.ok === true) return reply;
    } else if (reply?.lobby && seated(reply.lobby, playerSlug(name))) {
        const { lobby } = reply;
        const sameRoom = action === "create" ? lobby.host === playerSlug(name) : lobby.code === request.code;
        const picks = request.petIds;
        const samePicks = (action !== "pets" && action !== "start") || (Array.isArray(picks) && picks.length === 2
            && picks.every((id, i) => id === lobby.yourPetIds[i]));
        if (sameRoom && samePicks && (action !== "start" || lobby.state === "running")) return reply;
    }
    throw new Error("Could not confirm the arena response. Check your lobby and try again.");
}
