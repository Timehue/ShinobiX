import { bind, curve, mix, smooth } from "./sculpt.mjs";

// Open a narrow row of quads along each flank. Its two sides and two
// ends give exactly as many edges as a thigh ring. Ease the edges apart
// over the pelvis and fit the upper leg to them. No internal caps, extra
// triangles or runtime constraints are needed at either level of detail.
export function haunch(s, frame, profile, steps, spine, sides, compact) {
    const {hip:[hip,hy],thigh:r,fore=false,dragon=false}=frame;
    // A shoulder opens inward from the front. Traverse the profile
    // backwards and reverse the seam so the winding stays outward.
    const last=profile.length-1, axis=fore?-1:1;
    const along=fore?[...profile].reverse():profile;
    const n=s.ringSize("hind_upper.L",sides);
    const m=s.ringSize("torso",36);
    const span=n/2-1, start=Math.floor(3*steps-span/2), end=start+span;
    const top=Math.floor((m-2)/4), bottom=top+1;
    const rim={L:[],R:[]};
    const opening=(row,j)=>{
        const i=fore?last*steps-1-row:row;
        return i>=start&&i<end&&(j===top||j===m-bottom);
    };
    // The dragon's tail sweeps uphill into its hips. Keep the opening
    // centred on the actual joint in space, not on a fixed number of
    // rows of that uneven back profile.
    function socket(c) {
        const span=c<0?axis*(hip-along[1][0]):axis*(along[5][0]-hip);
        const aim=axis*hip+Math.min(r*.557,.927*span)*c;
        let low=.925,high=5.129;
        for(let j=0;j<14;j++){
            const t=(low+high)/2;
            if(axis*curve(along,t)[0]<aim)low=t;
            else high=t;
        }
        return (low+high)/2;
    }
    function flank(v) {
        const stationT=fore?last-v.t:v.t;
        if(stationT>=5.68||stationT===0)return;
        const i=Math.round(stationT*steps), j=Math.min(v.j,m-v.j);
        const side=v.j<m/2?"L":"R", sign=side==="L"?1:-1;
        const upper=j<=top;
        const lane=Math.max(start,Math.min(i,end));
        const a=(end-lane+.5)*2*Math.PI/n;
        const station=compact?2.929+1.776*Math.cos(a):2.798+1.741*Math.cos(a);
        // Keep the forward edge under the hip on a long-waisted cat.
        const length=axis*(along[5][0]-along[4][0])/r;
        const t=dragon?socket(Math.cos(a)):station>4?4+(station-4)*.83/Math.max(.83,length):station;
        // Leave a deeper wedge under the flank of a low-slung pet.
        // Its knee folds almost level with the base of the belly.
        const h=dragon?1.713+(upper?-.813:.582)*Math.sin(a):Math.PI/2+(compact?.338:.323)+
            (compact?(upper?-.89:.861):(upper?-1.063:.935))*Math.sin(a);
        const off=i===lane?1:i<start?i/start:(5.68-stationT)/(5.68-end/steps);
        const across=upper?j/top:(m/2-j)/(m/2-bottom);
        const angle=mix(j*2*Math.PI/m,upper?h*across:Math.PI-(Math.PI-h)*across,off);
        const row=stationT+(t-lane/steps)*off;
        const [z,y,depth,width]=curve(along,row);
        v.z=z;
        const inset=dragon?.563:compact?.405:.315;
        v.y=y-depth*(Math.cos(angle)+inset*smooth((angle-1.84)/.93)*off);
        v.d=sign*width*Math.sin(angle);
        v.lead=smooth(Math.abs(v.d)/(.636*r))*smooth((1.664-axis*(v.z-hip)/r)/.962)*
            smooth(.686+.231*(v.y-hy)/r);
        if(dragon)v.lead*=.329;
        v.paint=[angle/Math.PI,(fore?last-row:row)/last];
        if(i===lane&&(j===top||j===bottom)){
            const col=upper?end-lane:n-1-(end-lane);
            const k=fore?(n+n/2-1-col)%n:col;
            rim[side][sign>0?k:(n-k)%n]={v, index:(fore?last*steps-i:i)*m+v.j};
        }
    }
    function weightAtRim(v) {
        if(!v.lead)return spine(v);
        const name=(fore?"front":"hind")+(v.d<0?"_upper.R":"_upper.L");
        return [...spine(v).map(([key,w])=>[key,w*(1-v.lead)]),[name,v.lead]];
    }
    function leg(side,limb,skin,hoof) {
        const sign=side==="L"?1:-1;
        const border=rim[side];
        const stop=hoof?(hoof.boar?5:4):6;
        function shape(v){
            if(v.t>=stop)return;
            const root=border[v.j].v, q=v.t/stop;
            const a=v.a*sign+(1-smooth(q))*Math.PI/n;
            const c=Math.cos(a), d=Math.sin(a);
            const [az,ay,bz,by,w,x]=limb[stop];
            const endZ=mix(az,bz,.5+.5*c), endY=mix(ay,by,.5+.5*c), endD=x+sign*d*w;
            // Use the tangent of the shin across the knee. A cubic with
            // an unrelated final handle leaves a corner in silhouette.
            const [z0,y0,z1,y1,rw]=limb[stop-1], [z2,y2,z3,y3,lw]=limb[stop+1];
            const tangentZ=endZ+mix(z0-z2,z1-z3,.5+.5*c);
            const tangentY=endY+mix(y0-y2,y1-y3,.5+.5*c);
            const tangentD=endD+sign*d*(rw-lw);
            const arc=(a,b,c,d,handle)=>a*(1-q)**3+3*q*(1-q)**2*b+3*q*q*(1-q)*mix(c,handle,.83)+q*q*q*d;
            // Take the hip in towards the spine before rounding the
            // thigh back out to meet the foreshortened shin.
            if(hoof){
                // The upper hind limb of a stag tapers all the way to
                // the cannon. Meet the shin below the stifle and carry
                // its actual tangent into the last handle of the arc.
                const slope=.45*stop/3;
                const bow=(start,knee,end,tangent)=>start*(1-q)**3+3*q*(1-q)**2*knee+
                    3*q*q*(1-q)*mix(end,tangent,slope)+q*q*q*end;
                const round=hoof.boar;
                v.z=bow(root.z,mix(root.z,hip,round?.29:.206)+r*(round?-.049:.047),endZ,tangentZ);
                v.y=bow(root.y,hy+r*(round?.129-.476*d:.414-.554*d),endY,tangentY);
                v.d=bow(root.d,sign*r*(round?.826+.598*d:.773+.635*d),endD,tangentD);
            }else if(dragon){
                // Softly roll out from the flank, keep the hollow behind
                // the joint clear and round the knee into the lower leg.
                const bow=(from,shoulder,end,tangent)=>from*(1-q)**3+3*q*(1-q)**2*shoulder+
                    3*q*q*(1-q)*mix(end,tangent,.809)+q*q*q*end;
                const [,,l,k]=frame.hip;
                // Open the inner thigh towards the belly, and the
                // elbow downwards. Blend the handles across the rim
                // so that no ridge develops where the arcs meet.
                const soft=(a,b)=>(a+b+Math.sqrt((a-b)**2+.003))*.5;
                // A wing root above a foreleg leaves less room to fold
                // the elbow. Carry that shoulder further down the side.
                const wing=frame.wingRoot;
                const along=wing?.522:fore?.434:-.86;
                const wide=wing?-.43:fore?-.366:.377;
                const lift=soft(.249-.263*d,(root.y-hy)/r+along)+(wing?.667:fore?.355:.035)*Math.min(0,d);
                const spread=soft(.311+.663*d,(sign*root.d-l)/r+wide)+(wing?.064:fore?0:-.017)*smooth((.6-d)/1.39);
                const rump=wing?.096*smooth(c):fore?0:.185*smooth(-c)*smooth((d+.53)/.88);
                v.z=bow(root.z,mix(hip,k,.344)+r*((fore?.866:.555)*c+(fore?.017:.334)-rump),endZ,tangentZ);
                v.y=bow(root.y,hy+lift*r,endY,tangentY);
                v.d=bow(root.d,sign*(l+spread*r),endD,tangentD);
            }else if(fore){
                v.z=arc(root.z,mix(root.z,hip,.224)+.069*r,hip+r*(.084+.904*c),endZ,tangentZ);
                v.y=arc(root.y,hy+r*(.146-.498*d),hy+r*(.551-.116*d),endY,tangentY);
                v.d=arc(root.d,sign*r*(.822+.606*d),sign*r*(.731+.762*d),endD,tangentD);
            }else if(compact){
                v.z=arc(root.z,mix(root.z,hip,.512)-.02*r,hip+r*(-.166+.827*c),endZ,tangentZ);
                v.y=arc(root.y,hy+r*(.144-.418*d),hy+r*(.426-.071*d),endY,tangentY);
                v.d=arc(root.d,sign*r*(.918+.513*d),sign*r*(.758+.768*d),endD,tangentD);
            }else{
                v.z=arc(root.z,mix(root.z,hip,.267)-.058*r,hip+r*(-.166+.827*c),endZ,tangentZ);
                v.y=arc(root.y,hy+r*(.147-.573*d),hy+r*(.563-.116*d),endY,tangentY);
                v.d=arc(root.d,sign*r*(.873+.714*d),sign*r*(.734+.824*d),endD,tangentD);
            }
            v.anchor=root;
        }
        function weight(v){
            // Spread the knee bend up the muscle instead of compressing
            // all the fur behind the knee into two adjacent rings.
            if(hoof) {
                if(!v.t)return weightAtRim(v.anchor);
                const inLeg=hoof.weights(v);
                if(!v.anchor||v.t>=2.521)return inLeg;
                const f=mix(v.anchor.lead,1,smooth((v.t-.048)/2.473));
                if(!f)return spine(v.anchor);
                if(f===1)return inLeg;
                return [...spine(v.anchor).map(([key,w])=>[key,w*(1-f)]),
                    ...inLeg.map(([key,w])=>[key,w*f])];
            }
            const lower=skin[4][0];
            if(v.t>=lower)return bind(skin,v.t);
            const t=Math.max(0,(v.t-1.85)/(lower-1.85));
            const blend=mix(t,smooth(t),.36);
            const upper=blend>0?[[skin[1][1],1-blend],[skin[3][1],blend]]:[[skin[1][1],1]];
            if(!v.anchor)return upper;
            const f=mix(v.anchor.lead,1,smooth((v.t-.062)/4.597));
            if(!f)return spine(v.anchor);
            if(f===1)return upper;
            return [...spine(v.anchor).map(([key,w])=>[key,w*(1-f)]),...upper.map(([key,w])=>[key,w*f])];
        }
        function stitch(section,body){
            for(const [i,link] of border.entries())section.seam.set(i,body.first+link.index);
        }
        return {shape,weight,stitch};
    }
    return {flank,opening,weight:weightAtRim,leg};
}
