import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { validateClanSaveWrite } from './_clan-save-validate.js';

// The clan treasury is server-owned. Items arrive through the atomic
// /api/clan/treasury/donate endpoint (audit #16, verifies ownership) and leave
// through /api/clan/treasury/transfer; currencies move only through their
// endpoints (#17). A non-admin save blob may only RE-ASSERT the treasury: it
// cannot raise it (a mint) or lower it (a stale re-assert from a Clan Hall copy
// loaded before another member's donation).

const member = { callerName: 'akira', isAdmin: false };
const admin = { callerName: '', isAdmin: true };

it('preserves an existing notice when another member replaces its contents using its ID', () => {
    const notice = { id: 'existing', author: 'kaze', title: 'Welcome', body: 'Stored announcement' };
    const prev = { name: 'Storm', founderName: 'Kaze', notices: [notice] };
    const { next } = validateClanSaveWrite(prev, { ...prev, notices: [
        { ...notice, author: 'akira', body: 'forged@example.com' },
    ] }, member);
    assert.deepEqual(next.notices, [notice]);
});

it('leadership may pin existing notices without replacing their author or text', () => {
    const notice = { id: 'existing', author: 'akira', title: 'Welcome', body: 'Stored announcement', pinned: false };
    const prev = { name: 'Storm', founderName: 'Kaze', notices: [notice] };
    const edit = { ...prev, notices: [{ ...notice, author: 'forged', body: 'changed', pinned: true }] };
    assert.deepEqual(validateClanSaveWrite(prev, edit, { callerName: 'kaze', isAdmin: false }).next.notices,
        [{ ...notice, pinned: true }]);
    assert.deepEqual(validateClanSaveWrite(prev, edit, { callerName: 'othermember', isAdmin: false }).next.notices, [notice]);
    assert.deepEqual(validateClanSaveWrite(prev, edit, admin).next.notices, edit.notices);
});

for (const pinned of [true, false]) it(`the stored author may ${pinned ? 'pin' : 'unpin'} their notice without changing its author or text`, () => {
    const notice = { id: 'own-notice', author: 'Aka Ito', title: 'Stored title', body: 'Stored text', pinned: !pinned };
    const prev = { name: 'Storm', founderName: 'Kaze', notices: [notice] };
    const incoming = { ...prev, notices: [{ ...notice, author: 'forged', title: 'Changed title', body: 'forged@example.com', pinned }] };
    assert.deepEqual(validateClanSaveWrite(prev, incoming, { callerName: 'akaito', isAdmin: false }).next.notices,
        [{ ...notice, pinned }]);
    // Claiming authorship in the submitted row never grants pin authority.
    incoming.notices[0].author = 'othermember';
    assert.deepEqual(validateClanSaveWrite(prev, incoming, { callerName: 'othermember', isAdmin: false }).next.notices,
        [notice]);
});

function clanWith(items: unknown, currency: Record<string, number> = {}) {
    return { name: 'Storm', founderName: 'Kaze', treasury: { ...currency, items } };
}
function items(next: { treasury?: Record<string, unknown> }) {
    return (next.treasury as Record<string, unknown>).items;
}

