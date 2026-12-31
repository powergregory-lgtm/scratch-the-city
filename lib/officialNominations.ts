// Canonical official city-list nomination client helpers. No direct writes.
export type NominationStatus='pending'|'changes_requested'|'accepted'|'declined'|'withdrawn';
export type NominationDecision='accept'|'decline'|'request_changes';
export type OfficialNomination={
  id:string;activity_id:string;city_id:string;activity_title:string;nominator_id:string;reason:string;
  status:NominationStatus;created_at:string;updated_at:string;reviewer_id:string|null;
  reviewed_at:string|null;review_notes:string|null;official_action:'added_official'|'already_official'|null
};
export type NominationEvent={id:string;nomination_id:string;action:'submit'|'edit'|'resubmit'|'withdraw'|NominationDecision;
  from_status:NominationStatus|null;to_status:NominationStatus;note:string|null;created_at:string;official_action:OfficialNomination['official_action']};
export type NominationActivity={
  id:string;city_id:string;title:string;description:string|null;category:string|null;estimated_minutes:number|null;
  address:string|null;website_url:string|null;image_url:string|null;publication_status:'draft'|'published'|'archived';
  verification_status:'unverified'|'verified'|'rejected';is_official_city_list:boolean;verified_at:string|null;verified_by:string|null
};
export const NOMINATION_PAGE_SIZE=20;
export const nominationFields='id,activity_id,city_id,activity_title,nominator_id,reason,status,created_at,updated_at,reviewer_id,reviewed_at,review_notes,official_action';
export const nominationActivityFields='id,city_id,title,description,category,estimated_minutes,address,website_url,image_url,publication_status,verification_status,is_official_city_list,verified_at,verified_by';
export const nominationStatusLabels:Record<NominationStatus,string>={pending:'Awaiting review',changes_requested:'Changes requested',accepted:'Accepted',declined:'Declined',withdrawn:'Withdrawn'};
export const nominationDecisionLabels:Record<NominationDecision,string>={accept:'Accept nomination',decline:'Decline',request_changes:'Request changes'};
export const nominationEventLabels:Record<NominationEvent['action'],string>={submit:'Submitted',edit:'Edited',resubmit:'Resubmitted',withdraw:'Withdrawn',accept:'Accepted',decline:'Declined',request_changes:'Changes requested'};
export function nominationTextValid(text:string){return !!text.trim()&&Array.from(text.trim()).length<=2000;}
export function isActiveNomination(row:OfficialNomination){return row.status==='pending'||row.status==='changes_requested';}
export function canManageNomination(row:OfficialNomination,userId:string){return row.nominator_id===userId&&isActiveNomination(row);}
export function canReviewNomination(row:OfficialNomination,userId:string){return row.status==='pending'&&row.nominator_id!==userId;}
export function canNominateActivity(activity:{publicationStatus?:string;officialCityList?:boolean}|null|undefined){
  return activity?.publicationStatus==='published'&&activity.officialCityList===false;
}
export function canEditNomination(row:OfficialNomination,userId:string,activity:{id:string;cityId:string;publicationStatus?:string;officialCityList?:boolean}|undefined){
  return canManageNomination(row,userId)&&!!activity&&activity.id===row.activity_id&&activity.cityId===row.city_id&&canNominateActivity(activity);
}
export function acceptanceBlock(row:OfficialNomination,activity:NominationActivity|null){
  if(!activity||activity.id!==row.activity_id||activity.city_id!==row.city_id)return 'The current canonical experience or city could not be confirmed.';
  if(activity.publication_status!=='published')return 'Only a published experience can receive official recognition.';
  if(!activity.is_official_city_list&&(activity.verification_status!=='verified'||!activity.verified_at||!activity.verified_by))
    return 'Verify this experience in the Experiences tab before accepting. Verification and official recognition are separate.';
  return null;
}
export function activityReviewSnapshot(a:NominationActivity){
  return {city_id:a.city_id,title:a.title,description:a.description,category:a.category,estimated_minutes:a.estimated_minutes,
    address:a.address,website_url:a.website_url,image_url:a.image_url,publication_status:a.publication_status,
    verification_status:a.verification_status,is_official_city_list:a.is_official_city_list};
}
export function nominationConfirmation(row:OfficialNomination){
  if(row.status==='accepted')return row.official_action==='already_official'?'Accepted: this experience was already on the official city list.':'Accepted: the existing experience was added to its official city list.';
  if(row.status==='declined')return 'Declined. This decision does not change the experience’s publication or official membership.';
  if(row.status==='withdrawn')return 'Withdrawn. Your nomination history is retained.';
  if(row.status==='changes_requested')return 'Changes requested. Read the feedback and revise your nomination.';
  return 'Awaiting independent editorial review.';
}
export function parseNomination(value:unknown):OfficialNomination{
  const r=value as OfficialNomination|null;
  if(!r||!['id','activity_id','city_id','activity_title','nominator_id','reason','created_at','updated_at'].every(k=>typeof (r as Record<string,unknown>)[k]==='string')||
      !Object.prototype.hasOwnProperty.call(nominationStatusLabels,r.status)||!Number.isFinite(Date.parse(r.updated_at))||
      !Number.isFinite(Date.parse(r.created_at))||
      (r.status==='accepted'?r.official_action!=='added_official'&&r.official_action!=='already_official':r.official_action!==null))
    throw new Error('Could not validate the nomination. Refresh to check its current status.');
  return r;
}
export function nominationResult(data:unknown,expected:{activityId:string;id?:string;ownerId:string;cityId:string;status:NominationStatus}){
  const value=data as {success?:boolean;nomination?:unknown}|null;
  const r=parseNomination(value?.nomination);
  if(value?.success!==true||r.activity_id!==expected.activityId||r.city_id!==expected.cityId||
    r.nominator_id!==expected.ownerId||r.status!==expected.status||(expected.id&&r.id!==expected.id))
    throw new Error('Could not confirm the result. Refresh nominations before trying again.');
  return r;
}
export function saveNominationArgs(activityId:string,reason:string,row?:OfficialNomination){
  if(!nominationTextValid(reason)||!activityId||(row&&(row.activity_id!==activityId||!isActiveNomination(row))))throw new Error('Enter a valid nomination reason.');
  return {p_activity_id:activityId,p_reason:reason.trim(),p_nomination_id:row?.id??null,p_expected_updated_at:row?.updated_at??null};
}
export function reviewNominationArgs(row:OfficialNomination,action:NominationDecision,notes:string,activity:NominationActivity|null){
  if(row.status!=='pending'||!nominationTextValid(notes))throw new Error('A pending nomination and a review reason are required.');
  if(action==='accept'&&acceptanceBlock(row,activity))throw new Error(acceptanceBlock(row,activity)!);
  return {p_nomination_id:row.id,p_expected_updated_at:row.updated_at,p_action:action,p_review_notes:notes.trim(),
    p_expected_activity:action==='accept'&&activity?activityReviewSnapshot(activity):null};
}
export function nominationError(error:unknown){
  return error&&typeof error==='object'&&'message' in error&&typeof error.message==='string'?error.message:'Could not complete this action. Refresh and try again.';
}
