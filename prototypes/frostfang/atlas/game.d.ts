export interface WalkController {
    pause(paused: boolean): void;
}

export interface VillageFigure {
    sheet: string;
    banks: readonly unknown[];
    outfit?: Promise<HTMLImageElement | undefined>;
}

export interface VillageProfile {
    leader: boolean;
    hurt: boolean;
    academy: boolean;
    level: number;
    rank: string;
    story: boolean;
    objective?: string;
}

export interface WalkOptions {
    figure: Promise<VillageFigure | undefined>;
    place: string;
    player: string;
    entering?: boolean;
    names: Record<string, string>;
    open: (destination: string) => void;
    /** Called once, when the player first walks up to the gate. */
    nearGate?: () => void;
    nearDoor?: (id: string) => void;
    profile?: () => VillageProfile;
    audio?: () => {
        context: AudioContext;
        output: AudioNode;
        listen: (listener: () => void) => () => void;
    } | undefined;
    onArrival?: (art: { terrain: string; landmark: string; subtitle: string }) => void;
    onError?: () => void;
    signal: AbortSignal;
    reduced: boolean;
    lite: boolean;
}

export function mountVillage(host: HTMLElement, options: WalkOptions): Promise<WalkController>;
