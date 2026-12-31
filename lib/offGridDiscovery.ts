// Extended discovery deliberately uses the existing catalogue identities.
// Only published, explicitly nonofficial items in this real city are eligible.
export type OffGridActivity = {
  id:string; cityId:string; title:string; description:string|null; category:string|null;
  address?:string|null; publicationStatus?:'draft'|'published'|'archived'; officialCityList?:boolean;
};
export type CityDiscoverySection='official'|'offGrid';
export type CityDiscoveryState={
  userId:string|null;cityId:string;section:CityDiscoverySection;query:string;category:string|null;limit:number;
};
export const OFF_GRID_PAGE_SIZE=20;

export function newCityDiscovery(userId:string|null,cityId:string):CityDiscoveryState {
  return {userId,cityId,section:'official',query:'',category:null,limit:OFF_GRID_PAGE_SIZE};
}
export function cityDiscoveryFor(state:CityDiscoveryState|null,userId:string|null,cityId:string):CityDiscoveryState {
  return state&&state.userId===userId&&state.cityId===cityId?state:newCityDiscovery(userId,cityId);
}

function normalized(value:string|null|undefined):string {
  return (value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[‘’]/g,"'").trim().replace(/\s+/g,' ');
}
function categoryKey(activity:OffGridActivity):string {return normalized(activity.category);}
function isOffGrid(activity:OffGridActivity):boolean {
  return activity.publicationStatus==='published'&&activity.officialCityList===false;
}

export function offGridCountsByCity(activities:readonly OffGridActivity[]):Map<string,number> {
  const idsByCity=new Map<string,Set<string>>();
  for(const activity of activities){
    if(!isOffGrid(activity))continue;
    const ids=idsByCity.get(activity.cityId)??new Set<string>();
    ids.add(activity.id);idsByCity.set(activity.cityId,ids);
  }
  return new Map([...idsByCity].map(([cityId,ids])=>[cityId,ids.size]));
}

export function offGridCityItems<T extends OffGridActivity>(activities:readonly T[],cityId:string):T[] {
  const seen=new Set<string>();
  return activities.filter(activity=>{
    if(activity.cityId!==cityId||!isOffGrid(activity)||seen.has(activity.id))return false;
    seen.add(activity.id);
    return true;
  }).sort((a,b)=>normalized(a.title).localeCompare(normalized(b.title))||a.id.localeCompare(b.id));
}

export type OffGridCategory={key:string;label:string};
export function offGridCategories(items:readonly OffGridActivity[]):OffGridCategory[] {
  const categories=new Map<string,string>();
  for(const item of items){
    const key=categoryKey(item);
    if(!categories.has(key))categories.set(key,item.category?.trim()||'Uncategorized');
  }
  return [...categories].map(([key,label])=>({key,label})).sort((a,b)=>a.key===b.key?0:a.key===''?1:b.key===''?-1:a.label.localeCompare(b.label));
}

export function offGridMatches<T extends OffGridActivity>(items:readonly T[],query:string,category:string|null):T[] {
  const tokens=normalized(query).split(' ').filter(Boolean);
  return items.filter(item=>{
    if(category!==null&&categoryKey(item)!==category)return false;
    const searchable=normalized([item.title,item.description,item.category,item.address].filter(Boolean).join(' '));
    return tokens.every(token=>searchable.includes(token));
  });
}
