import assert from 'node:assert/strict';
import {littleTravellerProgress} from '../lib/littleTravellerProgress.ts';
assert.deepEqual(littleTravellerProgress(0),{total:0,level:1,within:0,toNext:250,percent:0});
assert.deepEqual(littleTravellerProgress(249),{total:249,level:1,within:249,toNext:1,percent:99.6});
assert.deepEqual(littleTravellerProgress(250),{total:250,level:2,within:0,toNext:250,percent:0});
assert.deepEqual(littleTravellerProgress(625),{total:625,level:3,within:125,toNext:125,percent:50});
assert.deepEqual(littleTravellerProgress(-5),littleTravellerProgress(0));
assert.deepEqual(littleTravellerProgress(NaN),littleTravellerProgress(0));
console.log('PASS: Little Traveller uses the existing 250-point explorer level rule and exact level boundaries');
