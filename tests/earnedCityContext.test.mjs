// Run with Node 22.18+ or 24. No network or database.
import assert from 'node:assert/strict';
import {parseEarnedCityContext,earnedCityLabel,earnedCityContextFor,earnedPostContext,memoryTitle,memoryLocation} from '../lib/earnedCityContext.ts';
const row={activity_id:'a',city_id:'paris',city_name:'Paris',country:'France',activity_title:'Visit the bakery',list_number:3};
const snapshot=parseEarnedCityContext(row,'a');
assert.ok(snapshot);
assert.equal(earnedCityLabel(snapshot),'Paris #3');
assert.equal(parseEarnedCityContext(row,'different'),null);
for(const invalid of [
  null,[],{}, {...row,list_number:0},{...row,list_number:-1},{...row,list_number:'3'},
  {...row,list_number:3.5},{...row,list_number:Infinity},{...row,city_name:''},{...row,activity_title:null}
])assert.equal(parseEarnedCityContext(invalid),null);
const map=new Map([['p',snapshot]]);
assert.equal(earnedCityContextFor(map,'p','a'),snapshot);
assert.equal(earnedCityContextFor(map,'p','b'),null);
const post={id:'p',activity_id:'a',post_type:'completed_experience',personal_experience_id:null};
assert.equal(earnedPostContext(map,post),snapshot);
assert.equal(earnedPostContext(map,{...post,personal_experience_id:'quest'}),null);
assert.equal(earnedPostContext(map,{...post,post_type:'discovery'}),null);
assert.equal(earnedPostContext(map,{...post,activity_id:null}),null);
assert.equal(earnedPostContext(map,{...post,id:'old'}),null);
const current={title:'Corrected bakery name',cityName:'Paris',country:'France',earnedCityContext:snapshot};
assert.equal(memoryTitle(current),'Visit the bakery');
assert.equal(memoryLocation(current),'Paris #3 · France');
assert.equal(memoryTitle({...current,earnedCityContext:null}),'Corrected bakery name');
assert.equal(memoryLocation({...current,earnedCityContext:null}),'Paris · France');
const future=parseEarnedCityContext({...row,activity_title:'Corrected bakery name',list_number:7});
assert.equal(earnedCityLabel(future),'Paris #7');
assert.equal(earnedCityLabel(snapshot),'Paris #3');
console.log('PASS: earned context validation, historical labels, eligibility, and legacy fallback');
