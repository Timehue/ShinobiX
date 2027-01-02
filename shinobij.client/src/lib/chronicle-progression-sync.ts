import type { Character } from "../types/character";
import { hasPlayerSave } from "./save-version";
import { timedJsonPostInit } from "./json-post-init";

export type ChronicleProgressionSyncResult = {
  granted: string[];
  character: Character;
  _saveVersion?: number;
};

export async function syncChronicleProgression(
  playerName: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ChronicleProgressionSyncResult> {
  let response: Response;
  try {
    response = await fetchImpl("/api/card-clash/sync-progression", timedJsonPostInit({ playerName }));
  } catch {
    throw new Error("The Living Chronicle could not be reached.");
  }
  const data = await response.json().catch(() => null) as (Partial<ChronicleProgressionSyncResult> & { ok?: boolean; error?: string }) | null;
  if (!response.ok || data?.ok !== true || !hasPlayerSave(data, playerName)) {
    throw new Error(typeof data?.error === "string" && data.error || "The Living Chronicle could not be refreshed.");
  }
  return {
    granted: Array.isArray(data.granted) ? data.granted.filter((id): id is string => typeof id === "string") : [],
    character: data.character,
    _saveVersion: data._saveVersion,
  };
}
