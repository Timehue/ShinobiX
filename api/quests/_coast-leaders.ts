import catalog from '../../shared/cinderhold-world-models.json';
import { COAST_LEADER_COSTUMES, COAST_FACTIONS, COAST_FACTION_NAMES, COAST_HIDEOUT_SITES, type CoastFaction } from '../../shared/coast-factions.js';
import { coastSite } from '../../shared/coast-world.js';
import { residentTiles, type CoastResident } from './_coast-residents.js';
import type { QuestLinesRecord } from './_record.js';

export interface CoastLeader {
    id: string;
    name: string;
    title: string;
    faction: string;
    site: string;
    sector: number;
    tile: number;
    portrait: string;
    standing: string;
    brief: string;
}

// Five explicit costume loans. Only the Coast identity has a speaking role.
const posts: Record<CoastFaction, {
    name: string; title: string; quest: string; before: string; after: string;
}> = {
    banner: {
        name: 'Yorito', title: 'Captain of the Last Watch', quest: 'crossing-war-1',
        before: 'Iwao brought me the gate roster. Two names on it for the whole landing at 108. I’m sending relief before dark. Ask him which road still needs a watch.',
        after: 'We’ve got a full watch at 108 now. Nobody’s taking names off that sheet while I’m here. Iwao has the next dispatch.',
    },
    sovereigns: {
        name: 'Kanetsu', title: 'Master of the Forge', quest: 'boatwright-tools-1',
        before: 'See that pale streak in the hinge? One wave would split it. I’ve sent an inspector to Splitstone, sector 103. Urabe can show you what we need for the next hull.',
        after: 'Hear that ring? That’s good iron from Splitstone. Urabe’s got his tools back and I’ve got six hulls waiting for fittings.',
    },
    wild: {
        name: 'Yobane', title: 'Keeper of the Pack', quest: 'untamed-coast-1',
        before: 'Two hounds came back with salt in their cuts. Their tracks lead past Woundroot Bank to the High Sill, sector 110. Ask Ashigara about the lure before you follow.',
        after: 'Both hounds sleep by the open door again. We’ve put a watcher on the High Sill. Ashigara keeps the next set of tracks at the Trace.',
    },
    nameless: {
        name: 'Sumiha', title: 'Keeper of Lost Names', quest: 'uncounted-2',
        before: 'One page is missing from the quay count. There’s a second copy at the Sunken Record, sector 124. Ukishi knows who was waiting when they tore it out.',
        after: 'I’ve matched the quay count to the damaged roll. We read the names aloud now, twice. Ask Ukishi who still needs passage.',
    },
    veil: {
        name: 'Nokiba', title: 'The Quiet Hand', quest: 'folded-cut-1',
        before: 'The runner saw the wax on our parcel at the Watch checkpoint, sector 118. The Watch Post keeps a different book. Kakeya can tell you which seal to look for.',
        after: 'We know who seized the parcel. Now I want to know who bought it. Kakeya’s kept a place for you at the table.',
    },
};

export function coastLeaders(record: QuestLinesRecord, residents: CoastResident[]): CoastLeader[] {
    const out: CoastLeader[] = [];
    for (const faction of COAST_FACTIONS) {
        if (faction === 'banner' && !record.done['first-footing']) continue;
        const post = posts[faction];
        const site = coastSite(COAST_HIDEOUT_SITES[faction]);
        const costume = catalog.find(item => item.id === COAST_LEADER_COSTUMES[faction]);
        if (!site || !costume) continue;
        const [tile] = residentTiles(site.sector, site.id, 1, residents.filter(p => p.sector === site.sector).map(p => p.tile));
        if (tile === undefined) continue;
        out.push({
            id: 'coast-leader-' + faction, name: post.name, title: post.title, faction: COAST_FACTION_NAMES[faction],
            site: site.id, sector: site.sector, tile, portrait: costume.avatar, standing: 'cinderhold-' + costume.id,
            brief: record.done[post.quest] ? post.after : post.before,
        });
    }
    return out;
}
