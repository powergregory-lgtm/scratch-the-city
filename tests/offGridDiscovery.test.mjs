// Run with Node 22.18+ or 24. Pure local checks: no database or network.
import assert from 'node:assert/strict';
import { OFF_GRID_PAGE_SIZE, newCityDiscovery, cityDiscoveryFor, offGridCityItems, offGridCountsByCity, offGridCategories, offGridMatches } from '../lib/offGridDiscovery.ts';

const row=(id,overrides={})=>({id,cityId:'ny',title:id,description:null,category:null,address:null,publicationStatus:'published',officialCityList:false,...overrides});
const cafe=row('1',{title:'Café on the Corner',category:'Food & Drink',description:'Independent coffee shop',address:'12 Broadway'});
const park=row('2',{title:'Riverside Gardens',category:'Outdoors'});
const bakery=row('3',{title:'Donnie’s Bakery',category:' food & drink '});
const noCategory=row('4',{title:'A small discovery',category:' '});
const original=[
  cafe,park,bakery,noCategory,cafe,
  row('official',{officialCityList:true}),row('draft',{publicationStatus:'draft'}),
  row('archive',{publicationStatus:'archived'}),row('different-city',{cityId:'paris'}),
  row('unknown-membership',{officialCityList:undefined}),row('unknown-status',{publicationStatus:undefined}),
];
const copy=[...original];
const result=offGridCityItems(original,'ny');
assert.deepEqual(result.map(x=>x.id),['4','1','3','2']);
assert.deepEqual(original,copy);
assert.equal(result.find(x=>x.id==='1'),cafe); // same canonical activity object
assert.equal(offGridCityItems(original,'paris').length,1);
assert.deepEqual([...offGridCountsByCity(original)],[['ny',4],['paris',1]]);
assert.equal(offGridCityItems(original,'missing').length,0);
assert.deepEqual(offGridCategories(result),[
  {key:'food & drink',label:'Food & Drink'},{key:'outdoors',label:'Outdoors'},{key:'',label:'Uncategorized'},
]);
assert.deepEqual(offGridMatches(result,' CAFe   broadway ',null),[cafe]);
assert.deepEqual(offGridMatches(result,"donnie's",null),[bakery]);
assert.deepEqual(offGridMatches(result,'independent coffee',null),[cafe]);
assert.deepEqual(offGridMatches(result,'','food & drink'),[cafe,bakery]);
assert.deepEqual(offGridMatches(result,'garden','food & drink'),[]);
assert.deepEqual(offGridMatches(result,'',''),[noCategory]);
assert.deepEqual(offGridMatches(result,'   ',null),result);
assert.deepEqual(offGridMatches(result,'no matching words',null),[]);
assert.equal(offGridCityItems([row('1',{officialCityList:true})],'ny').length,0);
assert.equal(offGridCityItems([row('1',{publicationStatus:'archived'})],'ny').length,0);
const selected={...newCityDiscovery('greg','ny'),section:'offGrid',query:'cafe',category:'food & drink',limit:2*OFF_GRID_PAGE_SIZE};
assert.equal(cityDiscoveryFor(selected,'greg','ny'),selected);
assert.deepEqual(cityDiscoveryFor(selected,'another','ny'),newCityDiscovery('another','ny'));
assert.deepEqual(cityDiscoveryFor(selected,'greg','paris'),newCityDiscovery('greg','paris'));
assert.deepEqual(cityDiscoveryFor(null,'greg','ny'),newCityDiscovery('greg','ny'));
const many=offGridCityItems(Array.from({length:47},(_,i)=>row('id'+String(i).padStart(2,'0'))),'ny');
assert.equal(offGridMatches(many,'',null).slice(0,OFF_GRID_PAGE_SIZE).length,20);
assert.equal(offGridMatches(many,'',null).slice(0,3*OFF_GRID_PAGE_SIZE).length,47);
console.log('PASS: Off the Grid city isolation, publication/membership boundary, canonical identity, search, categories, pagination and account/city scope');