describe('validateClanSaveWrite — treasury.items lockdown (#16)', () => {
    it('allows a verbatim re-assert of the existing items (zero delta)', () => {
        const prev = clanWith([{ itemId: 'kunai', count: 3 }]);
        const { next, suppressed } = validateClanSaveWrite(prev, clanWith([{ itemId: 'kunai', count: 3 }]), member);
        assert.deepEqual(items(next), [{ itemId: 'kunai', count: 3 }]);
        assert.equal(suppressed.some((s) => s.includes('treasury.items')), false);
    });

    it('blocks removing items through the blob (the transfer endpoint moves them)', () => {
        // A member whose Clan Hall copy predates a donation re-asserts a list
        // without it. Accepting that would delete another member's gift.
        const prev = clanWith([{ itemId: 'kunai', count: 3 }, { itemId: 'scroll', count: 1 }]);
        const { next, suppressed } = validateClanSaveWrite(prev, clanWith([{ itemId: 'kunai', count: 1 }]), member);
        assert.deepEqual(items(next), [{ itemId: 'kunai', count: 3 }, { itemId: 'scroll', count: 1 }]);
        assert.ok(suppressed.some((s) => s.includes('treasury.items removal [kunai,scroll]')));
    });

    it('blocks removing items even for the Founder', () => {
        const prev = clanWith([{ itemId: 'scroll', count: 1 }]);
        const { next } = validateClanSaveWrite(prev, clanWith([]), { callerName: 'kaze', isAdmin: false });
        assert.deepEqual(items(next), [{ itemId: 'scroll', count: 1 }]);
    });

    it('lets admin remove items (bypass)', () => {
        const prev = clanWith([{ itemId: 'kunai', count: 3 }]);
        const { next, suppressed } = validateClanSaveWrite(prev, clanWith([]), admin);
        assert.deepEqual(items(next), []);
        assert.equal(suppressed.some((s) => s.includes('treasury.items')), false);
    });

    it('rejects a brand-new itemId (mint) and reverts to prev', () => {
        const prev = clanWith([{ itemId: 'kunai', count: 1 }]);
        const { next, suppressed } = validateClanSaveWrite(
            prev,
            clanWith([{ itemId: 'kunai', count: 1 }, { itemId: 'legendary-blade', count: 1 }]),
            member,
        );
        assert.deepEqual(items(next), [{ itemId: 'kunai', count: 1 }]);
        assert.equal(suppressed.some((s) => s.includes('legendary-blade')), true);
    });

    it('rejects raising the count of an existing item (mint) and reverts', () => {
        const prev = clanWith([{ itemId: 'kunai', count: 1 }]);
        const { next, suppressed } = validateClanSaveWrite(prev, clanWith([{ itemId: 'kunai', count: 99 }]), member);
        assert.deepEqual(items(next), [{ itemId: 'kunai', count: 1 }]);
        assert.equal(suppressed.some((s) => s.includes('treasury.items')), true);
    });

    it('lets admin add items (bypass)', () => {
        const prev = clanWith([{ itemId: 'kunai', count: 1 }]);
        const { next, suppressed } = validateClanSaveWrite(
            prev,
            clanWith([{ itemId: 'kunai', count: 1 }, { itemId: 'gift', count: 2 }]),
            admin,
        );
        assert.deepEqual(items(next), [{ itemId: 'kunai', count: 1 }, { itemId: 'gift', count: 2 }]);
        assert.equal(suppressed.some((s) => s.includes('treasury.items')), false);
    });
});

