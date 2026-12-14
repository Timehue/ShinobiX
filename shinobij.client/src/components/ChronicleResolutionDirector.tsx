import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { ChronicleDisplayCard, ChroniclePresentationEvent, ChronicleProjection } from "../lib/chronicle-duel";
import { CHRONICLE_EFFECT_IMPACT_MS, ChronicleBeatQueue, ChronicleHealth, chronicleBattleLine, chronicleBeatTiming, chronicleEffectTargets, chronicleImpactCopy, chronicleInterventionCopy, type ChronicleBeat, type ChronicleEffectTarget } from "../lib/chronicle-presentation";
import { MAX_SHATTER_MS } from "../lib/chronicle-shatter";
import { beatScore, playScore, primeScore, type Sound } from "../lib/chronicle-score";
import { fitChronicleCutIn, motionAllowed } from "../lib/chronicle-clash";
import { prepareContacts, reactToTechnique, type Contact } from "../lib/chronicle-contact";
import type { ChronicleMotionFigure } from "../lib/chronicle-motion";
import { createChronicleCinema } from "../lib/chronicle-cinema";
import { playChronicleScene, spawnLifeFloat, type HandOrigin } from "../lib/chronicle-scene";
import { ChronicleCardView } from "./ChronicleCardView";

/** `figure`: the zone shows a standing Monster figure, which the effect's
 *  marks must not paint across. */
type Point = { x: number; y: number; width: number; height: number; figure: boolean };
type Target = Point & ChronicleEffectTarget;
type Playing = { beat: ChronicleBeat; source?: Point; targets: Target[]; remaining: number; contact: number; calloutRight: boolean; phase: "reveal" | "answer" | "impact" | "settle" };
type Active = { controller: AbortController; beat: ChronicleBeat; start: number; until: number; contactAt: number; impacted: boolean; settled: boolean; impact: Sound[]; finishSound?: () => void };

// A response can resize the mat before the director takes the next
// animation. Save only projected rectangles. Hidden identities and artwork
// never enter this cache.
type Back = { rect: DOMRect; width: number; height: number; scrollX: number; scrollY: number };
function rememberBacks(backs: Map<string, Back>, zones: Map<string, HTMLButtonElement>) {
  backs.clear();
  if (document.hidden || !motionAllowed()) return;
  for (const [key, zone] of zones) {
    if (!zone.dataset.faceDown && !zone.dataset.snareSet) continue;
    const rect = zone.querySelector(":scope > .chronicle-card")?.getBoundingClientRect();
    if (rect?.width && rect.height) backs.set(key, {
      rect, width: window.innerWidth, height: window.innerHeight, scrollX: window.scrollX, scrollY: window.scrollY,
    });
  }
}
function lastBack(back?: Back) {
  if (back && back.width === window.innerWidth && back.height === window.innerHeight &&
    back.scrollX === window.scrollX && back.scrollY === window.scrollY) return back.rect;
}

