import { useId } from 'react';
import { schematicOdds, type SchematicKind, type SchematicSelection, type SchematicTier } from '../../../shared/schematic-roll';
import './schematic-parts.css';

const percent = (value: number) => `${Number(value.toFixed(1))}%`;

export function SchematicOdds({ tier, kind, ...selection }: { tier: SchematicTier; kind: SchematicKind } & SchematicSelection) {
    const lines = schematicOdds(tier, kind, selection);
    const table = (group: 'effect' | 'number', caption: string) => {
        const rows = lines.filter(line => line.group === group);
        return rows.length > 0 && (
            <table>
                <caption>{caption}</caption>
                <thead className="ui-sr-only"><tr><th>Roll</th><th>Result</th><th>Chance</th></tr></thead>
                <tbody>{rows.map(line => <tr key={line.label}><th scope="row">{line.label}</th><td>{line.detail}</td><td>{percent(line.percent)}</td></tr>)}</tbody>
            </table>
        );
    };
    const effects = lines.filter(line => line.group === 'effect').length;
    return (
        <div className="schematic-odds">
            {table('effect', effects === 1 ? 'Guaranteed effect' : 'One of these effects')}
            {table('number', effects ? 'And all of these' : 'All of these')}
            <p>Effect chances apply to the effect itself. Each value within a range is equally likely.</p>
        </div>
    );
}

export type SchematicChoiceOption = { value: string; label: string; note?: string };

/** One pick from a short list, drawn as ink tags. Native radios keep the keyboard and screen reader behavior. */
export function SchematicChoice({ legend, hint, options, value, onChange, disabled }: {
    legend: string; hint?: string; options: readonly SchematicChoiceOption[]; value: string; onChange: (value: string) => void; disabled?: boolean;
}) {
    const name = useId();
    return (
        <fieldset className="schematic-choice" disabled={disabled}>
            <legend>{legend}{hint && <span> {hint}</span>}</legend>
            <div>{options.map(option => (
                <label key={option.value}>
                    <input type="radio" name={name} value={option.value} checked={option.value === value} onChange={() => onChange(option.value)} />
                    <span>{option.label}{option.note && <b> {option.note}</b>}</span>
                </label>
            ))}</div>
        </fieldset>
    );
}
