// Earned collection snapshots are independent of current catalogue membership,
// order, titles and later revisions. Never manufacture numbers for legacy rows.
import type { EarnedCityContext } from './earnedCityContext';

export type EarnedCollectionContext=EarnedCityContext&{
  collectionId:string;collectionTitle:string;revisionNumber:number;isPreferred:boolean;
};
export type EarnedListContext=EarnedCityContext|EarnedCollectionContext;
export type ListShareChoice={kind:'default'}|{kind:'city'}|{kind:'collection';collectionId:string};
export type EarnedMemory={
  title:string;cityName:string;country:string;earnedCityContext?:EarnedCityContext|null;
  earnedCollectionContexts?:readonly EarnedCollectionContext[];earnedContextReady?:boolean;
};
export const EARNED_COLLECTION_CONTEXT_FIELDS='activity_id,city_id,city_name,country,activity_title,list_number,collection_id,collection_title,revision_number';
const positiveInteger=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0;

export function parseEarnedCollectionContext(value:unknown,source:'completion'|'post',expectedActivityId?:string):EarnedCollectionContext|null{
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const row=value as Record<string,unknown>;
  const keys=['activity_id','city_id','city_name','country','activity_title','collection_id','collection_title'] as const;
  if(keys.some(key=>typeof row[key]!=='string'||!(row[key] as string).trim())
    ||!positiveInteger(row.list_number)||!positiveInteger(row.revision_number)
    ||(source==='completion'&&typeof row.is_preferred!=='boolean')
    ||(expectedActivityId!==undefined&&row.activity_id!==expectedActivityId))return null;
  return {activityId:row.activity_id as string,cityId:row.city_id as string,cityName:row.city_name as string,
    country:row.country as string,activityTitle:row.activity_title as string,listNumber:row.list_number,
    collectionId:row.collection_id as string,collectionTitle:row.collection_title as string,
    revisionNumber:row.revision_number,isPreferred:source==='completion'&&row.is_preferred===true};
}
export function earnedCollectionContextsFor(rows:ReadonlyMap<string,readonly EarnedCollectionContext[]>,parentId:string,activityId:string|null|undefined):EarnedCollectionContext[]{
  return (rows.get(parentId)??[]).filter(row=>row.activityId===activityId);
}
export function earnedCollectionPostContext(rows:ReadonlyMap<string,readonly EarnedCollectionContext[]>,post:{
  id:string;activity_id?:string|null;post_type:string;personal_experience_id?:string|null;
}):EarnedCollectionContext|null{
  if(post.post_type!=='completed_experience'||post.personal_experience_id)return null;
  const contexts=earnedCollectionContextsFor(rows,post.id,post.activity_id);
  return contexts.length===1?contexts[0]:null;
}

export function earnedListLabel(context:EarnedListContext):string{
  return ('collectionId' in context?context.collectionTitle:context.cityName)+' #'+context.listNumber;
}

// Rows arrive ordered by collection title and ID from the database. Match its
// default: completion source collection, then city, then first eligible list.
export function defaultMemoryListContext(memory:EarnedMemory):EarnedListContext|null{
  if(memory.earnedContextReady===false)return null;
  const collections=memory.earnedCollectionContexts??[];
  return collections.find(context=>context.isPreferred)??memory.earnedCityContext??collections[0]??null;
}
export function memoryListContexts(memory:EarnedMemory):EarnedListContext[]{
  if(memory.earnedContextReady===false)return [];
  const preferred=defaultMemoryListContext(memory);
  const contexts:EarnedListContext[]=[...(memory.earnedCityContext?[memory.earnedCityContext]:[]),...(memory.earnedCollectionContexts??[])];
  return preferred?[preferred,...contexts.filter(context=>context!==preferred)]:contexts;
}
export function earnedMemoryTitle(memory:EarnedMemory):string{
  return defaultMemoryListContext(memory)?.activityTitle??memory.title;
}
export function earnedMemoryLocation(memory:EarnedMemory):string{
  const context=defaultMemoryListContext(memory);
  if(!context)return memory.cityName+' · '+memory.country;
  return earnedListLabel(context)+' · '+('collectionId' in context?context.cityName+', ': '')+context.country;
}
export function listChoiceForContext(context:EarnedListContext):ListShareChoice{
  return 'collectionId' in context?{kind:'collection',collectionId:context.collectionId}:{kind:'city'};
}
export function listChoiceKey(choice:ListShareChoice):string{
  return choice.kind==='collection'?'collection:'+choice.collectionId:choice.kind;
}
export function listChoiceRpcArgs(choice:ListShareChoice):{p_context_type:'default'|'city'|'collection';p_collection_id:string|null}{
  return {p_context_type:choice.kind,p_collection_id:choice.kind==='collection'?choice.collectionId:null};
}
export function selectedMemoryListContext(memory:EarnedMemory,choice:ListShareChoice):EarnedListContext|null{
  if(choice.kind==='default')return defaultMemoryListContext(memory);
  return memoryListContexts(memory).find(context=>listChoiceKey(listChoiceForContext(context))===listChoiceKey(choice))??null;
}
export function earnedPostDisplayContext(post:{earnedCityContext?:EarnedCityContext|null;earnedCollectionContext?:EarnedCollectionContext|null}):EarnedListContext|null{
  return post.earnedCollectionContext??post.earnedCityContext??null;
}
