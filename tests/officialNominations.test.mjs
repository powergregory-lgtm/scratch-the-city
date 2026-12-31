// Node 22.18+ or 24. No Supabase connection.
import assert from 'node:assert/strict';
import {nominationTextValid,isActiveNomination,canManageNomination,canReviewNomination,canNominateActivity,canEditNomination,
  acceptanceBlock,activityReviewSnapshot,nominationConfirmation,parseNomination,nominationResult,saveNominationArgs,reviewNominationArgs} from '../lib/officialNominations.ts';

const stamp='2026-12-31T12:00:00.123456+00:00';
const row={id:'n',activity_id:'a',city_id:'city',activity_title:'Example',nominator_id:'member',reason:'Local importance',
  status:'pending',created_at:stamp,updated_at:stamp,reviewer_id:null,reviewed_at:null,review_notes:null,official_action:null};
const activity={id:'a',cityId:'city',title:'Example',publicationStatus:'published',officialCityList:false};
const verified={id:'a',city_id:'city',title:'Example',description:null,category:'Culture',estimated_minutes:40,address:null,website_url:null,
  image_url:null,publication_status:'published',verification_status:'verified',is_official_city_list:false,verified_at:stamp,verified_by:'admin'};
assert.ok(nominationTextValid('Local tradition'));
assert.equal(nominationTextValid(String.fromCharCode(10,9,32)),false);
assert.equal(nominationTextValid('x'.repeat(2001)),false);
assert.equal(nominationTextValid('x'.repeat(2000)),true);
for(const status of ['pending','changes_requested']){
  assert.ok(isActiveNomination({...row,status}));
  assert.ok(canManageNomination({...row,status},'member'));
}
for(const status of ['accepted','declined','withdrawn'])assert.equal(isActiveNomination({...row,status}),false);
assert.equal(canManageNomination(row,'admin'),false);
assert.equal(canReviewNomination(row,'member'),false);
assert.ok(canReviewNomination(row,'admin'));
assert.equal(canReviewNomination({...row,status:'changes_requested'},'admin'),false);
assert.ok(canNominateActivity(activity));
assert.equal(canNominateActivity({...activity,officialCityList:true}),false);
assert.equal(canNominateActivity({...activity,publicationStatus:'archived'}),false);
assert.equal(canNominateActivity({...activity,officialCityList:undefined}),false);
assert.ok(canEditNomination(row,'member',activity));
assert.equal(canEditNomination(row,'member',{...activity,cityId:'different'}),false);
assert.equal(canEditNomination(row,'member',{...activity,officialCityList:true}),false);
assert.equal(canEditNomination(row,'admin',activity),false);
assert.equal(acceptanceBlock(row,verified),null);
assert.match(acceptanceBlock(row,{...verified,verification_status:'unverified'}),/Verify/);
assert.match(acceptanceBlock(row,{...verified,verified_by:null}),/Verify/);
assert.match(acceptanceBlock(row,{...verified,publication_status:'archived'}),/published/);
assert.match(acceptanceBlock(row,{...verified,city_id:'other'}),/city/);
assert.equal(acceptanceBlock(row,{...verified,is_official_city_list:true,verification_status:'unverified',verified_by:null}),null);
assert.deepEqual(Object.keys(activityReviewSnapshot(verified)).sort(),['city_id','title','description','category','estimated_minutes','address','website_url','image_url','publication_status','verification_status','is_official_city_list'].sort());
assert.deepEqual(saveNominationArgs('a',' Local importance '),{p_activity_id:'a',p_reason:'Local importance',p_nomination_id:null,p_expected_updated_at:null});
assert.equal(saveNominationArgs('a','New reason',row).p_expected_updated_at,stamp);
assert.throws(()=>saveNominationArgs('other','Proposal',row));
assert.equal(reviewNominationArgs(row,'accept','Editorial decision',verified).p_expected_updated_at,stamp);
assert.deepEqual(reviewNominationArgs(row,'accept','Editorial decision',verified).p_expected_activity,activityReviewSnapshot(verified));
assert.equal(reviewNominationArgs(row,'decline','Keep Off Grid',verified).p_expected_activity,null);
assert.throws(()=>reviewNominationArgs(row,'accept','Editorial decision',{...verified,verification_status:'unverified'}));
assert.throws(()=>reviewNominationArgs(row,'request_changes',' ',verified));
assert.equal(parseNomination(row),row);
assert.throws(()=>parseNomination({...row,status:'unknown'}));
assert.throws(()=>parseNomination({...row,updated_at:'not a date'}));
const accepted={...row,status:'accepted',official_action:'added_official'};
assert.deepEqual(nominationResult({success:true,nomination:accepted},{id:'n',activityId:'a',cityId:'city',ownerId:'member',status:'accepted'}),accepted);
assert.throws(()=>nominationResult({success:true,nomination:{...accepted,nominator_id:'other'}},{id:'n',activityId:'a',cityId:'city',ownerId:'member',status:'accepted'}));
assert.throws(()=>parseNomination({...row,status:'accepted'}));
assert.match(nominationConfirmation({...accepted,official_action:'already_official'}),/already/);
assert.match(nominationConfirmation({...row,status:'declined'}),/does not change/);
console.log('PASS: nomination UI rules, exact snapshots, scoped member actions and result validation');
