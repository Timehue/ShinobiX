import { capturePlayerSession } from "../../authFetch";
import { CoastError, coastPost } from "./coast-service";

// Serialize entry and exit for one sign-in. The next player gets a fresh
// queue even when the previous visit is still waiting on the network.
type Visit = { current: () => boolean; pending: Promise<void> };
let visit: Visit | undefined;
function currentVisit(): Visit {
    if (!visit?.current()) visit = { current: capturePlayerSession(), pending: Promise.resolve() };
    return visit;
}

function checkVisit(owner: Visit) {
    if (!owner.current()) throw new CoastError("Your town visit has ended. Check your location again.");
}

export function changeTownPresence(action: "town-enter" | "town-leave") {
    const owner = currentVisit();
    const request = owner.pending.then(async () => {
        checkVisit(owner);
        const result = await coastPost<{ sector?: number }>("landing", { action });
        checkVisit(owner);
        return result;
    });
    owner.pending = request.then(() => {}, () => {});
    return request;
}

export async function readTownPresence(signal: AbortSignal) {
    const owner = currentVisit();
    while (!signal.aborted) {
        const pending = owner.pending;
        await pending;
        if (signal.aborted) return;
        checkVisit(owner);
        if (pending !== owner.pending) continue;
        const state = await coastPost<{ inTown?: boolean }>("landing", { action: "status" }, signal);
        if (signal.aborted) return;
        checkVisit(owner);
        // A transition overtook this read. Wait for it and check again.
        if (pending !== owner.pending) continue;
        if (typeof state.inTown !== "boolean") throw new CoastError("Could not confirm whether you are in town. Try again.");
        return state.inTown;
    }
}
