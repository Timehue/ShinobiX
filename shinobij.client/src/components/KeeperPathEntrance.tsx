import {
  KEEPER_OATHS,
  KEEPER_PATH_ACTS,
  KEEPER_PATH_CHRONICLE_POINTS,
  KEEPER_PATH_RESOLVE,
  keeperMaxResolve,
  keeperNode,
  keeperOathCleared,
  keeperOathUnlocked,
  keeperPathOf,
  keeperRunTier,
  type KeeperPathRecord,
} from "../../../shared/keeper-path-contract";
import "../styles/keeper-path-entrance.css";
import type { Ref } from "react";
import type { Character } from "../types/character";

type ActState = "cleared" | "current" | "ahead";

/** Which act an active run stands in: the act of the node chosen or last
 *  cleared, moving on once that act's Keeper has fallen. */
function runAct(record: KeeperPathRecord): number | null {
  const run = record.run;
  if (!run || run.status !== "active") return null;
  const chosen = keeperNode(run, run.current);
  if (chosen) return chosen.act;
  const cleared = keeperNode(run, run.position);
  if (!cleared) return 0;
  return cleared.kind === "boss" ? Math.min(cleared.act + 1, KEEPER_PATH_ACTS - 1) : cleared.act;
}

function utcDay(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * The Keeper's Path entry in the Card Hall's Play tab. The Hall Tower is the
 * learning ladder; this card presents the Path as the Hall's game mode: the
 * route, the run in progress, today's reward and the player's record. It only
 * reads the server-owned record on the character and never starts a run.
 * The Oath to swear is chosen on the path itself, where its rules are listed.
 */
export function KeeperPathEntrance({ character, busy, onEnter, buttonRef }: {
  character: Character;
  busy: boolean;
  onEnter: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  const record = keeperPathOf(character as unknown as Record<string, unknown>);
  const activeAct = runAct(record);
  const inRun = activeAct !== null && record.run !== null;
  const rewardOpen = record.paidDay !== utcDay();
  const oathCleared = keeperOathCleared(record);
  const oathOpen = keeperOathUnlocked(record);
  const actState = (act: number): ActState | null =>
    activeAct === null ? null : act < activeAct ? "cleared" : act === activeAct ? "current" : "ahead";
  const actStateLabel: Record<ActState, string> = { cleared: "Cleared", current: "You are here", ahead: "Ahead" };

  return (
    <section className="chronicle-panel keeper-path-entrance" aria-labelledby="keeper-path-entrance-title">
      <div className="keeper-path-entrance__art">
        <img
          src="/chronicle/keeper-path-entrance-v1.webp"
          alt="A masked Keeper awaits at a lantern-lit gate, where mountain paths lead to distant shrines."
          width={1400}
          height={636}
          decoding="async"
        />
      </div>
      <div className="keeper-path-entrance__content">
        <p className="keeper-path-entrance__eyebrow">
          <span className="keeper-path-entrance__mode">Game mode</span>
          <span>Solo card run</span>
        </p>
        <h2 id="keeper-path-entrance-title">Keeper's Path</h2>
        <p className="keeper-path-entrance__intro" id="keeper-path-entrance-summary">
          Take one deck through {KEEPER_PATH_ACTS} acts. Pick your route, earn shrine blessings,
          and beat the Keeper who guards the end of each act.
        </p>

        <ol className="keeper-path-entrance__route" aria-label="The route">
          {Array.from({ length: KEEPER_PATH_ACTS }, (_, act) => {
            const state = actState(act);
            return (
              <li key={act} className={state ? `is-${state}` : undefined}>
                <span>Act {act + 1}</span>
                <span>Duels, elites, shrines</span>
                <span>Keeper fight</span>
                {state ? <span className="keeper-path-entrance__state">{actStateLabel[state]}</span> : null}
              </li>
            );
          })}
        </ol>

        <ul className="keeper-path-entrance__facts" aria-label="Run rules">
          <li>You start with <strong>{KEEPER_PATH_RESOLVE} Resolve</strong>{oathOpen >= 3 ? " (1 under Oath 3 or higher)" : ""}. Each lost duel costs one, and the run ends at zero.</li>
          <li>Beat an elite to get your Resolve back and a rare blessing.</li>
          <li>Shrine blessings last for the whole run.</li>
        </ul>

        <div className="keeper-path-entrance__status" role="status">
          {inRun && record.run ? (
            <p>
              <strong>Run in progress</strong>
              <span>
                Act {activeAct! + 1} · {keeperRunTier(record.run) ? `Oath ${keeperRunTier(record.run)} · ` : ""}Resolve {record.run.resolve} / {keeperMaxResolve(record.run)} · {record.run.wins} {record.run.wins === 1 ? "duel" : "duels"} won
              </span>
            </p>
          ) : (
            <p>
              <strong>No run in progress</strong>
              <span>
                {oathOpen > 0
                  ? `Oath ${oathOpen} unlocked: ${KEEPER_OATHS[oathOpen - 1]}`
                  : "Clear a run to unlock Oaths: harder runs for a higher score."}
              </span>
            </p>
          )}
          <p>
            <strong>Your record</strong>
            <span>
              {record.clears
                ? `${record.clears} ${record.clears === 1 ? "clear" : "clears"} · ${oathCleared > 0 ? `Oath ${oathCleared} cleared · ` : ""}best score ${record.bestScore ?? 0}`
                : "No clears yet"}
            </span>
          </p>
        </div>

        <div className="keeper-path-entrance__footer">
          <p className="keeper-path-entrance__reward">
            <strong>{KEEPER_PATH_CHRONICLE_POINTS} Chronicle Points</strong>
            <span>
              {rewardOpen
                ? "for your first full clear today."
                : "earned today. Next chance after 00:00 UTC."}
            </span>
          </p>
          <button
            ref={buttonRef}
            type="button"
            className="keeper-path-entrance__enter"
            disabled={busy}
            onClick={onEnter}
            aria-describedby="keeper-path-entrance-summary"
          >
            {inRun ? "Continue run" : "Start a run"} <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
    </section>
  );
}
