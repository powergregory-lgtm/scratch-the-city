// Client contract for the deployed migration 025. No direct table access.
// Keep raw server timestamps: PostgreSQL cursors/optimistic guards can have
// microsecond precision beyond JavaScript Date. Never round-trip them.
import type { supabase } from './supabase';

export type ReviewClient=NonNullable<typeof supabase>;
export type ReviewGuard=()=>boolean;
export type ReviewCategory='abuse'|'spam'|'off_topic'|'other';
export type ReviewAction='hide'|'restore'|'dismiss_reports';
export type ReviewCursor={created_at:string;review_id:string};
export type PublicReview=ReviewCursor&{rating:number;review_text:string;updated_at:string;is_mine:boolean};
export type OwnReview={activity_id:string;review_id:string|null;review_text:string|null;created_at:string|null;updated_at:string|null;moderation_hidden:boolean};
export type ModerationReview={review_id:string;activity_id:string;review_text:string;updated_at:string;moderation_hidden:boolean;open_report_count:number;report_categories:Partial<Record<ReviewCategory,number>>};

export const REVIEW_PAGE_SIZE=20;
export const MODERATION_PAGE_SIZE=50;
export const REVIEW_CATEGORIES:readonly ReviewCategory[]=['abuse','spam','off_topic','other'];
export const REVIEW_CATEGORY_LABELS:Record<ReviewCategory,string>={abuse:'Abusive or inappropriate',spam:'Spam or promotion',off_topic:'Not about this experience',other:'Other'};
export const REVIEW_ACTION_LABELS:Record<ReviewAction,string>={hide:'Hide written review',restore:'Restore written review',dismiss_reports:'Dismiss reports'};

