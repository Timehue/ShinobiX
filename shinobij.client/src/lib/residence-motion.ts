import type { HomeSkill } from "../../../shared/residence";

// Frame ids 0–3 are the basic drill. 4–7 share the same feet and show its
// follow-through. Durations are in ms so impacts still land on slow devices.
type Beat = [frame: number, duration: number];
type Motion = { drill: Beat[]; variation: Beat[] };
const clips: Record<HomeSkill, Motion> = {
    fishing: {
        drill: [[0,430],[1,140],[2,1620],[3,480],[2,1150]],
        variation: [[4,460],[5,135],[4,155],[5,190],[6,360],[7,570],[5,240],[4,270]],
    },
    mining: {
        drill: [[0,490],[1,86],[2,145],[1,310],[3,315]],
        variation: [[4,450],[5,290],[6,940],[5,170],[7,410]],
    },
    harvesting: {
        drill: [[1,235],[0,530],[1,230],[2,355],[3,310],[2,185]],
        variation: [[4,370],[5,330],[6,710],[5,290],[6,470],[5,215],[7,450]],
    },
    vanguard: {
        drill: [[0,320],[1,170],[2,115],[3,160],[1,110],[2,160],[3,290]],
        variation: [[4,320],[5,280],[6,145],[7,310],[5,150],[6,240],[7,440]],
    },
    healer: {
        drill: [[0,360],[1,320],[2,710],[1,190],[2,325],[3,465]],
        variation: [[4,490],[5,485],[6,315],[5,210],[6,370],[7,525]],
    },
    jutsu: {
        drill: [[0,380],[1,155],[2,120],[1,170],[0,170],[2,240],[3,640]],
        variation: [[4,340],[5,150],[4,120],[5,245],[6,265],[7,550],[4,375]],
    },
    hunter: {
        drill: [[0,1320],[1,320],[2,240],[3,1170],[0,470]],
        variation: [[4,540],[5,680],[6,420],[7,970],[6,270],[5,255],[4,305]],
    },
    pet: {
        drill: [[0,390],[1,240],[2,465],[3,485],[0,330]],
        variation: [[4,475],[5,650],[6,305],[7,710],[4,485]],
    },
    petTamer: {
        drill: [[0,635],[1,275],[2,340],[3,535],[1,365]],
        variation: [[4,385],[5,340],[4,185],[5,370],[6,480],[7,620]],
    },
};

function arrange(skill: HomeSkill) {
    const { drill, variation } = clips[skill];
    const phases: { frame: number; start: number; duration: number; end: number }[] = [];
    let total = 0;
    for (let cycle = 0; cycle < 3; cycle++) {
        const count = 1 + (cycle + skill.length) % 3;
        for (let i = 0; i <= count; i++) {
            const beats = i === count ? variation : drill;
            for (const [frame, duration] of beats) {
                phases.push({ frame, start: total, duration, end: total + duration });
                total += duration;
            }
            total += 140 + ((cycle + i * 3) % 5) * 93;
            phases[phases.length - 1].end = total;
        }
    }
    return { phases, total };
}
const routines = new Map((Object.keys(clips) as HomeSkill[]).map(skill => [skill, arrange(skill)]));
export function practicePose(skill: HomeSkill, elapsed: number, equipped = false) {
    const { phases, total } = routines.get(skill)!;
    const time = elapsed % total;
    const pose = phases.find(p => time < p.end)!;
    // Equipped fighters reserve the lower row for taking damage.
    const frame = equipped && skill === "vanguard" ? pose.frame % 4 : pose.frame;
    return { frame, phase: Math.min(1, (time - pose.start) / pose.duration) };
}
export function practiceEffects(ctx: CanvasRenderingContext2D, skill: HomeSkill, frame: number, t: number, element: string, starter: "starter-one" | "starter-two" = "starter-one", rodTips?: [number, number][]) {
    // Positions are in the 256px local drawing space, before the court mirrors the actor.
    const second = starter === "starter-two";
    if (t >= 1) return;
    const dot = (x: number, y: number, radius: number, fill: string) => {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI*2);
        ctx.fill();
    };
    const arc = Math.sin(Math.PI*t);
    if (skill === "pet" && frame === 7) {
        const x = (second ? 29 : 35) - 96*t;
        const y = 109 + 85*t - 64*arc + (second ? 44*(1-t) : 0);
        dot(x,y,10,"#8f3235"); dot(x-1,y-2,7,"#da493a"); dot(x-3,y-5,2,"#f9ccbb");
    }
    if (skill === "fishing" && frame >= 4) {
        const tip = rodTips?.[frame-4] ?? (second ? [[32,169],[32,149],[35,49],[31,135]] : [[39,166],[35,150],[46,50],[31,129]])[frame-4];
        const x = -34 + 9*arc, y = 231;
        ctx.strokeStyle = "#c6e0e2b0";
        ctx.lineWidth = 1.7;
        ctx.beginPath(); ctx.moveTo(tip[0],tip[1]); ctx.lineTo(x,y); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(x,y,9+33*t,3+9*t,0,0,Math.PI*2); ctx.stroke();
        if (frame === 6) {
            for (let i=0;i<8;i++) dot(x+(i-3)*9*t,y-arc*(34+17*(i%3)),3,"#b3def4");
        }
    }
    if (skill === "mining" && frame === 2) {
        ctx.globalAlpha = 1-t;
        for (let i=0;i<8;i++) dot((second ? 50 : 44)-95*t+18*i*t,(second ? 232 : 209)-(i%3+1)*24*arc,4+i%3,i%2 ? "#879dad" : "#b6c5ca");
    }
    if (skill === "jutsu" && (frame === 3 || frame === 7)) {
        ctx.globalAlpha = 1-t;
        for (let i=0;i<16;i++) dot(56-98*t+Math.cos(i*2.4)*29*t,(second ? 128 : 109)+Math.sin(i*2.4)*62*t,3+i%5,element);
    }
    if (skill === "healer" && frame === 2) {
        ctx.globalAlpha = arc;
        for (let i=0;i<6;i++) dot((second ? 91 : 98)+41*Math.sin(i*2+t),(second ? 156 : 143)-72*t+i*5,3,"#9ce7bf");
    }
}
