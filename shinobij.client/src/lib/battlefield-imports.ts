// The production build can shorten image filenames. Keep the path for
// selecting the correct animation, sprite box and space above its head.
export function indexBattleImports(files: Record<string, string>) {
    const paths = new Map<string, string>();
    for (const [file, url] of Object.entries(files)) {
        if (file.startsWith("../assets/combat-actors/") && file.endsWith("-idle.webp")) {
            paths.set(url.split(/[?#]/, 1)[0], "/src/" + file.slice(3));
        }
    }
    return paths;
}

const bundled = indexBattleImports(import.meta.env?.MODE
    ? import.meta.glob<string>("../assets/combat-actors/**/*-idle.webp", { eager: true, import: "default" })
    : {});

export function battleSpritePath(src: string, imports: ReadonlyMap<string, string> = bundled) {
    const path = src.split(/[?#]/, 1)[0];
    return imports.get(path) ?? path;
}