describe('validateClanSaveWrite — activeWar + warHistory are server-owned', () => {
    const founder = { callerName: 'kaze', isAdmin: false }; // matches founderName below
    const officer = { callerName: 'ren', isAdmin: false };
    const endsAt = Date.now() + 86_400_000;
    const war = { opponentClan: 'Rivals', enemyVillage: 'Sand', ourScore: 3, enemyScore: 1, startedAt: 1, endsAt };
    function clan(fields: Record<string, unknown>) {
        return {
            name: 'Storm', founderName: 'Kaze',
            members: [{ name: 'Kaze', isFounder: true }, { name: 'Ren' }, { name: 'Akira' }], roleOverrides: { Ren: 'Officer' },
            ...fields,
        };
    }
    function hist(next: { warHistory?: unknown }) {
        return next.warHistory;
    }

    it('allows a verbatim re-assert of warHistory by a regular member', () => {
        const prev = clan({ warHistory: [{ id: 'w1', result: 'Lost', warCrateId: '' }] });
        const { next, suppressed } = validateClanSaveWrite(prev, clan({ warHistory: [{ id: 'w1', result: 'Lost', warCrateId: '' }] }), member);
        assert.deepEqual(hist(next), [{ id: 'w1', result: 'Lost', warCrateId: '' }]);
        assert.equal(suppressed.some((s) => s.includes('warHistory')), false);
    });

    it('a re-sent empty history on a clan with none is no edit', () => {
        const { next, suppressed } = validateClanSaveWrite(clan({}), clan({ warHistory: [] }), member);
        assert.equal(hist(next), undefined);
        assert.equal(suppressed.some((s) => s.includes('warHistory')), false);
    });

    for (const [who, ctx] of [['a member', member], ['an Officer', officer], ['the Founder', founder]] as const) {
        it(`refuses ${who} rewriting a history entry`, () => {
            const prev = clan({ warHistory: [{ id: 'w1', result: 'Lost', warCrateId: '' }] });
            const { next, suppressed } = validateClanSaveWrite(prev, clan({ warHistory: [{ id: 'w1', result: 'Won', warCrateId: 'crate-1' }] }), ctx);
            assert.deepEqual(hist(next), [{ id: 'w1', result: 'Lost', warCrateId: '' }]);
            assert.ok(suppressed.some((s) => s.includes('warHistory change via save blob blocked')));
        });

        it(`refuses ${who} appending a history entry`, () => {
            const prev = clan({ warHistory: [{ id: 'w1', result: 'Lost' }] });
            const { next } = validateClanSaveWrite(prev, clan({ warHistory: [{ id: 'w2', result: 'Won', warCrateId: 'c2' }, { id: 'w1', result: 'Lost' }] }), ctx);
            assert.deepEqual(hist(next), [{ id: 'w1', result: 'Lost' }]);
        });

        it(`refuses ${who} shortening the history`, () => {
            const prev = clan({ warHistory: [{ id: 'w1', result: 'Lost' }] });
            assert.deepEqual(hist(validateClanSaveWrite(prev, clan({ warHistory: [] }), ctx).next), [{ id: 'w1', result: 'Lost' }]);
        });

        it(`refuses ${who} raising the war scores`, () => {
            const prev = clan({ activeWar: war });
            const { next, suppressed } = validateClanSaveWrite(prev, clan({ activeWar: { ...war, ourScore: 103, enemyScore: 0 } }), ctx);
            assert.deepEqual(next.activeWar, war);
            assert.ok(suppressed.some((s) => s.includes('activeWar change via save blob blocked')));
        });

        it(`refuses ${who} declaring or ending a war through the blob`, () => {
            const declared = validateClanSaveWrite(clan({}), clan({ activeWar: war }), ctx);
            assert.equal(declared.next.activeWar, undefined);
            const ended = validateClanSaveWrite(clan({ activeWar: war }), clan({ activeWar: null }), ctx);
            assert.deepEqual(ended.next.activeWar, war);
        });
    }

    it('keeps a stored war on a write that leaves it out', () => {
        const prev = clan({ activeWar: war, warHistory: [{ id: 'w1' }] });
        const { next, suppressed } = validateClanSaveWrite(prev, clan({ recruitment: 'Join us' }), member);
        assert.deepEqual(next.activeWar, war);
        assert.deepEqual(hist(next), [{ id: 'w1' }]);
        assert.equal(suppressed.some((s) => s.includes('activeWar') || s.includes('warHistory')), false);
    });

    it('still finalizes a stale stored war on the server', () => {
        const stale = { ...war, ourScore: 4, enemyScore: 2, endsAt: Date.now() - 2 * 86_400_000 };
        const { next } = validateClanSaveWrite(clan({ activeWar: stale }), clan({ activeWar: { ...stale, ourScore: 0, enemyScore: 90 } }), member);
        assert.equal(next.activeWar, undefined);
        const [archived] = hist(next) as Array<Record<string, unknown>>;
        assert.equal(archived.result, 'Won');
        assert.equal(archived.finalScore, '4 - 2');
    });

    it('allows a full admin to change warHistory and the war', () => {
        const prev = clan({ activeWar: war, warHistory: [{ id: 'w1', result: 'Lost' }] });
        const { next } = validateClanSaveWrite(prev, clan({ activeWar: { ...war, ourScore: 9 }, warHistory: [{ id: 'w9', result: 'Won' }] }), admin);
        assert.deepEqual(hist(next), [{ id: 'w9', result: 'Won' }]);
        assert.equal((next.activeWar as Record<string, unknown>).ourScore, 9);
        assert.equal(validateClanSaveWrite(prev, clan({ activeWar: null }), admin).next.activeWar, undefined);
    });
});