function record(value:unknown):value is Record<string,unknown>{
  return !!value&&typeof value==='object'&&!Array.isArray(value);
}
function uuid(value:unknown):value is string{
  return typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
function timestamp(value:unknown):value is string{
  return typeof value==='string'&&Number.isFinite(Date.parse(value));
}
export function reviewLength(value:string){return Array.from(value).length;}
export function validReviewText(value:string){const length=reviewLength(value.trim());return length>=1&&length<=2000;}
export function validModerationReason(value:string){const length=reviewLength(value.trim());return length>=1&&length<=500;}
function reviewText(value:unknown):value is string{
  return typeof value==='string'&&value.trim().length>0&&reviewLength(value)<=2000;
}
function score(value:unknown):value is number{
  return typeof value==='number'&&Number.isInteger(value)&&value>=1&&value<=5;
}
function nonnegativeInteger(value:unknown):value is number{
  return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
}
function badResponse():never{throw new Error('The review response could not be validated. Refresh and try again.');}

export function parsePublicReviews(data:unknown,limit:number):PublicReview[]{
  if(!Array.isArray(data)||data.length>limit) return badResponse();
  const seen=new Set<string>();
  return data.map((row:unknown)=>{
    if(!record(row)||!uuid(row.review_id)||seen.has(row.review_id)||!score(row.rating)||!reviewText(row.review_text)||
      !timestamp(row.created_at)||!timestamp(row.updated_at)||typeof row.is_mine!=='boolean')return badResponse();
    seen.add(row.review_id);
    // Deliberately pick only the documented fields; never surface identity.
    return {review_id:row.review_id,rating:row.rating,review_text:row.review_text,created_at:row.created_at,updated_at:row.updated_at,is_mine:row.is_mine};
  });
}

export function parseOwnReview(data:unknown,activityId:string):OwnReview{
  if(!record(data)||data.activity_id!==activityId||typeof data.moderation_hidden!=='boolean')return badResponse();
  if(data.review_id===null){
    if(data.review_text!==null||data.created_at!==null||data.updated_at!==null)return badResponse();
    return {activity_id:activityId,review_id:null,review_text:null,created_at:null,updated_at:null,moderation_hidden:data.moderation_hidden};
  }
  if(!uuid(data.review_id)||!reviewText(data.review_text)||!timestamp(data.created_at)||!timestamp(data.updated_at))return badResponse();
  return {activity_id:activityId,review_id:data.review_id,review_text:data.review_text,created_at:data.created_at,updated_at:data.updated_at,moderation_hidden:data.moderation_hidden};
}

export function parseModerationReviews(data:unknown,limit:number):ModerationReview[]{
  if(!Array.isArray(data)||data.length>limit)return badResponse();
  const seen=new Set<string>();
  return data.map((row:unknown)=>{
    if(!record(row)||!uuid(row.review_id)||seen.has(row.review_id)||!uuid(row.activity_id)||!reviewText(row.review_text)||
      !timestamp(row.updated_at)||typeof row.moderation_hidden!=='boolean'||!nonnegativeInteger(row.open_report_count)||
      !record(row.report_categories)||(!row.moderation_hidden&&row.open_report_count===0))return badResponse();
    const categories:Partial<Record<ReviewCategory,number>>={};
    let sum=0;
    for(const [key,value] of Object.entries(row.report_categories)){
      if(!REVIEW_CATEGORIES.includes(key as ReviewCategory)||!nonnegativeInteger(value)||value===0)return badResponse();
      categories[key as ReviewCategory]=value;sum+=value;
    }
    if(sum!==row.open_report_count)return badResponse();
    seen.add(row.review_id);
    return {review_id:row.review_id,activity_id:row.activity_id,review_text:row.review_text,updated_at:row.updated_at,moderation_hidden:row.moderation_hidden,open_report_count:row.open_report_count,report_categories:categories};
  });
}

export function availableModerationActions(row:ModerationReview):ReviewAction[]{
  const actions:ReviewAction[]=[row.moderation_hidden?'restore':'hide'];
  if(row.open_report_count>0)actions.push('dismiss_reports');
  return actions;
}

async function requireReviewSession(client:ReviewClient,userId:string,stillCurrent:ReviewGuard){
  if(!stillCurrent())throw new Error('Your review screen changed.');
  const {data,error}=await client.auth.getSession();
  if(error||data.session?.user.id!==userId||!stillCurrent())throw new Error('Your session changed. Sign in and refresh.');
}

async function reviewRpc(client:ReviewClient,userId:string,stillCurrent:ReviewGuard,name:string,args:Record<string,unknown>):Promise<unknown>{
  await requireReviewSession(client,userId,stillCurrent);
  if(!stillCurrent())throw new Error('Your review screen changed.');
  const {data,error}=await client.rpc(name,args);
  if(error)throw error;
  // Do not deliver any response after changing accounts or leaving a screen.
  await requireReviewSession(client,userId,stillCurrent);
  return data;
}

export async function readPublicReviewPage(client:ReviewClient,userId:string,activityId:string,cursor:ReviewCursor|null,stillCurrent:ReviewGuard){
  if(!uuid(activityId)||(cursor!==null&&(!uuid(cursor.review_id)||!timestamp(cursor.created_at))))return badResponse();
  const data=await reviewRpc(client,userId,stillCurrent,'read_public_experience_reviews',{p_activity_id:activityId,p_limit:REVIEW_PAGE_SIZE,p_before_created_at:cursor?.created_at??null,p_before_review_id:cursor?.review_id??null});
  const rows=parsePublicReviews(data,REVIEW_PAGE_SIZE);
  if(cursor&&rows.some(row=>row.review_id===cursor.review_id))return badResponse();
  return rows;
}
export async function readOwnReview(client:ReviewClient,userId:string,activityId:string,stillCurrent:ReviewGuard){
  if(!uuid(activityId))return badResponse();
  return parseOwnReview(await reviewRpc(client,userId,stillCurrent,'read_my_experience_review',{p_activity_id:activityId}),activityId);
}
export async function saveWrittenReview(client:ReviewClient,userId:string,activityId:string,text:string|null,stillCurrent:ReviewGuard){
  if(!uuid(activityId)||(text!==null&&!validReviewText(text)))throw new Error('Write a review between 1 and 2,000 characters.');
  const data=await reviewRpc(client,userId,stillCurrent,'save_public_experience_review',{p_activity_id:activityId,p_review_text:text===null?null:text.trim()});
  if(!record(data)||data.success!==true||data.activity_id!==activityId||typeof data.moderation_hidden!=='boolean'||
    (text===null?data.review_id!==null:!uuid(data.review_id)))return badResponse();
  return {reviewId:data.review_id as string|null,hidden:data.moderation_hidden};
}
export async function reportWrittenReview(client:ReviewClient,userId:string,reviewId:string,category:ReviewCategory,stillCurrent:ReviewGuard){
  if(!uuid(reviewId)||!REVIEW_CATEGORIES.includes(category))throw new Error('Choose a valid report category.');
  const data=await reviewRpc(client,userId,stillCurrent,'report_experience_review',{p_review_id:reviewId,p_category:category});
  if(!record(data)||data.success!==true||data.review_id!==reviewId)return badResponse();
}
export async function readModerationPage(client:ReviewClient,userId:string,offset:number,stillCurrent:ReviewGuard){
  if(!nonnegativeInteger(offset))return badResponse();
  return parseModerationReviews(await reviewRpc(client,userId,stillCurrent,'read_experience_review_moderation_queue',{p_limit:MODERATION_PAGE_SIZE,p_offset:offset}),MODERATION_PAGE_SIZE);
}
export async function moderateWrittenReview(client:ReviewClient,userId:string,row:ModerationReview,action:ReviewAction,reason:string,stillCurrent:ReviewGuard){
  if(!uuid(row.review_id)||!timestamp(row.updated_at)||!availableModerationActions(row).includes(action)||!validModerationReason(reason))
    throw new Error('Choose a moderation action and provide a reason.');
  const data=await reviewRpc(client,userId,stillCurrent,'moderate_experience_review',{p_review_id:row.review_id,p_expected_updated_at:row.updated_at,p_action:action,p_reason:reason.trim()});
  if(!record(data)||data.success!==true||data.review_id!==row.review_id||typeof data.moderation_hidden!=='boolean'||
    (action==='hide'&&data.moderation_hidden!==true)||(action==='restore'&&data.moderation_hidden!==false))return badResponse();
  return {hidden:data.moderation_hidden};
}

export function reviewError(error:unknown,fallback:string){
  const message=error&&typeof error==='object'&&'message' in error&&typeof error.message==='string'?error.message:'';
  // Known safe workflow errors only; do not surface internal schema details.
  const known=['This review changed. Refresh before moderating.','This review no longer exists.','This review is already hidden.','This review is not hidden.','There are no open reports to resolve.','This review is not available to report.','Written reviews are not available for this experience.','Contribute a public rating before writing a review.','STC administrators only.','Your session changed. Sign in and refresh.'];
  return known.includes(message)?message:fallback;
}
