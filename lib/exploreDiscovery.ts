// Local discovery over the existing, authorized catalogue read model.
// Filters never change saved records, editorial lists or recommendation order.
type Destination = {name:string;country:string;slug?:string;regionId?:string|null;regionName?:string|null;activityCount?:number};
export type ExploreRegion = {id:string;country:string;name:string;region_kind:string};
export type ExploreRegionOption = {key:string;label:string;kind:string|null;cityCount:number;officialCount:number};
export const EXPLORE_REGION_PAGE_SIZE=8;
type Experience = {category:string|null;publicationStatus?:'draft'|'published'|'archived'};
export const EXPLORE_INTEREST_PAGE_SIZE=8;

export function exploreSearchKey(value:string|null|undefined):string {
  return (value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');
}

export function exploreCountryOptions(cities:readonly Destination[]):{key:string;label:string}[] {
  const countries=new Map<string,string>();
  for(const city of cities){
    const key=exploreSearchKey(city.country);
    if(key&&!countries.has(key))countries.set(key,city.country.trim());
  }
  return [...countries].map(([key,label])=>({key,label})).sort((a,b)=>a.label.localeCompare(b.label));
}

// Use only canonical memberships; never infer a region from its name or a city's location.
export function linkExploreRegions<T extends Destination & {region_id:string|null}>(cities:readonly T[],regions:readonly ExploreRegion[]):(T & {regionId:string|null;regionName:string|null})[] {
  const byId=new Map(regions.map(region=>[region.id,region]));
  return cities.map(city=>{
    const region=city.region_id===null?undefined:byId.get(city.region_id);
    if(city.region_id!==null&&(!region||region.country!==city.country))throw new Error('Region membership could not be verified.');
    return {...city,regionId:city.region_id,regionName:region?.name??null};
  });
}

export function exploreRegionOptions(cities:readonly Destination[],regions:readonly ExploreRegion[],country:string|null):ExploreRegionOption[] {
  if(country===null)return [];
  const countryRegions=regions.filter(region=>exploreSearchKey(region.country)===country);
  if(countryRegions.length===0)return [];
  const members=new Map<string,{cityCount:number;officialCount:number}>();
  const regionById=new Map(countryRegions.map(region=>[region.id,region]));
  for(const city of cities){
    if(exploreSearchKey(city.country)!==country)continue;
    const region=city.regionId?regionById.get(city.regionId):undefined;
    if(city.regionId!==null&&(!region||region.country!==city.country))continue;
    const key=region?'region:'+region.id:'unassigned';
    const counts=members.get(key)??{cityCount:0,officialCount:0};
    counts.cityCount++;
    counts.officialCount+=city.activityCount??0;
    members.set(key,counts);
  }
  const options:ExploreRegionOption[]=countryRegions.map(region=>({
    key:'region:'+region.id,label:region.name,kind:region.region_kind,
    ...(members.get('region:'+region.id)??{cityCount:0,officialCount:0})
  })).sort((a,b)=>a.label.localeCompare(b.label));
  const unassigned=members.get('unassigned');
  if(unassigned)options.push({key:'unassigned',label:'Cities without a region',kind:null,...unassigned});
  return options;
}

export function exploreCityMatches<T extends Destination>(cities:readonly T[],query:string,country:string|null,region:string|null=null):T[] {
  const tokens=exploreSearchKey(query).split(' ').filter(Boolean);
  return cities.filter(city=>{
    if(country!==null&&exploreSearchKey(city.country)!==country)return false;
    if(region!==null&&(country===null||(region==='unassigned'?city.regionId!==null:!city.regionId||region!=='region:'+city.regionId)))return false;
    const haystack=exploreSearchKey([city.name,city.country,city.regionName,city.slug].filter(Boolean).join(' '));
    return tokens.every(token=>haystack.includes(token));
  });
}

const interests=[
  {key:'food & drink',label:'Food & Drink',icon:'🍜'},
  {key:'culture',label:'Culture',icon:'🏛️'},
  {key:'outdoors',label:'Outdoors',icon:'🌿'},
  {key:'adventure',label:'Adventure',icon:'🧗'},
  {key:'iconic view',label:'Views',icon:'🌇'},
  {key:'neighbourhood',label:'Neighbourhoods',icon:'📍'},
] as const;

export function exploreInterestKey(category:string|null):string {
  const key=exploreSearchKey(category);
  if(['iconic view','iconic views','view','views'].includes(key))return 'iconic view';
  if(['neighbourhood','neighbourhoods','neighborhood','neighborhoods'].includes(key))return 'neighbourhood';
  return key;
}

export function exploreInterestOptions(activities:readonly Experience[]):{key:string|null;label:string;icon:string;count:number}[] {
  const seen=new Map<string,{label:string;icon:string;count:number}>(interests.map(({key,label,icon})=>[key,{label,icon,count:0}]));
  let total=0;
  for(const activity of activities){
    if(activity.publicationStatus!=='published')continue;
    const key=exploreInterestKey(activity.category);
    const existing=seen.get(key);
    if(existing)existing.count++;
    else seen.set(key,{label:activity.category?.trim()||'Uncategorized',icon:'✦',count:1});
    total++;
  }
  return [{key:null,label:'All',icon:'✦',count:total},...[...seen].map(([key,option])=>({key,...option}))];
}

export function exploreInterestMatches<T extends Experience>(activities:readonly T[],interest:string|null):T[] {
  return activities.filter(activity=>activity.publicationStatus==='published'&&(interest===null||exploreInterestKey(activity.category)===interest));
}
