import type { Character } from '../types/character';
import { useState } from 'react';
import { KeeperRecord } from './FurnaceCircuit';
import { HeronRecord } from './BellShrine';
import { AbbotRecord } from './GaleMonastery';
import { MasonRecord } from './MasonVault';
import { LynxRecord } from './StormTemple';
import { expeditionSeals } from '../../../shared/expedition-seals';
import { equippedEmblem, wearEmblem } from '../lib/trail-invite';
import { GameArtIcon } from './GameArtIcon';
import './underground-journal.css';

type History = Pick<Character, 'name' | 'hollowGateWardenKills' | 'hollowGateDeepestFloor' | 'redeemedDungeonRuns' | 'hollowGateDepthMilestones'>;

export function UndergroundJournal({ character }: { character: History }) {
    const [selected, setSelected] = useState(() => equippedEmblem(character.name));
    const [record, setRecord] = useState<{ name: string; keeper: boolean; heron: boolean; abbot: boolean; mason: boolean; lynx: boolean } | null>(null);
    const [failed, setFailed] = useState(false);
    async function loadDiscoveries() {
        const name = character.name;
        setFailed(false);
        try {
            const res = await fetch('/api/dungeon/step', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'journal', playerName: name }) });
            if (!res.ok) throw new Error();
            const entries = await res.json();
            setRecord({ name, keeper: entries.keeper === true, heron: entries.heron === true, abbot: entries.abbot === true, mason: entries.mason === true, lynx: entries.lynx === true });
        } catch { setFailed(true); }
    }
    const wardens = character.hollowGateWardenKills ?? 0;
    const depth = character.hollowGateDeepestFloor ?? 0;
    const milestones = new Set(character.hollowGateDepthMilestones ?? []);
    const seals = expeditionSeals(character);
    const current = seals[selected];
    const title = current && current.count >= current.target ? current.name : '';
    const earned = seals.filter(s => s.count >= s.target).length;
    return <details className="underground-journal expedition-drawer" onToggle={e => { if (e.currentTarget.open) void loadDiscoveries(); }}>
        <summary><GameArtIcon kind="scroll" size={25} />Expedition journal · {earned}/{seals.length} seals{title && ' · ' + title}</summary>
        <p>Deepest floor · {depth || 'Unrecorded'} &nbsp; Wardens defeated · {wardens}</p>
        {milestones.size > 0 && <p>Depth milestones · {[...milestones].sort((a,b) => a - b).join(' · ')}</p>}
        <p>Equip a seal to show your title to the party. Your choice is saved on this device.</p>
        <ol>{seals.map((s, index) => <li key={s.name} data-earned={s.count >= s.target}>
            <img src={'/underground/seal-' + s.sign + '-v1.webp'} alt="" width={40} height={40} loading="lazy" />
            <strong>{s.name}</strong>
            <span>{s.goal}</span>
            <b>{s.count >= s.target ? <button type="button" aria-pressed={selected === index} onClick={() => {
                const next = selected === index ? -1 : index;
                setSelected(next);
                wearEmblem(character.name, next);
            }}>{selected === index ? 'Remove' : 'Equip'}</button> : Math.min(s.count, s.target) + ' / ' + s.target}</b>
        </li>)}</ol>
        {failed ? <p>Discoveries unavailable. Reopen the journal to retry.</p>
            : record?.name === character.name && <>
                {record.keeper ? <KeeperRecord /> : <p>Missing illustration · In the Fire Gate Hall, look for a fox in the soot.</p>}
                {record.heron ? <HeronRecord /> : <p>Missing illustration · In the Water Gate Hall, listen for a submerged bell.</p>}
                {record.abbot ? <AbbotRecord /> : <p>Missing illustration · In the Wind Gate Hall, look for the torn pennant.</p>}
                {record.mason ? <MasonRecord /> : <p>Missing illustration · In the Earth Gate Hall, follow the grooves to the bronze plate.</p>}
                {record.lynx ? <LynxRecord /> : <p>Missing illustration · In the Lightning Gate Hall, inspect the silent drums.</p>}
            </>}
    </details>;
}
