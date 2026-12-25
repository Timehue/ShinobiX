import { Suspense, type ComponentProps } from "react";
import { lazyWithRetry } from "../lib/lazyWithRetry";
import { loadShowdownBattle } from "../lib/showdown-entry";
import { LoadingState } from "./ui/LoadingState";

const Field = lazyWithRetry(() => loadShowdownBattle().then(m => ({ default: m.PetShowdownBattle })));

/** Keep the live room and its recovery logic mounted while a cold field loads. */
export function PetShowdownBattle(props: ComponentProps<typeof Field>) {
    return (
        <Suspense fallback={<LoadingState>Taking the field…</LoadingState>}>
            <Field {...props} />
        </Suspense>
    );
}
