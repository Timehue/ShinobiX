import { isCardMatchId } from "../../../shared/chronicle-match-id";

export type CardSparChallenge = {
  id: string;
  fromName: string;
  createdAt: number;
  expiresAt: number;
};

export type CardSparAction = "request" | "inbox" | "status" | "respond";
export type CardSparResponse = {
  error?: string;
  status?: "pending" | "accepted" | "declined" | "expired";
  matchId?: string;
  challenges?: CardSparChallenge[];
  challenge?: { id: string; toName: string; status: string };
};

export class CardSparChallengeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CardSparChallengeError";
  }
}

function validAnswer(body: CardSparResponse | null, action: CardSparAction, decision?: string): body is CardSparResponse {
  if (!body || body.error || (body.matchId !== undefined && !isCardMatchId(body.matchId))) return false;
  if (action === "request") {
    const entry = body.challenge;
    return !!entry && isCardMatchId(entry.id) && typeof entry.toName === "string" && !!entry.toName.trim() && entry.status === "pending";
  }
  if (action === "inbox") {
    return Array.isArray(body.challenges) && body.challenges.every(c =>
      c && isCardMatchId(c.id) && typeof c.fromName === "string" && c.fromName.trim()
      && Number.isSafeInteger(c.createdAt) && Number.isSafeInteger(c.expiresAt) && c.expiresAt > c.createdAt);
  }
  if (body.status === "accepted") return !!body.matchId && (action === "status" || decision === "accept");
  if (body.matchId) return false;
  if (action === "respond") return decision === "decline" && body.status === "declined";
  return body.status === "pending" || body.status === "expired" || body.status === "declined";
}

export async function requestCardSparChallenge(
  name: string,
  action: CardSparAction,
  fields: { targetName?: string; challengeId?: string; decision?: "accept" | "decline"; includeMatch?: boolean } = {},
  options: { signal?: AbortSignal } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<CardSparResponse> {
  const body = JSON.stringify({ name, action, ...fields });
  // An answer is tied to an existing invitation. A repeated decision returns
  // the same outcome and cannot create another match.
  for (let attempt = 0; ; attempt++) {
    const retry = action === "respond" && attempt === 0;
    let response: Response;
    try {
      const deadline = AbortSignal.timeout(20_000);
      response = await fetchImpl("/api/card-clash/challenge", {
        method: "POST", headers: { "Content-Type": "application/json" }, body,
        signal: options.signal ? AbortSignal.any([options.signal, deadline]) : deadline,
      });
    } catch (error) {
      if (options.signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) throw error;
      if (retry) continue;
      throw new CardSparChallengeError("Could not reach Card Hall. Check your connection and try again.");
    }
    const result = await response.json().catch(() => null) as CardSparResponse | null;
    if (response.ok && validAnswer(result, action, fields.decision)) return result;
    if (retry && (response.ok || response.status >= 500) && !options.signal?.aborted) continue;
    throw new CardSparChallengeError(typeof result?.error === "string" && result.error.trim()
      ? result.error
      : "Card Hall could not confirm that spar request. Please try again.");
  }
}
