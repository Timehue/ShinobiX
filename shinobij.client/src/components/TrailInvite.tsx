import { GameArtIcon } from './GameArtIcon';
import './underground/expedition-ui.css';
import './seal-relay.css';

export function TrailInvite({ value, change, dungeon }: {
    value: string; change: (code: string) => void; dungeon?: boolean;
}) {
    return <details className="expedition-ui expedition-drawer seal-relay trail-invite" onToggle={event => {
        if (!event.currentTarget.open) change('');
    }}>
        <summary><GameArtIcon kind="clanRoster" size={25} />Explore together · 2–3 players</summary>
        <p>One player enters first and creates a seal relay. Teammates enter the code here, then {dungeon ? 'choose the same element' : 'enter the standard shrine'}. Each spends one key.</p>
        <label>Party code <input value={value} autoComplete="off" spellCheck={false} maxLength={12}
            placeholder="12 characters" onChange={e => change(e.target.value.trim().toLowerCase())} /></label>
        {value && <button type="button" onClick={() => change('')}>Clear</button>}
    </details>;
}