describe('validateClanSaveWrite — bootstrap (first clan write, #2)', () => {
    it('keeps founderName + self-membership when the founder creates the clan', () => {
        const ctx = { callerName: 'akira', isAdmin: false };
        const incoming = {
            name: 'Storm', village: 'Leaf', founderName: 'Akira', createdAt: 123,
            members: [{ name: 'Akira', isFounder: true }],
        };
        const { next, suppressed } = validateClanSaveWrite(null, incoming, ctx);
        assert.equal(next.founderName, 'Akira');
        assert.deepEqual(next.members, [{ name: 'Akira', isFounder: true }]);
        assert.equal(next.createdAt, 123);
        assert.equal(suppressed.some((s) => s.includes('founderName')), false);
        assert.equal(suppressed.some((s) => s.includes('members illegal')), false);
    });

    it('matches a multi-word founder via safeName (Aka Ito → akaito)', () => {
        const ctx = { callerName: 'akaito', isAdmin: false };
        const incoming = { name: 'Storm', village: 'Leaf', founderName: 'Aka Ito', members: [{ name: 'Aka Ito', isFounder: true }] };
        const { next, suppressed } = validateClanSaveWrite(null, incoming, ctx);
        assert.equal(next.founderName, 'Aka Ito');
        assert.deepEqual(next.members, [{ name: 'Aka Ito', isFounder: true }]);
        assert.equal(suppressed.length, 0);
    });

    it('does NOT let a non-founder bootstrap someone else as founder', () => {
        const ctx = { callerName: 'mallory', isAdmin: false };
        const incoming = { name: 'Storm', village: 'Leaf', founderName: 'Akira', members: [{ name: 'Akira', isFounder: true }] };
        const { next, suppressed } = validateClanSaveWrite(null, incoming, ctx);
        assert.notEqual(next.founderName, 'Akira');
        assert.equal(suppressed.some((s) => s.includes('founderName')), true);
    });

    it('still pins founderName on an EXISTING clan (no bootstrap)', () => {
        const prev = { name: 'Storm', founderName: 'Kaze' };
        const ctx = { callerName: 'akira', isAdmin: false };
        const { next, suppressed } = validateClanSaveWrite(prev, { name: 'Storm', founderName: 'Akira' }, ctx);
        assert.equal(next.founderName, 'Kaze');
        assert.equal(suppressed.some((s) => s.includes('founderName')), true);
    });

    it('recognizes a stored multi-word founder on later writes (callerRole via safeName)', () => {
        // Founder "Aka Ito" kicks a member on a later (non-bootstrap) write.
        // Under the old lower() comparison "aka ito" !== slug "akaito", so the
        // founder was unrecognized and the kick reverted.
        const prev = { name: 'Storm', founderName: 'Aka Ito', members: [{ name: 'Aka Ito' }, { name: 'Grunt' }] };
        const ctx = { callerName: 'akaito', isAdmin: false };
        const { next, suppressed } = validateClanSaveWrite(prev, { ...prev, members: [{ name: 'Aka Ito' }] }, ctx);
        assert.deepEqual(next.members, [{ name: 'Aka Ito' }]);
        assert.equal(suppressed.some((s) => s.includes('members illegal')), false);
    });

    it('does not relax treasury minting on bootstrap (war crate / currency stay locked)', () => {
        const ctx = { callerName: 'akira', isAdmin: false };
        const incoming = {
            name: 'Storm', village: 'Leaf', founderName: 'Akira',
            members: [{ name: 'Akira', isFounder: true }],
            treasury: { ryo: 999999, items: [{ itemId: 'legendary-blade', count: 1 }] },
        };
        const { next, suppressed } = validateClanSaveWrite(null, incoming, ctx);
        assert.equal((next.treasury as Record<string, number>).ryo, 0);
        assert.deepEqual((next.treasury as Record<string, unknown>).items, []);
        assert.equal(suppressed.some((s) => s.includes('treasury')), true);
    });
});

