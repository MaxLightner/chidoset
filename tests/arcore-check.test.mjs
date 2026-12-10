import test from 'node:test';import assert from 'node:assert/strict';import {lookupDevice} from '../website/arcore-check.mjs';
const devices=[{brand:'Samsung',name:'Galaxy S24 Ultra',aliases:['SM-S928B']},{brand:'Samsung',name:'Galaxy S24'},{brand:'Google',name:'Pixel 8'}];
test('ARCore lookup confirms exact names and aliases, not partial names',()=>{assert.equal(lookupDevice(devices,'samsung GALAXY s24 ultra').state,'yes');assert.equal(lookupDevice(devices,'SM-S928B').state,'yes');assert.equal(lookupDevice(devices,'Galaxy S24').state,'yes');assert.equal(lookupDevice(devices,'Galaxy').state,'idle');assert.equal(lookupDevice(devices,'iPhone 16').state,'no');assert.equal(lookupDevice(devices,'').state,'idle')});

import {readFileSync} from 'node:fs';
const official=JSON.parse(readFileSync(new URL('../website/arcore-devices.json',import.meta.url),'utf8')).devices;
test('Persian partial S22 shows the real three model variants and requires selection',()=>{
 for(const q of ['اس ۲۲','سامسونگ اس 22','S22','گلکسی اس۲۲']){
  const r=lookupDevice(official,q);
  assert.equal(r.state,'idle',q);
  assert.deepEqual(new Set(r.matches.map(d=>d.name)),new Set(['Galaxy S22 5G','Galaxy S22 Ultra 5G','Galaxy S22+ 5G']),q);
 }
 assert.equal(lookupDevice(official,'سامسونگ گلکسی اس ۲۲ اولترا ۵ جی').state,'yes');
 assert.equal(lookupDevice(official,'شیائومی پوکو ایکس ۳ پرو').state,'yes');
 assert.equal(lookupDevice(official,'اس ۲۲ مکس').state,'no');
});
