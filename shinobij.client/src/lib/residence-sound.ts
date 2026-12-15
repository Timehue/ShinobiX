import { getAudioVolume, isAudioMuted, subscribeAudioMute } from "./pet-music";
import { isAudioBackgrounded, subscribeAudioLifecycle } from "./audio-lifecycle";

/** The courtyard soundscape is opt-in and follows the game mixer. */
export function courtyardSound(rain: boolean) {
    if (typeof AudioContext === "undefined") return;
    let ctx: AudioContext;
    try { ctx = new AudioContext(); } catch { return; }
    const output = ctx.createGain();
    output.gain.value = 0;
    output.connect(ctx.destination);
    const bed = ctx.createBuffer(1, ctx.sampleRate * 5, ctx.sampleRate);
    const samples = bed.getChannelData(0);
    let hiss = 0;
    for (let i = 0; i < samples.length; i++) {
        hiss = hiss * .94 + (Math.random() * 2 - 1) * .06;
        samples[i] = hiss * (rain ? .12 : .065) * (1 + .23 * Math.sin(i / samples.length * Math.PI * 6));
    }
    const water = ctx.createBufferSource();
    water.buffer = bed;
    water.loop = true;
    water.connect(output);
    water.start();
    function bell() {
        const frequency = [523.25, 659.25, 783.99, 880, 987.77][Math.floor(Math.random() * 5)];
        const time = ctx.currentTime;
        for (const partial of [1, 2.02, 3.15]) {
            const tone = ctx.createOscillator();
            const envelope = ctx.createGain();
            tone.frequency.value = frequency * partial;
            envelope.gain.setValueAtTime(.00001, time);
            envelope.gain.exponentialRampToValueAtTime(.023 / (partial * partial), time + .035);
            envelope.gain.exponentialRampToValueAtTime(.00001, time + 3.6);
            tone.connect(envelope).connect(output);
            tone.start(time);
            tone.stop(time + 4);
        }
    }
    function sync() {
        const silent = isAudioMuted() || isAudioBackgrounded() || getAudioVolume() === 0;
        output.gain.value = silent ? 0 : getAudioVolume();
        if (silent) void ctx.suspend().catch(() => {});
        else if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    }
    const unsubscribeMute = subscribeAudioMute(sync);
    const unsubscribePage = subscribeAudioLifecycle(sync);
    // Safari may require a gesture in this document before playback can resume.
    document.addEventListener("pointerdown", sync);
    document.addEventListener("keydown", sync);
    sync();
    bell();
    const timer = window.setInterval(() => { if (ctx.state === "running" && output.gain.value) bell(); }, 11700);
    return () => {
        clearInterval(timer);
        unsubscribeMute();
        unsubscribePage();
        document.removeEventListener("pointerdown", sync);
        document.removeEventListener("keydown", sync);
        void ctx.close().catch(() => {});
    };
}
