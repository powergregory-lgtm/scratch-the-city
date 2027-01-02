// Local discovery over the existing, authorized catalogue read model.
// Filters never change saved records, editorial lists or recommendation order.
type Destination = {name:string;country:string;slug?:string};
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

export function exploreCityMatches<T extends Destination>(cities:readonly T[],query:string,country:string|null):T[] {
  const tokens=exploreSearchKey(query).split(' ').filter(Boolean);
  return cities.filter(city=>{
    if(country!==null&&exploreSearchKey(city.country)!==country)return false;
    const haystack=exploreSearchKey([city.name,city.country,city.slug].filter(Boolean).join(' '));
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
