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
export const LIFE_STANDING_CODES = '051o2t2u2w353a,05060h0i1x1y1z2h2s35,1f1o1z2s323g,050j171m1o1v1x2i2k,1o222s3f3t,0i1o1z262s2u,011i1n1p1s1z,04051n2j383k3m,05081y1z2c2o2p2t2u2w353c3e3t3v,1e1q1z222i30333t,1o1r1u1z24333435363f,1j1o1z2i2l3g3i3j3k,0v0w0y14151h1o1s3t,01050d0g1f1g1h1i1o1r,1o2s333438393f3g3j3k,051z2832353i3j3u3w,051c2o36383h,0h1o1z2m2t2v,1o1z2h383j3l,1o1z253k3m3v,0216181h1o3s,051o1v2x2z38,050g1o1t262d2s3e3h,040g1t1u1y1z283l3y,0204051j1s1u,1c1o2s2u2w353n,050a1o1u1x2a2b,1z2b3k3t3v3x,0c0u181l1o3s,04050a161k1m1x,1a1g1o1q1y1z2h2j3133343c3g,050m1o1y282a,0506191j1o1w,1c1f1o1v262h,050g1n1t1v26,050s0v1o1t1v1z2526,03051i1o1t262k2n,05151i1l1o23252g,050g15181o1t262h,0515181n1o1t2426,0512151c1t1v1z26,1o1r1t1y1z2h2i2r323334373h3j3s3t3u,0105151c1h1v1y252g,1i1l1n1o232i34363k3n3t,050y1o272i2k3437,061c1j1o1u1y1z232425,051o1r1u1z24,04050g1t1v26,040t151c1i252s,0506141m1n1r1s1v262i2j,1h1j1o1u1v1z2u,040506071j2g2h2k2w,05071t1v1z26,,0p1i1n1o1t1y262i,050c0d12171r1t1z22,1f1o262j2u3s,021h1n1o262h,0315181i1o1t1z26,0i1c1n1v262j,05091t1u1v1z262s2v,050g15181u1v262h3t,050v1c24262j,0p1o1t1z2426,0405071i1t1v26,05091c1t1v26,04052p2u373i,05071i2r2t34,061a1k1x1z3t,1g1h1k1o1y1z,161l1o1v1z,03171h1o253t,1o1z2x2y3l3u,03051g1r1t1z';

export const lifeStandingTiles = (sector: number): readonly number[] =>
    LIFE_STANDING_CODES.split(',')[sector - 1]?.match(/../g)?.map((code) => parseInt(code, 36)) ?? [];
