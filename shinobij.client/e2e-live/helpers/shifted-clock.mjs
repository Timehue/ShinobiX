/**
 * Preloaded into a test server (`node --import`) to run it at another time of
 * day: TEST_CLOCK_START is the time its clock shows as it starts. Only Date
 * moves; timers are the real ones.
 */
const start = Number(process.env.TEST_CLOCK_START);
if (!Number.isFinite(start)) throw new Error('TEST_CLOCK_START must be a time in milliseconds.');
const RealDate = Date, offset = start - RealDate.now();
globalThis.Date = class extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(RealDate.now() + offset); }
    static now() { return RealDate.now() + offset; }
};
