import type { CoastExpeditionRunView } from '../../lib/coast-expedition-api';

/** A member can signal while the leader is still walking to the same
 * checkpoint. This panel never owns the buttons that spend or move on. */
export function CoastAdvice({ run, me, busy, send }: {
    run: CoastExpeditionRunView; me: string; busy: boolean;
    send: (option: string, prior: string) => void;
}) {
    const advice = run.advice;
    if (!advice) return null;
    const options: { id: string; name: string }[] = advice.decision === 'route' ? run.routes ?? []
        : advice.decision === 'shrine' ? [...run.shrine?.offers ?? [], { id: 'favour', name: 'School favour' }]
        : advice.decision === 'freight' ? [{ id: 'direct', name: 'Straight through' }, { id: 'detour', name: 'Back road' }]
        : [{ id: 'continue', name: 'Go on' }, { id: 'rest', name: 'Heal first' }, ...run.trial ? [] : [{ id: 'bank', name: 'Bank' }]];
    const choices = options.filter(option => advice.allowed?.includes(option.id) ?? true);
    const prior = advice.picks.find(p => p.slug === me)?.option ?? '';
    return <section className="cr-advice" aria-label="Party suggestions">
        <h4>Party suggestions</h4>
        <p className="hint">Signal a preference. The leader makes the call.</p>
        <div>{choices.map(({ id, name }) => <button type="button" key={id} disabled={busy} aria-pressed={prior === id}
            onClick={() => send(prior === id ? '' : id, prior)}>{name}</button>)}</div>
        <p role="status">{run.members.map(member => {
            const choice = advice.picks.find(p => p.slug === member.slug);
            const name = choices.find(o => o.id === choice?.option)?.name;
            return name && <span key={member.slug}><b>{member.slug === me ? 'You' : member.displayName}</b> · {name}</span>;
        })}</p>
    </section>;
}
