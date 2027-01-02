// Client proposal and response checks for migration 036. The RPC remains the
// authority for normalization, duplicates, concurrent changes and permissions.
export type Country = {id:string; name:string};
export type Region = {id:string; country:string; name:string; region_kind:string};
export type GeographyCity = {id:string; name:string; country:string; region_id:string|null};
export type Geography = {countries:Country[]; regions:Region[]; cities:GeographyCity[]};
export type GeographyAction = 'create_country'|'create_region'|'create_city'|'map_city_region';
export type GeographyForm = {
  action:GeographyAction;
  countryId:string|null;
  cityId:string|null;
  expectedRegionId:string|null;
  regionId:string|null;
  name:string;
  kind:string;
  reason:string;
};
export type GeographyRequest = {
  p_action:GeographyAction; p_name:string|null; p_country_id:string|null;
  p_region_id:string|null; p_city_id:string|null; p_expected_region_id:string|null;
  p_region_kind:string|null; p_reason:string;
};
export type GeographyReview = {
  request:GeographyRequest;
  heading:string;
  description:string;
  changesAuthority:boolean;
  expectedState:{name:string; country?:string; region_kind?:string; region_id?:string|null};
};
export const cleanGeographyText=(v:string)=>v.normalize('NFKC').replace(/\s+/gu,' ').trim();
const within=(text:string,max:number)=>Array.from(text).length>=1&&Array.from(text).length<=max;
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const geographyActionLabels:Record<GeographyAction,string>={
  create_country:'Create country',create_region:'Create region',create_city:'Create city',map_city_region:'Change city region',
};
export function newGeographyForm(action:GeographyAction,countryId:string|null=null,city?:GeographyCity):GeographyForm{
  return {action,countryId,cityId:city?.id??null,expectedRegionId:city?.region_id??null,regionId:city?.region_id??null,name:'',kind:'',reason:''};
}
export function reviewGeography(form:GeographyForm,geo:Geography):GeographyReview{
  const {action}=form;
  const reason=form.reason.replace(/\s+/gu,' ').trim(),name=cleanGeographyText(form.name),kind=cleanGeographyText(form.kind);
  if(!within(reason,2000))throw new Error('Enter a private reason (1–2000 characters).');
  if(action!=='map_city_region'&&!within(name,160))throw new Error('Enter a name (1–160 characters).');
  const request:GeographyRequest={p_action:action,p_name:action==='map_city_region'?null:name,
    p_country_id:null,p_region_id:null,p_city_id:null,p_expected_region_id:null,p_region_kind:null,p_reason:reason};
  if(action==='create_country'){
    return {request,heading:'Create '+name,description:'Register a canonical country. No cities or administrators will be added automatically.',
      changesAuthority:false,expectedState:{name}};
  }
  const country=geo.countries.find(c=>c.id===form.countryId);
  if(!country)throw new Error('The country is no longer available. Refresh and review again.');
  request.p_country_id=country.id;
  if(action==='create_region'){
    if(!within(kind,80))throw new Error('Enter a region type, such as province or state (1–80 characters).');
    request.p_region_kind=kind;
    return {request,heading:'Create '+name+', '+country.name,description:'Register this '+kind+' in '+country.name+'. No cities are mapped automatically.',
      changesAuthority:false,expectedState:{name,country:country.name,region_kind:kind}};
  }
  const region=form.regionId===null?null:geo.regions.find(r=>r.id===form.regionId&&r.country===country.name);
  if(form.regionId!==null&&!region)throw new Error('The selected region must belong to the selected country.');
  request.p_region_id=region?.id??null;
  const destination=region?region.name+', '+country.name:'No region · '+country.name;
  if(action==='create_city'){
    return {request,heading:'Create '+name+', '+country.name,description:'Region: '+destination+'. Active country'+(region?' and region':'')+' administrators will inherit authority over the new city.',
      changesAuthority:true,expectedState:{name,country:country.name,region_id:request.p_region_id}};
  }
  const city=geo.cities.find(c=>c.id===form.cityId&&c.country===country.name);
  if(!city||city.region_id!==form.expectedRegionId)throw new Error('City geography changed. Refresh and review again.');
  if(city.region_id===request.p_region_id)throw new Error('Choose a different region or remove the region assignment.');
  const existing=city.region_id===null?null:geo.regions.find(r=>r.id===city.region_id&&r.country===country.name);
  if(city.region_id!==null&&!existing)throw new Error('Current region is unavailable. Refresh geography before editing.');
  request.p_city_id=city.id;request.p_expected_region_id=city.region_id;
  return {request,heading:'Change region for '+city.name,description:'From: '+(existing?existing.name:'No region')+' · '+country.name+'\nTo: '+destination+
    '\nRegional administrator access will follow this change. The city, country, city-level assignments and existing experience records will stay intact.',
    changesAuthority:true,expectedState:{name:city.name,country:country.name,region_id:request.p_region_id}};
}
export function confirmGeographyResult(review:GeographyReview,result:unknown):string{
  if(!result||typeof result!=='object'||Array.isArray(result))throw new Error('Could not confirm the result. Refresh geography before retrying.');
  const value=result as {id?:unknown;action?:unknown;state?:unknown};
  if(typeof value.id!=='string'||!uuidPattern.test(value.id)||value.action!==review.request.p_action||
    (review.request.p_city_id!==null&&value.id!==review.request.p_city_id)||
    !value.state||typeof value.state!=='object'||Array.isArray(value.state))
    throw new Error('Could not confirm the result. Refresh geography before retrying.');
  const actual=value.state as Record<string,unknown>;
  for(const [key,expected] of Object.entries(review.expectedState)){
    if(actual[key]!==expected)throw new Error('Could not confirm the result. Refresh geography before retrying.');
  }
  return value.id;
}
