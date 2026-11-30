import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/*
 * Startup-download guards (2026-11-30 headroom pass).
 *
 * App mounts AiFightHost on every screen, so every module the host imports
 * statically is downloaded with it. The host's settle call, arena adapter and
 * raid/wanderer/presentation helpers were moved behind lib/ai-fight-host-runtime,
 * which the host loads alongside a fight: about 30 KB of minified code left the
 * startup graph.
 * One static import of any of those modules from the host puts it straight back,
 * and the build's size gate only says "too big", not why. These say why.
 */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/** Module specifiers a file imports for VALUES (type-only imports are erased). */
function valueImports(source: string): string[] {
    const found: string[] = [];
    const statement = /(?:^|[\n;])\s*(?:import|export)\s+(type\s+)?([^;'"]*?)\s*from\s*['"]([^'"]+)['"]/g;
    for (const match of source.matchAll(statement)) {
        if (match[1]) continue;
        const names = match[2].trim();
        if (names.startsWith("{")) {
            const members = names.slice(1, names.lastIndexOf("}")).split(",").map((name) => name.trim()).filter(Boolean);
            if (members.length > 0 && members.every((name) => name.startsWith("type "))) continue;
        }
        found.push(match[3]);
    }
    return found;
}

const runtime = read("./ai-fight-host-runtime.ts");
const runtimeModules = valueImports(runtime).map((specifier) => specifier.replace(/^\.\//, ""));

test("the AI fight runtime is a pure re-export list", () => {
    assert.ok(runtimeModules.length >= 8, "the runtime re-exports the host's fight-time modules");
    const code = runtime.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((line) => line.trim()).filter(Boolean);
    for (const line of code) assert.match(line, /^export \{[^}]+\} from "\.\/[\w-]+";$/, `unexpected statement: ${line}`);
});

test("AiFightHost reaches its fight-time modules only through the runtime", () => {
    const host = read("../components/AiFightHost.tsx");
    const eager = valueImports(host).map((specifier) => specifier.replace(/^\.\.\/lib\//, ""));
    for (const module of runtimeModules) {
        assert.ok(!eager.includes(module), `AiFightHost statically imports lib/${module}; read it through rt instead`);
    }
    assert.ok(!eager.includes("ai-fight-host-runtime"), "the runtime itself must be a dynamic import");
    assert.match(host, /import\("\.\.\/lib\/ai-fight-host-runtime"\)/);
    // The sign-in probe must NOT wait for the runtime. While it is pending the host
    // counts as engaged and navigation is held; a chunk load in front of it widened
    // that window enough to swallow a click made right after boot (e2e
    // activity-guidance "Legacy opens Profile Legacy", 2026-11-30).
    assert.match(host, /void resumeWorldAiFight\(originatingPlayerName\)\s*\.then\(async \(started\) => \{/);
    assert.match(host, /const generic = await resumeGenericAiFight\(originatingPlayerName\);\s*if \(!generic \|\| !requestIsCurrent\(originatingPlayerKey, requestId\)\) return;\s*await loadAiFightRuntime\(\);/,
        "the runtime loads only after the generic probe found a fight");
    assert.ok(eager.includes("ai-fight-api"), "the start and resume calls stay in the startup bundle");
    // A start sends its request at once and loads the runtime alongside it.
    assert.match(host, /Promise\.all\(\[startAiFight\(\{[\s\S]*?\}\), loadAiFightRuntime\(\)\]\)\s*\.then\(\(\[started\]\) => \{/);
    // Every other path that reads `rt` awaits the load first.
    const probe = host.slice(host.indexOf("void resumeWorldAiFight("), host.indexOf("return onAiFightRequest("));
    const worldBranch = probe.slice(probe.indexOf("// The probe found a World handoff"));
    assert.match(worldBranch, /^\/\/ The probe found a World handoff[^\n]*\s*await loadAiFightRuntime\(\);\s*if \(!requestIsCurrent\(originatingPlayerKey, requestId\)\) return;/);
    assert.equal((probe.slice(0, probe.indexOf("await loadAiFightRuntime();")).match(/\brt\./g) ?? []).length, 0,
        "no runtime read before the probe's first load");
    // The bus listener and the recovery claim stay in the eagerly mounted host.
    assert.match(host, /return onAiFightRequest\(\(request\) => \{/);
    assert.match(host, /const recoveryPending = aiFightRecoveryPending\(/);
});

test("App loads the host with the other sealed-fight host and the PvP reward claim on demand", () => {
    const app = read("../App.tsx");
    // Since the 2026-11-29 audit the host itself is one lazy chunk with the story
    // boss host (components/fight-hosts.ts; fight-hosts-startup.test.ts keeps it
    // lazy). The runtime split above still keeps fight-time code out of that chunk.
    assert.match(app, /const AiFightHost = lazyWithRetry\(\(\) => import\("\.\/components\/fight-hosts"\)/);
    const eager = valueImports(app);
    assert.ok(!eager.includes("./components/AiFightHost"), "App must not statically import the host");
    assert.ok(!eager.includes("./lib/pvp-reward-claim"), "App must not statically import lib/pvp-reward-claim");
    assert.match(app, /import\("\.\/lib\/pvp-reward-claim"\)\.then\(\(claim\) => claim\.readPvpOwnerSaveForContinuation\(\.\.\.args\)\)/);
});
