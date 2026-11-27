import {kv, type KvCasOp} from '../_storage.js';
import {firstPactStateKey} from '../first-pact/_state.js';
import type {FirstPactProgress} from '../../shared/first-pact-contract.js';
import {petEncounterActiveKey,petEncounterRequestKey,PET_ENCOUNTER_POINTER_TTL_SECONDS,type PetEncounterPointer,type PetAttemptReceipt} from './_encounter-pointer.js';

/** Old journey losses could leave discovery authority behind after the traveler moved. */
export async function readActivePetEncounter(player:string){
    const key=petEncounterActiveKey(player);
    const active=await kv.get<PetEncounterPointer>(key);
    if(!active?.journeyArea || !active.token || active.playerName!==player)return active;
    const stateKey=firstPactStateKey(player), progress=await kv.get<FirstPactProgress>(stateKey);
    const j=progress?.journey;
    if(j?.position.area===active.journeyArea && Object.values(j.wildVisit?.slots??{}).includes(active.token))return active;

    const proofKey='pet-encounter:'+player+':'+active.token, receiptKey=petEncounterRequestKey(player,active.requestId);
    const [proof,receipt]=await Promise.all([kv.get(proofKey),kv.get<PetAttemptReceipt>(receiptKey)]);
    const ops:KvCasOp[]=[{op:'assert',key:stateKey,expected:progress},{op:'delete',key,expected:active}];
    if(proof)ops.push({op:'delete',key:proofKey,expected:proof});
    if(receipt?.token===active.token && !receipt.resolvedAt)ops.push({op:'cas',key:receiptKey,expected:receipt,
        value:{...receipt,resolvedAt:Date.now(),resolution:'expired'},ex:PET_ENCOUNTER_POINTER_TTL_SECONDS});
    if(await kv.compareSetMany?.(ops))return null;
    // A concurrent claim or settlement won. Only its current pointer may block this request.
    return kv.get<PetEncounterPointer>(key);
}
