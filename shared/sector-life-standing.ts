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
export const LIFE_STANDING_CODES = '051o212t2u2w35,05060h0i1n1x1z2h2s35,0s1o1z303234,02050v1m1o1v2a2x39,1g1o3f3q3s3t,071o1z262j2s,061n1q1s1u1z,04050z3738393b,04050p101q1z2b2t2u2w2y2z353g3j,041e1f1h1q1z24273t,0u1o1z32333435363q3t,181o1z2f2i3g3i3j3k,02121415161o1q1t3t,03050e0h1e1f1g1h1i1o,1o2s333438393f3g3j3k,05191z2h2k3h3i3j3l,051c2m2u373i,161o1z2v2y37,0y1o1z36383a,1a1o1z3i3k3m,041416181o3s,050n1o2v2x2z,02051o1s2p2s2u3e3h,040g1b1y1z25263j3l3n,0204051j1s1u,1c1o232u35373i,05091m1o1v1x1z,1a1z3i3k3m3t,0416181j1o3s,040507191i1k1m,121o1p1y1z262u31383d3g3h3i,05091o1x26282a,050717191b1o,031c1i1o1t26,03051i1n1t26,031i1o1t1z25262s2v,03051i1o1t262s2v,03051i1o1t262s2v,050914171o1t1v26,0514171n1o1t1v26,0314171c1i1t1z26,1o1p1y1z2h2i2r3234373h3j3s3t3u,03051c1t24262i2s2v,0a1n1o2i2m36393d3g3t3w,03051i1o1t1w1z26,051o1p1t1v1y1z232426,031o1v1z2426,0304051i1t26,03041c1i1t2627,0304051i1m1n1r1s1t2627,031i1o1t1z2627,03040506071t2g2h2k2w,03051i1t1z26,,0k1i1n1o1t1y262h,03050d0h12161r1t1z,031i1o1t263s,051n1o1t1v26,031i1o1t1z262t2w,051c1i1n1v26,03051i1t1u1z262s2v,050g15181u1v262h3t,03051c1i1t26,031i1o1t1z26,0304051i1t262i,03051c1i1t26,04051m2u3438,05070s2r2t34,071i1k1m1z3t,051k1m1o1v1z,0a1l1o1w1y1z,041f1h1j1o3t,161o1z2w2y37,03051e1g1i1z';

export const lifeStandingTiles = (sector: number): readonly number[] =>
    LIFE_STANDING_CODES.split(',')[sector - 1]?.match(/../g)?.map((code) => parseInt(code, 36)) ?? [];
