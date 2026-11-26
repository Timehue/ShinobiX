import {kv} from '../_storage.js';
import {cleanPetAttemptReceipt} from './_encounter-pointer.js';
import {DAILY_WILD_ENCOUNTER_ATTEMPTS} from './_encounter.js';

/** Read inside the player's active-encounter lock. Both origins write one request receipt per attempt. */
export async function wildEncounterLimitReached(player:string,day:string) {
    const keys=await kv.keys('pet-encounter-request:'+player+':*');
    const rows=keys.length?await kv.mget<unknown[]>(...keys):[];
    const receipts=rows.filter(raw=>cleanPetAttemptReceipt(raw)?.day===day).length;
    const legacy=Math.max(0,Math.floor(Number(await kv.get('pet-encounter-attempt:'+player+':'+day))||0));
    return receipts+legacy>=DAILY_WILD_ENCOUNTER_ATTEMPTS;
}