describe('validateClanSaveWrite — non-member join requests', () => {
    // The save-handler membership gate lets a non-member's write through ONLY
    // when it's a bona-fide self-join-request; the validator below is the
    // second layer that enforces a non-member can add ONLY their own entry.
    function clanWithReqs(reqs: Record<string, unknown>[], members: Record<string, unknown>[] = [{ name: 'Kaze' }]) {
        return { name: 'Storm', founderName: 'Kaze', members, joinRequests: reqs };
    }

    it('lets a non-member add their OWN join request', () => {
        const ctx = { callerName: 'newbie', isAdmin: false };
        const prev = clanWithReqs([]);
        const { next, suppressed } = validateClanSaveWrite(prev, clanWithReqs([{ name: 'Newbie' }]), ctx);
        assert.deepEqual(next.joinRequests, [{ name: 'Newbie' }]);
        assert.equal(suppressed.some((s) => s.includes('joinRequest')), false);
    });

    it('recognizes a multi-word requester via safeName ("Aka Ito" → akaito)', () => {
        const ctx = { callerName: 'akaito', isAdmin: false };
        const prev = clanWithReqs([]);
        const { next, suppressed } = validateClanSaveWrite(prev, clanWithReqs([{ name: 'Aka Ito' }]), ctx);
        assert.deepEqual(next.joinRequests, [{ name: 'Aka Ito' }]);
        assert.equal(suppressed.some((s) => s.includes('joinRequest')), false);
    });

    it('blocks a non-member adding SOMEONE ELSE as a requester (reverts to prev)', () => {
        const ctx = { callerName: 'mallory', isAdmin: false };
        const prev = clanWithReqs([]);
        const { next, suppressed } = validateClanSaveWrite(prev, clanWithReqs([{ name: 'Victim' }]), ctx);
        assert.deepEqual(next.joinRequests, []);
        assert.equal(suppressed.some((s) => s.includes('joinRequest illegal add')), true);
    });

    it('does not let a non-member delete another pending request (admin-role only)', () => {
        const ctx = { callerName: 'newbie', isAdmin: false };
        const prev = clanWithReqs([{ name: 'Other' }]);
        // Non-member tries to add self AND wipe the existing request.
        const { next, suppressed } = validateClanSaveWrite(prev, clanWithReqs([{ name: 'Newbie' }]), ctx);
        assert.deepEqual(next.joinRequests, [{ name: 'Other' }]);
        assert.equal(suppressed.some((s) => s.includes('joinRequest illegal remove')), true);
    });
});

describe('validateClanSaveWrite — currency lockdown (#17, step 1a)', () => {
    it('blocks a non-admin clan ryo increase via the save blob (credit-without-debit)', () => {
        const prev = clanWith([], { ryo: 0 });
        const { next, suppressed } = validateClanSaveWrite(prev, clanWith([], { ryo: 1_000_000 }), member);
        assert.equal((next.treasury as Record<string, number>).ryo, 0); // kept at prev, NOT credited
        assert.equal(suppressed.some((s) => s.includes('treasury.ryo increase via save blob blocked')), true);
    });

    it('blocks a non-admin special-currency increase too (e.g. fateShards)', () => {
        const prev = clanWith([], { fateShards: 3 });
        const { next, suppressed } = validateClanSaveWrite(prev, clanWith([], { fateShards: 99 }), member);
        assert.equal((next.treasury as Record<string, number>).fateShards, 3);
        assert.equal(suppressed.some((s) => s.includes('treasury.fateShards increase via save blob blocked')), true);
    });

    it('allows a zero-delta re-assert (post-donate the client re-saves the credited value)', () => {
        const prev = clanWith([], { ryo: 5000, fateShards: 2 });
        const { next, suppressed } = validateClanSaveWrite(prev, clanWith([], { ryo: 5000, fateShards: 2 }), member);
        assert.equal((next.treasury as Record<string, number>).ryo, 5000);
        assert.equal(suppressed.some((s) => s.includes('increase via save blob blocked')), false);
    });

    it('allows an admin to increase clan currency (admin bypass)', () => {
        const prev = clanWith([], { ryo: 0 });
        const { next } = validateClanSaveWrite(prev, clanWith([], { ryo: 5000 }), admin);
        assert.equal((next.treasury as Record<string, number>).ryo, 5000);
    });

    it('blocks a warSupply increase too (collected via /api/clan/territory/collect-supply, step 1b)', () => {
        const prev = clanWith([], { warSupply: 10 });
        const { next, suppressed } = validateClanSaveWrite(prev, clanWith([], { warSupply: 60 }), member);
        assert.equal((next.treasury as Record<string, number>).warSupply, 10); // kept at prev, not credited
        assert.equal(suppressed.some((s) => s.includes('treasury.warSupply increase via save blob blocked')), true);
    });

    it('allows an admin warSupply change, but not a decrease from the Founder', () => {
        const prevAdmin = clanWith([], { warSupply: 0 });
        assert.equal((validateClanSaveWrite(prevAdmin, clanWith([], { warSupply: 500 }), admin).next.treasury as Record<string, number>).warSupply, 500);
        const prevSpend = clanWith([], { warSupply: 100 });
        const founderCtx = { callerName: 'kaze', isAdmin: false }; // founderName 'Kaze' → admin-role
        const founderWrite = validateClanSaveWrite(prevSpend, clanWith([], { warSupply: 0 }), founderCtx);
        assert.equal((founderWrite.next.treasury as Record<string, number>).warSupply, 100);
        assert.ok(founderWrite.suppressed.some((s) => s.includes('treasury.warSupply decrease via save blob blocked')));
        assert.equal((validateClanSaveWrite(prevSpend, clanWith([], { warSupply: 0 }), admin).next.treasury as Record<string, number>).warSupply, 0);
    });
});

