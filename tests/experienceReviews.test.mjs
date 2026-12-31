// Run with Node 22.18+ or Node 24: node tests/experienceReviews.test.mjs
// No network or database: auth and RPC responses are synthetic.
import { parsePublicReviews, parseOwnReview, parseModerationReviews, availableModerationActions,
  validReviewText, validModerationReason, readPublicReviewPage, readOwnReview, saveWrittenReview,
  reportWrittenReview, readModerationPage, moderateWrittenReview } from '../lib/experienceReviews.ts';

import assert from 'node:assert/strict';
const id='00000000-0000-4000-8000-000000000001', activity='00000000-0000-4000-8000-000000000002', user='00000000-0000-4000-8000-000000000003';
const time='2026-12-31T12:34:56.123456+00:00';
const row={review_id:id, rating:4, review_text:'A great experience',created_at:time,updated_at:time,is_mine:false, user_id:'private'};
const parsed=parsePublicReviews([row],20)[0];
assert.equal(parsed.created_at,time);assert.equal('user_id' in parsed,false);
assert.throws(()=>parsePublicReviews([row,row],20));
assert.throws(()=>parsePublicReviews([{...row,rating:0}],20));
assert.equal(validReviewText('🌎'.repeat(2000)),true);assert.equal(validReviewText('🌎'.repeat(2001)),false);
assert.equal(validReviewText('  '),false);assert.equal(validModerationReason('x'.repeat(501)),false);
const absent={activity_id:activity,review_id:null,review_text:null,created_at:null,updated_at:null,moderation_hidden:true};
assert.deepEqual(parseOwnReview(absent,activity),absent);
const mod={review_id:id,activity_id:activity,review_text:'A review',updated_at:time,moderation_hidden:false,open_report_count:2,report_categories:{spam:2}};
assert.deepEqual(availableModerationActions(parseModerationReviews([mod],50)[0]),['hide','dismiss_reports']);
assert.throws(()=>parseModerationReviews([{...mod,open_report_count:5}],50));
let calls=[],response=[],sessionUser=user;
const client={auth:{getSession:async()=>({data:{session:{user:{id:sessionUser}}},error:null})},rpc:async(name,args)=>{calls.push({name,args});return {data:response,error:null};}};
const guard=()=>true;
response=[row];
await readPublicReviewPage(client,user,activity,null,guard);
assert.equal(calls.at(-1).args.p_before_created_at,null);
response=[];
await readPublicReviewPage(client,user,activity,{created_at:time,review_id:id},guard);
assert.equal(calls.at(-1).args.p_before_created_at,time);
assert.equal(calls.at(-1).args.p_before_review_id,id);
response=absent;assert.equal((await readOwnReview(client,user,activity,guard)).moderation_hidden,true);
response={success:true,activity_id:activity,review_id:id,moderation_hidden:false};
await saveWrittenReview(client,user,activity,'  public text  ',guard);
assert.equal(calls.at(-1).args.p_review_text,'public text');
response={success:true,activity_id:activity,review_id:null,moderation_hidden:true};
await saveWrittenReview(client,user,activity,null,guard);
assert.equal(calls.at(-1).args.p_review_text,null);
response={success:true,review_id:id};await reportWrittenReview(client,user,id,'spam',guard);assert.equal(calls.at(-1).args.p_category,'spam');
response=[mod];await readModerationPage(client,user,50,guard);assert.equal(calls.at(-1).args.p_offset,50);
response={success:true,review_id:id,moderation_hidden:true};await moderateWrittenReview(client,user,mod,'hide',' reason ',guard);assert.equal(calls.at(-1).args.p_expected_updated_at,time);assert.equal(calls.at(-1).args.p_reason,'reason');
sessionUser='wrong';let count=calls.length;await assert.rejects(()=>readOwnReview(client,user,activity,guard));assert.equal(calls.length,count);
sessionUser=user;await assert.rejects(()=>readOwnReview(client,user,activity,()=>false));assert.equal(calls.length,count);
console.log('PASS: written-review client parsing, limits, privacy, RPC contracts, raw timestamps, session scope');
