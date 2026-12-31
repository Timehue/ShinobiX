import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MerchantRunView } from '../../../shared/merchant-run';
import { merchantCartRide } from './use-merchant-run';

/* The cart carries a rider to its new sector, and nobody else. */

const view = (patch: Partial<MerchantRunView> = {}, me: Partial<MerchantRunView['me']> = {}) =>
    ({ id: 'run1', status: 'travelling', sector: 38, previous: 39, me: { aboard: true, out: false, ...me }, ...patch }) as MerchantRunView;

test('a rider still where the cart left is carried to where it went', () => {
    assert.equal(merchantCartRide(view(), 39), 38);
    assert.equal(merchantCartRide(view({ status: 'arrived' }, { landing: true }), 39), 38, 'the last road into the gate too');
    assert.equal(merchantCartRide(view({ status: 'arrived' }, { landing: false }), 39), null, 'passing that sector later is just passing it');
});

test('nobody else is moved', () => {
    assert.equal(merchantCartRide(null, 39), null);
    assert.equal(merchantCartRide(view(), 38), null, 'already with the cart');
    assert.equal(merchantCartRide(view(), 12), null, 'walked off somewhere else');
    assert.equal(merchantCartRide(view(), null), null);
    assert.equal(merchantCartRide(view({}, { aboard: false }), 39), null, 'not aboard');
    assert.equal(merchantCartRide(view({}, { out: true }), 39), null, 'beaten off the cart');
    assert.equal(merchantCartRide(view({ previous: null }), 39), null, 'the cart has not moved yet');
    assert.equal(merchantCartRide(view({ status: 'robbed' }), 39), null);
});
