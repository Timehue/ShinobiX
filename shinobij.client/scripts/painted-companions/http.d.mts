import type { Connect } from "vite";

type CompanionDelivery = {
    loadCompanion(path: string): Promise<Uint8Array> | null;
    writeCompanions(jobs: readonly { path: string; destination: string }[]): Promise<void>;
};

export function paintDelivery(client: string): Promise<CompanionDelivery>;
export function companionAssets(client: string): Connect.NextHandleFunction;
