/** Keep the painted launch mark in place while the saved route is unknown. */
export function SessionRestoreView({ account }: { account?: string | null }) {
    return (
        <section className="session-restore">
            <h1>
                <img src="/landing/logo-small.webp?v=20261211-regrade" alt="Shinobi Journey" width="360" height="199" />
            </h1>
            <div role="status" aria-live="polite">
                <strong>Restoring <bdi>{account || "your session"}</bdi>…</strong>
                <p>Reconnecting to your save.</p>
            </div>
        </section>
    );
}
