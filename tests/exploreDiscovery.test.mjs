// Run with Node 22.18+ or 24. No database or network needed.
import assert from 'node:assert/strict';
import {exploreCityMatches,exploreCountryOptions,exploreRegionOptions,linkExploreRegions,exploreInterestOptions,exploreInterestMatches,EXPLORE_INTEREST_PAGE_SIZE} from '../lib/exploreDiscovery.ts';

const montreal={id:'montreal',name:'Montréal',country:'Canada',slug:'montreal'};
const vancouver={id:'vancouver',name:'Vancouver',country:'Canada',slug:'vancouver'};
const paris={id:'paris',name:'Paris',country:'France',slug:'paris'};
const mexico={id:'mexico',name:'Mexico City',country:'Mexico',slug:'mexico-city'};
const cities=[montreal,vancouver,paris,mexico];
assert.deepEqual(exploreCountryOptions(cities),[{key:'canada',label:'Canada'},{key:'france',label:'France'},{key:'mexico',label:'Mexico'}]);
assert.deepEqual(exploreCityMatches(cities,'  MONTREAL  ',null),[montreal]);
assert.deepEqual(exploreCityMatches(cities,'canada',null),[montreal,vancouver]);
assert.deepEqual(exploreCityMatches(cities,'montreal canada',null),[montreal]);
assert.deepEqual(exploreCityMatches(cities,'', 'canada'),[montreal,vancouver]);
assert.deepEqual(exploreCityMatches(cities,'Van','canada'),[vancouver]);
assert.deepEqual(exploreCityMatches(cities,'Paris','canada'),[]);
assert.deepEqual(exploreCityMatches(cities,'',null),cities);
assert.deepEqual(exploreCityMatches(cities,'no match',null),[]);
assert.deepEqual(cities,[montreal,vancouver,paris,mexico]);
const a=(id,category,publicationStatus='published')=>({id,category,publicationStatus});
const items=[a('food','Food & Drink'),a('park','Outdoors'),a('view','Iconic View'),a('legacy-view',' Views '),a('neighbourhood','Neighbourhood'),a('legacy-neighbourhood','Neighborhoods'),a('extra','Sports'),a('blank',null),a('draft','Outdoors','draft'),a('archive','Culture','archived')];
const choices=exploreInterestOptions(items);
assert.equal(choices[0].count,8);
assert.equal(choices.find(o=>o.key==='iconic view').count,2);
assert.equal(choices.find(o=>o.key==='neighbourhood').count,2);
assert.equal(choices.find(o=>o.key==='culture').count,0);
assert.equal(choices.find(o=>o.key==='sports').label,'Sports');
assert.equal(choices.find(o=>o.key==='').label,'Uncategorized');
assert.deepEqual(exploreInterestMatches(items,'outdoors').map(i=>i.id),['park']);
assert.deepEqual(exploreInterestMatches(items,'iconic view').map(i=>i.id),['view','legacy-view']);
assert.deepEqual(exploreInterestMatches(items,'neighbourhood').map(i=>i.id),['neighbourhood','legacy-neighbourhood']);
assert.deepEqual(exploreInterestMatches(items,'').map(i=>i.id),['blank']);
assert.deepEqual(exploreInterestMatches(items,'culture'),[]);
assert.deepEqual(exploreInterestMatches(items,null).map(i=>i.id),items.slice(0,8).map(i=>i.id));
const many=Array.from({length:EXPLORE_INTEREST_PAGE_SIZE+3},(_,i)=>a(String(i),'Outdoors'));
assert.equal(exploreInterestMatches(many,'outdoors').length,EXPLORE_INTEREST_PAGE_SIZE+3);
console.log('PASS: destination search, accent/case handling, country intersections, published interest results, aliases, counts and complete matching results');

// Canonical memberships, not region-name guessing; fixtures are synthetic.
const regions=[
  {id:'qc',country:'Canada',name:'Québec',region_kind:'province'},
  {id:'bc',country:'Canada',name:'British Columbia',region_kind:'province'},
  {id:'on',country:'Canada',name:'Ontario',region_kind:'province'},
  {id:'other-qc',country:'France',name:'Québec',region_kind:'region'},
];
const rawCities=[
  {...montreal,region_id:'qc',activityCount:3},
  {id:'quebec',name:'Québec City',country:'Canada',slug:'quebec',region_id:'qc',activityCount:2},
  {...vancouver,region_id:'bc',activityCount:4},
  {id:'ottawa',name:'Ottawa',country:'Canada',slug:'ottawa',region_id:null,activityCount:1},
  {...paris,region_id:'other-qc',activityCount:7},
  {...mexico,region_id:null,activityCount:5},
];
const linked=linkExploreRegions(rawCities,regions);
assert.equal(linked[0].regionName,'Québec');
assert.equal(linked[3].regionName,null);
assert.deepEqual(exploreRegionOptions(linked,regions,'canada'),[
  {key:'region:bc',label:'British Columbia',kind:'province',cityCount:1,officialCount:4},
  {key:'region:on',label:'Ontario',kind:'province',cityCount:0,officialCount:0},
  {key:'region:qc',label:'Québec',kind:'province',cityCount:2,officialCount:5},
  {key:'unassigned',label:'Cities without a region',kind:null,cityCount:1,officialCount:1},
]);
assert.deepEqual(exploreRegionOptions(linked,regions,'france').map(r=>r.key),['region:other-qc']);
assert.deepEqual(exploreRegionOptions(linked,regions,'mexico'),[]);
assert.deepEqual(exploreRegionOptions(linked,regions,null),[]);
assert.deepEqual(exploreCityMatches(linked,'','canada','region:qc').map(c=>c.id),['montreal','quebec']);
assert.deepEqual(exploreCityMatches(linked,'montreal','canada','region:qc').map(c=>c.id),['montreal']);
assert.deepEqual(exploreCityMatches(linked,'vancouver','canada','region:qc'),[]);
assert.deepEqual(exploreCityMatches(linked,'quebec canada',null).map(c=>c.id),['montreal','quebec']);
assert.deepEqual(exploreCityMatches(linked,'quebec',null).map(c=>c.id),['montreal','quebec','paris']);
assert.deepEqual(exploreCityMatches(linked,'','canada','unassigned').map(c=>c.id),['ottawa']);
assert.deepEqual(exploreCityMatches(linked,'','canada','region:on'),[]);
assert.deepEqual(exploreCityMatches(linked,'','canada','region:other-qc'),[]);
assert.deepEqual(exploreCityMatches(linked,'','canada',null).map(c=>c.id),['montreal','quebec','vancouver','ottawa']);
assert.deepEqual(exploreCityMatches(linked,'','mexico').map(c=>c.id),['mexico']);
assert.deepEqual(exploreCityMatches(linked,'',null,'region:qc'),[]);
assert.throws(()=>linkExploreRegions([{...montreal,region_id:'other-qc'}],regions),/membership/);
assert.throws(()=>linkExploreRegions([{...montreal,region_id:'missing'}],regions),/membership/);
assert.equal(rawCities[0].regionName,undefined);
console.log('PASS: canonical region memberships, accent-insensitive region search, country/region/text intersections, counts, unassigned/empty regions and no-region countries');