export function ChronicleResolutionDirector({ events, cards, viewer, names, zones, mat, onComplete, state, takeOrigin, figures, sprites, onReadout, onHeadline }: {
  figures: RefObject<Map<string, ChronicleMotionFigure>>;
  sprites: RefObject<Map<string, string>>;
  onHeadline: (line: string | null) => void;
  onReadout: (hp: Record<"p1" | "p2", number> | null) => void;
  state: ChronicleProjection;
  takeOrigin: () => HandOrigin | undefined;
  events: ChroniclePresentationEvent[];
  cards: Record<string, ChronicleDisplayCard>;
  viewer: "p1" | "p2";
  names: Record<"p1" | "p2", string>;
  zones: RefObject<Map<string, HTMLButtonElement>>;
  mat: RefObject<HTMLDivElement | null>;
  onComplete: (winner: "p1" | "p2" | "draw") => void;
}) {
  const [queue] = useState(() => new ChronicleBeatQueue());
  const [health] = useState(() => new ChronicleHealth());
  const [contacts] = useState(() => new Map<ChronicleBeat, Contact>());
  const [playing, setPlaying] = useState<Playing | null>(null);
  const active = useRef<Active | null>(null);
  const cinema = useRef<ReturnType<typeof createChronicleCinema> | null>(null);
  useEffect(() => {
    const playback = active;
    const prepare = () => {
      if (cinema.current !== null || playback.current || document.hidden || !motionAllowed()) return;
      const table = mat.current?.closest<HTMLElement>(".chronicle-table");
      if (!table?.isConnected || table.dataset.response) return;
      try {
        cinema.current = createChronicleCinema(table);
        cinema.current?.warm();
      } catch {
        // The normal first-play path can retry if graphics were unavailable.
        cinema.current?.dispose();
        cinema.current = null;
      }
    };
    const canIdle = typeof window.requestIdleCallback === "function";
    const start = canIdle ? window.requestIdleCallback(prepare, { timeout: 700 }) : window.setTimeout(prepare, 110);
    return () => {
      if (canIdle) window.cancelIdleCallback(start);
      else window.clearTimeout(start);
      playback.current?.controller.abort();
      contacts.forEach(item => item.cancel());
      contacts.clear();
      cinema.current?.dispose();
      cinema.current = null;
    };
  }, [contacts, mat]);
  useLayoutEffect(() => {
    onHeadline(playing && !state.responseWindow ? chronicleBattleLine(playing.beat, playing.phase) : null);
  }, [playing, onHeadline, state.responseWindow]);
  const backs = useRef(new Map<string, Back>());
  const turns = useRef(new WeakMap<ChronicleBeat, Back>());
  const previous = useRef<ChronicleProjection | null>(null);
  const origins = useRef(new Map<string, HandOrigin>());
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = state;
    if (before && state.turnNumber < before.turnNumber) {
      active.current?.controller.abort();
      if (active.current) {
        active.current.until = 0;
        active.current.beat.winner = undefined;
      }
      queue.reset();
      onReadout(health.release());
      contacts.forEach(item => item.cancel());
      contacts.clear();
      origins.current.clear();
    }
    const previousIds = new Set(before?.events?.map(event => event.id));
    const fresh = before && events.filter(event => !previousIds.has(event.id));
    if (fresh?.length) {
      const origin = takeOrigin();
      const submitted = origin && fresh.find(event => event.actor === viewer && event.cardId === origin.cardId);
      if (submitted) origins.current.set(submitted.id, origin);
      if (active.current?.beat.pending && fresh.some(e => e.kind === "trap-activated" || e.kind === "response-passed"))
        active.current.until = 0;
    }
    const beats = queue.observe(events, cards, names, before, state);
    if (beats.length && before && !document.hidden) {
      if (motionAllowed() && !state.responseWindow) {
        onReadout(health.hold(beats, before));
        // Cover the first paint too, before the director takes the queued play.
        if (!active.current) onHeadline(chronicleBattleLine(beats[0], "reveal"));
      } else {
        onReadout(health.release());
        onHeadline(null);
      }
      for (const beat of beats) {
        const e = beat.event;
        if (e.kind !== "monster-flipped" && e.kind !== "trap-activated") continue;
        const row = e.kind === "monster-flipped" ? "monster" : "backrow";
        const back = backs.current.get([e.actor === viewer ? "me" : "foe", row, e.sourceZoneIndex].join("-"));
        if (back) turns.current.set(beat, back);
      }
      prepareContacts(contacts, beats, before, state, viewer, zones.current, figures.current, sprites.current, cards);
    }
    if (document.hidden) {
      onHeadline(null);
      onReadout(health.release());
      origins.current.clear();
      contacts.forEach(item => item.cancel());
      contacts.clear();
      const winner = queue.clear();
      if (winner) onComplete(winner);
    }
  }, [queue, events, cards, names, onComplete, state, takeOrigin, viewer, zones, figures, sprites, contacts, health, onReadout, onHeadline]);
  useLayoutEffect(() => {
    rememberBacks(backs.current, zones.current);
  }, [state, zones]);
  useEffect(() => {
    const geometry = (beat: ChronicleBeat) => {
      // Measure against the whole table. The health bars and hands sit outside
      // the clipped mat, and its perspective changes screen coordinates.
      const table = mat.current?.closest<HTMLElement>(".chronicle-table");
      const bounds = table?.getBoundingClientRect();
      const point = (side: "p1" | "p2" | undefined, row: string, index?: number | null): Point | undefined => {
        if (!bounds || !side) return;
        const mine = side === viewer;
        const prefix = mine ? "me" : "foe";
        const selector = row === "field" ? ".chronicle-field-zone"
          : row === "health" ? '[data-health="' + prefix + '"]'
          : row === "grave" ? '[data-grave="' + prefix + '"]'
          : row === "hand" || row === "caster" ? (mine ? ".chronicle-hand" : ".chronicle-opponent-hand") : null;
        const zone = selector ? table?.querySelector(selector) : zones.current.get([prefix, row, index].join("-"));
        if (!zone && !selector) return;
        const rect = zone?.getBoundingClientRect();
        const scale = bounds.width / (table?.offsetWidth || bounds.width) || 1;
        const w = bounds.width / scale, h = bounds.height / scale;
        const x = rect?.width ? (rect.left + rect.width / 2 - bounds.left) / scale : w * .5;
        const matBounds = mat.current?.getBoundingClientRect();
        const edge = matBounds ? ((mine ? matBounds.bottom : matBounds.top) - bounds.top) / scale : mine ? h : 0;
        const y = row === "caster" ? edge + (mine ? -26 : 26)
          : rect?.height ? (rect.top + rect.height / 2 - bounds.top) / scale : edge;
        return { x: Math.max(22, Math.min(w - 22, x)), y: Math.max(24, Math.min(h - 24, y)),
          width: selector ? 52 : rect!.width / scale, height: selector ? 52 : rect!.height / scale,
          figure: Boolean(zone?.classList.contains("chronicle-zone--acting") || zone?.querySelector(".chronicle-figure-wrap.loaded")) };
      };
      const event = beat.source ?? beat.event;
      const row = event.kind.startsWith("trap-") || (event.kind === "card-destroyed" && beat.card?.cardClass !== "monster") ? "backrow"
        : beat.gesture === "revive" || beat.gesture === "recover" ? "grave"
        : event.kind === "magic-activated" ? "caster" : "monster";
      const source = point(event.actor ?? event.side, row, event.sourceZoneIndex);
      const targets = chronicleEffectTargets(beat).flatMap(target => {
        const location = point(target.side, target.row, target.index);
        return location ? [{ ...location, ...target }] : [];
      });
      const arrival = beat.arrivals?.length === 1 ? beat.arrivals[0] : undefined;
      const portrait = () => {
        if (!arrival || !table || !bounds) return;
        const mine = arrival.side === viewer;
        const zone = zones.current.get(`${mine ? "me" : "foe"}-monster-${arrival.index}`);
        const stage = (table.querySelector(".chronicle-summon-cut-in") ?? mat.current?.parentElement)?.getBoundingClientRect();
        const destination = point(arrival.side, "monster", arrival.index);
        if (!stage || !destination || zone?.dataset.instance !== arrival.instance) return;
        const scale = bounds.width / table.offsetWidth || 1;
        const size = arrival.card.attack >= 3000 ? .39 : arrival.card.attack <= 1900 ? .26 : .34;
        return {
          x: (stage.left - bounds.left + stage.width * (mine ? .76 : .24)) / scale,
          y: (stage.top - bounds.top + stage.height * .51) / scale,
          radius: Math.min(stage.width * .175, stage.height * size, 264) / scale,
          direction: mine ? 1 : -1, destination,
        };
      };
      const intercepted = beat.intercepted && point(beat.intercepted.side, "monster", beat.intercepted.index);
      return { source, targets, intercepted, portrait: portrait(), calloutRight: Boolean(bounds && targets[0] && targets[0].x < bounds.width / 2) };
    };
    let geometryFrame = 0;
    const refreshGeometry = () => {
      geometryFrame = 0;
      cinema.current?.resize();
      rememberBacks(backs.current, zones.current);
      const current = active.current;
      const stage = mat.current?.parentElement;
      const cutIn = stage?.querySelector<HTMLElement>(".chronicle-summon-cut-in:not(.compact)");
      const arrival = current?.beat.arrivals?.[0];
      if (stage && cutIn && arrival) {
        fitChronicleCutIn(stage, cutIn, zones.current.get(`${arrival.side === viewer ? "me" : "foe"}-monster-${arrival.index}`));
      }
      if (current) setPlaying(value => value ? { ...value, ...geometry(current.beat) } : value);
    };
    const scheduleGeometry = () => {
      if (!geometryFrame) geometryFrame = window.requestAnimationFrame(refreshGeometry);
    };
    const hide = () => {
      if (!document.hidden) return;
      onHeadline(null);
      onReadout(health.release());
      contacts.forEach(item => item.cancel());
      contacts.clear();
      const winner = queue.clear() ?? active.current?.beat.winner;
      if (winner) onComplete(winner);
      active.current?.controller.abort();
      active.current = null;
      origins.current.clear();
      setPlaying(null);
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleGeometry);
    if (mat.current) observer?.observe(mat.current);
    window.addEventListener("resize", scheduleGeometry);
    window.addEventListener("scroll", scheduleGeometry, true);
    document.addEventListener("visibilitychange", hide);
    const showHealth = (beat: ChronicleBeat) => {
      onReadout(health.release(beat));
      const table = mat.current?.closest(".chronicle-table");
      for (const event of beat.events) {
        if (!event.side || !event.amount || (event.kind !== "damage" && event.kind !== "healing")) continue;
        const selector = event.side === viewer ? '[data-health="me"]' : '[data-health="foe"]';
        const anchor = table?.querySelector(selector)?.querySelector<HTMLElement>(".chronicle-float-anchor");
        const delta = event.kind === "damage" ? -event.amount : event.amount;
        spawnLifeFloat(anchor, delta);
      }
    };
    const land = (scene: Active) => {
      if (scene.impacted || scene.controller.signal.aborted || active.current !== scene || document.hidden || !scene.until) return;
      scene.impacted = true;
      const renewal = scene.impact.find(note => note.cue === "duel-renew")?.delay;
      if (renewal) {
        const timer = window.setTimeout(() => showHealth(scene.beat), renewal);
        scene.controller.signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
      } else showHealth(scene.beat);
      playScore(scene.impact, scene.controller.signal);
      if (!scene.beat.followThrough) reactToTechnique(scene.beat, viewer, zones.current, scene.controller.signal);
      setPlaying(value => value ? { ...value, phase: "impact" } : value);
    };
    const timer = window.setInterval(() => {
      const now = performance.now();
      const current = active.current;
      if (current && now < current.until) {
        if (now >= current.contactAt) land(current);
        if (!current.settled && now >= current.contactAt + 590) {
          current.settled = true;
          setPlaying(value => value ? { ...value, phase: "settle" } : value);
        }
        return;
      }
      if (current) onReadout(health.release(current.beat));
      if (current && current.until > 0 && now - current.until < 500) current.finishSound?.();
      current?.controller.abort();
      if (current?.beat.winner) onComplete(current.beat.winner);
      active.current = null;
      const beat = queue.take();
      if (!beat) { if (current) setPlaying(null); return; }
      const contact = contacts.get(beat);
      contacts.delete(beat);
      if (beat.terminalOnly) {
        contact?.cancel();
        onHeadline(null);
        if (beat.winner) onComplete(beat.winner);
        setPlaying(null);
        return;
      }
      const lite = !motionAllowed();
      const timing = chronicleBeatTiming(beat, queue.length, lite);
      const controller = new AbortController();
      const score = beatScore(beat, viewer, lite);
      const stage = mat.current?.parentElement;
      // A resize can delay the first paint longer than a whole placement.
      // Give that frame a bounded wait, then measure the full motion from
      // its actual start. Explicit cancellation still sets the deadline to 0.
      const waitForFrame = !lite && stage;
      const until = now + (waitForFrame ? Math.max(2_000, timing.duration) : timing.duration);
      active.current = { controller, beat, start: now, contactAt: lite ? now : stage ? Infinity : now + timing.contact, until, impacted: lite, settled: false, impact: score.impact };
      if (lite) showHealth(beat);
      primeScore(score.impact);
      // In compact mode keep only the decisive result when there is
      // no time to separate an intervention and the following blow.
      if ((lite || timing.compact) && score.impact.length > 1 && score.impact.some(n => n.response)) {
        active.current.impact = score.impact.filter(n => !n.response);
      }
      playScore(lite ? active.current.impact : score.cast, controller.signal);
      // A set only moves a card back. Never mount the public effect panels,
      // source sigils or a portrait for a private face-down placement.
      if (beat.tone === "set") onHeadline(null);
      setPlaying(beat.tone === "set" ? null : { beat, ...geometry(beat), contact: timing.contact, remaining: queue.length, phase: lite ? "impact" : "reveal" });
      const from = origins.current.get(beat.event.id);
      origins.current.delete(beat.event.id);
      // Leave a stationary silhouette for the duration of the reduced-motion result.
      if (lite && stage && contact) controller.signal.addEventListener("abort", contact.cancel, { once: true });
      else if (!stage) contact?.cancel();
      if (waitForFrame) {
        const cancel = () => contact?.cancel();
        controller.signal.addEventListener("abort", cancel, { once: true });
        const frame = requestAnimationFrame(() => {
          const scene = active.current;
          if (!scene || controller.signal.aborted || scene.until === 0) return;
          const table = stage.closest<HTMLElement>(".chronicle-table");
          const enhance = table && !table.dataset.response && !timing.compact && (beat.gesture || beat.arrivals?.length === 1);
          if (enhance && cinema.current === null) {
            try {
              cinema.current = createChronicleCinema(table);
            } catch {
              // Some browser policies throw when requesting a graphics context.
              cinema.current = undefined;
            }
          }
          // A busy frame before the first paint must not consume the hold.
          scene.start = performance.now();
          scene.until = scene.start + timing.duration;
          const launch = () => {
            if (controller.signal.aborted || active.current !== scene || document.hidden) return;
            controller.signal.removeEventListener("abort", cancel);
            const start = beat.followThrough ? performance.now() : scene.start;
            const contactDelay = beat.followThrough ? CHRONICLE_EFFECT_IMPACT_MS : timing.contact;
            const delay = contact?.launch(controller.signal, contactDelay) ?? contactDelay;
            scene.contactAt = start + delay;
            // Keep a late response timer or a longer clip from truncating a defeat.
            if (contact && !beat.pending && beat.events.some(e => e.kind === "card-destroyed"))
              scene.until = Math.max(scene.until, scene.contactAt + MAX_SHATTER_MS);
            const hit = window.setTimeout(() => land(scene), Math.max(0, scene.contactAt - performance.now()));
            controller.signal.addEventListener("abort", () => window.clearTimeout(hit), { once: true });
          };
          if (beat.followThrough && contact && !timing.compact) {
            scene.impact = score.impact.filter(note => !note.response);
            const answer = window.setTimeout(() => {
              if (controller.signal.aborted || active.current !== scene || document.hidden) return;
              playScore(score.impact.filter(note => note.response), controller.signal);
              reactToTechnique(beat, viewer, zones.current, controller.signal);
              setPlaying(value => value?.beat === beat ? { ...value, phase: "answer" } : value);
              launch();
            }, timing.contact);
            controller.signal.addEventListener("abort", () => window.clearTimeout(answer), { once: true });
          } else launch();
          const arrival = playChronicleScene(stage, beat, timing, viewer, zones.current, from, controller.signal, lastBack(turns.current.get(beat)));
          scene.finishSound = arrival?.landSound;
          if (enhance) cinema.current?.play(beat, timing, () => geometry(beat), scene.start, controller.signal, arrival?.preview);
        });
        controller.signal.addEventListener("abort", () => cancelAnimationFrame(frame), { once: true });
      }
    }, 40);
    return () => {
      window.clearInterval(timer);
      observer?.disconnect();
      window.cancelAnimationFrame(geometryFrame);
      window.removeEventListener("resize", scheduleGeometry);
      window.removeEventListener("scroll", scheduleGeometry, true);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [queue, mat, zones, viewer, onComplete, contacts, health, onReadout, onHeadline]);

  const stage = mat.current?.parentElement;
  const table = stage?.closest(".chronicle-table");
  const callout = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = callout.current;
    if (!playing || !panel || !stage || !table) return;
    if (!playing.beat.gesture && playing.beat.tone !== "strike" && playing.beat.tone !== "break") return;
    // A counter can land on the caster, and a sweep can hit both rows.
    // Fit the actual translated copy around the public results before paint.
    const bounds = table.getBoundingClientRect();
    const rect = stage.getBoundingClientRect();
    const scale = rect.width / stage.offsetWidth || 1;
    const w = panel.offsetWidth, h = panel.offsetHeight;
    const top = Math.max(6, -rect.top / scale + 6);
    const bottom = Math.max(top, (Math.min(innerHeight, rect.bottom) - rect.top) / scale - h - 6);
    const positions = [6, Math.max(6, stage.clientWidth - w - 6)];
    if (playing.calloutRight) positions.reverse();
    const zones = [...playing.targets, ...(playing.source ? [playing.source] : [])];
    const obscured = playing.targets.filter(t => t.motif === "shatter");
    const rows = [top, bottom, (top + bottom) / 2];
    if (obscured.length > 1) {
      // When both ranks break, the gap between them can be the only
      // safe strip. Measure after the result ribbon has been condensed.
      const ys = obscured.map(t => t.y - (rect.top - bounds.top) / scale);
      const gap = (Math.min(...ys) + Math.max(...ys) - h) / 2;
      rows.push(Math.max(top, Math.min(bottom, gap)));
      positions.push(Math.max(6, (stage.clientWidth - w) / 2));
    }
    let best = Infinity;
    for (const y of rows) {
      for (const x of positions) {
        let score = 0;
        for (const zone of zones) {
          const px = zone.x - (rect.left - bounds.left) / scale;
          const py = zone.y - (rect.top - bounds.top) / scale;
          const dx = Math.max(0, x - px, px - x - w);
          const dy = Math.max(0, y - py, py - y - h);
          const loss = "motif" in zone && zone.motif === "shatter";
          const radius = Math.max(52, zone.height * (loss ? .96 : .6));
          score += Math.max(0, radius - Math.hypot(dx, dy)) * (zone === playing.source ? 1 : 5);
        }
        if (score >= best) continue;
        best = score;
        Object.assign(panel.style, { inset: y + "px auto auto " + x + "px" });
      }
    }
  }, [playing, stage, table]);
  if (!playing || !stage || !table) return null;
  const { beat, source, targets, phase } = playing;
  const intervention = phase === "answer" ? chronicleInterventionCopy(beat) : undefined;
  const multiBreak = targets.filter(t => t.motif === "shatter").length > 1;
  const pointStyle = (point: Point) => ({ left: point.x, top: point.y, "--target-w": `${point.width}px`, "--target-h": `${point.height}px` } as CSSProperties);
  const attributes = {
    className: `chronicle-effect-stage ${beat.tone} ${beat.motif}${playing.calloutRight ? " callout-right" : ""}`,
    style: { "--chronicle-hit": playing.contact + "ms" } as CSSProperties,
    "data-phase": phase, "data-gesture": beat.gesture, "data-clear": multiBreak || undefined,
    "data-pending": beat.pending || undefined, "data-arrival": beat.arrivals?.length || undefined,
  };
  return <>
    {createPortal(<div {...attributes} key={beat.id}>
    <div className="chronicle-effect-paths" aria-hidden="true">
      {source ? <span className={`chronicle-effect-source${source.figure ? " on-figure" : ""}`} style={pointStyle(source)}><i />{beat.gesture && <span className="chronicle-cast-seal" />}</span> : null}
      {(phase === "impact" || phase === "settle") ? targets.map((target, index) => <span key={index} data-row={target.row} data-result={target.label} className={`chronicle-effect-target ${target.motif}${target.figure ? " on-figure" : ""}`} style={{ ...pointStyle(target), "--wave-delay": `${Math.min(index * 55, 240)}ms` } as CSSProperties}>
        {target.motif !== "shatter" && <><svg className="chronicle-effect-sigil" viewBox="0 0 120 120">
          <circle className="sigil-outer" cx="60" cy="60" r="55" />
          <circle className="sigil-inner" cx="60" cy="60" r="44" />
          <path d="M60 7 L106 33 L106 87 L60 113 L14 87 L14 33 Z M60 16 L98 82 L22 82 Z" />
        </svg>
        <i /><i /><i />
        {beat.gesture && !beat.pending && <span className="chronicle-result-bloom">{Array.from({ length: 6 }, (_, i) => <u key={i} style={{ "--ray": i } as CSSProperties} />)}</span>}
        </>}
        {target.row !== "health" && (target.motif !== "shatter" || !multiBreak) && <b>{target.label}</b>}
      </span>) : null}
      {source && targets.length && !multiBreak && (beat.tone !== "strike" || beat.pending) ? <svg className="chronicle-effect-links" width="100%" height="100%">
        {targets.map((target, index) => {
          const reflect = beat.gesture === "reflect" && target.row === "health";
          const from = reflect ? targets.find(item => item.row === "monster") ?? source : source;
          const curve = (bend: number) => `M ${from.x} ${from.y} Q ${(from.x + target.x) / 2 + bend} ${(from.y + target.y) / 2} ${target.x} ${target.y}`;
          const path = curve(reflect ? -100 : 45);
          return <g key={index} className={reflect ? "reflected" : undefined}>
            <path className="effect-link-halo" pathLength="1" d={path} />
            <path className="effect-link-core" pathLength="1" d={path} />
            {beat.tone === "snare" && !reflect && <path className="effect-link-thread" pathLength="1" d={curve(-45)} />}
          </g>;
        })}
      </svg> : null}
    </div>
    </div>, table)}
    {createPortal(<div {...attributes} key={beat.id} data-beat={beat.id}>
    <div ref={callout} className="chronicle-effect-callout" role="status" aria-live="polite" aria-atomic="true">
      {beat.card ? <div className="chronicle-effect-card" aria-hidden="true"><ChronicleCardView card={beat.card} compact /></div> : null}
      <div className="chronicle-effect-copy">
        <span className="chronicle-effect-kicker">{beat.title} <i>· {beat.actor}</i></span>
        <strong>{beat.card?.name ?? beat.title}</strong>
        {beat.explanation ? <p>{beat.explanation}</p> : null}
        <div className="chronicle-effect-result"><b>{intervention ? "SNARE" : beat.pending ? "RESPONSE OPEN" : "RESULT"}</b><span>{intervention ?? chronicleImpactCopy(beat)}</span></div>
        {playing.remaining ? <small>{playing.remaining} more action{playing.remaining === 1 ? "" : "s"} · Full recap in Last effect</small> : null}
      </div>
    </div>
    </div>, stage)}
  </>;
}
