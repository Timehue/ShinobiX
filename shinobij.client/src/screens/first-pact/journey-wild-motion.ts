import type { HABITATS } from '../../../../shared/first-pact-wildlife';
import type { Tile } from '../../../../shared/first-pact-journey-world';

export function foragingAnimal() {
    return { at:0, target:1, rested:0, alert:false, facing:undefined as number|undefined };
}

/** Both endpoints lie on the habitat's authored feeding run. */
export function wildPose(run:ReturnType<typeof foragingAnimal>, home:(typeof HABITATS)[string],
    traveler:{x:number;y:number}, elapsed:number, familiar:boolean, roadside?:Tile) {
    const [ax,ay]=roadside??home.paint;
    const [startX,startY]=roadside??home.approach, [bx,by]=roadside?(home.roadForage??roadside):home.forage;
    const dx=bx-startX,dy=by-startY;
    const before=run.at;
    const vx=traveler.x-(ax+dx*before), vy=traveler.y-(ay+dy*before);
    const distance=Math.hypot(vx,vy);
    if(!run.alert && distance<=1.85){
        run.alert=true;
        if(home.wary&&!familiar){
            // Step away along the run. A visitor between the animal and the far
            // end should never send it charging through them to get there.
            const along=vx*dx+vy*dy;
            run.target=along===0?Number(before<.5):Number(along<0);
        }else run.target=before;
    }else if(run.alert && distance>4.25){
        run.alert=false;
        run.target=Number(before<.5);
        run.rested=0;
    }
    if(!run.alert && run.at===run.target){
        run.target=1-run.target;
        run.rested=0;
    }
    const direction=dx||dy?Math.sign(run.target-before):0;
    const ready=run.alert || run.rested>=home.restMs;
    const downTrail=Math.atan2(dx,dy);
    const heading=run.facing??downTrail;
    let desired=heading;
    if(ready && direction)desired=Math.atan2(dx*direction,dy*direction);
    else if(run.alert && distance>.01)desired=Math.atan2(vx,vy);
    const delta=desired-heading;
    const turn=Math.atan2(Math.sin(delta),Math.cos(delta));
    // Turn on planted feet. A turtle takes longer to swing round than a rabbit.
    const turnMs=Math.abs(turn)*Math.min(home.crossingMs/14,240);
    run.facing=turnMs<=elapsed?desired:heading+turn*(elapsed/turnMs);
    if(ready){
        const step=Math.max(0,elapsed-turnMs)*(run.alert?2:1)/home.crossingMs;
        run.at+=direction*Math.min(step,Math.abs(run.target-before));
    }else run.rested+=elapsed;
    return {x:ax+dx*run.at,y:ay+dy*run.at,facing:run.facing,moving:run.at!==before};
}
