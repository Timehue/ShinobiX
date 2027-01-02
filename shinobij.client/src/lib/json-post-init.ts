/**
 * The fetch() options of a JSON POST.
 *
 * Call sites keep writing the literal out in full. The production build
 * (scripts/json-post-init.mjs) replaces each literal that is exactly
 * `{ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(x) }`
 * with a call to this function, so several hundred copies of the same text
 * ship once. It must keep returning precisely that object, freshly built on
 * every call. This module imports nothing, so it adds no startup chunk.
 */
export const jsonPostInit = (body: unknown): RequestInit => ({
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
});

/** Each attempt gets its own deadline, including a retry of the same receipt. */
export const timedJsonPostInit = (body: unknown): RequestInit => ({
    ...jsonPostInit(body),
    signal: AbortSignal.timeout(20_000),
});
