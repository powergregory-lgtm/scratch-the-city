// Private messages store only canonical references. Resolve against current
// published catalogue data rather than trusting message text or memory data.
export type CatalogueShareKind='experience'|'city'|'collection';
export type CatalogueShareReference={kind:CatalogueShareKind;id:string};
export type CatalogueSharePreview=CatalogueShareReference & {title:string;subtitle:string;icon:string};
export type ShareRecipient={id:string;username:string|null;display_name:string|null};
export type SentCatalogueShare={messageId:string;conversationId:string};
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isCatalogueUuid(value:unknown):value is string {
  return typeof value==='string'&&uuidPattern.test(value);
}
export function isCatalogueShareKind(value:unknown):value is CatalogueShareKind {
  return value==='experience'||value==='city'||value==='collection';
}
export function parseCatalogueShare(value:unknown):CatalogueShareReference|null {
  if(Array.isArray(value)){if(value.length!==1)return null;value=value[0];}
  if(!value||typeof value!=='object')return null;
  const row=value as {target_kind?:unknown;target_id?:unknown};
  return isCatalogueShareKind(row.target_kind)&&isCatalogueUuid(row.target_id)?{kind:row.target_kind,id:row.target_id}:null;
}
export function catalogueShareKey(ref:CatalogueShareReference):string{return ref.kind+':'+ref.id;}
export function uniqueCatalogueShares(references:readonly (CatalogueShareReference|null)[]):CatalogueShareReference[]{
  const byKey=new Map<string,CatalogueShareReference>();
  for(const ref of references)if(ref)byKey.set(catalogueShareKey(ref),ref);
  return [...byKey.values()];
}
export function parseSentCatalogueShare(value:unknown):SentCatalogueShare|null {
  if(!value||typeof value!=='object')return null;
  const row=value as {message_id?:unknown;conversation_id?:unknown};
  return isCatalogueUuid(row.message_id)&&isCatalogueUuid(row.conversation_id)?{messageId:row.message_id,conversationId:row.conversation_id}:null;
}
export function recipientLabel(recipient:ShareRecipient):string {
  return recipient.display_name?.trim()||recipient.username?.trim()||'Explorer';
}
export function recipientSearchTerm(query:string):string {
  // We use individual ilike filters, not raw PostgREST OR expressions.
  // Escape SQL wildcard characters so usernames containing underscores remain searchable.
  return query.trim().replace(/^@+/,'').replace(/\*/g,'').trim().slice(0,100).replace(/[\\%_]/g,'\\$&');
}
export function catalogueShareRecipients(rows:readonly ShareRecipient[],userId:string):ShareRecipient[]{
  const seen=new Set<string>();
  return rows.filter(row=>{
    if(!isCatalogueUuid(row.id)||row.id===userId||seen.has(row.id))return false;
    seen.add(row.id);return true;
  }).sort((a,b)=>recipientLabel(a).localeCompare(recipientLabel(b))||a.id.localeCompare(b.id));
}
export function catalogueShareLabel(kind:CatalogueShareKind):string {
  return kind==='experience'?'experience':kind==='city'?'city':'collection';
}
