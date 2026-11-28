type DeviceHints={deviceMemory?:number;connection?:{saveData?:boolean}};

export function journeyDisplayProfile(width:number,dpr:number,hints:DeviceHints=globalThis.navigator as DeviceHints){
    const lowMemory=(hints?.deviceMemory??Infinity)<=4||hints?.connection?.saveData===true;
    return {lowTierOnly:lowMemory,tileLimit:lowMemory?6:18,
        dpr:Math.min(dpr||1,width<600&&!lowMemory?3:2)};
}
