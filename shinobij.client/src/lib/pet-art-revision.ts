import { hasPetPose } from "./pet-pose-availability";

/** Version local, fixed-name artwork at read time, including links in older saves. */
export const PET_ART_REVISION = 7;

const alternatePose = /^\/pet-poses\/(?:(?:standard-30|standard-40|rare-2)-recover|standard-3-windup|rare-40-run-a)\.webp$/;
const evolution = /^\/pet-evos\/starter-(?:lightning|water|wind|earth|fire)-[rl]\.webp$/;
const card = /^\/pet-portraits\/(?:pebble-tortoise-chibi-v2(?:-cutout)?|standard-(?:1|17)-card-v2|breeding-mythics\/mythic-1[0-5])\.webp$/;

export function versionPetArtUrl(url: string): string {
    if (!url.startsWith("/pet-")) return url;
    const query = url.indexOf("?");
    const path = query < 0 ? url : url.slice(0, query);
    const idle = /^\/pet-poses\/(.+)-idle\.webp$/.exec(path);
    if (!((idle && hasPetPose(idle[1])) || alternatePose.test(path) || evolution.test(path) || card.test(path))) return url;
    if (query >= 0 && !/^\?v=[\w.-]+$/.test(url.slice(query))) return url;
    return `${path}?v=${PET_ART_REVISION}`;
}
