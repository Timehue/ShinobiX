import { study } from "./trail.mjs";

export function guardian(d) {
    d.upright = true;
    d.frame = [0,0,d.split,0,887];
    d.width = 1774;
    return { ...study(d), origin:[d.hip[0],d.ground], charts:{skull:[664,463]} };
}

// The width of the stance, hand reach and centre of mass are independent
// landmarks. A short golem rests on a much wider base than a young treant.
export const sentries = [
    {
        id:"legendary-27", stone:true, materials:{2:0,4:4,6:8}, split:876, period:1.184,
        ground:849, hip:[379,558,111], knee:[428,678], ankle:[348,778],
        thigh:91, shoulder:[404,322,169], elbow:[349,448,235], wrist:[440,546,284],
        arm:91, hand:101, foot:[96,175,4],
        crown:[469,208,148], eye:[1338,477,2.178],
        spine:[[460,221,79,93],[438,269,124,127],[415,323,156,191],[414,375,164,201],
            [396,433,129,168],[384,496,107,119],[381,539,117,143],[378,588,92,126],[380,629,43,67]],
        hide:[474,123,71,52], ribs:[473,386,137,167], grain:[370,606,111,102],
        fist:[256,548,153,166], forearm:[287,355,127,87], tip:[171,790,138,93],
    },
    {
        id:"mythic-2", frost:true, materials:{2:1,4:5,6:11}, split:889, period:1.228,
        ground:857, hip:[416,553,105], knee:[470,659], ankle:[382,783],
        thigh:81, shoulder:[430,325,171], elbow:[371,464,249], wrist:[454,565,308],
        arm:85, hand:78, foot:[86,171,3],
        crown:[519,187,121], eye:[1346,372,2.078],
        spine:[[491,213,68,98],[469,269,129,141],[438,315,143,199],[438,380,152,223],
            [428,444,134,172],[419,502,104,120],[407,550,122,119],[404,593,86,111],[405,630,40,61]],
        hide:[399,140,151,114], ribs:[469,408,141,139], grain:[430,596,76,82],
        fist:[161,648,105,92], forearm:[312,416,97,75], tip:[317,804,84,61],
    },
].map(guardian);
