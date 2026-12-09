import test from 'node:test';import assert from 'node:assert/strict';import {estimate} from '../website/estimate-domain.mjs';
test('annual first and discounted additional users',()=>{assert.equal(estimate(1).total,12000000);assert.equal(estimate(3).total,16800000)});
test('mixed sets and annual licenses',()=>{const r=estimate(3,{modern:2,classic:1,bedroom:1,office:2,dining:1});assert.equal(r.models,25500000);assert.equal(r.total,42300000);assert.equal(r.sets,7);assert.equal(r.subtotals.modern,9000000);});
test('invalid quantities are clamped',()=>{assert.equal(estimate(-5,{modern:-2,bedroom:NaN}).total,12000000);assert.equal(estimate(2.8,{dining:1.9}).total,16400000);});
