import { COMPACT_CHECKPOINT_WATCH, type CompactWorldCase } from '../../../../shared/compact-world';
import type { CompactEnding } from '../../../../shared/compact-story';
import type { Action } from './compact-client';

export function CompactDispatch({ board, ending, here, busy, act }: {
    board: CompactWorldCase; ending: CompactEnding; here: boolean; busy: boolean; act: (action: Action) => void;
}) {
    const note = COMPACT_CHECKPOINT_WATCH[board.ruler];
    const read = board.rivalTip;
    if (read === 'ally') return <p>Ritsu left the service entrance unlatched.</p>;
    if (read === 'truce') return <p>Ritsu told you when the front patrol changes. Go in on the handover.</p>;
    if (read === 'checked') return <p>{note.tell}</p>;
    return <div className="compact-dispatch">
        <p>{read === 'bait' ? note.bait : ending === 'enemy' ? 'There’s a dispatch at the toll beam in Ritsu’s handwriting.'
            : 'Ritsu left a dispatch at the Northroad Saddle toll beam.'}</p>
        {here ? <button disabled={busy} onClick={() => act({ type: 'world-rival', ...(read ? { verify: true } : {}) })}>
            {read === 'bait' ? 'Compare the duty register' : 'Read Ritsu’s dispatch'}</button> : null}
    </div>;
}
