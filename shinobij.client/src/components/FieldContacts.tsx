import { useMemo, useRef, useState } from "react";
import { sectorName } from "../../../shared/sector-geo";
import { nearestRoadSage, type FieldContact } from "../lib/world-contacts";
import type { Character } from "../types/character";
import type { Wanderer } from "../lib/wanderers";
import { Modal } from "./ui/Modal";
import "./FieldContacts.css";

type Destination = Pick<FieldContact, "sector" | "topic"> & { name: string; w?: Wanderer; walk?: () => void };

export function FindPeople({ contacts = [], errands, current, travel, engage, nameAt = sectorName, errand }: {
    engage?: (w: Wanderer) => void;
    errand?: { origin: number; character: Character };
    contacts?: FieldContact[]; nameAt?: (sector: number) => string | undefined; errands: Destination[]; current: number | null; travel: (sector: number) => void;
}) {
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const origin = errand?.origin;
    const { wandererCooldowns, wandererMoves } = errand?.character ?? {};
    const sage = useMemo(() => open && origin ? nearestRoadSage(origin, { wandererCooldowns, wandererMoves }) : null,
        [open, origin, wandererCooldowns, wandererMoves]);
    const places: Destination[] = [...errands, ...(sage ? [sage] : []), ...contacts.map(({ w, sector, topic }) => ({ w, name: w.name, sector, topic }))];
    if (!places.length && !errand) return null;
    places.sort((a, b) => Number(b.sector === current) - Number(a.sector === current));
    return <>
        <button ref={trigger} type="button" className="field-contacts-open" onClick={() => setOpen(true)}>Find people</button>
        <Modal open={open} returnFocusRef={trigger} onClose={() => setOpen(false)} title="Find people" className="field-contacts-dialog" size="md">
            <div className="field-contacts">
                {errand && !sage && <p>The road sages are away. The Errand Clerk can take your errand.</p>}
                {places.map(({ sector, name, topic, w, walk }) =>
                    <button key={sector + name + topic} type="button" onClick={() => {
                        setOpen(false);
                        if (walk) walk();
                        else if (sector === current && w && engage) engage(w);
                        else travel(sector);
                    }}>
                        <span><strong>{name}</strong><small>{topic}</small></span>
                        <span>{nameAt(sector)} ({sector})<small>{sector !== current ? (walk ? "Travel and walk" : "Travel here") : walk ? "Walk here" : w && engage ? "Talk here" : "Return to sector"}&nbsp;→</small></span>
                    </button>)}
            </div>
        </Modal>
    </>;
}

export function NearbyContacts({ contacts, engage }: { contacts: FieldContact[]; engage: (w: Wanderer) => void }) {
    if (!contacts.length) return null;
    return <div className="field-contacts" role="group" aria-label="People here">
        {contacts.map(({ w, topic }) =>
            <button key={w.id} type="button" onClick={() => engage(w)}>
                <span><strong>{w.name}</strong><small>{topic}</small></span>
                <span>{w.verb === "petDuel" ? "Challenge" : "Talk"} →</span>
            </button>)}
    </div>;
}
