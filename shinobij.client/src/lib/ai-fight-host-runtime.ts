/*
 * Everything components/AiFightHost needs only once a sealed fight exists: the
 * settle call, the arena adapter, and the raid, wanderer and presentation
 * helpers.
 *
 * The host itself is mounted eagerly in App so its request-bus listener and its
 * recovery claim are live from the first render, and it keeps the start and
 * resume calls (lib/ai-fight-api) in the startup bundle so its sign-in probe is
 * not held up by a chunk load. This module is NOT in the startup download: the
 * host loads it alongside a fight's start round-trip, or after a probe that
 * found a fight to resume. Every use sits after that load has resolved.
 *
 * Keep it a pure re-export list, and keep these modules out of every eagerly
 * loaded file: one eager import of any of them puts it back in the startup
 * graph (lib/ai-fight-host-runtime.test.ts checks the host).
 */
export { soloPveArenaTransport, soloPveSessionForArena } from "./solo-pve-arena-adapter";
export { settleAiFight, shouldSettleOnClose } from "./ai-fight-settle";
export { clearWandererFightPending, ensureWandererFightPending, readPendingWorldFight, recoverWandererFightAvatar, stampWandererFightSettlement } from "./wanderer-fight";
export { completeAiRaidLaunch } from "./ai-raid-api";
export { requestForResumedGenericFight, rememberCircuitCombatSession, forgetCircuitCombatSession } from "./ai-fight-navigation";
export { adoptRequestedFightPresentation, sameAiFightIdentity, resumedEncounterNotice } from "./ai-fight-identity";
export { namedPvePortrait, ordinaryPvePortrait } from "./ordinary-pve-presentation";
export { aiFightExitScreen } from "./ai-fight-result";
