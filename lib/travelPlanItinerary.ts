export const LOGISTICS_KINDS = [
  {kind:'accommodation',label:'Accommodation',icon:'🏨'},
  {kind:'transport',label:'Transport',icon:'🚆'},
  {kind:'reservation',label:'Reservation',icon:'🍽️'},
  {kind:'note',label:'Note',icon:'📝'},
  {kind:'other',label:'Other',icon:'📍'},
] as const;
export type LogisticsKind = typeof LOGISTICS_KINDS[number]['kind'];
export type PlanSchedule = {id:string;area_id:string|null;planned_date:string|null;planned_time:string|null;position:number};
export type PlanExperience = PlanSchedule & {activity_id:string};
export type PlanLogistics = PlanSchedule & {plan_id:string;added_by:string;entry_kind:LogisticsKind;title:string;location:string|null;booking_reference:string|null;notes:string|null;updated_at:string};
export type LogisticsDraft = {entry_kind:LogisticsKind;title:string;location:string;booking_reference:string;notes:string;area_id:string|null;planned_date:string;planned_time:string};
export type LogisticsPayload = Omit<LogisticsDraft,'planned_date'|'planned_time'|'location'|'booking_reference'|'notes'> & {planned_date:string|null;planned_time:string|null;location:string|null;booking_reference:string|null;notes:string|null};
export type ItineraryRow = (PlanExperience & {kind:'experience'}) | (PlanLogistics & {kind:'logistics'});
export const PLAN_EXPERIENCE_FIELDS = 'id, activity_id, area_id, planned_date, planned_time, position';
export const PLAN_LOGISTICS_FIELDS = 'id, plan_id, area_id, added_by, entry_kind, title, location, booking_reference, notes, planned_date, planned_time, position, updated_at';
export function logisticsLabel(kind:LogisticsKind) {
  return LOGISTICS_KINDS.find(entry=>entry.kind===kind) ?? LOGISTICS_KINDS[4];
}
export function emptyLogisticsDraft(areaId:string|null=null,date:string|null=null):LogisticsDraft {
  return {entry_kind:'accommodation',title:'',location:'',booking_reference:'',notes:'',area_id:areaId,planned_date:date??'',planned_time:''};
}
export function draftFromLogistics(entry:PlanLogistics):LogisticsDraft {
  return {entry_kind:entry.entry_kind,title:entry.title,location:entry.location??'',booking_reference:entry.booking_reference??'',notes:entry.notes??'',area_id:entry.area_id,planned_date:entry.planned_date??'',planned_time:entry.planned_time?formatItineraryTime(entry.planned_time):''};
}
export function normalizeItineraryDate(input:string):string|null {
  const value=input.trim();
  if(!value)return null;
  const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if(!match||Number(match[1])<1900||Number(match[1])>9999)throw new Error('Enter a valid date as YYYY-MM-DD.');
  const date=new Date(value+'T12:00:00Z');
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value)throw new Error('Enter a valid calendar date.');
  return value;
}
export function normalizeItineraryTime(input:string):string|null {
  const value=input.trim();
  if(!value)return null;
  const match=/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i.exec(value);
  if(!match)throw new Error('Enter a time such as 9:30 AM or 14:30.');
  let hour=Number(match[1]);const minute=Number(match[2]),second=Number(match[3]??0),period=match[4]?.toUpperCase();
  if(minute>59||second>59||hour>(period?12:23)||(period&&hour<1))throw new Error('Enter a valid time such as 9:30 AM or 14:30.');
  if(period)hour=(hour%12)+(period==='PM'?12:0);
  return [hour,minute,second].map(n=>String(n).padStart(2,'0')).join(':');
}
export function formatItineraryTime(time:string):string {
  const [h,m]=time.split(':').map(Number);
  return `${h%12||12}:${String(m).padStart(2,'0')} ${h>=12?'PM':'AM'}`;
}
export function logisticsPayload(draft:LogisticsDraft,areaIds:readonly string[]):LogisticsPayload {
  if(!LOGISTICS_KINDS.some(k=>k.kind===draft.entry_kind))throw new Error('Choose an entry type.');
  const title=draft.title.trim(),location=draft.location.trim(),booking_reference=draft.booking_reference.trim(),notes=draft.notes.trim();
  if(!title||title.length>160)throw new Error('Enter a title of 1–160 characters.');
  if(location.length>300||booking_reference.length>160||notes.length>2000)throw new Error('One of your details is too long.');
  if(draft.area_id!==null&&!areaIds.includes(draft.area_id))throw new Error('Choose a neighbourhood in this plan.');
  return {entry_kind:draft.entry_kind,title,location:location||null,booking_reference:booking_reference||null,notes:notes||null,area_id:draft.area_id,planned_date:normalizeItineraryDate(draft.planned_date),planned_time:normalizeItineraryTime(draft.planned_time)};
}
export function itineraryKey(row:Pick<ItineraryRow,'kind'|'id'>):string {return row.kind+':'+row.id;}
const compareText=(a:string,b:string)=>a<b?-1:a>b?1:0;
export function itineraryRows(experiences:readonly PlanExperience[],logistics:readonly PlanLogistics[]):ItineraryRow[] {
  return [...experiences.map(row=>({...row,kind:'experience' as const})),...logistics.map(row=>({...row,kind:'logistics' as const}))];
}
export function itineraryDates(rows:readonly ItineraryRow[]):string[] {
  return [...new Set(rows.map(row=>row.planned_date).filter((day):day is string=>!!day))].sort();
}
export function chronologicalSlots(rows:readonly ItineraryRow[]):ItineraryRow[] {
  const sortedTimed=rows.filter(row=>row.planned_time!==null).sort((a,b)=>compareText(a.planned_time!,b.planned_time!));
  let cursor=0;
  return rows.map(row=>row.planned_time===null?row:sortedTimed[cursor++]);
}
export function orderedDayRows(rows:readonly ItineraryRow[],day:string):ItineraryRow[] {
  return chronologicalSlots(rows.filter(row=>row.planned_date===day).sort((a,b)=>a.position-b.position||compareText(itineraryKey(a),itineraryKey(b))));
}
export function daySnapshot(rows:readonly ItineraryRow[],day:string) {
  return rows.filter(row=>row.planned_date===day).sort((a,b)=>compareText(itineraryKey(a),itineraryKey(b)))
    .map(({kind,id,position,planned_time})=>({kind,id,position,planned_time}));
}
export function dayReferences(rows:readonly ItineraryRow[]) {return rows.map(({kind,id})=>({kind,id}));}
export function movedDayRows(rows:readonly ItineraryRow[],key:string,offset:number):ItineraryRow[]|null {
  const index=rows.findIndex(row=>itineraryKey(row)===key);
  if(index<0||!offset)return null;
  const target=Math.max(0,Math.min(rows.length-1,index+offset));
  if(target===index)return null;
  const moved=[...rows];moved.splice(target,0,...moved.splice(index,1));
  const normalized=chronologicalSlots(moved);
  return normalized.every((row,i)=>itineraryKey(row)===itineraryKey(rows[i]))?null:normalized;
}
export function nextItineraryPosition(rows:readonly ItineraryRow[]):number {
  return rows.reduce((max,row)=>Math.max(max,row.position),-1)+1;
}
