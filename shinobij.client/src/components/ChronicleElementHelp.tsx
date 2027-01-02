import { useState } from "react";
import {
  CHRONICLE_ELEMENT_ADVANTAGE,
  CHRONICLE_ELEMENT_BATTLE_BONUS,
  CHRONICLE_FIELD_DEFINITIONS,
  type ChronicleElement,
  type ChronicleFieldId,
} from "../../../shared/chronicle-duel";
import { Modal } from "./ui/Modal";

const [FIRST_FIELD] = CHRONICLE_FIELD_DEFINITIONS;

function ElementName({ element }: { element: ChronicleElement }) {
  return (
    <span className="chronicle-element-name">
      <img src={`/ui/icon-96/element${element}.webp`} width="26" height="26" alt="" />
      {element}
    </span>
  );
}

/** The element rules, read from the same constants the duel engine resolves with. */
export function ChronicleElementGuide({ activeFieldId }: { activeFieldId?: ChronicleFieldId }) {
  const active = CHRONICLE_FIELD_DEFINITIONS.find((field) => field.id === activeFieldId);
  const wheel = Object.entries(CHRONICLE_ELEMENT_ADVANTAGE) as Array<[ChronicleElement, ChronicleElement]>;
  return (
    <>
      <p className="chronicle-element-now">
        <strong>Right now: </strong>
        {active
          ? `${active.name} is active. ${active.boostElement} Monsters have +${active.attackBonus} ATK and ${active.penaltyElement} Monsters have ${active.attackPenalty} ATK. The element wheel is off.`
          : `No Field Card is active, so the element wheel is on.`}
      </p>
      <section>
        <h3>Element wheel</h3>
        <ul>
          {wheel.map(([element, beaten]) => (
            <li key={element}>
              <ElementName element={element} /> <span>beats</span> <ElementName element={beaten} />
            </li>
          ))}
        </ul>
        <p>
          When two Monsters battle, the one with the winning element gets +{CHRONICLE_ELEMENT_BATTLE_BONUS} for
          that battle. The bonus goes to ATK in Attack Position and to DEF in Defense Position. The other
          Monster loses nothing. Any other pairing gives no bonus.
        </p>
      </section>
      <section>
        <h3>Field Cards</h3>
        <ul>
          {CHRONICLE_FIELD_DEFINITIONS.map((field) => (
            <li key={field.id} className={field.id === active?.id ? "active" : undefined}>
              <b>{field.name}</b>
              <span>{field.boostElement} +{field.attackBonus} ATK</span>
              <span>{field.penaltyElement} {field.attackPenalty} ATK</span>
            </li>
          ))}
        </ul>
        <p>
          A Field Card changes ATK for both players while it is active. DEF stays the same. It replaces the
          element wheel, so the +{CHRONICLE_ELEMENT_BATTLE_BONUS} and the +{FIRST_FIELD.attackBonus} never add together.
        </p>
      </section>
    </>
  );
}

/** The ? on the duel's field strip. */
export function ChronicleElementHelp({ activeFieldId }: { activeFieldId?: ChronicleFieldId }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="chronicle-element-help"
        aria-label="How elements work"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <span aria-hidden="true">?</span>
      </button>
      {open ? (
        <Modal open onClose={() => setOpen(false)} title="How elements work" className="chronicle-element-modal">
          <ChronicleElementGuide activeFieldId={activeFieldId} />
        </Modal>
      ) : null}
    </>
  );
}