// The Clan Hall saves the whole clan document from a copy it loaded when the
// hall opened — minutes old — for routine leadership actions (recruitment text,
// a notice, a role change). If a member donated since, that copy is lower than
// the server, and the old leadership-withdrawal rule accepted it.
describe('validateClanSaveWrite — a stale leadership re-assert cannot erase a donation', () => {
    it('keeps every currency and item a member donated after the Founder loaded the hall', () => {
        const afterDonation = clanWith([{ itemId: 'gift', count: 1 }], { ryo: 5_000, fateShards: 2, boneCharms: 3, auraStones: 1, mythicSeals: 1, warSupply: 40, provisions: 12 });
        const staleCopy = clanWith([], { ryo: 1_000, fateShards: 0, boneCharms: 0, auraStones: 0, mythicSeals: 0, warSupply: 0, provisions: 0 });
        const { next } = validateClanSaveWrite(afterDonation, { ...staleCopy, recruitment: 'Recruiting strong genin.' }, { callerName: 'kaze', isAdmin: false });
        assert.deepEqual(next.treasury, afterDonation.treasury);
        assert.equal(next.recruitment, 'Recruiting strong genin.', 'the rest of the write still lands');
    });
});

describe('validateClanSaveWrite — clan xp/level lockdown (server-credited only)', () => {
    function clanXp(level: number, xp: number) {
        return { name: 'Storm', founderName: 'Kaze', level, xp };
    }
    it('blocks a non-admin clan LEVEL jump via the save blob (would forge the hall-tier gate)', () => {
        const { next, suppressed } = validateClanSaveWrite(clanXp(3, 100), clanXp(100, 100), member);
        assert.equal(next.level, 3); // kept at prev, NOT forged to 100
        assert.equal(suppressed.some((s) => s.includes('clan level change via save blob blocked')), true);
    });
    it('blocks a non-admin clan XP increase via the save blob', () => {
        const { next, suppressed } = validateClanSaveWrite(clanXp(3, 100), clanXp(3, 999_999), member);
        assert.equal(next.xp, 100);
        assert.equal(suppressed.some((s) => s.includes('clan xp change via save blob blocked')), true);
    });
    it('reverts a STALE lower xp to prev (no XP lost when a stale client re-saves)', () => {
        // A concurrent server credit moved xp to 500; a stale client posts 100.
        const { next } = validateClanSaveWrite(clanXp(5, 500), clanXp(5, 100), member);
        assert.equal(next.xp, 500); // server value preserved, stale client value ignored
    });
    it('allows a zero-delta re-assert of xp/level (client re-saves the credited value)', () => {
        const { next, suppressed } = validateClanSaveWrite(clanXp(5, 250), clanXp(5, 250), member);
        assert.equal(next.level, 5);
        assert.equal(next.xp, 250);
        assert.equal(suppressed.some((s) => s.includes('via save blob blocked')), false);
    });
    it('lets admin set xp/level (bypass)', () => {
        const { next } = validateClanSaveWrite(clanXp(3, 100), clanXp(50, 4_000), admin);
        assert.equal(next.level, 50);
        assert.equal(next.xp, 4_000);
    });
    it('allows a fresh clan bootstrap at level 1 / xp 0', () => {
        const { next, suppressed } = validateClanSaveWrite(
            null,
            { name: 'New', founderName: 'Akira', level: 1, xp: 0 },
            { callerName: 'akira', isAdmin: false },
        );
        assert.equal(next.level, 1);
        assert.equal(next.xp, 0);
        assert.equal(suppressed.some((s) => s.includes('via save blob blocked')), false);
    });
});

