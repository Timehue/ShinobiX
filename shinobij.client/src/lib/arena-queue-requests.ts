/**
 * One status read at a time. An action supersedes even a status response
 * already buffered by the browser. Its signal stays cancelled after the
 * action has finished and a fresh poll has begun.
 */
export class ArenaQueueRequests {
    private poll: AbortController | null = null;
    private acting = false;

    beginPoll(): AbortSignal | null {
        if (this.acting || this.poll) return null;
        this.poll = new AbortController();
        return this.poll.signal;
    }

    finishPoll(signal: AbortSignal): boolean {
        if (signal !== this.poll?.signal) return false;
        this.poll = null;
        return true;
    }

    cancelPoll(): void {
        const old = this.poll;
        this.poll = null;
        old?.abort();
    }

    beginAction(): boolean {
        if (this.acting) return false;
        this.acting = true;
        this.cancelPoll();
        return true;
    }

    finishAction(): void {
        this.acting = false;
    }
}
