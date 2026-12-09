import {useState} from 'react';
import {CLAN_BLADE_ART,CLAN_BLADE_NAME_MAX,type ClanBladeView} from '../../../../shared/clan-blade';

/*
 * The clan legendary blade on the objective card: its picture, name, rolled
 * tags and who wields it this week. The leader names it and picks its picture.
 */
export function ClanBladePanel({blade,canStyle,busy,nameOf,onStyle}:{blade:ClanBladeView;canStyle:boolean;busy:boolean;nameOf:(slug:string)=>string;onStyle:(input:{bladeName:string;bladeArt:string;bladeSlot:number})=>void}){
    const [name,setName]=useState(blade.name),[art,setArt]=useState(CLAN_BLADE_ART.find(a=>a.src===blade.art)?.id??CLAN_BLADE_ART[0].id);
    const until=blade.holderUntil?new Date(blade.holderUntil).toLocaleDateString(undefined,{month:'short',day:'numeric'}):'';
    const second=blade.slot===2;
    return <div className="cobj-blade">
        <img src={blade.art} alt="" width={72} height={72}/>
        <div>
            <p className="act-label">{second?'Second legendary blade · Iron Sovereigns':'Clan legendary blade'}</p>
            <h4>{blade.name}</h4>
            {blade.tags.length>0&&<p className="cobj-tags">{blade.tags.map(t=><span key={t.name}>{t.name} {t.percent}%</span>)}</p>}
            <p className="hint">{blade.resting?'Resting in the hall. Nobody carries it until the clan flies the Iron Sovereigns banner again at a Fortified Dojo or better.'
                :blade.holder?`Wielded by ${nameOf(blade.holder)} until ${until}, in every fight.`
                :'Resting in the hall. The next won objective passes it to the top contributor at level 90 who has not held a clan blade in 4 weeks.'}</p>
        </div>
        {canStyle&&<details><summary>Name the blade</summary>
            <label>Name<input value={name} maxLength={CLAN_BLADE_NAME_MAX} onChange={e=>setName(e.target.value)}/></label>
            <div className="cobj-art" role="radiogroup" aria-label="Blade picture">{CLAN_BLADE_ART.map(a=><button key={a.id} type="button" role="radio" aria-checked={art===a.id} aria-label={a.name} className={art===a.id?'on':undefined} onClick={()=>setArt(a.id)}><img src={a.src} alt="" width={48} height={48}/></button>)}</div>
            <button disabled={busy||name.trim().length<3} onClick={()=>onStyle({bladeName:name,bladeArt:art,bladeSlot:blade.slot??1})}>Save</button>
        </details>}
    </div>;
}