describe('validateClanSaveWrite — new notices are attributed and moderated (2026-11-04)', () => {
    const base = { ...clanWith([], {}), notices: [] as Record<string, unknown>[] };
    it('a new notice with no author is refused (it used to skip the author check)', () => {
        const { next, suppressed } = validateClanSaveWrite(base, { ...base, notices: [{ id: 'n1', title: 'Hi', body: 'All hands' }] }, member);
        assert.deepEqual((next as { notices: unknown[] }).notices, []);
        assert.ok(suppressed.some((s) => s.startsWith('clan notice rejected')));
    });
    it("a member's notice text is moderated and capped", () => {
        const notice = { id: 'n2', author: 'akira', title: 'Muster', body: `mail kai@example.com ${'x'.repeat(5000)}` };
        const { next } = validateClanSaveWrite(base, { ...base, notices: [notice] }, member);
        const [kept] = (next as { notices: Array<{ body: string; author: string }> }).notices;
        assert.equal(kept.author, 'akira');
        assert.ok(!kept.body.includes('kai@example.com'), kept.body.slice(0, 80));
        assert.ok(kept.body.length <= 600, String(kept.body.length));
    });
    it('an admin notice is kept verbatim', () => {
        const notice = { id: 'n3', author: 'System', title: 'Season', body: 'See https://shinobijourney.com/news' };
        const { next } = validateClanSaveWrite(base, { ...base, notices: [notice] }, admin);
        assert.deepEqual((next as { notices: unknown[] }).notices, [notice]);
    });
});

