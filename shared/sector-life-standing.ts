/** Every tile a sector-life resident rests, works or waits on, by sector.
 *
 * The cast itself is built on the server from sector-life.ts, which is far too
 * large to ship to the browser for a lookup. Story and quest NPCs are placed in
 * the browser, so they read this snapshot to stay off residents' tiles.
 * sector-life-standing.test.ts rebuilds it from the real cast and prints the
 * replacement whenever residents move.
 *
 * Sectors 1, 2, 3… are comma-separated in order. Each tile is two base-36
 * digits ("1o" is 60), which keeps the table near half the size of an array
 * literal on a bundle with little room left. */
export const LIFE_STANDING_CODES = '051o2m2u2v373i,05060h0i1n1x1z2h2s35,0s1o1z303234,04050v0x0y1m1o1v2a,1g1o3f3q3s3t,1i1o1z2u363h,061n1q1s1u1z,04051j38393b3k,04050p101z2b2m2p2s2u2v2y2z373i,0e0h0s0x1e1f1s1z3t,0u1o1z32333435363q3t,181o1z2g2j3g3i3j3k,02121415161o1q1t3t,03050e0h1e1f1g1h1i1o,1o2s333438393f3g3j3k,051z242h2k3i3j3l3u,051c202u343i,161o1z2v2y37,0y1o1z36383a,1a1o1z3i3k3m,0816181h1o3s,050n1o2v2x2z,02051o1s2p2s2u3e3h,04051b1y1z25263j3l3n,04050e1t2426,1c1o2m2u35373i,05091o1v1x1z2a,1z273k3m3t3v,06181a1l1o3s,040507191i1k1m,1f1o1p1y1z2j2u313d3g3h3i3j,04051o1u282a2l,051417191b1o,101c1o1t2426,03051i1n1t26,091o1t1v1z25262s2v,030514171i1o1t26,05071i1o1t262s2v,050g14171o1t1v26,051n1o1t1v202326,0514171c1i1v1z26,1o1p1y1z2h2i2r3234373h3j3s3t3u,03051c1t24262i2s2v,1d1n1o2j33363a3e3g3t3w,03051i1o1t202326,031i1o1p1t1y1z232426,051o1t1v1z26,0304051i1t26,040f1c1h1j1u1v,04050e1i1m1n1r1s1t2627,031i1o1t1z2627,03040506071t2g2h2k2w,05071i1t1z26,,0k1i1n1o1t1y262h,02050d0g0i12161o1z,0p1i1o1t263s,031i1n1o1t26,0315181i1o1t1z26,051c1i1n1v26,03051i1t1u1z262s2v,050g15181u1v262h3t,03051c1i1t26,051o1t1v1z26,0405071i1v2628,050i1c24262h,04051m2u3438,05071g2r2t32,051k1m1v1z3t,051k1m1o1v1z,061l1n1o1w1z,021h1j1o1s3t,161o1z2w2y37,03051e1g1i1z';

export const lifeStandingTiles = (sector: number): readonly number[] =>
    LIFE_STANDING_CODES.split(',')[sector - 1]?.match(/../g)?.map((code) => parseInt(code, 36)) ?? [];
