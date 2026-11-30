// The two sealed-fight hosts App mounts on every screen. They load as ONE
// chunk after the first render instead of riding the startup download: about
// 17 KB of startup gzip. One module, so their shared code needs no extra
// chunk boundaries of its own.
export { AiFightHost } from "./AiFightHost";
export { StoryBossFightHost } from "./StoryBossFightHost";