describe('validateClanSaveWrite — wrong-type fields and roster counters (2026-10-15)', () => {
    it('a null treasury, notices or members keeps the stored value instead of wiping it', () => {
        const prev = { ...clanWith([{ itemId: 'kunai', count: 3 }], { ryo: 5_000, mythicSeals: 2 }), notices: [{ text: 'hi' }], members: [{ name: 'Akira' }] };
        for (const field of ['treasury', 'notices', 'members']) {
            const { next, suppressed } = validateClanSaveWrite(prev, { ...prev, [field]: field === 'members' ? 'x' : null }, member);
            assert.deepEqual((next as Record<string, unknown>)[field], (prev as Record<string, unknown>)[field], field);
            assert.ok(suppressed.some((s) => s.startsWith(`${field}: wrong type`)), field);
        }
    });

    const month = new Date().toISOString().slice(0, 7);
    // Long-standing members: their whole month's counters belong to this clan.
    const roster = { name: 'Storm', founderName: 'Kaze', memberJoinedAt: { akira: 1_000, kaze: 1_000 }, members: [
        { name: 'Akira', battleContrib: 2, eventContrib: 1, missionContrib: 0, level: 20, month },
        { name: 'Kaze', battleContrib: 5, eventContrib: 3, missionContrib: 1, level: 60, month },
    ] };
    const forged = (rows: Array<Record<string, unknown>>) => ({ ...roster, members: rows });

    it("a member cannot raise another member's counters, nor their own past the server character", () => {
        const callerCharacter = { level: 22, clanBattleContrib: 4, clanEventContrib: 1, clanMissionContrib: 0, clanContribMonth: month };
        const { next } = validateClanSaveWrite(roster, forged([
            { name: 'Akira', battleContrib: 999, eventContrib: 999, missionContrib: 999, level: 99, month },
            { name: 'Kaze', battleContrib: 999, eventContrib: 999, missionContrib: 999, level: 99, month },
        ]), { ...member, callerCharacter });
        const rows = next.members as Array<Record<string, unknown>>;
        assert.deepEqual(rows[0], { name: 'Akira', battleContrib: 4, eventContrib: 1, missionContrib: 0, level: 22, month }, 'own row = the server counters');
        assert.deepEqual(rows[1], roster.members[1], "another member's row keeps its stored numbers");
    });

    it('keeps a server-credited row value above the character counter (Anbu raids credit the row)', () => {
        const callerCharacter = { level: 20, clanBattleContrib: 0, clanEventContrib: 0, clanMissionContrib: 0, clanContribMonth: month };
        const { next } = validateClanSaveWrite(roster, roster, { ...member, callerCharacter });
        assert.equal((next.members as Array<Record<string, unknown>>)[0].eventContrib, 1);
    });

    it('refreshes a spaced display name from its own slug-authenticated character only', () => {
        const prev = { name: 'Storm', founderName: 'Kaze', memberJoinedAt: { akaito: 1_000, othermember: 1_000 }, members: [
            { name: 'Aka Ito', missionContrib: 0, battleContrib: 2, level: 1, month },
            { name: 'Other Member', missionContrib: 3, battleContrib: 4, level: 20, month },
        ] };
        const { next } = validateClanSaveWrite(prev, { ...prev, members: prev.members.map(row => ({
            ...row, missionContrib: 999, battleContrib: 999, level: 99,
        })) }, { callerName: 'akaito', isAdmin: false, callerCharacter: {
            level: 2, clanMissionContrib: 5, clanBattleContrib: 1, clanContribMonth: month,
        } });
        assert.deepEqual(next.members, [
            { name: 'Aka Ito', missionContrib: 5, battleContrib: 2, level: 2, month },
            prev.members[1],
        ]);
    });

    it('a newly added row starts its counters at 0', () => {
        const { next } = validateClanSaveWrite(roster, forged([...roster.members, { name: 'Newbie', battleContrib: 999, level: 99 }]),
            { callerName: 'kaze', isAdmin: false });
        const added = (next.members as Array<Record<string, unknown>>).find((row) => row.name === 'Newbie');
        assert.ok(added, 'the founder may add a member');
        assert.equal(added.battleContrib, 0);
        assert.equal(added.level, undefined);
    });

    it('a member who joined mid-month brings none of their earlier counters (clan-hopping)', () => {
        // A busy month in clan A must not satisfy clan B's counter missions too.
        const hopper = { level: 30, clanBattleContrib: 40, clanEventContrib: 9, clanMissionContrib: 50, clanContribMonth: month };
        const added = validateClanSaveWrite(roster, forged([...roster.members, { name: 'Hopper', missionContrib: 999, battleContrib: 999, month }]),
            { callerName: 'kaze', isAdmin: false }).next;
        const hopperRow = (rows: unknown) => (rows as Array<Record<string, unknown>>).find((row) => row.name === 'Hopper')!;
        assert.equal(hopperRow(added.members).month, undefined, 'a leader cannot stamp a month on a row they add');

        const first = validateClanSaveWrite(added, added, { callerName: 'hopper', isAdmin: false, callerCharacter: hopper }).next;
        assert.equal(hopperRow(first.members).missionContrib, 0);
        assert.equal(hopperRow(first.members).battleContrib, 0);

        // What they do after joining counts.
        const later = validateClanSaveWrite(first, first, { callerName: 'hopper', isAdmin: false,
            callerCharacter: { ...hopper, clanMissionContrib: 53, clanBattleContrib: 41 } }).next;
        assert.equal(hopperRow(later.members).missionContrib, 3);
        assert.equal(hopperRow(later.members).battleContrib, 1);
    });

    it('the counter offsets are server-owned', () => {
        const forgedBase = { ...roster, memberContribBase: { akira: { since: 1_000, month, battle: -99, event: -99, mission: -99 } } };
        const callerCharacter = { level: 22, clanBattleContrib: 4, clanEventContrib: 1, clanMissionContrib: 0, clanContribMonth: month };
        const { next } = validateClanSaveWrite(roster, forgedBase, { ...member, callerCharacter });
        assert.equal((next.members as Array<Record<string, unknown>>)[0].battleContrib, 4, 'a forged negative offset is ignored');
        assert.deepEqual((next as Record<string, unknown>).memberContribBase, { akira: { since: 1_000, month, battle: 0, event: 0, mission: 0 } });
    });

    it('an authenticated admin may still correct roster numbers by hand', () => {
        const edited = forged([{ ...roster.members[0], battleContrib: 7 }, roster.members[1]]);
        const { next } = validateClanSaveWrite(roster, edited, admin);
        assert.equal((next.members as Array<Record<string, unknown>>)[0].battleContrib, 7);
    });
});
