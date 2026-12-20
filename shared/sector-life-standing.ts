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
export const LIFE_STANDING_CODES = '051o2m2u2v373i,05060h0i1x1y1z2h2s35,1g1o1z323d3f,050j171m1o1v2a2i2v,1g1o3f3q3s3t,0i1o1z2u2w,171n1s1u1z23,04051j38393b3k,04050p101z2b2m2p2s2u2v2y2z373i,0e0h0s181e1f1s1z3t,171o1z32333435363q3t,1j1o1z2w2z3g3i3j3k,0j1415161f1o1q1t3t,03051e1f1g1h1i1o2e2h,1o2s333438393f3g3j3k,051z242q2t3i3j3l3u,051c202u343i,0u1o1z2v36,181o1z2u383w,1o1z253k3m3v,08161j1o1u3s,051b1o2x383a,05061o1s2p2s2u3e3h,04051y1z25262u3j3l3n,04050e1t2426,191c1o2u34383i,05091o1v1x1z2a,1z273k3m3t3v,06181a1l1o3s,040507191i1k1m,1o1p1y1z252j2u31393d3g3h3i,04051o1u282a2l,0506191j1o1w,101c1o1t2426,05071n1t1v26,031o1v1z2425262s2v,030514171i1o1t26,05071o1t1v262s2v,050714171o1t1v26,171a1d1n1o1t1v26,0t14171c1v1z2628,1o1p1y1z2h2i2r3234373h3j3s3t3u,03051c1t24262i2s2v,1d1n1o2j33363a3e3g3t3w,03051i1o1t202326,071i1o1p1t1y1z232426,051o1v1z2426,0304051i1t26,040f1c1h1j1u1v,04050e1i1m1n1r1s1t2627,031i1o1t1z2627,03040506071t2g2h2k2w,05071i1t1z26,,0k1i1n1o1t1y262h,05080d0g0i12161u1z,101i1o1t263s,051n1o1t2426,0315181i1o1t1z26,051c1i1n1v26,03051i1t1u1z262s2v,050g15181u1v262h3t,05071c1i1t26,051o1t1v1z26,04050i1i1v2628,050i1c24262h,04051m2u3438,0507132r3234,1k1m1v1z2e3t,1d1k1m1o1v1z,161l1o1v1z,0j1h1o1u253t,131o1z2i2w39,03051e1g1i1z';

export const lifeStandingTiles = (sector: number): readonly number[] =>
    LIFE_STANDING_CODES.split(',')[sector - 1]?.match(/../g)?.map((code) => parseInt(code, 36)) ?? [];
