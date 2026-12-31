// Node 22.18+ or 24; no database connection.
import assert from 'node:assert/strict';
import {memberSubmissionActions,visibleMemberSubmissions,approvalLabel,approvalMessage,manageOwnSubmission} from '../lib/submissionLifecycle.ts';
const row={id:'a',submitter_id:'member',status:'pending',updated_at:'2026-12-31T12:00:00.123456+00:00',resulting_activity_id:null,approval_action:null,dismissed_at:null,review_notes:'Preserve me',proposed_title:'A real idea'};
const changedAt='2026-12-31T12:00:01.123456+00:00';
const withdrawn={...row,status:'withdrawn',updated_at:changedAt};
const dismissed={...withdrawn,id:'b',dismissed_at:changedAt};
const approved={...row,id:'c',status:'approved',resulting_activity_id:'experience',approval_action:'approve_existing'};
for(const status of ['pending','under_review','changes_requested'])assert.deepEqual(memberSubmissionActions({...row,status},'member'),['withdraw']);
assert.deepEqual(memberSubmissionActions(row,'admin'),[]);
assert.deepEqual(memberSubmissionActions(approved,'member'),[]);
assert.deepEqual(memberSubmissionActions(withdrawn,'member'),['dismiss']);
assert.deepEqual(memberSubmissionActions({...row,status:'declined'},'member'),['dismiss']);
assert.deepEqual(memberSubmissionActions(dismissed,'member'),['restore']);
const all=[row,dismissed,approved,{...row,id:'foreign',submitter_id:'other'}];
assert.deepEqual(visibleMemberSubmissions(all,'member',false,null).map(x=>x.id),['a','c']);
assert.deepEqual(visibleMemberSubmissions(all,'member',false,'b').map(x=>x.id),['a','b','c']);
assert.deepEqual(visibleMemberSubmissions(all,'member',true,null).map(x=>x.id),['a','b','c']);
assert.equal(approvalLabel(approved),'Approved · Linked existing');
assert.match(approvalMessage(approved,'Eiffel Tower'),/linked to it/);
assert.match(approvalMessage({...approved,approval_action:'approve_draft'}),/new private draft/);
assert.equal(approvalLabel({...approved,approval_action:null}),'Approved');
assert.ok(!approvalMessage({...approved,approval_action:null},'Eiffel Tower').includes('linked'));
assert.equal(approvalMessage(row),null);
let calls=0;
const invoke=async(name,args)=>{
  calls++;
  assert.equal(name,'manage_own_catalogue_submission');
  assert.deepEqual(args,{p_submission_id:'a',p_expected_updated_at:row.updated_at,p_action:'withdraw'});
  return {error:null,data:{success:true,submission:withdrawn}};
};
assert.deepEqual(await manageOwnSubmission(row,'member','withdraw',()=>true,invoke),withdrawn);
await assert.rejects(manageOwnSubmission(row,'admin','withdraw',()=>true,invoke));
await assert.rejects(manageOwnSubmission(row,'member','withdraw',()=>false,invoke));
await assert.rejects(manageOwnSubmission(approved,'member','withdraw',()=>true,invoke));
assert.equal(calls,1);
for(const altered of [{...withdrawn,id:'other'},{...withdrawn,review_notes:null},{...withdrawn,updated_at:row.updated_at},{...withdrawn,status:'pending'},{...withdrawn,approval_action:'approve_draft'},{...withdrawn,dismissed_at:changedAt}]){
  await assert.rejects(manageOwnSubmission(row,'member','withdraw',()=>true,async()=>({error:null,data:{success:true,submission:altered}})),/not confirmed/);
}
const dismissResult={...withdrawn,updated_at:'2026-12-31T12:00:02Z',dismissed_at:changedAt};
assert.deepEqual(await manageOwnSubmission(withdrawn,'member','dismiss',()=>true,async()=>({error:null,data:{success:true,submission:dismissResult}})),dismissResult);
const restoreResult={...dismissResult,updated_at:'2026-12-31T12:00:03Z',dismissed_at:null};
assert.deepEqual(await manageOwnSubmission(dismissResult,'member','restore',()=>true,async()=>({error:null,data:{success:true,submission:restoreResult}})),restoreResult);
let current=true;
await assert.rejects(manageOwnSubmission(row,'member','withdraw',()=>current,async()=>{current=false;return {error:null,data:{success:true,submission:withdrawn}}}),/screen has changed/);
await assert.rejects(manageOwnSubmission(row,'member','withdraw',()=>true,async()=>({error:new Error('conflict'),data:null})),/conflict/);
console.log('PASS: submission action availability, owner and notification scope, explicit approval labels, raw version and immutable response checks.');
