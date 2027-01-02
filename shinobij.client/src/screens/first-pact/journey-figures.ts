import type { JourneyArea, JourneySite, Tile } from '../../../../shared/first-pact-journey-world';
import { frontierArea } from '../../../../shared/first-pact-frontier';
import type { StepGround } from '../../lib/pet-cry';
import { facingFor, npcIdleFrame, npcStage, type PaintedNpc } from '../../lib/painted-npc';

export const pennFigure = 'pilgrim';

// World figures are the cast's full-body counterparts to the conversation portraits.
// Only Fen wears the courier's figure, so the rival is never mistaken for a passer-by.
const cast: Record<string, string> = {
    Mara: 'elder-sova', Fen: 'courier', Tovin: 'toma-reed', Kes: 'duel-broker-kesshi',
    Otta:'world-bandit', Brin:'coast-sovereign-smith', Meret:'patrol', Jori:'angler', Vessa:'tracker',
    Sella: 'medic', Pell:'medic', Ira:'elder-mori', Nell:'underground-medic',
    Rin:'angler', Tess:'elder-sova', Ona: 'blade-keeper-hana', Tev: 'iron-pilgrim-daigo',
    Eda: 'coast-banner-scout', Leth: 'storm-caller-ryn', Renn: 'coast-nameless-exile',
    Valeh: 'tsukika', Oss: 'house-kuroban', Corre: 'underground-patrol',
    Siv: 'lantern-warden-mei', Ilen: 'elder-mori', Dav: 'elder-vanta', Neri: 'captain-yura',
    Adra: 'kite-harrow', Penn: pennFigure, 'Adra and Penn': 'kite-harrow',
    'Wet blanket': 'captain-yura', 'Adra’s scarf': 'kite-harrow', 'Penn’s icy post': pennFigure,
    'Pool tender': 'angler', 'Old ferryman': 'angler', 'Post clerk': 'chronicle-scribe',
    'Flag keeper': 'patrol', 'Pear picker': 'pilgrim', 'Fire tender': 'rival-miner',
    'Rope spinner': 'pilgrim', 'Pear grower': 'elder-sova',
    'Basket weaver': 'elder-mori', 'Tile maker': 'rival-miner', 'Cart driver': 'merchant',
    'Dav’s brother': 'rival-miner', 'Siv’s brother': 'toma-reed', Deckhand: 'coast-sovereign-smith',
    'Stable groom': 'pet-mentor-tomoe', Hal: 'mapless-ojii', Ise: 'elder-sova',
    'Fish porter':'merchant', 'Paper carrier':'chronicle-scribe',
    'Quarry cook':'elder-sova', 'Harbor cobbler':'merchant', 'Brake mender':'rival-miner',
    'South scout': 'kite-harrow', Lookout: 'tracker',
    'Net mender':'pilgrim', 'Boat roller':'coast-sovereign-smith', 'Twine seller':'chronicle-scribe', 'Coat on a spar':'pet-mentor-tomoe',
    Netter:'underground-wayfarer', 'Drum keeper':'mapless-ojii', 'Mill grate':'world-bandit', 'Well bucket':'medic',
    'Apple on the plank':'toma-reed', 'Worker’s hammer':'rival-miner', 'Tile carrier':'mira-volt', 'Mould maker':'mapless-ojii', Passenger:'pet-mentor-tomoe',
};
const scenery = new Set(['Tournament rail','Siv’s front door','Shared wick','Lunch tin','Lamp rack',
    'Well rope','Empty berth','Two posts','Two weather slips','Bell tower slit']);

export function journeyFigure(site: JourneySite): string | undefined {
    if(site.style==='grove-keeper')return 'patrol';
    if(site.style?.startsWith('cast:'))return site.style.slice(5);
    if(site.style?.startsWith('find:')||site.style?.startsWith('beast:'))return;
    if(site.style==='turtle'||site.style==='practice-post')return;
    if (scenery.has(site.name) || ['bed','shelter','bunk','kiln-bed'].includes(site.id)) return;
    if (site.kind === 'desk') return 'chronicle-scribe';
    if (site.kind === 'refuge') return cast[site.name]??'medic';
    if (!['person','battle','drill'].includes(site.kind)) return;
    if (cast[site.name]) return cast[site.name];
    if (/carrier|runner|porter|child|boy/i.test(site.name)) return 'underground-wayfarer';
    if (/scout|guide/i.test(site.name)) return 'tracker';
    if (/netter|barge|harbor|rigger/i.test(site.name)) return 'angler';
    if (/mill|shaft|foreman|chalk|wheel|vat/i.test(site.name)) return 'rival-miner';
    return site.kind === 'battle' ? 'patrol' : 'merchant';
}

/** Keep the NPC's sightline in the still view and during the first model decode. */
export function paintFacingNpc(c: CanvasRenderingContext2D, npc: PaintedNpc, look: Tile, x: number, y: number,
    height: number, sheet: HTMLImageElement) {
    const view = facingFor(...look);
    const { firstCell, cols } = npcIdleFrame(npc, view);
    const cell = sheet.naturalWidth / cols;
    const scale = height / npcStage.body;
    const size = npcStage.cell * scale;
    c.save();
    c.translate(x, y);
    if (view > 4) c.scale(-1, 1);
    c.drawImage(sheet, firstCell % cols * cell, Math.floor(firstCell / cols) * cell, cell, cell,
        -size / 2, -npcStage.feet * scale, size, size);
    c.restore();
}

const looks: Record<string, StepGround> = { cave:'stone', mine:'stone', ruin:'stone', house:'wood', wood:'grass', heath:'grass', marsh:'wet', fen:'wet', shore:'earth', hamlet:'earth', ridge:'snow' };
export function journeyStepGround(area: JourneyArea): StepGround {
    const look = frontierArea(area.id)?.look;
    if (look) return looks[look];
    if (area.kind === 'home' || area.kind === 'rest') return 'wood';
    return area.kind === 'shrine' ? 'stone' : area.district === 5 ? 'snow' : 'earth';
}

export const journeyStepMs = 150;
