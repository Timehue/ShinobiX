import { useState } from 'react';

// Keep the player's editable route separate from the proof sent on completion.
// Each board decides which moves are legal and how to encode its submission.
export function useTrial<Step, Mark = number>(send: (steps: Step[]) => Promise<string | undefined>) {
    const [steps, setSteps] = useState<Step[]>([]);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState('');
    const [hinted, setHinted] = useState<Mark>();
    const guide = (text: string, mark?: Mark) => {
        setNotice(text);
        setHinted(mark);
    };
    const revise = (next: Step[], text = '') => {
        setSteps(next);
        guide(text);
    };
    const submit = async () => {
        setBusy(true);
        try { guide(await send(steps) ?? ''); } finally { setBusy(false); }
    };
    const undo = (reset = false) => revise(reset ? [] : steps.slice(0, -1));
    return { steps, busy, notice, hinted, guide, revise, submit, undo };
}
