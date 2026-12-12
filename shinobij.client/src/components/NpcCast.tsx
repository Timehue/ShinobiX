import { useState, type ReactNode } from "react";
import { NpcLooks, NpcLooksContext } from "../lib/npc-looks";

export function NpcCast({ children }: { children: ReactNode }) {
    const [looks] = useState(() => new NpcLooks());
    return <NpcLooksContext.Provider value={looks}>{children}</NpcLooksContext.Provider>;
}
