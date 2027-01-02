// A captured accomplishment is deliberately independent of today's catalogue
// ordering and title. No number is inferred for a legacy or unlinked record.
export type EarnedCityContext={
  activityId:string;cityId:string;cityName:string;country:string;activityTitle:string;listNumber:number;
};
export const EARNED_CITY_CONTEXT_FIELDS='activity_id,city_id,city_name,country,activity_title,list_number';
export function parseEarnedCityContext(value:unknown,expectedActivityId?:string):EarnedCityContext|null{
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const row=value as Record<string,unknown>;
  const stringFields=['activity_id','city_id','city_name','country','activity_title'] as const;
  if(stringFields.some(key=>typeof row[key]!=='string'||!(row[key] as string).trim())
    ||typeof row.list_number!=='number'||!Number.isSafeInteger(row.list_number)||row.list_number<1
    ||(expectedActivityId!==undefined&&row.activity_id!==expectedActivityId))return null;
  return {activityId:row.activity_id as string,cityId:row.city_id as string,cityName:row.city_name as string,
    country:row.country as string,activityTitle:row.activity_title as string,listNumber:row.list_number};
}
export function earnedCityLabel(context:EarnedCityContext):string{
  return `${context.cityName} #${context.listNumber}`;
}
export function earnedCityContextFor(rows:ReadonlyMap<string,EarnedCityContext>,parentId:string,activityId:string|null|undefined):EarnedCityContext|null{
  const context=rows.get(parentId);
  return context&&context.activityId===activityId?context:null;
}
export function earnedPostContext(rows:ReadonlyMap<string,EarnedCityContext>,post:{
  id:string;activity_id?:string|null;post_type:string;personal_experience_id?:string|null;
}):EarnedCityContext|null{
  return post.post_type==='completed_experience'&&!post.personal_experience_id
    ?earnedCityContextFor(rows,post.id,post.activity_id):null;
}
export function memoryTitle(memory:{title:string;earnedCityContext?:EarnedCityContext|null}):string{
  return memory.earnedCityContext?.activityTitle??memory.title;
}
export function memoryLocation(memory:{cityName:string;country:string;earnedCityContext?:EarnedCityContext|null}):string{
  return memory.earnedCityContext
    ?earnedCityLabel(memory.earnedCityContext)+' · '+memory.earnedCityContext.country
    :memory.cityName+' · '+memory.country;
}
