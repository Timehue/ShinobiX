export interface WalkController {
    pause(paused: boolean): void;
}

export interface VillageFigure {
    sheet: string;
    banks: readonly unknown[];
    outfit?: Promise<HTMLImageElement | undefined>;
}

export interface WalkOptions {
    figure: Promise<VillageFigure | undefined>;
    place: string;
    player: string;
    names: Record<string, string>;
    open: (destination: string) => void;
    /** Called once, when the player first walks up to the gate. */
    nearGate?: () => void;
    signal: AbortSignal;
    reduced: boolean;
    lite: boolean;
}

export function mountVillage(host: HTMLElement, options: WalkOptions): Promise<WalkController>;
