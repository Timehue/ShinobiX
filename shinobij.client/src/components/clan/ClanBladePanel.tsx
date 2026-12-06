import {useState} from 'react';
import {CLAN_BLADE_ART,CLAN_BLADE_NAME_MAX,type ClanBladeView} from '../../../../shared/clan-blade';

/*
 * The clan legendary blade on the objective card: its picture, name, rolled
 * tags and who wields it this week. The leader names it and picks its picture.
 */
export function ClanBladePanel({blade,canStyle,busy,nameOf,onStyle}:{blade:ClanBladeView;canStyle:boolean;busy:boolean;nameOf:(slug:string)=>string;onStyle:(input:{bladeName:string;bladeArt:string})=>void}){
    const [name,setName]=useState(blade.name),[art,setArt]=useState(CLAN_BLADE_ART.find(a=>a.src===blade.art)?.id??CLAN_BLADE_ART[0].id);
    const until=blade.holderUntil?new Date(blade.holderUntil).toLocaleDateString(undefined,{month:'short',day:'numeric'}):'';
    return <div className="cobj-blade">
        <img src={blade.art} alt="" width={72} height={72}/>
        <div>
            <p className="act-label">Clan legendary blade</p>
            <h4>{blade.name}</h4>
            {blade.tags.length>0&&<p className="cobj-tags">{blade.tags.map(t=><span key={t.name}>{t.name} {t.percent}%</span>)}</p>}
            <p className="hint">{blade.holder?`Wielded by ${nameOf(blade.holder)} until ${until}, in every fight.`:'Resting in the hall. The next won objective passes it to the top contributor at level 90 who has not held it in 4 weeks.'}</p>
        </div>
        {canStyle&&<details><summary>Name the blade</summary>
            <label>Name<input value={name} maxLength={CLAN_BLADE_NAME_MAX} onChange={e=>setName(e.target.value)}/></label>
            <div className="cobj-art" role="radiogroup" aria-label="Blade picture">{CLAN_BLADE_ART.map(a=><button key={a.id} type="button" role="radio" aria-checked={art===a.id} aria-label={a.name} className={art===a.id?'on':undefined} onClick={()=>setArt(a.id)}><img src={a.src} alt="" width={48} height={48}/></button>)}</div>
            <button disabled={busy||name.trim().length<3} onClick={()=>onStyle({bladeName:name,bladeArt:art})}>Save</button>
        </details>}
    </div>;
}
