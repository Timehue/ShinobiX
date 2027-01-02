import { GameArtIcon } from "./GameArtIcon";
import { STARTING_LIFE_POINTS } from "../../../shared/chronicle-life-points";

/*
 * Clan War quick-reference manual. Popped open from a "?" button on the
 * Clan Hall → Wars tab and the Shinobi Council Hall → Clan Battles tab.
 * Keeps the rules in one place so any future balance change only has to
 * update this manual.
 *
 * Pure static markup; the only prop is the dismiss callback.
 */

const nativePresentationStyle0 = {
            padding: "0.3rem 0.6rem",
            textAlign: "right",
            color: "var(--red-400)",
          } satisfies import('react').CSSProperties;
const nativePresentationStyle1 = { padding: "0.3rem 0.6rem", background: "var(--slate-900)" } satisfies import('react').CSSProperties;
const nativePresentationStyle2 = {
            padding: "0.3rem 0.6rem",
            background: "var(--slate-900)",
            textAlign: "right",
            color: "var(--red-400)",
          } satisfies import('react').CSSProperties;
export function ClanWarManual({ onClose,legacy=false }: { onClose: () => void;legacy?:boolean }) {
  if(!legacy)return <section className="summary-box" aria-label="Clan war guide">
    <div className="menu"><h4><GameArtIcon kind="scroll" size={18}/> Clan War Guide</h4><button onClick={onClose}>Close guide</button></div>
    <p>Leadership can declare on any eligible rival for 100 Honor Seals. Both clans need four level-15 members who joined at least 48 hours ago and played within seven days. Clans must be seven days old.</p>
    <p>Prepare for 24 hours, then fight for 72 hours. Join a shinobi 1v1, shinobi 2v2, pet or Chronicle queue. A battle starts when all matched players confirm.</p>
    <p>Each clan has 20 normal player slots per war day; each member has five across all modes. A 1v1 victory earns 100 War Points. A 2v2 victory earns 200, using two clan slots.</p>
    <p>Six golden shrines appear during the campaign. Travel to each announced sector to enter. Its random pet, card or combat mode offers five shared bonus matches worth 100 points per victory, with two attempts per member.</p>
    <p>The higher final score wins. Genuine participants earn 25 Clan Points per played battle, plus 25 for a win. Winning participants earn another 75 and one Legendary War Crate. Clan Points share the weekly cap.</p>
    <p>Afterward, clans recover for three days. The same rivals cannot declare again for seven days. Existing HP wars finish under their original rules.</p>
  </section>;
  return (
    <div
      style={{
        background: "var(--sj-surface-low)",
        border: "1px solid var(--slate-700)",
        borderRadius: 8,
        padding: "1rem",
        marginBottom: "1rem",
        fontSize: "0.9rem",
        lineHeight: 1.55,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 8,
        }}
      >
        <strong style={{ color: "var(--sj-gold-bright)", fontSize: "1rem" }}>
          <GameArtIcon kind="scroll" size={18} /> Clan War: Quick Guide
        </strong>
        <button
          type="button"
          onClick={onClose}
          style={{
            padding: "0.15rem 0.5rem",
            background: "var(--sj-seal)",
            borderColor: "var(--danger)",
            color: "var(--red-300)",
            fontSize: "0.75rem",
          }}
        >
          ✕ Close
        </button>
      </div>
      <p style={{ margin: "0 0 0.6rem" }}>
        <strong style={{ color: "var(--blue-400)" }}>Goal:</strong> drop the
        enemy clan's HP to <strong>0</strong>. Both clans start at{" "}
        <strong>1,000 HP</strong>. All damage comes from completed challenges,
        not open-world fighting.
      </p>
      <p style={{ margin: "0 0 0.6rem" }}>
        <strong style={{ color: "var(--blue-400)" }}>1. Declare war.</strong>{" "}
        Your clan's <em>Founder, Leader, or Officer</em> opens this tab, picks
        an enemy clan, and clicks <em>Declare</em>. One war per clan; 7-day
        cooldown between the same two clans.
      </p>
      <p style={{ margin: "0 0 0.6rem" }}>
        <strong style={{ color: "var(--blue-400)" }}>
          2. Send a challenge.
        </strong>{" "}
        Send a solo challenge or open a 2v2 queue for a partner. Your name
        stays hidden from the enemy until they accept. You have <strong>2 slots</strong>
        {" "}across both sides. Queued, pending and accepted challenges count.
        Finish a fight, leave a queue or cancel a pending challenge to free a slot.
      </p>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1.8fr 1fr",
          gap: 0,
          border: "1px solid var(--slate-700)",
          borderRadius: 6,
          overflow: "hidden",
          margin: "0 0 0.6rem",
          fontSize: "0.82rem",
        }}
      >
        <div
          style={{
            background: "var(--slate-800)",
            padding: "0.35rem 0.6rem",
            fontWeight: 700,
            color: "var(--sj-gold-bright)",
          }}
        >
          Mode
        </div>
        <div
          style={{
            background: "var(--slate-800)",
            padding: "0.35rem 0.6rem",
            fontWeight: 700,
            color: "var(--red-400)",
            textAlign: "right",
          }}
        >
          Win damage
        </div>
        <div style={{ padding: "0.3rem 0.6rem" }}><GameArtIcon kind="attack" size={16} /> 1v1 PvP</div>
        <div
          style={nativePresentationStyle0}
        >
          −30 HP
        </div>
        <div
          style={nativePresentationStyle1}
        >
          <GameArtIcon kind="attack" size={16} /> <GameArtIcon kind="attack" size={16} /> 2v2 PvP
        </div>
        <div
          style={nativePresentationStyle2}
        >
          −60 HP
        </div>
        <div style={{ padding: "0.3rem 0.6rem" }}><GameArtIcon kind="petTamer" size={16} /> Pet 1v1</div>
        <div
          style={nativePresentationStyle0}
        >
          −20 HP
        </div>
        <div
          style={nativePresentationStyle1}
        >
          <GameArtIcon kind="petTamer" size={16} /> <GameArtIcon kind="petTamer" size={16} /> Pet 2v2
        </div>
        <div
          style={nativePresentationStyle2}
        >
          −40 HP
        </div>
        <div style={{ padding: "0.3rem 0.6rem" }}>Chronicle Showdown</div>
        <div
          style={nativePresentationStyle0}
        >
          −10 HP
        </div>
      </div>
      <p style={{ margin: "0 0 0.6rem" }}>
        <strong style={{ color: "var(--blue-400)" }}>
          3. 2v2 needs 2 players per side.
        </strong>{" "}
        Both sending and accepting use a quick queue: one player opens the slot,
        a clanmate joins as partner, and the match goes live. Anyone can leave
        the queue before it fills.
      </p>
      <p style={{ margin: "0 0 0.6rem" }}>
        <strong style={{ color: "var(--blue-400)" }}>4. Accept = play.</strong>{" "}
        When the defender accepts,{" "}
        <em>both clients are auto-pulled into the battle</em>. PvP, Pet or
        Chronicle Showdown screens open on their own. Fight, and the server records
        the result.
      </p>
      <p
        style={{
          margin: "0 0 0.6rem",
          fontSize: "0.85rem",
          background: "#0a1a2a",
          border: "1px solid var(--blue-400)",
          borderRadius: 6,
          padding: "0.5rem 0.7rem",
        }}
      >
        <strong style={{ color: "var(--blue-400)" }}>Chronicle Showdowns:</strong>{" "}
        bring a legal <strong>40-card Main Deck</strong>. Both challengers begin at{" "}
        <strong>{STARTING_LIFE_POINTS.toLocaleString("en-US")} Health Points</strong> and alternate server-validated
        actions through Main, Battle and End phases. Monster, Jutsu and Snare
        Zones use the same rules as the Card Hall; the server credits the winner
        once.
      </p>
      <p
        style={{ margin: "0 0 0.6rem", fontSize: "0.85rem", color: "#e6c477" }}
      >
        <GameArtIcon kind="mission" size={16} /> <strong>Don't ghost.</strong> Pending challenges expire after{" "}
        <strong>1 hour</strong> if the defender does nothing. Each expired
        challenge takes <strong>−5 HP</strong> off the defender's clan.
      </p>
      <p style={{ margin: "0 0 0.6rem" }}>
        <strong style={{ color: "var(--blue-400)" }}>5. Winning.</strong> First
        clan to drive the enemy to 0 HP wins. Each side gets an MVP (most wins).
      </p>
      <p style={{ margin: 0 }}>
        <strong style={{ color: "var(--blue-400)" }}>
          Rewards (auto-claimed):
        </strong>
        <br />• <strong>Winning a shinobi PvP challenge:</strong> 20% chance for
        exactly 1 Territory Control Scroll. Pet and Chronicle challenges do not drop them.
        Clan leadership banks 75 in the clan hall to declare a contest for a sector
        on the Unmapped Coast; withdrawing before the fighting opens returns them.
        <br />• <strong>Winning clan:</strong> 1× Legendary War Crate per
        member.
        <br />• <strong>MVP each side:</strong> +10,000 ryo, +50 Honor Seals (or
        6 Bone Charms + 4 Fate Shards for non-Vanguards), +2 Fate Shards.
        <br />• <strong>Losing-side participants:</strong> consolation ryo +
        seals/charms if you contributed.
      </p>
    </div>
  );
}

