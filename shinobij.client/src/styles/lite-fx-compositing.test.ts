/*
 * Guards for the lite-fx compositing layer (styles/lite-fx-compositing.css).
 *
 * That file drops every `backdrop-filter` on weak devices and hands a heavier
 * tint to the handful of rules whose backing was too thin to stay legible
 * without the blur. Both halves rot silently: the blanket rule stops winning if
 * the import moves, and a compensation turns into dead CSS the moment someone
 * renames the selector it targets. Neither failure is visible on a dev machine,
 * because `.lite-fx` is only applied on low-end phones and under reduced-motion.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(here, "..");
const liteFx = readFileSync(path.join(here, "lite-fx-compositing.css"), "utf8");
const mainTsx = readFileSync(path.join(srcDir, "main.tsx"), "utf8");
// The lightningcss that Vite itself loads for `build.cssMinify`, rather than
// whichever copy happens to be hoisted.
const { transform } = createRequire(fileURLToPath(import.meta.resolve("vite")))(
    "lightningcss",
) as typeof import("lightningcss");

function allCss(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
        const p = path.join(dir, entry);
        if (statSync(p).isDirectory()) allCss(p, out);
        else if (entry.endsWith(".css") && entry !== "lite-fx-compositing.css") out.push(p);
    }
    return out;
}

test("lite-fx-compositing.css is the LAST css import in main.tsx", () => {
    const imports = [...mainTsx.matchAll(/^import ['"](\.[^'"]+\.css)['"]/gm)].map((m) => m[1]);
    assert.ok(imports.length > 1, "expected several eager stylesheet imports in main.tsx");
    assert.equal(
        imports.at(-1),
        "./styles/lite-fx-compositing.css",
        "the compositing layer must be imported last so its overrides win the cascade over "
        + "veiled-steel and the adaptive-* layers. Move it back to the end of the import block.",
    );
});

test("the blanket backdrop-filter kill covers elements and both pseudo-elements", () => {
    for (const needle of ["html.lite-fx *", "*::before", "*::after"]) {
        assert.ok(liteFx.includes(needle), `blanket selector must cover ${needle}`);
    }
    assert.match(liteFx, /backdrop-filter: none !important/);
});

test("the kill outranks the shared card rules, which are (0,2,0) and !important", () => {
    // `.center-game > .card { backdrop-filter: blur(3px) !important }` (0,2,0) beat
    // the plain `html.lite-fx *` (0,1,1) on 17 of 31 screens. A selector with at
    // least four `.lite-fx` classes outranks it and any three-class rule.
    const built = transform({
        filename: "lite-fx-compositing.css", code: Buffer.from(liteFx), minify: true, targets: viteCssTargets(),
    }).code.toString();
    const boosted = /html\.lite-fx\.lite-fx\.lite-fx\.lite-fx \*[^{]*\{([^}]*)\}/.exec(built);
    assert.ok(boosted, `the specificity-boosted kill is missing from the minified output:\n${built.slice(0, 600)}`);
    assert.match(boosted[1], /(^|;)backdrop-filter:none!important/);
    // The minifier rewrites `*::before` as ` :before`; accept either spelling.
    for (const pseudo of ["before", "after"]) {
        assert.match(
            built,
            new RegExp(`html\\.lite-fx\\.lite-fx\\.lite-fx\\.lite-fx (?:\\*)?::?${pseudo}`),
            `${pseudo} pseudo-elements need the boosted kill too`,
        );
    }
});

/** build.cssTarget from vite.config.ts, encoded the way Vite's convertTargets hands it to lightningcss. */
function viteCssTargets(): Record<string, number> {
    const config = readFileSync(path.resolve(srcDir, "..", "vite.config.ts"), "utf8");
    const list = /cssTarget:\s*\[([^\]]*)\]/.exec(config);
    assert.ok(list, "vite.config.ts no longer sets build.cssTarget as an array literal; update this probe");
    const browsers: Record<string, string> = {
        chrome: "chrome", edge: "edge", firefox: "firefox", ios: "ios_saf", opera: "opera", safari: "safari",
    };
    const targets: Record<string, number> = {};
    for (const [, name, major, minor = "0"] of list[1].matchAll(/['"]([a-z]+)(\d+)(?:\.(\d+))?['"]/g)) {
        assert.ok(browsers[name], `cssTarget entry "${name}${major}" is not mapped here; add it`);
        targets[browsers[name]] = (Number(major) << 16) | (Number(minor) << 8);
    }
    assert.ok(Object.keys(targets).length > 0, "parsed no browsers out of build.cssTarget");
    return targets;
}

test("the production CSS build ships the kill to Chromium and Firefox AND to Safari", () => {
    // Assert on what the minifier emits, not on the source text. The source used
    // to spell out both properties and the build kept only the prefixed one, so
    // Chrome never received this rule (2026-08-25 to 2026-09-10).
    const targets = viteCssTargets();
    const built = transform({
        filename: "lite-fx-compositing.css", code: Buffer.from(liteFx), minify: true, targets,
    }).code.toString();
    const blanket = /html\.lite-fx,html\.lite-fx \*[^{]*\{([^}]*)\}/.exec(built);
    assert.ok(blanket, `the blanket rule is missing from the minified output:\n${built.slice(0, 400)}`);
    assert.match(
        blanket[1],
        /(^|;)backdrop-filter:none!important/,
        "Chromium and Firefox read only the standard property",
    );
    // Safari reads the unprefixed property from 18 on. While the build still
    // targets an older Safari, the build has to supply the prefix, because the
    // source must not (see scripts/lib/css-prefix-collapse.mjs).
    const oldestSafari = Math.min(targets.safari ?? Infinity, targets.ios_saf ?? Infinity);
    if (oldestSafari < 18 << 16) {
        assert.match(
            blanket[1],
            /-webkit-backdrop-filter:none!important/,
            "Safari 17 reads only -webkit-backdrop-filter, and iOS is exactly where lite-fx matters",
        );
    }
});

const minimum = new Map<string, number>([
    [".creator-card", 0.88], [".admin-subpanel", 0.88], [".inventory-card", 0.88],
    [".profile-card", 0.88], [".cinematic-card", 0.88], [".technique-filter-panel", 0.88],
    [".technique-selected-panel", 0.88], [".admin-panel-heading", 0.88], [".ai-preset-card", 0.88],
    [".landing-cta--ghost", 0.74],
    [".chronicle-card__header", 0.42],
]);

test("every selector lite-fx compensates still exists in the stylesheets", () => {
    // Class selectors that appear in a `html.lite-fx ...` rule are compensations
    // for a real rule elsewhere. If the real one is gone or renamed, the
    // compensation is dead weight AND the original problem is unhandled.
    // Each selector line ends in either "," (more to come) or " {" (last of the group).
    const compensated = new Set(
        [...liteFx.matchAll(/^html\.lite-fx ([^,{\n*]+?)\s*[,{]\s*$/gm)].map((m) => m[1].trim()),
    );
    assert.deepEqual(compensated, new Set(minimum.keys()));

    const corpus = allCss(srcDir).map((f) => readFileSync(f, "utf8")).join("\n");
    const orphaned = [...compensated].filter((sel) => {
        const leaf = sel.split(" ").pop()!; // ".landing-login-highlights span" -> "span"
        const anchor = leaf.startsWith(".") ? leaf : sel.split(" ")[0];
        return !corpus.includes(anchor);
    });
    assert.deepEqual(orphaned, [], "lite-fx compensates selectors that no longer exist");
});

test("login highlights stay unpainted without backdrop blur", () => {
    const css = readFileSync(path.join(srcDir, "styles", "landing-skin.css"), "utf8");
    const rule = css.match(/\.landing-login-screen \.landing-login-highlights span\s*\{([^}]*)\}/)?.[1] ?? "";
    assert.match(rule, /background:\s*none;/);
    assert.match(rule, /backdrop-filter:\s*none;/);
});

test("each reduced-effects surface keeps its backing when blur is disabled", () => {
    // Several surfaces share one background. Check each selector, so grouping
    // two rules or removing a retired caption cannot mask an unprotected panel.
    const checked = new Set<string>();
    const css = liteFx.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, group, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        // The final color is the backing underneath any decorative gradient.
        const tint = body.match(/\bbackground\s*:[^;]*rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)\s*!important/);
        for (const selector of group.split(",")) {
            const target = selector.trim().match(/^html\.lite-fx\s+(\.[^*]+)$/)?.[1];
            if (!target) continue;
            assert.ok(tint, "Missing reduced-effects background for " + target);
            const alpha = Number(tint[1]);
            assert.ok(alpha >= (minimum.get(target) ?? 0.4) && alpha <= 1, "Invalid backing opacity for " + target);
            checked.add(target);
        }
    }
    for (const target of minimum.keys()) assert.ok(checked.has(target), "Missing surface " + target);
});
