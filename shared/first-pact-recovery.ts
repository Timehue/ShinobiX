/** The admitting fight owns the destination through this particular hospital stay. */
export type FirstPactHospitalReturn = {sessionId:string; admittedAt:number; dischargedAt?:number};

export function dischargeJourneyAdmission(character:Record<string,unknown>, now:number) {
    const receipt=character.firstPactHospitalReturn as FirstPactHospitalReturn|undefined;
    if(!receipt)return {};
    return {firstPactHospitalReturn:receipt.admittedAt===character.hospitalizedAt
        ? {...receipt,dischargedAt:now} : null};
}

export function dischargedJourneySession(character:{firstPactHospitalReturn?:unknown;lastDischargeAt?:unknown}):string|undefined {
    const receipt=character.firstPactHospitalReturn as FirstPactHospitalReturn|undefined;
    if(receipt?.dischargedAt && receipt.dischargedAt===character.lastDischargeAt)return receipt.sessionId;
}
