import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, Image, KeyboardAvoidingView, PanResponder, Platform, SafeAreaView, ScrollView, Share, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import { AdministratorManagement } from './components/AdministratorManagement';
import { GeographyManagement } from './components/GeographyManagement';
import { CityListOrderManagement } from './components/CityListOrderManagement';
import { orderedCityItems, parseCityOrder } from './lib/cityListOrder';
import { EARNED_CITY_CONTEXT_FIELDS, earnedCityContextFor, earnedPostContext, parseEarnedCityContext } from './lib/earnedCityContext';
import { EARNED_COLLECTION_CONTEXT_FIELDS, parseEarnedCollectionContext, earnedCollectionContextsFor, earnedCollectionPostContext, earnedListLabel, defaultMemoryListContext, memoryListContexts, earnedMemoryTitle as memoryTitle, earnedMemoryLocation as memoryLocation, listChoiceForContext, listChoiceKey, listChoiceRpcArgs, selectedMemoryListContext, earnedPostDisplayContext } from './lib/earnedCollectionContext';
import type { EarnedCollectionContext, ListShareChoice } from './lib/earnedCollectionContext';
import type { EarnedCityContext } from './lib/earnedCityContext';
import { ExperienceReviews, ReviewModerationQueue } from './components/ExperienceReviews';
import { OfficialNominations } from './components/OfficialNominations';
import { canNominateActivity } from './lib/officialNominations';
import { OFF_GRID_PAGE_SIZE, newCityDiscovery, cityDiscoveryFor, offGridCityItems, offGridCountsByCity, offGridCategories, offGridMatches } from './lib/offGridDiscovery';
import type { CityDiscoveryState } from './lib/offGridDiscovery';
import { PROPOSAL_CATEGORIES, emptyProposal, proposalPayload, findProposalMatches, proposalTitleKey } from './lib/experienceProposals';
import type { ProposalValues } from './lib/experienceProposals';
import { memberSubmissionActions, visibleMemberSubmissions, approvalLabel, approvalMessage, managementLabels, managementDescriptions, managementFeedback, manageOwnSubmission } from './lib/submissionLifecycle';
import type { SubmissionStatus, ApprovalAction, SubmissionManagementAction } from './lib/submissionLifecycle';
import { EXPLORE_INTEREST_PAGE_SIZE, EXPLORE_REGION_PAGE_SIZE, exploreSearchKey, exploreCountryOptions, exploreCityMatches, exploreRegionOptions, linkExploreRegions, exploreInterestOptions, exploreInterestMatches } from './lib/exploreDiscovery';
import type { ExploreRegion } from './lib/exploreDiscovery';
import { TravelLogisticsEditor } from './components/TravelLogisticsEditor';
import { LittleTravellerCard } from './components/LittleTravellerCard';
import { CommunityMasthead } from './components/CommunityMasthead';
import { CommunityStoryCard } from './components/CommunityStoryCard';
import { communityFeedKey, explorerDirectoryKey, scopedCommunityRows, publicExplorerKey, publicExplorerViewState } from './lib/communityPresentation';
import type { CommunitySection } from './lib/communityPresentation';
import { PLAN_EXPERIENCE_FIELDS, PLAN_LOGISTICS_FIELDS, daySnapshot, dayReferences, orderedDayRows, itineraryRows, itineraryKey, itineraryDates, movedDayRows, nextItineraryPosition, emptyLogisticsDraft, draftFromLogistics, formatItineraryTime, logisticsLabel } from './lib/travelPlanItinerary';
import type { PlanExperience, PlanLogistics, LogisticsDraft, LogisticsPayload, ItineraryRow } from './lib/travelPlanItinerary';
import { CatalogueShareDialog } from './components/CatalogueShareDialog';
import { catalogueShareKey, catalogueShareLabel, isCatalogueUuid, parseCatalogueShare, recipientLabel, uniqueCatalogueShares } from './lib/catalogueMessageShares';
import type { CatalogueShareKind, CatalogueSharePreview, CatalogueShareReference, SentCatalogueShare, ShareRecipient } from './lib/catalogueMessageShares';

type Tab = 'Explore' | 'My Lists' | 'Community' | 'Profile';
type GeographicAdminScope = {scope_type:'country'|'region'|'city';country_id:string|null;region_id:string|null;city_id:string|null};
type GeographicAdminAccess = {user_id:string;is_global:boolean;scopes:GeographicAdminScope[];city_ids:string[]};
function parseGeographicAdminAccess(value:unknown,userId:string):GeographicAdminAccess {
  if(!value||typeof value!=='object')throw new Error('Could not verify administrator access.');
  const v=value as GeographicAdminAccess;
  if(v.user_id!==userId||typeof v.is_global!=='boolean'||!Array.isArray(v.scopes)||!Array.isArray(v.city_ids)||v.city_ids.some(id=>typeof id!=='string')||v.scopes.some(scope=>!scope||!['country','region','city'].includes(scope.scope_type)||typeof (scope.scope_type==='country'?scope.country_id:scope.scope_type==='region'?scope.region_id:scope.city_id)!=='string'))throw new Error('Could not verify administrator access.');
  return v;
}
type Explorer = { id: string; username: string | null; display_name: string | null; bio: string | null; avatar_path: string | null; followers: number; following: boolean; avatarUrl?: string | null };
type AuthMode = 'signIn' | 'signUp';
type City = { id: string; name: string; country: string; slug: string; activityCount: number; regionId?: string | null; regionName?: string | null };
type CityIdentity = Omit<City, 'activityCount'>;
type CityAction = 'save' | 'visit' | 'complete';
type CityAchievement = {city:CityIdentity;completedAt:string;completedItemCount:number;completedActivityIds:string[]};
type CityMembership = { userId: string; saved: CityIdentity[]; visited: CityIdentity[]; achievements: CityAchievement[] };

function parseCityAchievement(city:CityIdentity,row:any):CityAchievement {
  const ids=row?.completed_activity_ids;
  const count=row?.completed_item_count;
  if (typeof row?.completed_at!=='string' || !Number.isFinite(Date.parse(row.completed_at)) || !Number.isInteger(count) || count<1
      || !Array.isArray(ids) || ids.length!==count || new Set(ids).size!==count || ids.some((id:unknown)=>typeof id!=='string')) {
    throw new Error('Could not validate the earned city achievement. Refresh to check your status.');
  }
  return {city,completedAt:row.completed_at,completedItemCount:count,completedActivityIds:ids};
}

function cityAchievementsFromRows(rows:any[]):CityAchievement[] {
  return rows.map((row)=>{
    const city=Array.isArray(row.cities)?row.cities[0]:row.cities;
    if (!city || city.id!==row.city_id) throw new Error('A completed city could not be matched.');
    return parseCityAchievement(city,row);
  });
}

// The same canonical city can independently be saved, visited, or both.
function cityMembershipFromRows(rows: { city_id: string; cities: CityIdentity | CityIdentity[] | null }[]): CityIdentity[] {
  const result = new Map<string, CityIdentity>();
  for (const row of rows) {
    const city = Array.isArray(row.cities) ? row.cities[0] : row.cities;
    if (!city || city.id !== row.city_id) throw new Error('A saved city could not be loaded. Please try again.');
    result.set(city.id, city);
  }
  return [...result.values()];
}
type Activity = { id: string; cityId: string; title: string; description: string | null; category: string | null; estimated_minutes: number | null; address?:string|null; websiteUrl?:string|null; cityName: string; country: string; revealedAt?: string | null; rewardPoints?: number; rewardRevealedAt?: string | null; story?: string | null; photoPath?: string | null; photoUrl?: string | null; rating?: number | null; visitedOn?: string | null; sharedWithFollowers?: boolean; publicationStatus?: 'draft' | 'published' | 'archived'; officialCityList?: boolean; earnedCityContext?:EarnedCityContext|null; earnedCollectionContexts?:EarnedCollectionContext[]; earnedContextReady?:boolean; completionId?:string };
type AdminActivityRow={id:string;city_id:string;title:string;description:string|null;category:string|null;
  estimated_minutes:number|null;publication_status:'draft'|'published'|'archived';
  verification_status:'unverified'|'verified'|'rejected';is_official_city_list:boolean;
  address:string|null;website_url:string|null;image_url:string|null;verified_at:string|null;verified_by:string|null};
const adminActivityFields='id,city_id,title,description,category,estimated_minutes,publication_status,verification_status,is_official_city_list,address,website_url,image_url,verified_at,verified_by';
type AdminEditorialAction='verify'|'return_to_review'|'publish'|'add_official'|'remove_official';
type AdminEditorialReview={userId:string;row:AdminActivityRow;action:AdminEditorialAction};
const editorialActionLabels:Record<AdminEditorialAction,string>={
  verify:'Review & verify',return_to_review:'Return to editing',publish:'Publish experience',
  add_official:'Add to official list',remove_official:'Remove from official list'
};
const editorialActionDescriptions:Record<AdminEditorialAction,string>={
  verify:'Confirm you have reviewed the actual experience, its city and the details below for accuracy. Verification records you as the reviewer; it does not publish a draft or change official membership.',
  return_to_review:'This clears the verification of the private draft so its details can be edited again. It remains private.',
  publish:'This verified draft will become discoverable to explorers. Members can save, complete and share it. It will remain outside the official city list unless you add it separately.',
  add_official:'This published experience will count toward the current official city list and future city completion. Previously earned city achievements are retained.',
  remove_official:'This removes the experience from the current official city checklist, but it stays published. Existing saves, memories and earned city achievements are retained. Re-adding requires verification.'
};
const catalogueDraftCategories=[...PROPOSAL_CATEGORIES];
type AdminDraftValues={cityId:string;title:string;description:string;category:string;estimatedMinutes:string;address:string;websiteUrl:string};
type AdminDraftEditor={userId:string;original:AdminActivityRow|null;values:AdminDraftValues};
type AdminDraftPayload={city_id:string;title:string;description:string|null;category:string|null;estimated_minutes:number|null;address:string|null;website_url:string|null};
type PublishedCorrectionValues=Omit<AdminDraftPayload,'city_id'>;
const correctionFields=['title','description','category','estimated_minutes','address','website_url'] as const;
const correctionLabels:Record<keyof PublishedCorrectionValues,string>={title:'Title',description:'Description',category:'Category',estimated_minutes:'Estimated minutes',address:'Address',website_url:'Official website'};
type PublishedCorrectionReview={values:PublishedCorrectionValues;reason:string};
type PublishedCorrectionEditor={userId:string;original:AdminActivityRow;values:AdminDraftValues;reason:string;review:PublishedCorrectionReview|null};
type ActivityAuditContent=PublishedCorrectionValues&Pick<AdminActivityRow,'publication_status'>;
type CatalogueActivityEdit={id:string;activity_id:string;edited_by:string|null;edited_at:string;reason:string;before_content:ActivityAuditContent;after_content:ActivityAuditContent;editorName?:string};
type LifecycleAction='archive'|'restore';
type LifecycleReview={userId:string;row:AdminActivityRow;action:LifecycleAction;reason:string;scoped:boolean};
type AdminCollectionLink={collection_id:string;activity_id:string;position:number};
type CorrectionHistory={userId:string;activityId:string;title:string;rows:CatalogueActivityEdit[];loading:boolean;error:string};
type AdminCollectionRow={id:string;title:string;description:string|null;category:string|null;publication_status:'draft'|'published'|'archived';verification_status:'unverified'|'verified'|'rejected';verified_at:string|null;verified_by:string|null};
type CollectionDraftRow=AdminCollectionRow&{image_url:string|null;created_by:string|null;created_at:string;updated_at:string};
type CollectionDraftLink=AdminCollectionLink&{added_at:string};
type CollectionDraftSnapshot={collection:CollectionDraftRow;links:CollectionDraftLink[]};
type CollectionEditorialAction='verify'|'return_to_review'|'publish';
type CollectionEditorialLink=CollectionDraftLink&{activity:AdminActivityRow};
type CollectionEditorialSnapshot={collection:CollectionDraftRow;links:CollectionEditorialLink[]};
type CollectionEditorialReview={userId:string;action:CollectionEditorialAction;snapshot:CollectionEditorialSnapshot};
const collectionEditorialLabels:Record<CollectionEditorialAction,string>={
  verify:'Verify collection',return_to_review:'Return to editing',publish:'Publish collection'
};
type CollectionManagementAction='edit_details'|'archive'|'restore';
const collectionManagementLabels:Record<CollectionManagementAction,string>={
  edit_details:'Edit details',archive:'Archive collection',restore:'Restore collection'
};
type CollectionCorrectionValues={title:string;description:string;category:string};
type CollectionCorrectionPayload={title:string;description:string|null;category:string|null};
type CollectionManagementReview={userId:string;action:CollectionManagementAction;snapshot:CollectionEditorialSnapshot;values:CollectionCorrectionValues;reason:string};
type CollectionAuditContent=CollectionCorrectionPayload&Pick<AdminCollectionRow,'publication_status'>;
type CollectionAuditEntry={id:string;collection_id:string;edited_by:string|null;edited_at:string;action:CollectionManagementAction;reason:string;before_content:CollectionAuditContent;after_content:CollectionAuditContent;checklist:CollectionDraftLink[];editorName?:string};
type CollectionManagementHistory={userId:string;collectionId:string;title:string;rows:CollectionAuditEntry[];revisions:CollectionRevisionHistoryEntry[];loading:boolean;error:string};
const collectionCorrectionFields=['title','description','category'] as const;
const collectionCorrectionLabels:Record<keyof CollectionCorrectionPayload,string>={title:'Title',description:'Description',category:'Category'};
type CollectionDraftValues={title:string;description:string;category:string;activityIds:string[]};
type CollectionDraftEditor={userId:string;original:CollectionDraftSnapshot|null;values:CollectionDraftValues;search:string;cityFilter:string;limit:number};

type CollectionRevisionRecord={collection_id:string;revision_number:number;activity_ids:string[];recorded_at:string;recorded_by:string|null;source:'baseline'|'initial_publication'|'editorial';reason:string};
type CollectionRevisionSnapshot=CollectionEditorialSnapshot&{revision:CollectionRevisionRecord;proposed_activity_ids:string[];proposed_activities:AdminActivityRow[]};
type CollectionRevisionEditor={userId:string;original:CollectionRevisionSnapshot;activityIds:string[];reason:string;search:string;cityFilter:string;limit:number;review:CollectionRevisionSnapshot|null};
type CollectionRevisionHistoryEntry=CollectionRevisionRecord&{editorName?:string};

type NotificationType='new_follower'|'travel_plan_invitation'|'community_comment'|'community_like'|
  'catalogue_submission_received'|'catalogue_submission_resubmitted'|'catalogue_submission_changes_requested'|'catalogue_submission_approved'|'catalogue_submission_declined'|'official_nomination_received'|'official_nomination_resubmitted'|'official_nomination_changes_requested'|'official_nomination_accepted'|'official_nomination_declined'|'unknown';
type AppNotification={id:string;recipientId:string;actorId:string;actorName:string;createdAt:string;read:boolean;notificationType:NotificationType;
  planName:string|null;travelPlanMemberId:string|null;postId:string|null;catalogueSubmissionId:string|null;officialNominationId:string|null};
type NotificationSnapshot={userId:string;rows:AppNotification[];totalCount:number;unreadCount:number};
type NotificationOperation={userId:string;kind:'all'|'open';noticeId?:string};
type SubmissionNotificationFocus={userId:string;submissionId:string;scope:'admin'|'member'};
const supportedNotificationTypes:readonly NotificationType[]=['new_follower','travel_plan_invitation','community_comment','community_like',
  'catalogue_submission_received','catalogue_submission_resubmitted','catalogue_submission_changes_requested','catalogue_submission_approved','catalogue_submission_declined','official_nomination_received','official_nomination_resubmitted','official_nomination_changes_requested','official_nomination_accepted','official_nomination_declined'];
function notificationTypeOf(value:unknown):NotificationType {
  return typeof value==='string'&&supportedNotificationTypes.includes(value as NotificationType)?value as NotificationType:'unknown';
}
function notificationDestination(notice:AppNotification):'admin_submission'|'member_submission'|'admin_nomination'|'member_nomination'|'plan'|'post'|'profile'|'none' {
  switch(notice.notificationType){
    case 'catalogue_submission_received':case 'catalogue_submission_resubmitted':return notice.catalogueSubmissionId?'admin_submission':'none';
    case 'catalogue_submission_changes_requested':case 'catalogue_submission_approved':case 'catalogue_submission_declined':return notice.catalogueSubmissionId?'member_submission':'none';
    case 'official_nomination_received':case 'official_nomination_resubmitted':return notice.officialNominationId?'admin_nomination':'none';
    case 'official_nomination_changes_requested':case 'official_nomination_accepted':case 'official_nomination_declined':return notice.officialNominationId?'member_nomination':'none';
    case 'travel_plan_invitation':return 'plan';
    case 'community_comment':case 'community_like':return 'post';
    case 'new_follower':return 'profile';
    default:return 'none';
  }
}
function notificationPresentation(notice:AppNotification):{icon:string;title:string;hint:string} {
  switch(notice.notificationType){
    case 'catalogue_submission_received':return {icon:'✎',title:notice.actorName+' submitted an experience for review.',hint:'Tap to review the suggestion'};
    case 'catalogue_submission_resubmitted':return {icon:'✎',title:notice.actorName+' revised and resubmitted an experience.',hint:'Tap to review the updated suggestion'};
    case 'catalogue_submission_changes_requested':return {icon:'✎',title:'A catalogue administrator requested changes to your suggestion.',hint:'Tap to read the feedback'};
    case 'catalogue_submission_approved':return {icon:'✓',title:'Your experience suggestion was approved.',hint:'Tap to see its catalogue status'};
    case 'catalogue_submission_declined':return {icon:'✎',title:'A catalogue administrator declined your suggestion.',hint:'Tap to read the feedback'};
    case 'official_nomination_received':return {icon:'✎',title:notice.actorName+' nominated an experience for an official city list.',hint:'Tap to review the nomination'};
    case 'official_nomination_resubmitted':return {icon:'✎',title:notice.actorName+' revised and resubmitted a nomination.',hint:'Tap to review the nomination'};
    case 'official_nomination_changes_requested':return {icon:'✎',title:'An administrator requested changes to your nomination.',hint:'Tap to read the feedback'};
    case 'official_nomination_accepted':return {icon:'✓',title:'Your official city-list nomination was accepted.',hint:'Tap to view the decision'};
    case 'official_nomination_declined':return {icon:'✎',title:'Your official city-list nomination was declined.',hint:'Tap to read the feedback'};
    case 'travel_plan_invitation':return {icon:'✈',title:notice.actorName+' invited you to join “'+(notice.planName||'a Travel Plan')+'”.',hint:'Tap to review your invitation'};
    case 'community_comment':return {icon:'✦',title:notice.actorName+' commented on your post.',hint:'Tap to view the comment'};
    case 'community_like':return {icon:'♥',title:notice.actorName+' liked your post.',hint:'Tap to view your post'};
    case 'new_follower':return {icon:'✦',title:notice.actorName+' started following you.',hint:''};
    default:return {icon:'✦',title:'An update from Scratch the City.',hint:''};
  }
}
async function loadNotificationSnapshot(client:NonNullable<typeof supabase>,userId:string,limit:number,stillCurrent:()=>boolean):Promise<NotificationSnapshot|null> {
  if(!stillCurrent())return null;
  const [notices,unread]=await Promise.all([
    client.from('notifications').select('id,recipient_id,actor_id,notification_type,plan_name,travel_plan_member_id,post_id,catalogue_submission_id,official_nomination_id,created_at,read_at',{count:'exact'})
      .eq('recipient_id',userId).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(limit),
    client.from('notifications').select('id',{count:'exact',head:true}).eq('recipient_id',userId).is('read_at',null)
  ]);
  if(!stillCurrent())return null;
  if(notices.error)throw notices.error;
  if(unread.error)throw unread.error;
  const rows=notices.data||[];
  if(rows.some((row)=>row.recipient_id!==userId))throw new Error('Could not confirm notification ownership.');
  const actors=[...new Set(rows.map((row)=>row.actor_id))];
  const profiles=actors.length?await client.from('profiles').select('id,display_name,username').in('id',actors):{data:[],error:null};
  if(!stillCurrent())return null;
  // Private profiles may be hidden. Their absence must not hide a notice.
  const names=new Map<string,string>((profiles.error?[]:profiles.data||[]).map((p)=>[p.id,p.display_name||p.username||'An explorer'] as [string,string]));
  const mapped:AppNotification[]=rows.map((row)=>({id:row.id,recipientId:row.recipient_id,actorId:row.actor_id,actorName:names.get(row.actor_id)||'An explorer',
    createdAt:row.created_at,read:!!row.read_at,notificationType:notificationTypeOf(row.notification_type),planName:row.plan_name||null,
    travelPlanMemberId:row.travel_plan_member_id||null,postId:row.post_id||null,catalogueSubmissionId:row.catalogue_submission_id||null,officialNominationId:row.official_nomination_id||null}));
  return {userId,rows:mapped,totalCount:notices.count??mapped.length,unreadCount:unread.count??mapped.filter((row)=>!row.read).length};
}
async function markNotificationRowsRead(client:NonNullable<typeof supabase>,userId:string,noticeId?:string):Promise<void>{
  let query=client.from('notifications').update({read_at:new Date().toISOString()}).eq('recipient_id',userId).is('read_at',null);
  if(noticeId)query=query.eq('id',noticeId);
  const result=await query;
  if(result.error)throw result.error;
}
function prioritizeSubmission<T extends {id:string}>(rows:T[],focusId:string|null):T[] {
  if(!focusId)return rows;
  const target=rows.find((row)=>row.id===focusId);
  return target?[target,...rows.filter((row)=>row.id!==focusId)]:rows;
}
type AdminSubmissionRow={id:string;submitter_id:string;city_id:string;proposed_title:string;submission_type:'suggestion'|'full_submission';
  proposed_description:string|null;proposed_category:string|null;proposed_image_url:string|null;proposed_address:string|null;
  proposed_website_url:string|null;proposed_estimated_minutes:number|null;status:SubmissionStatus;created_at:string;updated_at:string;
  reviewer_id:string|null;reviewed_at:string|null;review_notes:string|null;resulting_activity_id:string|null;
  approval_action:ApprovalAction|null;dismissed_at:string|null};
const submissionFields='id,submitter_id,city_id,proposed_title,submission_type,proposed_description,proposed_category,proposed_image_url,proposed_address,proposed_website_url,proposed_estimated_minutes,status,created_at,updated_at,reviewer_id,reviewed_at,review_notes,resulting_activity_id,approval_action,dismissed_at';
const submissionStatusLabels:Record<SubmissionStatus,string>={pending:'Awaiting review',under_review:'Under review',changes_requested:'Changes requested',approved:'Approved',declined:'Declined',withdrawn:'Withdrawn'};
type MemberSubmissionData={userId:string;cities:CityIdentity[];rows:AdminSubmissionRow[]};
type SuggestionValues=ProposalValues;
type SuggestionEditor={userId:string;original:AdminSubmissionRow|null;values:SuggestionValues};
type SubmissionReviewAction='request_changes'|'decline'|'approve_draft'|'approve_existing';
type SubmissionReview={userId:string;row:AdminSubmissionRow;action:SubmissionReviewAction|null;notes:string;existingId:string};
type SubmissionFilter='all'|'awaiting'|'changes_requested'|'approved'|'declined'|'withdrawn';
type MemberSubmissionManagement={userId:string;row:AdminSubmissionRow;action:SubmissionManagementAction};
const submissionReviewLabels:Record<SubmissionReviewAction,string>={
  request_changes:'Request changes',decline:'Decline',approve_draft:'Approve as private draft',approve_existing:'Link existing experience'
};
const submissionReviewDescriptions:Record<SubmissionReviewAction,string>={
  request_changes:'The member can revise the suggestion and send it back for review. No catalogue experience is created.',
  decline:'The member can read your reason. Nothing is added to the catalogue.',
  approve_draft:'Creates one private, unverified experience draft outside the official city list. You must separately verify and publish it.',
  approve_existing:'Approves this suggestion by linking the existing experience. Its content, publication, verification and official-list membership stay unchanged.'
};
type AdminDashboard={userId:string;cities:CityIdentity[];activities:AdminActivityRow[];collections:AdminCollectionRow[];collectionLinks:AdminCollectionLink[];submissions:AdminSubmissionRow[];publishedCollectionDependencies?:Record<string,string[]>};
type AdminRole={userId:string;allowed:boolean};
type AdminView='experiences'|'collections'|'submissions'|'reviews'|'nominations';
type AdminPublicationFilter='all'|'published'|'draft'|'archived';
type CatalogueCollection = {
  id: string; title: string; description: string | null; category: string | null;
  publicationStatus: 'draft' | 'published' | 'archived' | 'unavailable';
};
type SavedCollection = { collection: CatalogueCollection; completedAt: string | null; completedItemCount: number | null };
type CollectionRevision={collectionId:string;revisionNumber:number;publicationStatus:'published'|'archived';activityIds:string[]|null};
type CollectionAchievement={collectionId:string;revisionNumber:number;completedAt:string;completedItemCount:number;evidenceStatus:'recorded'|'legacy_count_only';completedActivityIds:string[]|null};
type CollectionData = { userId: string; published: CatalogueCollection[]; saved: SavedCollection[]; items: Record<string, Activity[]>; revisions:Record<string,CollectionRevision>; achievements:Record<string,CollectionAchievement[]> };
type CollectionAction = 'toggle' | 'confirm';

function oneRelated<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

function collectionFromRow(row: any): CatalogueCollection {
  if (!row || typeof row.id !== 'string' || typeof row.title !== 'string'
      || !['draft','published','archived'].includes(row.publication_status)) {
    throw new Error('A collection could not be loaded.');
  }
  return {id:row.id,title:row.title,description:row.description ?? null,category:row.category ?? null,publicationStatus:row.publication_status};
}

function officialCityItems(activities:Activity[],cityId:string):Activity[] {
  return activities.filter((activity)=>activity.cityId===cityId && activity.publicationStatus==='published' && activity.officialCityList===true);
}
function officialCityProgress(activities:Activity[],cityId:string,completedIds:ReadonlySet<string>) {
  return collectionProgress(officialCityItems(activities,cityId),completedIds);
}

function collectionProgress(items: Activity[], completedIds: ReadonlySet<string>) {
  const eligible = new Set(items.filter((activity) => activity.publicationStatus === 'published').map((activity) => activity.id));
  const done = [...eligible].filter((id) => completedIds.has(id)).length;
  const total = eligible.size;
  return {done,total,percent:total ? Math.round(done / total * 100) : 0,ready:total > 0 && done === total};
}

// Page even small result sets so a server row limit cannot silently truncate progress.
async function readCataloguePages<T>(read: (from:number,to:number) => PromiseLike<{data:T[] | null;error:unknown}>): Promise<T[]> {
  const result:T[] = [];
  const pageSize = 100;
  for (let from=0; ; from+=pageSize) {
    const {data,error} = await read(from,from+pageSize-1);
    if (error) throw error;
    if (!data) throw new Error('The catalogue returned no data.');
    result.push(...data);
    if (data.length < pageSize) return result;
  }
}

// Fetch only snapshot rows belonging to records already visible to the viewer.
// Separate enrichment keeps the base feed and memories usable during a read error.
async function readEarnedCityContexts(client:NonNullable<typeof supabase>,source:'completion'|'post',ids:string[]):Promise<Map<string,EarnedCityContext>>{
  const parent=source==='completion'?'completion_id':'post_id';
  const table=source==='completion'?'completion_city_list_contexts':'community_post_city_list_contexts';
  const contexts=new Map<string,EarnedCityContext>();
  const distinct=[...new Set(ids)];
  for(let offset=0;offset<distinct.length;offset+=50){
    const batch=distinct.slice(offset,offset+50);
    const {data,error}=await client.from(table).select(parent+','+EARNED_CITY_CONTEXT_FIELDS).in(parent,batch);
    if(error)throw error;
    if(!Array.isArray(data))throw new Error('Earned city context could not be read.');
    for(const value of data as unknown[]){
      if(!value||typeof value!=='object')throw new Error('Invalid earned city context.');
      const row=value as Record<string,unknown>,id=row[parent],context=parseEarnedCityContext(row);
      if(typeof id!=='string'||!batch.includes(id)||!context||contexts.has(id))throw new Error('Invalid earned city context.');
      contexts.set(id,context);
    }
  }
  return contexts;
}

// Read immutable collection evidence only for already visible parents.
// Unlike city context, a memory may have many list memberships, so page.
async function readEarnedCollectionContexts(client:NonNullable<typeof supabase>,source:'completion'|'post',ids:string[]):Promise<Map<string,EarnedCollectionContext[]>>{
  const parent=source==='completion'?'completion_id':'post_id';
  const table=source==='completion'?'completion_collection_list_contexts':'community_post_collection_list_contexts';
  const fields=parent+','+EARNED_COLLECTION_CONTEXT_FIELDS+(source==='completion'?',is_preferred':'');
  const contexts=new Map<string,EarnedCollectionContext[]>();
  const distinct=[...new Set(ids)];
  for(let offset=0;offset<distinct.length;offset+=50){
    const batch=distinct.slice(offset,offset+50);
    for(let from=0;;from+=100){
      const {data,error}=await client.from(table).select(fields).in(parent,batch)
        .order(parent).order('collection_title').order('collection_id').range(from,from+99);
      if(error)throw error;
      if(!Array.isArray(data))throw new Error('Earned collection context could not be read.');
      for(const value of data as unknown[]){
        if(!value||typeof value!=='object')throw new Error('Invalid earned collection context.');
        const row=value as Record<string,unknown>,id=row[parent],context=parseEarnedCollectionContext(row,source);
        if(typeof id!=='string'||!batch.includes(id)||!context)throw new Error('Invalid earned collection context.');
        const previous=contexts.get(id)??[];
        if(previous.some(item=>item.collectionId===context.collectionId)
          ||(source==='post'&&previous.length>0)||(context.isPreferred&&previous.some(item=>item.isPreferred)))
          throw new Error('Conflicting earned collection context.');
        contexts.set(id,[...previous,context]);
      }
      if(data.length<100)break;
    }
  }
  return contexts;
}

type ExperienceRatingSummary = {visible:boolean;count:number|null;average:number|null};
type ExperienceRatingData = {userId:string;summaries:Map<string,ExperienceRatingSummary>;mine:Map<string,number>};
type ExperienceRatingScope = {userId:string;activityId:string};
type ExperienceRatingDraft = ExperienceRatingScope & {value:number};
type ExperienceRatingNotice = ExperienceRatingScope & {message:string;error:boolean};

function validExperienceRating(value:unknown):value is number {
  return typeof value==='number' && Number.isInteger(value) && value>=1 && value<=5;
}

async function readPublicExperienceRatings(client:NonNullable<typeof supabase>,userId:string,ids:string[],stillCurrent:()=>boolean):Promise<ExperienceRatingData|null> {
  const summaries=new Map<string,ExperienceRatingSummary>();
  const uniqueIds=[...new Set(ids)];
  for(let offset=0;offset<uniqueIds.length;offset+=100){
    if(!stillCurrent())return null;
    const batch=uniqueIds.slice(offset,offset+100),requested=new Set(batch);
    const {data,error}=await client.rpc('read_experience_rating_summaries',{p_activity_ids:batch});
    if(error)throw error;
    if(!stillCurrent())return null;
    if(!Array.isArray(data))throw new Error('Ratings could not be validated.');
    for(const row of data){
      if(!isCollectionRecord(row)||typeof row.activity_id!=='string'||!requested.has(row.activity_id)||summaries.has(row.activity_id)||typeof row.ratings_visible!=='boolean')
        throw new Error('Ratings could not be validated.');
      const count=row.rating_count,average=row.average_rating;
      if(row.ratings_visible){
        if(typeof count!=='number'||!Number.isSafeInteger(count)||count<0||
          (count===0?average!==null:typeof average!=='number'||!Number.isFinite(average)||average<1||average>5))
          throw new Error('Ratings could not be validated.');
        summaries.set(row.activity_id,{visible:true,count,average:average as number|null});
      }else{
        if(count!==null||average!==null)throw new Error('Hidden ratings could not be validated.');
        summaries.set(row.activity_id,{visible:false,count:null,average:null});
      }
    }
  }
  const rows=await readCataloguePages<unknown>((from,to)=>client.from('experience_public_ratings')
    .select('user_id,activity_id,rating').eq('user_id',userId).order('activity_id').range(from,to));
  if(!stillCurrent())return null;
  const mine=new Map<string,number>();
  for(const row of rows){
    if(!isCollectionRecord(row)||row.user_id!==userId||typeof row.activity_id!=='string'||!validExperienceRating(row.rating)||mine.has(row.activity_id))
      throw new Error('Your public ratings could not be validated.');
    mine.set(row.activity_id,row.rating);
  }
  return {userId,summaries,mine};
}

async function writePublicExperienceRating(client:NonNullable<typeof supabase>,scope:ExperienceRatingScope,rating:number|null,stillCurrent:()=>boolean):Promise<void> {
  if(rating!==null&&!validExperienceRating(rating))throw new Error('Choose a rating from one to five stars.');
  const {data:auth,error:authError}=await client.auth.getSession();
  if(authError||auth.session?.user.id!==scope.userId||!stillCurrent())throw new Error('Your account changed. Please try again from your own memory.');
  const {data,error}=await client.rpc('save_public_experience_rating',{p_activity_id:scope.activityId,p_rating:rating});
  if(error)throw error;
  if(!isCollectionRecord(data)||data.success!==true||data.activity_id!==scope.activityId||data.rating!==rating)
    throw new Error('The rating result could not be confirmed. Refresh to check your contribution.');
}

async function checkCatalogueAdmin(client:NonNullable<typeof supabase>):Promise<boolean> {
  const result=await client.rpc('is_catalogue_admin');
  if(result.error)throw result.error;
  return result.data===true;
}

// Independent, read-only admin snapshot. Do not load the queue for ordinary members.
async function loadAdminDashboard(client:NonNullable<typeof supabase>,userId:string,stillCurrent:()=>boolean):Promise<AdminDashboard|null> {
  if(!await checkCatalogueAdmin(client)||!stillCurrent())return null;
  const [cities,activities,collections,collectionLinks,submissions]=await Promise.all([
    readCataloguePages<CityIdentity>((from,to)=>client.from('cities').select('id,name,country,slug').order('name').order('id').range(from,to)),
    readCataloguePages<AdminActivityRow>((from,to)=>client.from('activities')
      .select(adminActivityFields)
      .order('id').range(from,to)),
    readCataloguePages<AdminCollectionRow>((from,to)=>client.from('catalogue_collections')
      .select('id,title,description,category,publication_status,verification_status,verified_at,verified_by').order('title').order('id').range(from,to)),
    readCataloguePages<AdminCollectionLink>((from,to)=>client.from('catalogue_collection_activities')
      .select('collection_id,activity_id,position').order('collection_id').order('activity_id').range(from,to)),
    readCataloguePages<AdminSubmissionRow>((from,to)=>client.from('catalogue_submissions')
      .select(submissionFields).order('created_at',{ascending:false}).order('id').range(from,to)),
  ]);
  // Recheck before returning private editorial data if the role changed during loading.
  if(!stillCurrent()||!await checkCatalogueAdmin(client)||!stillCurrent())return null;
  return {userId,cities,activities,collections,collectionLinks,submissions};
}

async function readGeographicAccess(client:NonNullable<typeof supabase>,userId:string):Promise<GeographicAdminAccess>{
  const {data,error}=await client.rpc('read_my_catalogue_admin_access');
  if(error)throw error;
  return parseGeographicAdminAccess(data,userId);
}
async function loadScopedSubmissionDashboard(client:NonNullable<typeof supabase>,userId:string,stillCurrent:()=>boolean,includeSubmissions=true):Promise<AdminDashboard|null>{
  const access=await readGeographicAccess(client,userId);
  if(!stillCurrent())return null;
  if(!access.is_global&&!access.scopes.length)throw new Error('Administrator access is required.');
  const cities:CityIdentity[]=[],activities:AdminActivityRow[]=[],submissions:AdminSubmissionRow[]=[];
  // Limit queries explicitly, including public catalogue rows and the member's own submissions.
  for(let i=0;i<access.city_ids.length;i+=50){
    if(!stillCurrent())return null;
    const ids=access.city_ids.slice(i,i+50);
    const [c,a,s]=await Promise.all([
      readCataloguePages<CityIdentity>((from,to)=>client.from('cities').select('id,name,country,slug').in('id',ids).order('name').order('id').range(from,to)),
      readCataloguePages<AdminActivityRow>((from,to)=>client.from('activities').select(adminActivityFields).in('city_id',ids).order('id').range(from,to)),
      includeSubmissions?readCataloguePages<AdminSubmissionRow>((from,to)=>client.from('catalogue_submissions').select(submissionFields).in('city_id',ids).order('created_at',{ascending:false}).order('id').range(from,to)):Promise.resolve([] as AdminSubmissionRow[])
    ]);
    cities.push(...c);activities.push(...a);submissions.push(...s);
  }
  // Scoped experience editors need only current PUBLIC collection dependencies,
  // not draft/archived collection contents or the global collection dashboard.
  let publishedCollectionDependencies:Record<string,string[]>|undefined;
  if(!includeSubmissions){
    const dependencies:Record<string,string[]>={};
    try{
      const publishedIds=activities.filter(a=>a.publication_status==='published').map(a=>a.id);
      for(let i=0;i<publishedIds.length;i+=50){
        if(!stillCurrent())return null;
        const ids=publishedIds.slice(i,i+50),requested=new Set(ids);
        const links=await readCataloguePages<unknown>((from,to)=>
          client.from('catalogue_collection_activities')
            .select('activity_id,collection_id,catalogue_collections!inner(id,title,publication_status)')
            .in('activity_id',ids).eq('catalogue_collections.publication_status','published')
            .order('activity_id').order('collection_id').range(from,to));
        for(const link of links){
          if(!isCollectionRecord(link)||typeof link.activity_id!=='string'||typeof link.collection_id!=='string'||!requested.has(link.activity_id))
            throw new Error('Could not verify published collection dependencies.');
          const related=link.catalogue_collections;
          const collection=Array.isArray(related)?(related.length===1?related[0]:null):related;
          if(!isCollectionRecord(collection)||collection.id!==link.collection_id||collection.publication_status!=='published'||typeof collection.title!=='string')
            throw new Error('Could not verify published collection dependencies.');
          (dependencies[link.activity_id]??=[]).push(collection.title);
        }
      }
      publishedCollectionDependencies=dependencies;
    }catch{
      // This is advisory UI data. A read failure must not disable unrelated
      // editorial actions; the existing locked RPC always enforces membership.
      publishedCollectionDependencies=undefined;
    }
  }
  if(!stillCurrent())return null;
  const latest=await readGeographicAccess(client,userId);
  if(!stillCurrent())return null;
  if(!latest.is_global&&!latest.scopes.length)throw new Error('Administrator access is required.');
  const allowed=new Set(latest.city_ids),authorizedActivities=activities.filter(a=>allowed.has(a.city_id));
  const authorizedDependencies:Record<string,string[]>|undefined=publishedCollectionDependencies?{}:undefined;
  if(authorizedDependencies&&publishedCollectionDependencies){
    for(const activity of authorizedActivities){
      const titles=publishedCollectionDependencies[activity.id];
      if(titles)authorizedDependencies[activity.id]=titles;
    }
  }
  return {userId,cities:cities.filter(c=>allowed.has(c.id)),activities:authorizedActivities,submissions:submissions.filter(s=>allowed.has(s.city_id)),collections:[],collectionLinks:[],
    publishedCollectionDependencies:authorizedDependencies};
}

function isAwaitingSubmissionReview(row:AdminSubmissionRow):boolean {
  return row.status==='pending'||row.status==='under_review';
}

function canEditSuggestion(row:AdminSubmissionRow,userId:string):boolean {
  return row.submitter_id===userId&&row.submission_type==='suggestion'&&(row.status==='pending'||row.status==='changes_requested');
}

async function loadMemberSubmissions(client:NonNullable<typeof supabase>,userId:string,stillCurrent:()=>boolean):Promise<MemberSubmissionData|null> {
  if(!stillCurrent())return null;
  const [cities,rows]=await Promise.all([
    readCataloguePages<CityIdentity>((from,to)=>client.from('cities').select('id,name,country,slug').order('name').order('id').range(from,to)),
    // Even an administrator's personal history must not contain other members' submissions.
    readCataloguePages<AdminSubmissionRow>((from,to)=>client.from('catalogue_submissions').select(submissionFields)
      .eq('submitter_id',userId).order('created_at',{ascending:false}).order('id').range(from,to))
  ]);
  if(!stillCurrent())return null;
  if(rows.some((row)=>row.submitter_id!==userId))throw new Error('Could not verify the ownership of your submissions.');
  return {userId,cities,rows};
}

async function saveMemberSuggestion(client:NonNullable<typeof supabase>,editor:SuggestionEditor,cities:CityIdentity[],stillCurrent:()=>boolean):Promise<AdminSubmissionRow> {
  if(!stillCurrent()||(editor.original&&!canEditSuggestion(editor.original,editor.userId)))throw new Error('This suggestion can no longer be edited. Refresh your submissions.');
  const payload=proposalPayload(editor.values,cities);
  const result=await client.rpc('save_catalogue_experience_proposal',{...payload,p_submission_id:editor.original?.id??null,
    p_expected_updated_at:editor.original?.updated_at??null});
  if(result.error)throw result.error;
  const row=result.data?.submission as AdminSubmissionRow|null|undefined;
  if(result.data?.success!==true||!row||typeof row.id!=='string'||row.submitter_id!==editor.userId||
    (editor.original&&row.id!==editor.original.id)||row.city_id!==payload.p_city_id||row.proposed_title!==payload.p_title||
    row.proposed_description!==payload.p_description||row.proposed_website_url!==payload.p_website_url||
    row.proposed_category!==payload.p_category||row.proposed_address!==payload.p_address||row.proposed_estimated_minutes!==payload.p_estimated_minutes||
    row.submission_type!=='suggestion'||row.status!=='pending'||row.resulting_activity_id!==null||
    row.reviewer_id!==null||row.reviewed_at!==null||row.review_notes!==null||row.approval_action!==null||row.dismissed_at!==null||!row.updated_at)
    throw new Error('Submission was not confirmed. Refresh your submissions before trying again.');
  return row;
}

function matchingSubmissionActivities(row:AdminSubmissionRow,activities:AdminActivityRow[]):AdminActivityRow[] {
  return activities.filter((a)=>a.city_id===row.city_id&&catalogueTitleKey(a.title)===catalogueTitleKey(row.proposed_title));
}

function linkableSubmissionActivities(row:AdminSubmissionRow,activities:AdminActivityRow[]):AdminActivityRow[] {
  return activities.filter((a)=>a.city_id===row.city_id&&(a.publication_status==='draft'||a.publication_status==='published'))
    .sort((a,b)=>Number(catalogueTitleKey(b.title)===catalogueTitleKey(row.proposed_title))-Number(catalogueTitleKey(a.title)===catalogueTitleKey(row.proposed_title))||a.title.localeCompare(b.title));
}

async function reviewMemberSubmission(client:NonNullable<typeof supabase>,review:SubmissionReview,activities:AdminActivityRow[],stillCurrent:()=>boolean):Promise<AdminSubmissionRow> {
  const action=review.action,row=review.row;
  if(!stillCurrent()||!action||row.submitter_id===review.userId||!isAwaitingSubmissionReview(row))throw new Error('This submission is no longer available for review.');
  const notes=review.notes.trim()||null;
  if((action==='request_changes'||action==='decline')&&!notes)throw new Error('Explain your decision to the member.');
  if(notes&&notes.length>4000)throw new Error('Review notes must be at most 4000 characters.');
  const target=action==='approve_existing'?linkableSubmissionActivities(row,activities).find((a)=>a.id===review.existingId):undefined;
  if(action==='approve_existing'&&!target)throw new Error('Choose an existing draft or published experience in the same city.');
  if(action==='approve_draft'&&matchingSubmissionActivities(row,activities).length)throw new Error('A matching title already exists. Review or link the existing experience instead.');
  const result=await client.rpc('review_catalogue_submission',{p_submission_id:row.id,p_expected_updated_at:row.updated_at,
    p_action:action,p_review_notes:notes,p_existing_activity_id:target?.id??null,p_expected_activity_title:target?.title??null});
  if(result.error)throw result.error;
  const next=result.data?.submission as AdminSubmissionRow|null|undefined;
  const expectedStatus=action==='request_changes'?'changes_requested':action==='decline'?'declined':'approved';
  if(result.data?.success!==true||!next||next.id!==row.id||next.submitter_id!==row.submitter_id||next.city_id!==row.city_id||
    next.status!==expectedStatus||next.reviewer_id!==review.userId||!next.reviewed_at||!next.updated_at||next.review_notes!==notes||
    next.approval_action!==(expectedStatus==='approved'?action:null)||next.dismissed_at!==null||
    (action==='approve_existing'&&next.resulting_activity_id!==target?.id)||
    (action==='approve_draft'&&typeof next.resulting_activity_id!=='string')||
    (expectedStatus!=='approved'&&next.resulting_activity_id!==null))
    throw new Error('Review was not confirmed. Refresh the queue before retrying.');
  return next;
}

function isEditableCatalogueDraft(row:AdminActivityRow):boolean {
  return row.publication_status==='draft'&&row.verification_status==='unverified'&&!row.is_official_city_list&&row.verified_at===null&&row.verified_by===null;
}

function availableCatalogueActions(row:AdminActivityRow):AdminEditorialAction[] {
  const actions:AdminEditorialAction[]=[];
  const audited=row.verification_status==='verified'&&!!row.verified_at&&!!row.verified_by;
  if(row.publication_status==='draft'&&!row.is_official_city_list){
    if(row.verification_status==='unverified'&&!!row.title.trim())actions.push('verify');
    if(row.verification_status==='verified'){
      if(audited)actions.push('publish');
      actions.push('return_to_review');
    }
  }
  if(row.publication_status==='published'){
    if(row.verification_status==='unverified'&&!!row.title.trim())actions.push('verify');
    if(audited&&!row.is_official_city_list)actions.push('add_official');
    if(row.is_official_city_list)actions.push('remove_official');
  }
  return actions;
}

// Exact content and editorial state reviewed by the administrator. The RPC
// locks the row and rejects a stale snapshot, including changes to image URL.
function editorialReviewSnapshot(row:AdminActivityRow) {
  return {city_id:row.city_id,title:row.title,description:row.description,category:row.category,
    estimated_minutes:row.estimated_minutes,address:row.address,website_url:row.website_url,image_url:row.image_url,
    publication_status:row.publication_status,verification_status:row.verification_status,is_official_city_list:row.is_official_city_list};
}

async function applyEditorialReview(client:NonNullable<typeof supabase>,review:AdminEditorialReview,stillCurrent:()=>boolean):Promise<AdminActivityRow> {
  if(!stillCurrent()||!availableCatalogueActions(review.row).includes(review.action))throw new Error('This action is no longer available. Refresh and review the experience.');
  const expected=editorialReviewSnapshot(review.row);
  // The deployed RPC independently checks the signed-in administrator and
  // duplicate/state constraints. Never update editorial columns directly.
  const result=await client.rpc('apply_catalogue_editorial_action',{p_activity_id:review.row.id,p_action:review.action,p_expected:expected});
  if(result.error)throw result.error;
  const row=result.data?.activity as AdminActivityRow|null|undefined;
  if(result.data?.success!==true||!row||row.id!==review.row.id)throw new Error('The editorial action was not confirmed. Refresh the catalogue to check the current status.');
  const after={...expected};
  switch(review.action){
    case 'verify':after.verification_status='verified';break;
    case 'return_to_review':after.verification_status='unverified';break;
    case 'publish':after.publication_status='published';after.is_official_city_list=false;break;
    case 'add_official':after.is_official_city_list=true;break;
    case 'remove_official':after.is_official_city_list=false;break;
  }
  const actual=editorialReviewSnapshot(row);
  if((Object.keys(after) as (keyof typeof after)[]).some((key)=>actual[key]!==after[key]) ||
    (review.action==='verify'&&(row.verified_by!==review.userId||!row.verified_at)) ||
    (review.action==='return_to_review'&&(row.verified_by!==null||row.verified_at!==null))){
    throw new Error('The returned state does not match the requested action. Refresh the catalogue to check the current status.');
  }
  return row;
}

function lifecycleAction(row:AdminActivityRow):LifecycleAction|null {
  return row.publication_status==='published'?'archive':row.publication_status==='archived'?'restore':null;
}

function publishedCollectionTitles(data:AdminDashboard,activityId:string):string[] {
  if(data.publishedCollectionDependencies)return data.publishedCollectionDependencies[activityId]??[];
  const ids=new Set(data.collectionLinks.filter((link)=>link.activity_id===activityId).map((link)=>link.collection_id));
  return data.collections.filter((row)=>row.publication_status==='published'&&ids.has(row.id)).map((row)=>row.title);
}

// Client guidance only. The locked, admin-only RPC remains the authority.
function lifecycleBlockReason(row:AdminActivityRow,data:AdminDashboard,scoped=false):string {
  if(row.publication_status==='published'){
    const collections=publishedCollectionTitles(data,row.id);
    if(collections.length)return 'Part of a published collection: '+collections.join(', ')+(scoped?'. A global administrator must review the collection before archiving.':'. Update the collection before archiving.');
  }else if(row.publication_status==='archived'){
    if(row.verification_status==='rejected'||(row.verification_status==='verified'&&(!row.verified_at||!row.verified_by)))return 'A separate verification review is required before restoring.';
    if(!row.title.trim())return 'A valid title is required before restoring.';
    if(data.activities.some((other)=>other.id!==row.id&&other.city_id===row.city_id&&other.publication_status==='published'&&catalogueTitleKey(other.title)===catalogueTitleKey(row.title)))return 'A published experience already has this title in the same city. Resolve the duplicate before restoring.';
  }
  return '';
}

async function applyLifecycleReview(client:NonNullable<typeof supabase>,review:LifecycleReview,stillCurrent:()=>boolean):Promise<AdminActivityRow> {
  const reason=review.reason.trim(),original=review.row;
  if(!stillCurrent()||lifecycleAction(original)!==review.action)throw new Error('Refresh and review the current availability.');
  if(!reason||reason.length>500)throw new Error('Enter a reason of 1–500 characters.');
  if(review.scoped){
    const access=await readGeographicAccess(client,review.userId);
    if(!stillCurrent()||!access.city_ids.includes(original.city_id))throw new Error('Administrator access is required for this city.');
  }else if(!await checkCatalogueAdmin(client)||!stillCurrent())throw new Error('Catalogue administrator access is required.');
  const expected=editorialReviewSnapshot(original);
  const result=await client.rpc('apply_catalogue_lifecycle_action',{p_activity_id:original.id,p_action:review.action,p_expected:expected,p_reason:reason});
  if(result.error)throw result.error;
  const row=result.data?.activity as AdminActivityRow|null|undefined;
  if(result.data?.success!==true||typeof result.data?.edit_id!=='string'||!row||row.id!==original.id||
    row.verified_at!==original.verified_at||row.verified_by!==original.verified_by)throw new Error('Availability change was not confirmed. Refresh before retrying.');
  const after={...expected,publication_status:review.action==='archive'?'archived':'published'},actual=editorialReviewSnapshot(row);
  if((Object.keys(after) as (keyof typeof after)[]).some((key)=>after[key]!==actual[key]))throw new Error('The returned experience does not match the requested availability. Refresh before retrying.');
  return row;
}

function activityAvailability(activity:Activity,row:AdminActivityRow):Activity {
  return activity.id===row.id?{...activity,publicationStatus:row.publication_status,officialCityList:row.is_official_city_list}:activity;
}

function catalogueTitleKey(title:string):string {
  return proposalTitleKey(title);
}

function isEditableCollectionDraft(row:AdminCollectionRow):boolean {
  return row.publication_status==='draft'&&row.verification_status==='unverified'&&row.verified_at===null&&row.verified_by===null;
}

function isCollectionRecord(value:unknown):value is Record<string,unknown> {
  return !!value&&typeof value==='object'&&!Array.isArray(value);
}

// Keep the exact server snapshot: no timestamps or retained metadata are rebuilt.
function parseCollectionDraftSnapshot(value:unknown,expectedId?:string):CollectionDraftSnapshot {
  const fail=()=>new Error('Could not validate the collection draft. Refresh the catalogue and review again.');
  if(!isCollectionRecord(value)||!isCollectionRecord(value.collection)||!Array.isArray(value.links))throw fail();
  const row=value.collection;
  if(typeof row.id!=='string'||(expectedId!==undefined&&row.id!==expectedId)||typeof row.title!=='string'||
    row.publication_status!=='draft'||row.verification_status!=='unverified'||row.verified_at!==null||row.verified_by!==null||
    typeof row.created_at!=='string'||typeof row.updated_at!=='string'||
    ['description','category','image_url','created_by'].some((key)=>row[key]!==null&&typeof row[key]!=='string'))throw fail();
  const ids=new Set<string>();
  let previous=-Infinity;
  for(const link of value.links){
    if(!isCollectionRecord(link)||link.collection_id!==row.id||typeof link.activity_id!=='string'||ids.has(link.activity_id)||
      typeof link.position!=='number'||!Number.isInteger(link.position)||link.position<previous||typeof link.added_at!=='string')throw fail();
    ids.add(link.activity_id);previous=link.position;
  }
  return value as unknown as CollectionDraftSnapshot;
}

function collectionDraftEditor(userId:string,snapshot:CollectionDraftSnapshot|null):CollectionDraftEditor {
  return {userId,original:snapshot,values:{title:snapshot?.collection.title??'',description:snapshot?.collection.description??'',
    category:snapshot?.collection.category??'',activityIds:snapshot?.links.map((link)=>link.activity_id)??[]},search:'',cityFilter:'',limit:12};
}

function moveCollectionDraftItem(ids:string[],id:string,offset:-1|1):string[] {
  const index=ids.indexOf(id),target=index+offset;
  if(index<0||target<0||target>=ids.length)return ids;
  const next=[...ids];[next[index],next[target]]=[next[target],next[index]];return next;
}

function prepareCollectionDraft(editor:CollectionDraftEditor,data:AdminDashboard) {
  const title=editor.values.title.normalize('NFKC').trim().replace(/\s+/g,' ');
  const description=editor.values.description.trim()||null,category=editor.values.category.trim()||null;
  const activityIds=[...editor.values.activityIds];
  if(!title||title.length>160)throw new Error('Enter a collection title of 1–160 characters.');
  if((description?.length??0)>4000||(category?.length??0)>80)throw new Error('Collection description or category is too long.');
  if(activityIds.length>500||new Set(activityIds).size!==activityIds.length)throw new Error('Choose at most 500 unique existing experiences.');
  if(activityIds.some((id)=>!data.activities.some((row)=>row.id===id&&row.publication_status==='published')))throw new Error('Remove unavailable experiences before saving this draft.');
  if(data.collections.some((row)=>row.id!==editor.original?.collection.id&&catalogueTitleKey(row.title)===catalogueTitleKey(title)))throw new Error('A collection already has this title. Use the existing collection instead.');
  return {title,description,category,activityIds};
}

async function readCollectionDraft(client:NonNullable<typeof supabase>,id:string,stillCurrent:()=>boolean):Promise<CollectionDraftSnapshot> {
  if(!stillCurrent()||!await checkCatalogueAdmin(client)||!stillCurrent())throw new Error('Catalogue administrator access is required.');
  const result=await client.rpc('read_catalogue_collection_draft',{p_collection_id:id});
  if(result.error)throw result.error;
  return parseCollectionDraftSnapshot(result.data,id);
}

async function saveCollectionDraft(client:NonNullable<typeof supabase>,editor:CollectionDraftEditor,data:AdminDashboard,stillCurrent:()=>boolean):Promise<CollectionDraftSnapshot> {
  const values=prepareCollectionDraft(editor,data),original=editor.original;
  if(!stillCurrent()||!await checkCatalogueAdmin(client)||!stillCurrent())throw new Error('Catalogue administrator access is required.');
  // The RPC alone writes the draft and its ordered links, atomically.
  const result=await client.rpc('save_catalogue_collection_draft',{p_collection_id:original?.collection.id??null,
    p_expected:original,p_title:values.title,p_description:values.description,p_category:values.category,p_activity_ids:values.activityIds});
  if(result.error)throw result.error;
  if(result.data?.success!==true)throw new Error('Draft save was not confirmed. Refresh before retrying.');
  const snapshot=parseCollectionDraftSnapshot(result.data.snapshot,original?.collection.id);
  const row=snapshot.collection;
  if(row.title!==values.title||row.description!==values.description||row.category!==values.category||
    snapshot.links.length!==values.activityIds.length||snapshot.links.some((link,index)=>link.activity_id!==values.activityIds[index]||link.position!==index+1)||
    (original?(row.created_by!==original.collection.created_by||row.created_at!==original.collection.created_at||row.image_url!==original.collection.image_url):
      (row.created_by!==editor.userId||row.image_url!==null)))throw new Error('The returned draft does not match the requested changes. Refresh before retrying.');
  return snapshot;
}

function collectionEditorialActions(row:AdminCollectionRow):CollectionEditorialAction[] {
  const actions:CollectionEditorialAction[]=[];
  if((row.publication_status==='draft'||row.publication_status==='published')&&row.verification_status==='unverified'&&row.verified_at===null&&row.verified_by===null)actions.push('verify');
  if(row.publication_status==='draft'&&row.verification_status==='verified'){
    actions.push('return_to_review');
    if(row.verified_at&&row.verified_by)actions.push('publish');
  }
  return actions;
}

// Keep the entire authoritative snapshot received from the RPC, including
// canonical activity rows. Never rebuild or normalize the review payload.
function parseCollectionEditorialSnapshot(value:unknown,expectedId:string,allowedStatuses:readonly AdminCollectionRow['publication_status'][]=['draft','published']):CollectionEditorialSnapshot {
  const fail=()=>new Error('Could not validate the collection review. Refresh and review again.');
  if(!isCollectionRecord(value)||!isCollectionRecord(value.collection)||!Array.isArray(value.links))throw fail();
  const row=value.collection;
  if(row.id!==expectedId||typeof row.title!=='string'||!allowedStatuses.includes(row.publication_status as AdminCollectionRow['publication_status'])||
    !['unverified','verified','rejected'].includes(String(row.verification_status))||
    typeof row.created_at!=='string'||typeof row.updated_at!=='string'||
    ['description','category','image_url','created_by','verified_at','verified_by'].some((key)=>row[key]!==null&&typeof row[key]!=='string'))throw fail();
  const ids=new Set<string>();let previous=-Infinity;
  for(const link of value.links){
    if(!isCollectionRecord(link)||link.collection_id!==row.id||typeof link.activity_id!=='string'||ids.has(link.activity_id)||
      typeof link.position!=='number'||!Number.isInteger(link.position)||link.position<previous||typeof link.added_at!=='string'||
      !isCollectionRecord(link.activity))throw fail();
    const activity=link.activity;
    if(activity.id!==link.activity_id||typeof activity.title!=='string'||typeof activity.city_id!=='string'||
      !['draft','published','archived'].includes(String(activity.publication_status))||
      !['unverified','verified','rejected'].includes(String(activity.verification_status))||
      ['description','category'].some((key)=>activity[key]!==null&&typeof activity[key]!=='string'))throw fail();
    ids.add(link.activity_id);previous=link.position;
  }
  return value as unknown as CollectionEditorialSnapshot;
}

function collectionEditorialBlockReason(review:CollectionEditorialReview,data:AdminDashboard):string {
  const {collection:row,links}=review.snapshot;
  if(!collectionEditorialActions(row).includes(review.action))return 'This action is no longer available. Refresh and review again.';
  if(review.action==='return_to_review')return '';
  if(!catalogueTitleKey(row.title)||data.collections.some((item)=>item.id!==row.id&&catalogueTitleKey(item.title)===catalogueTitleKey(row.title)))return 'Resolve the missing or duplicate collection title before continuing.';
  if(!links.length)return 'Add at least one published experience before verification or publication.';
  if(links.some((link)=>link.activity.publication_status!=='published'))return 'Every collection experience must be published. Resolve unavailable items before continuing.';
  if(links.some((link,index)=>link.position!==index+1))return 'Collection positions must be unique and consecutive starting at one.';
  return '';
}

// Database JSON object key order is not semantically meaningful.
function stableCollectionReviewJson(value:unknown):string {
  if(Array.isArray(value))return '['+value.map(stableCollectionReviewJson).join(',')+']';
  if(isCollectionRecord(value))return '{'+Object.keys(value).sort().map((key)=>JSON.stringify(key)+':'+stableCollectionReviewJson(value[key])).join(',')+'}';
  return JSON.stringify(value)??'null';
}

function protectedCollectionReviewFields(row:CollectionDraftRow) {
  const {publication_status,verification_status,verified_at,verified_by,updated_at,...protectedFields}=row;
  return protectedFields;
}

async function readCollectionEditorialReview(client:NonNullable<typeof supabase>,id:string,stillCurrent:()=>boolean):Promise<CollectionEditorialSnapshot> {
  if(!stillCurrent()||!await checkCatalogueAdmin(client)||!stillCurrent())throw new Error('Catalogue administrator access is required.');
  const result=await client.rpc('read_catalogue_collection_editorial_review',{p_collection_id:id});
  if(result.error)throw result.error;
  return parseCollectionEditorialSnapshot(result.data,id);
}

async function applyCollectionEditorialReview(client:NonNullable<typeof supabase>,review:CollectionEditorialReview,data:AdminDashboard,stillCurrent:()=>boolean):Promise<CollectionEditorialSnapshot> {
  const blocked=collectionEditorialBlockReason(review,data);
  if(blocked)throw new Error(blocked);
  if(!stillCurrent()||!await checkCatalogueAdmin(client)||!stillCurrent())throw new Error('Catalogue administrator access is required.');
  const original=review.snapshot.collection;
  const result=await client.rpc('apply_catalogue_collection_editorial_action',{p_collection_id:original.id,p_action:review.action,p_expected:review.snapshot});
  if(result.error)throw result.error;
  if(result.data?.success!==true)throw new Error('The editorial action was not confirmed. Refresh before retrying.');
  const snapshot=parseCollectionEditorialSnapshot(result.data.snapshot,original.id),row=snapshot.collection;
  if(stableCollectionReviewJson(protectedCollectionReviewFields(row))!==stableCollectionReviewJson(protectedCollectionReviewFields(original))||
    stableCollectionReviewJson(snapshot.links)!==stableCollectionReviewJson(review.snapshot.links))throw new Error('The returned collection does not match the reviewed checklist. Refresh before retrying.');
  const stateMatches=review.action==='verify'?(row.publication_status===original.publication_status&&row.verification_status==='verified'&&!!row.verified_at&&row.verified_by===review.userId):
    review.action==='return_to_review'?(row.publication_status==='draft'&&row.verification_status==='unverified'&&row.verified_at===null&&row.verified_by===null):
    (row.publication_status==='published'&&row.verification_status==='verified'&&row.verified_at===original.verified_at&&row.verified_by===original.verified_by);
  if(!stateMatches)throw new Error('The returned collection state does not match the requested action. Refresh before retrying.');
  return snapshot;
}

function collectionManagementActions(row:AdminCollectionRow):CollectionManagementAction[] {
  return row.publication_status==='published'?['edit_details','archive']:row.publication_status==='archived'?['restore']:[];
}

function collectionCorrectionPayload(values:CollectionCorrectionValues):CollectionCorrectionPayload {
  return {title:values.title.normalize('NFKC').trim().replace(/\s+/g,' '),
    description:values.description.trim()||null,category:values.category.trim().replace(/\s+/g,' ')||null};
}

function collectionManagementBlockReason(review:CollectionManagementReview,data:AdminDashboard):string {
  const {collection:row,links}=review.snapshot;
  if(!collectionManagementActions(row).includes(review.action))return 'This action is no longer available. Refresh and review again.';
  if(review.action==='archive')return '';
  if(review.action==='edit_details'){
    const values=collectionCorrectionPayload(review.values);
    if(!values.title||values.title.length>160||(values.description?.length??0)>4000||(values.category?.length??0)>80)return 'Use a title of 1–160 characters, description up to 4000 and category up to 80.';
    if(collectionCorrectionFields.every((key)=>values[key]===row[key]))return 'No collection details have changed.';
    if(data.collections.some((item)=>item.id!==row.id&&catalogueTitleKey(item.title)===catalogueTitleKey(values.title)))return 'A collection already has this title. Choose a unique title.';
    return '';
  }
  if(!catalogueTitleKey(row.title)||data.collections.some((item)=>item.id!==row.id&&catalogueTitleKey(item.title)===catalogueTitleKey(row.title)))return 'Resolve the missing or duplicate collection title before restoration.';
  if(row.verification_status==='rejected'||(row.verification_status==='verified'&&(!row.verified_at||!row.verified_by))||
    (row.verification_status==='unverified'&&(row.verified_at!==null||row.verified_by!==null)))return 'This collection requires a separate verification review before restoration.';
  if(!links.length)return 'A restored collection must contain at least one published experience.';
  if(links.some((link)=>link.activity.publication_status!=='published'))return 'Every collection experience must be published before restoration.';
  if(links.some((link,index)=>link.position!==index+1))return 'Collection positions must be unique and consecutive starting at one.';
  return '';
}

function prepareCollectionManagement(review:CollectionManagementReview,data:AdminDashboard):{values:CollectionCorrectionPayload|null;reason:string} {
  const blocked=collectionManagementBlockReason(review,data);
  if(blocked)throw new Error(blocked);
  const reason=review.reason.trim();
  if(!reason||reason.length>500)throw new Error('Provide a collection change reason of 1–500 characters.');
  return {values:review.action==='edit_details'?collectionCorrectionPayload(review.values):null,reason};
}

function protectedCollectionManagementFields(row:CollectionDraftRow,action:CollectionManagementAction) {
  const {updated_at,...fields}=row;
  if(action==='edit_details'){
    const {title,description,category,...protectedFields}=fields;
    return protectedFields;
  }
  const {publication_status,...protectedFields}=fields;
  return protectedFields;
}

async function readCollectionManagementReview(client:NonNullable<typeof supabase>,id:string,stillCurrent:()=>boolean):Promise<CollectionEditorialSnapshot> {
  if(!stillCurrent()||!await checkCatalogueAdmin(client)||!stillCurrent())throw new Error('Catalogue administrator access is required.');
  const result=await client.rpc('read_catalogue_collection_management_review',{p_collection_id:id});
  if(result.error)throw result.error;
  if(!stillCurrent()||!await checkCatalogueAdmin(client)||!stillCurrent())throw new Error('Catalogue administrator access is required.');
  return parseCollectionEditorialSnapshot(result.data,id,['published','archived']);
}

async function applyCollectionManagementReview(client:NonNullable<typeof supabase>,review:CollectionManagementReview,data:AdminDashboard,stillCurrent:()=>boolean):Promise<CollectionEditorialSnapshot> {
  const {values,reason}=prepareCollectionManagement(review,data);
  if(review.userId!==data.userId||!stillCurrent()||!await checkCatalogueAdmin(client)||!stillCurrent())throw new Error('Catalogue administrator access is required.');
  const original=review.snapshot.collection;
  // Send the exact reviewed collection and canonical activity snapshot; the RPC
  // handles stale data, permissions, locking, audit and availability atomically.
  const result=await client.rpc('manage_catalogue_collection',{p_collection_id:original.id,p_action:review.action,p_expected:review.snapshot,p_values:values,p_reason:reason});
  if(result.error)throw result.error;
  if(result.data?.success!==true||typeof result.data?.edit_id!=='string'||!result.data.edit_id)throw new Error('The collection change was not confirmed. Refresh before retrying.');
  const snapshot=parseCollectionEditorialSnapshot(result.data.snapshot,original.id,['published','archived']),row=snapshot.collection;
  if(stableCollectionReviewJson(protectedCollectionManagementFields(row,review.action))!==stableCollectionReviewJson(protectedCollectionManagementFields(original,review.action))||
    stableCollectionReviewJson(snapshot.links)!==stableCollectionReviewJson(review.snapshot.links))throw new Error('The returned collection or checklist does not match the reviewed change. Refresh before retrying.');
  const matches=values?row.publication_status==='published'&&collectionCorrectionFields.every((key)=>row[key]===values[key]):
    row.publication_status===(review.action==='archive'?'archived':'published');
  if(!matches)throw new Error('The returned collection state does not match the requested change. Refresh before retrying.');
  return snapshot;
}

function isCollectionAuditContent(value:unknown):value is CollectionAuditContent {
  return isCollectionRecord(value)&&typeof value.title==='string'&&['published','archived'].includes(String(value.publication_status))&&
    ['description','category'].every((key)=>value[key]===null||typeof value[key]==='string');
}

async function readCollectionManagementHistory(client:NonNullable<typeof supabase>,collectionId:string,userId:string,stillCurrent:()=>boolean):Promise<CollectionAuditEntry[]|null> {
  if(!stillCurrent()||!await checkCatalogueAdmin(client)||!stillCurrent())return null;
  const rows=await readCataloguePages<CollectionAuditEntry>((from,to)=>client.from('catalogue_collection_edits')
    .select('id,collection_id,edited_by,edited_at,action,reason,before_content,after_content,checklist')
    .eq('collection_id',collectionId).order('edited_at',{ascending:false}).order('id',{ascending:false}).range(from,to));
  if(!stillCurrent())return null;
  if(rows.some((row)=>row.collection_id!==collectionId||typeof row.id!=='string'||typeof row.edited_at!=='string'||
    (row.edited_by!==null&&typeof row.edited_by!=='string')||typeof row.reason!=='string'||!['edit_details','archive','restore'].includes(row.action)||
    !isCollectionAuditContent(row.before_content)||!isCollectionAuditContent(row.after_content)||!Array.isArray(row.checklist)||
    row.checklist.some((link)=>!isCollectionRecord(link)||link.collection_id!==collectionId||typeof link.activity_id!=='string'||!Number.isInteger(link.position))))throw new Error('Could not validate collection edit history.');
  const ids=[...new Set(rows.map((row)=>row.edited_by).filter((id):id is string=>!!id))];
  const names=new Map<string,string>();
  for(let start=0;start<ids.length;start+=100){
    const profiles=await client.from('profiles').select('id,display_name,username').in('id',ids.slice(start,start+100));
    if(!stillCurrent())return null;
    if(!profiles.error)(profiles.data??[]).forEach((profile)=>names.set(profile.id,profile.display_name||profile.username||'Catalogue administrator'));
  }
  if(!stillCurrent()||!await checkCatalogueAdmin(client)||!stillCurrent())return null;
  return rows.map((row)=>({...row,editorName:row.edited_by===userId?'You':row.edited_by?names.get(row.edited_by)||'Administrator · '+row.edited_by.slice(0,8):'Former administrator'}));
}


function isRevisableCollection(row:AdminCollectionRow):boolean {
  return row.publication_status==='published'&&row.verification_status==='verified'&&!!row.verified_at&&!!row.verified_by;
}

function sameCollectionIds(a:readonly string[],b:readonly string[]):boolean {
  return a.length===b.length&&a.every((id,i)=>id===b[i]);
}

function parseCollectionRevisionRecord(value:unknown,collectionId:string):CollectionRevisionRecord {
  const fail=()=>new Error('Could not validate the collection revision record. Refresh and review again.');
  if(!isCollectionRecord(value)||value.collection_id!==collectionId||
    typeof value.revision_number!=='number'||!Number.isInteger(value.revision_number)||value.revision_number<1||
    !Array.isArray(value.activity_ids)||value.activity_ids.some((id)=>typeof id!=='string'||!id)||new Set(value.activity_ids).size!==value.activity_ids.length||
    typeof value.recorded_at!=='string'||!Number.isFinite(Date.parse(value.recorded_at))||
    (value.recorded_by!==null&&typeof value.recorded_by!=='string')||
    !['baseline','initial_publication','editorial'].includes(String(value.source))||
    typeof value.reason!=='string'||!value.reason.trim())throw fail();
  return value as unknown as CollectionRevisionRecord;
}

function parseCollectionRevisionSnapshot(value:unknown,collectionId:string,proposedIds?:string[]):CollectionRevisionSnapshot {
  const fail=()=>new Error('Could not validate the proposed checklist. Refresh and review again.');
  const snapshot=parseCollectionEditorialSnapshot(value,collectionId,['published']);
  if(!isCollectionRecord(value)||!isRevisableCollection(snapshot.collection))throw fail();
  const revision=parseCollectionRevisionRecord(value.revision,collectionId);
  const currentIds=snapshot.links.map((link)=>link.activity_id);
  if(!currentIds.length||snapshot.links.some((link,index)=>link.position!==index+1||link.activity.publication_status!=='published')||
    !sameCollectionIds(currentIds,revision.activity_ids))throw fail();
  const expected=proposedIds??currentIds;
  if(!expected.length||expected.length>500||new Set(expected).size!==expected.length||
    !Array.isArray(value.proposed_activity_ids)||!sameCollectionIds(value.proposed_activity_ids,expected)||
    !Array.isArray(value.proposed_activities)||value.proposed_activities.length!==expected.length)throw fail();
  for(let i=0;i<expected.length;i++){
    const activity=value.proposed_activities[i];
    if(!isCollectionRecord(activity)||activity.id!==expected[i]||activity.publication_status!=='published'||
      typeof activity.title!=='string'||typeof activity.city_id!=='string')throw fail();
    const current=snapshot.links.find((link)=>link.activity_id===expected[i]);
    if(current&&stableCollectionReviewJson(current.activity)!==stableCollectionReviewJson(activity))throw fail();
  }
  // Do not rebuild or strip any fields of the server's review JSON.
  return value as unknown as CollectionRevisionSnapshot;
}

function sameCollectionRevisionBase(a:CollectionRevisionSnapshot,b:CollectionRevisionSnapshot):boolean {
  return stableCollectionReviewJson(a.collection)===stableCollectionReviewJson(b.collection)&&
    stableCollectionReviewJson(a.links)===stableCollectionReviewJson(b.links)&&
    stableCollectionReviewJson(a.revision)===stableCollectionReviewJson(b.revision);
}

function collectionRevisionBlockReason(editor:CollectionRevisionEditor,data:AdminDashboard):string {
  if(editor.userId!==data.userId||!isRevisableCollection(editor.original.collection))return 'Administrator access or collection status changed. Refresh and review again.';
  const ids=editor.activityIds;
  if(!ids.length||ids.length>500||new Set(ids).size!==ids.length)return 'Choose 1–500 unique published experiences.';
  if(sameCollectionIds(ids,editor.original.revision.activity_ids))return 'Change the checklist before reviewing.';
  if(ids.some((id)=>!data.activities.some((row)=>row.id===id&&row.publication_status==='published')))return 'Remove unavailable experiences or refresh the catalogue.';
  if(!editor.reason.trim()||editor.reason.trim().length>500)return 'Enter a reason of 1–500 characters.';
  return '';
}

async function readCollectionRevisionReview(client:NonNullable<typeof supabase>,id:string,ids:string[]|null,stillCurrent:()=>boolean):Promise<CollectionRevisionSnapshot> {
  if(!stillCurrent()||!await checkCatalogueAdmin(client)||!stillCurrent())throw new Error('Catalogue administrator access is required.');
  const result=await client.rpc('read_catalogue_collection_revision_review',{p_collection_id:id,p_activity_ids:ids});
  if(result.error)throw result.error;
  if(!stillCurrent()||!await checkCatalogueAdmin(client)||!stillCurrent())throw new Error('Catalogue administrator access is required.');
  return parseCollectionRevisionSnapshot(result.data,id,ids??undefined);
}

async function previewCollectionRevision(client:NonNullable<typeof supabase>,editor:CollectionRevisionEditor,data:AdminDashboard,stillCurrent:()=>boolean):Promise<CollectionRevisionSnapshot> {
  const blocked=collectionRevisionBlockReason(editor,data);
  if(blocked)throw new Error(blocked);
  const review=await readCollectionRevisionReview(client,editor.original.collection.id,editor.activityIds,stillCurrent);
  if(!sameCollectionRevisionBase(editor.original,review))throw new Error('The collection has changed since you opened it. Refresh and review again.');
  return review;
}

function collectionRevisionProtectedFields(row:CollectionDraftRow) {
  const {updated_at,...fields}=row;
  return fields;
}

async function publishCollectionRevision(client:NonNullable<typeof supabase>,editor:CollectionRevisionEditor,data:AdminDashboard,stillCurrent:()=>boolean):Promise<CollectionRevisionSnapshot> {
  const blocked=collectionRevisionBlockReason(editor,data);
  if(blocked)throw new Error(blocked);
  const review=editor.review;
  if(!review||!sameCollectionRevisionBase(editor.original,review)||!sameCollectionIds(editor.activityIds,review.proposed_activity_ids))throw new Error('Review your exact proposed checklist before publishing.');
  if(!stillCurrent()||!await checkCatalogueAdmin(client)||!stillCurrent())throw new Error('Catalogue administrator access is required.');
  const reason=editor.reason.trim();
  const result=await client.rpc('revise_published_catalogue_collection',{
    p_collection_id:review.collection.id,p_expected:review,p_activity_ids:[...editor.activityIds],p_reason:reason
  });
  if(result.error)throw result.error;
  const next=review.revision.revision_number+1;
  if(result.data?.success!==true||result.data?.revision_number!==next)throw new Error('The revision was not confirmed. Refresh before retrying.');
  const snapshot=parseCollectionRevisionSnapshot(result.data.snapshot,review.collection.id,editor.activityIds);
  if(snapshot.revision.revision_number!==next||snapshot.revision.source!=='editorial'||snapshot.revision.recorded_by!==editor.userId||
    snapshot.revision.reason!==reason||!sameCollectionIds(snapshot.revision.activity_ids,editor.activityIds)||
    stableCollectionReviewJson(collectionRevisionProtectedFields(snapshot.collection))!==stableCollectionReviewJson(collectionRevisionProtectedFields(review.collection))||
    stableCollectionReviewJson(snapshot.proposed_activities)!==stableCollectionReviewJson(review.proposed_activities)||
    snapshot.links.some((link)=>{const old=review.links.find((item)=>item.activity_id===link.activity_id);return !!old&&old.added_at!==link.added_at;}))
    throw new Error('The returned revision does not match your review. Refresh before retrying.');
  return snapshot;
}

async function readCollectionRevisionHistory(client:NonNullable<typeof supabase>,collectionId:string,userId:string,stillCurrent:()=>boolean):Promise<CollectionRevisionHistoryEntry[]|null> {
  if(!stillCurrent()||!await checkCatalogueAdmin(client)||!stillCurrent())return null;
  const results=await readCataloguePages<CollectionRevisionRecord>((from,to)=>client.from('catalogue_collection_revisions')
    .select('collection_id,revision_number,activity_ids,recorded_at,recorded_by,source,reason')
    .eq('collection_id',collectionId).order('revision_number',{ascending:false}).range(from,to));
  if(!stillCurrent())return null;
  const rows=results.map((row)=>parseCollectionRevisionRecord(row,collectionId));
  if(!rows.length||rows.some((row,index)=>row.revision_number!==rows.length-index))throw new Error('The collection revision history is incomplete. Refresh and try again.');
  const ids=[...new Set(rows.map((row)=>row.recorded_by).filter((id):id is string=>!!id))];
  const names=new Map<string,string>();
  for(let start=0;start<ids.length;start+=100){
    const profiles=await client.from('profiles').select('id,display_name,username').in('id',ids.slice(start,start+100));
    if(!stillCurrent())return null;
    if(!profiles.error)(profiles.data??[]).forEach((profile)=>names.set(profile.id,profile.display_name||profile.username||'Catalogue administrator'));
  }
  if(!stillCurrent()||!await checkCatalogueAdmin(client)||!stillCurrent())return null;
  return rows.map((row)=>({...row,editorName:row.recorded_by===userId?'You':row.recorded_by?names.get(row.recorded_by)||'Administrator · '+row.recorded_by.slice(0,8):row.source==='baseline'?'Versioning baseline':'Former administrator'}));
}

function validateCatalogueDraft(values:AdminDraftValues,cities:CityIdentity[],retainedCategory?:string|null):AdminDraftPayload {
  if(!cities.some((city)=>city.id===values.cityId))throw new Error('Choose an existing catalogue city.');
  const title=values.title.trim().replace(/\s+/g,' ');
  if(!title||title.length>160)throw new Error('Enter an experience title of 1–160 characters.');
  const description=values.description.trim(),address=values.address.trim(),websiteUrl=values.websiteUrl.trim();
  if(description.length>4000||address.length>240||websiteUrl.length>1000)throw new Error('One of the optional fields is too long.');
  if(values.category&&values.category!==retainedCategory&&!catalogueDraftCategories.includes(values.category))throw new Error('Choose an existing catalogue category.');
  const duration=values.estimatedMinutes.trim();
  const minutes=duration?Number(duration):null;
  if(minutes!==null&&(!/^\d+$/.test(duration)||!Number.isSafeInteger(minutes)||minutes<1||minutes>10080))throw new Error('Enter a whole number of minutes from 1 to 10,080, or leave duration blank.');
  if(websiteUrl){
    try{const url=new URL(websiteUrl);if(!['https:','http:'].includes(url.protocol)||!url.hostname||url.username||url.password)throw new Error();}
    catch{throw new Error('Enter a valid http:// or https:// website URL, or leave it blank.');}
  }
  return {city_id:values.cityId,title,description:description||null,category:values.category||null,
    estimated_minutes:minutes,address:address||null,website_url:websiteUrl||null};
}

function correctionFormValues(row:AdminActivityRow):AdminDraftValues {
  return {cityId:row.city_id,title:row.title,description:row.description??'',category:row.category??'',
    estimatedMinutes:row.estimated_minutes==null?'':String(row.estimated_minutes),address:row.address??'',websiteUrl:row.website_url??''};
}

function preparePublishedCorrection(editor:PublishedCorrectionEditor,cities:CityIdentity[],activities:AdminActivityRow[]):PublishedCorrectionReview {
  if(editor.original.publication_status!=='published'||editor.values.cityId!==editor.original.city_id)throw new Error('Corrections must refer to the same published experience and city.');
  const {city_id,...values}=validateCatalogueDraft(editor.values,cities,editor.original.category);
  if(correctionFields.every((key)=>values[key]===editor.original[key]))throw new Error('No published experience details have changed.');
  const reason=editor.reason.trim();
  if(!reason||reason.length>500)throw new Error('Enter a reason of 1–500 characters.');
  if(activities.some((row)=>row.id!==editor.original.id&&row.city_id===city_id&&row.publication_status==='published'&&catalogueTitleKey(row.title)===catalogueTitleKey(values.title)))throw new Error('A published experience already has this title in the same city.');
  return {values,reason};
}

async function savePublishedCorrection(client:NonNullable<typeof supabase>,editor:PublishedCorrectionEditor,stillCurrent:()=>boolean,scoped=false):Promise<AdminActivityRow> {
  const review=editor.review,original=editor.original;
  if(!review||original.publication_status!=='published'||editor.values.cityId!==original.city_id||!stillCurrent())throw new Error('Review the proposed correction before saving.');
  if(scoped){const access=await readGeographicAccess(client,editor.userId);if(!stillCurrent()||!access.city_ids.includes(original.city_id))throw new Error('Administrator access is required for this city.');}
  else if(!await checkCatalogueAdmin(client)||!stillCurrent())throw new Error('Catalogue administrator access is required.');
  const expected=editorialReviewSnapshot(original);
  // The server serializes this row, rechecks role, status and duplicate title,
  // and atomically records the private before/after audit.
  const result=await client.rpc('edit_published_catalogue_activity',{p_activity_id:original.id,p_expected:expected,p_values:review.values,p_reason:review.reason});
  if(result.error)throw result.error;
  const row=result.data?.activity as AdminActivityRow|null|undefined;
  if(result.data?.success!==true||typeof result.data?.edit_id!=='string'||!row||row.id!==original.id||
    row.verified_at!==original.verified_at||row.verified_by!==original.verified_by)throw new Error('Correction was not confirmed. Refresh the catalogue before retrying.');
  const after={...expected,...review.values},actual=editorialReviewSnapshot(row);
  if((Object.keys(after) as (keyof typeof after)[]).some((key)=>after[key]!==actual[key]))throw new Error('The returned experience does not match the reviewed correction. Refresh the catalogue before retrying.');
  return row;
}

function correctedActivityDetails(activity:Activity,row:AdminActivityRow):Activity {
  return activity.id===row.id?{...activity,title:row.title,description:row.description,category:row.category,estimated_minutes:row.estimated_minutes,address:row.address,websiteUrl:row.website_url}:activity;
}

async function readPublishedCorrectionHistory(client:NonNullable<typeof supabase>,activityId:string,userId:string,stillCurrent:()=>boolean,scopedCityId?:string):Promise<CatalogueActivityEdit[]|null> {
  const authorized=async()=>scopedCityId?(await readGeographicAccess(client,userId)).city_ids.includes(scopedCityId):await checkCatalogueAdmin(client);
  if(!stillCurrent()||!await authorized()||!stillCurrent())return null;
  const rows=await readCataloguePages<CatalogueActivityEdit>((from,to)=>client.from('catalogue_activity_edits').select('id,activity_id,edited_by,edited_at,reason,before_content,after_content')
    .eq('activity_id',activityId).order('edited_at',{ascending:false}).order('id',{ascending:false}).range(from,to));
  if(!stillCurrent()||rows.some((row)=>row.activity_id!==activityId))return null;
  const ids=[...new Set(rows.map((row)=>row.edited_by).filter((id):id is string=>!!id))];
  const names=new Map<string,string>();
  for(let start=0;start<ids.length;start+=100){
    const profiles=await client.from('profiles').select('id,display_name,username').in('id',ids.slice(start,start+100));
    if(!stillCurrent())return null;
    if(!profiles.error)(profiles.data??[]).forEach((p)=>names.set(p.id,p.display_name||p.username||'Catalogue administrator'));
  }
  if(!await authorized()||!stillCurrent())return null;
  return rows.map((row)=>({...row,editorName:row.edited_by===userId?'You':row.edited_by?names.get(row.edited_by)||'Administrator · '+row.edited_by.slice(0,8):'Former administrator'}));
}

// No editorial status changes are permitted through this editor. The server's
// existing admin RLS is the authorization boundary; the status/old-value filters
// prevent this UI from overwriting a published or concurrently edited draft.
async function writeCatalogueDraft(client:NonNullable<typeof supabase>,editor:AdminDraftEditor,cities:CityIdentity[],stillCurrent:()=>boolean,scoped=false):Promise<AdminActivityRow> {
  const payload=validateCatalogueDraft(editor.values,cities);
  const original=editor.original;
  if(original&&!isEditableCatalogueDraft(original))throw new Error('Only private, unverified drafts can be edited here.');
  if(scoped){
    if(!stillCurrent()||(original&&original.city_id!==payload.city_id))throw new Error('Scoped administrators cannot move existing experiences.');
    const access=await readGeographicAccess(client,editor.userId);
    if(!stillCurrent()||!access.city_ids.includes(payload.city_id))throw new Error('Administrator access is required for this city.');
  }else if(!stillCurrent()||!await checkCatalogueAdmin(client)||!stillCurrent())throw new Error('Catalogue administrator access is required.');
  const cityTitles=await readCataloguePages<{id:string;title:string}>((from,to)=>client.from('activities').select('id,title')
    .eq('city_id',payload.city_id).order('id').range(from,to));
  if(cityTitles.some((row)=>row.id!==original?.id&&catalogueTitleKey(row.title)===catalogueTitleKey(payload.title))){
    throw new Error('An experience with this title already exists in that city. Review the existing entry before creating another.');
  }
  if(scoped){const access=await readGeographicAccess(client,editor.userId);if(!access.city_ids.includes(payload.city_id))throw new Error('Administrator access is required for this city.');}
  if(!stillCurrent())throw new Error('Your account changed. Reopen the administrator dashboard.');
  let result;
  if(original){
    let query=client.from('activities').update(payload).eq('id',original.id)
      .eq('publication_status','draft').eq('verification_status','unverified').eq('is_official_city_list',false)
      .is('verified_at',null).is('verified_by',null).eq('city_id',original.city_id).eq('title',original.title);
    // Compare the fields being edited to their original values so a stale editor
    // cannot silently overwrite somebody else's changes.
    for(const field of ['description','category','estimated_minutes','address','website_url'] as const){
      const value=original[field];query=value===null?query.is(field,null):query.eq(field,value);
    }
    result=await query.select(adminActivityFields).maybeSingle();
  }else{
    result=await client.from('activities').insert({...payload,publication_status:'draft',verification_status:'unverified',
      is_official_city_list:false,verified_at:null,verified_by:null}).select(adminActivityFields).single();
  }
  if(result.error)throw result.error;
  const row=result.data as AdminActivityRow|null;
  if(!row||!isEditableCatalogueDraft(row))throw new Error('Draft was not confirmed. Refresh the catalogue before trying again.');
  return row;
}

function adminCatalogueCounts(data:AdminDashboard) {
  const activities=data.activities;
  return {published:activities.filter((row)=>row.publication_status==='published').length,
    official:activities.filter((row)=>row.publication_status==='published'&&row.is_official_city_list).length,
    verified:activities.filter((row)=>row.verification_status==='verified').length,
    draft:activities.filter((row)=>row.publication_status==='draft').length,
    archived:activities.filter((row)=>row.publication_status==='archived').length,
    pending:data.submissions.filter((row)=>row.status==='pending'||row.status==='under_review').length};
}

function validCollectionActivityIds(value:unknown):value is string[] {
  return Array.isArray(value)&&value.every((id)=>typeof id==='string'&&id.length>0)&&new Set(value).size===value.length;
}

function parseMemberCollectionRevision(row:unknown):CollectionRevision {
  if(!isCollectionRecord(row)||typeof row.collection_id!=='string'||!row.collection_id||
    typeof row.revision_number!=='number'||!Number.isSafeInteger(row.revision_number)||row.revision_number<1||
    (row.publication_status!=='published'&&row.publication_status!=='archived'))throw new Error('Could not validate the current collection revision.');
  const ids=row.activity_ids;
  if(row.publication_status==='published'?(!validCollectionActivityIds(ids)||!ids.length):ids!==null)throw new Error('Could not validate the current collection checklist.');
  return {collectionId:row.collection_id,revisionNumber:row.revision_number,publicationStatus:row.publication_status,activityIds:ids as string[]|null};
}

function parseMemberCollectionAchievement(row:unknown,userId:string):CollectionAchievement {
  if(!isCollectionRecord(row)||row.user_id!==userId||typeof row.collection_id!=='string'||!row.collection_id||
    typeof row.revision_number!=='number'||!Number.isSafeInteger(row.revision_number)||row.revision_number<1||
    typeof row.completed_at!=='string'||!Number.isFinite(Date.parse(row.completed_at))||
    typeof row.completed_item_count!=='number'||!Number.isSafeInteger(row.completed_item_count)||row.completed_item_count<1||
    (row.evidence_status!=='recorded'&&row.evidence_status!=='legacy_count_only'))throw new Error('Could not validate your collection achievement history.');
  const ids=row.completed_activity_ids;
  if(row.evidence_status==='recorded'?(!validCollectionActivityIds(ids)||ids.length!==row.completed_item_count):(ids!==null||row.revision_number!==1))throw new Error('Could not validate your earned collection evidence.');
  return {collectionId:row.collection_id,revisionNumber:row.revision_number,completedAt:row.completed_at,completedItemCount:row.completed_item_count,
    evidenceStatus:row.evidence_status,completedActivityIds:ids as string[]|null};
}

function sameCollectionActivityOrder(a:readonly string[],b:readonly string[]):boolean {
  return a.length===b.length&&a.every((id,index)=>id===b[index]);
}

function currentCollectionAchievement(history:readonly CollectionAchievement[],revision?:CollectionRevision):CollectionAchievement|undefined {
  return revision?history.find((entry)=>entry.collectionId===revision.collectionId&&entry.revisionNumber===revision.revisionNumber):undefined;
}

function collectionRevisionCanConfirm(revision:CollectionRevision|undefined,items:Activity[],history:readonly CollectionAchievement[],completedIds:ReadonlySet<string>):boolean {
  return !!revision&&revision.publicationStatus==='published'&&!!revision.activityIds&&
    sameCollectionActivityOrder(revision.activityIds,items.map((activity)=>activity.id))&&items.every((activity)=>activity.publicationStatus==='published')&&
    !currentCollectionAchievement(history,revision)&&collectionProgress(items,completedIds).ready;
}

async function confirmCurrentCollectionRevision(client:NonNullable<typeof supabase>,revision:CollectionRevision):Promise<void> {
  if(revision.publicationStatus!=='published'||!revision.activityIds?.length)throw new Error('Review the current published collection before confirming it.');
  const result=await client.rpc('confirm_collection_revision_completion',{p_collection_id:revision.collectionId,p_revision_number:revision.revisionNumber});
  if(result.error)throw result.error;
  const value=result.data;
  if(!isCollectionRecord(value)||value.success!==true||value.revision_number!==revision.revisionNumber||value.evidence_status!=='recorded'||
    typeof value.completed_at!=='string'||!Number.isFinite(Date.parse(value.completed_at))||value.completed_item_count!==revision.activityIds.length){
    throw new Error('Could not verify the collection revision achievement. Refresh to check your status.');
  }
}

async function loadCollectionData(client: NonNullable<typeof supabase>, userId:string): Promise<CollectionData> {
  const metadata = 'id,title,description,category,publication_status';
  const [publishedRows,savedRows,achievementRows] = await Promise.all([
    readCataloguePages<any>((from,to) => client.from('catalogue_collections').select(metadata)
      .eq('publication_status','published').order('created_at',{ascending:false}).order('id').range(from,to)),
    readCataloguePages<any>((from,to) => client.from('user_saved_collections')
      .select('collection_id,completed_at,completed_item_count,catalogue_collections(id,title,description,category,publication_status)')
      .eq('user_id',userId).order('saved_at',{ascending:false}).order('collection_id').range(from,to)),
    readCataloguePages<unknown>((from,to)=>client.from('user_collection_revision_achievements')
      .select('user_id,collection_id,revision_number,completed_at,completed_item_count,evidence_status,completed_activity_ids')
      .eq('user_id',userId).order('collection_id').order('revision_number',{ascending:false}).range(from,to)),
  ]);
  const published = publishedRows.map(collectionFromRow);
  const publishedById=new Map(published.map((collection)=>[collection.id,collection]));
  const saved:SavedCollection[] = savedRows.map((row) => {
    const related = oneRelated<any>(row.catalogue_collections);
    if (related && related.id !== row.collection_id) throw new Error('A saved collection could not be matched.');
    const collection:CatalogueCollection = related ? collectionFromRow(related) :
      {id:row.collection_id,title:'Unavailable collection',description:null,category:null,publicationStatus:'unavailable'};
    if((collection.publicationStatus==='published')!==publishedById.has(collection.id))throw new Error('A saved collection changed while loading. Refresh to review it.');
    return {collection:publishedById.get(collection.id)??collection,completedAt:row.completed_at ?? null,completedItemCount:row.completed_item_count ?? null};
  });
  const achievements:Record<string,CollectionAchievement[]>={};
  for(const value of achievementRows){
    const row=parseMemberCollectionAchievement(value,userId);
    const history=achievements[row.collectionId]??(achievements[row.collectionId]=[]);
    if(history.some((entry)=>entry.revisionNumber===row.revisionNumber))throw new Error('Duplicate collection achievement returned. Refresh to check your history.');
    history.push(row);
  }
  for(const history of Object.values(achievements))history.sort((left,right)=>right.revisionNumber-left.revisionNumber);
  // The old saved row retains the first earned record. Ensure a concurrent
  // confirmation cannot mix that date/count with a stale history response.
  for(const record of saved){
    if(record.completedAt!==null){
      const first=achievements[record.collection.id]?.find((entry)=>Date.parse(entry.completedAt)===Date.parse(record.completedAt!)&&entry.completedItemCount===record.completedItemCount);
      if(!first)throw new Error('Your earned collection history changed while loading. Refresh to check it.');
    }
  }

  const revisions:Record<string,CollectionRevision>={};
  const visible=new Map<string,CatalogueCollection>();
  for(const collection of published)visible.set(collection.id,collection);
  for(const record of saved)if(record.collection.publicationStatus==='archived')visible.set(record.collection.id,record.collection);
  const revisionIds=[...visible.keys()];
  // The RPC exposes only current public versions and caller-owned archived
  // metadata. The underlying editorial revision table stays private.
  for(let offset=0;offset<revisionIds.length;offset+=40){
    const batch=revisionIds.slice(offset,offset+40);
    const result=await client.rpc('read_member_collection_revisions',{p_collection_ids:batch});
    if(result.error)throw result.error;
    if(!Array.isArray(result.data))throw new Error('Could not load collection revisions.');
    for(const value of result.data){
      const row=parseMemberCollectionRevision(value);
      if(!batch.includes(row.collectionId)||revisions[row.collectionId]||visible.get(row.collectionId)?.publicationStatus!==row.publicationStatus)throw new Error('A collection revision changed while loading. Refresh to review it.');
      revisions[row.collectionId]=row;
    }
    if(batch.some((id)=>!revisions[id]))throw new Error('A collection revision is unavailable. Refresh to review it.');
  }
  for(const revision of Object.values(revisions)){
    const history=achievements[revision.collectionId]??[];
    if(history.some((entry)=>entry.revisionNumber>revision.revisionNumber))throw new Error('Your collection revision changed while loading. Refresh to review it.');
    const earned=currentCollectionAchievement(history,revision);
    if(earned?.evidenceStatus==='recorded'&&revision.activityIds&&(!earned.completedActivityIds||!sameCollectionActivityOrder(earned.completedActivityIds,revision.activityIds)))throw new Error('The earned checklist does not match its recorded revision. Refresh to review it.');
  }
  const items:Record<string,Activity[]> = {};
  const ids = [...publishedById.keys()];
  for (const id of ids) items[id] = [];
  // Explicitly restrict to published collections and experiences even for admins.
  for (let offset=0;offset<ids.length;offset+=40) {
    const batch=ids.slice(offset,offset+40);
    const rows = await readCataloguePages<any>((from,to) => client.from('catalogue_collection_activities')
      .select('collection_id,activity_id,position,activities!inner(id,city_id,title,description,category,estimated_minutes,address,website_url,publication_status,cities(name,country))')
      .in('collection_id',batch).eq('activities.publication_status','published')
      .order('collection_id').order('position').order('activity_id').range(from,to));
    for (const row of rows) {
      const activity = oneRelated<any>(row.activities);
      const city = oneRelated<any>(activity?.cities);
      const checklist=items[row.collection_id];
      if (!batch.includes(row.collection_id)||!checklist||!activity||activity.id!==row.activity_id||!city
          ||activity.publication_status!=='published'||row.position!==checklist.length+1||checklist.some((item)=>item.id===activity.id))throw new Error('A collection checklist changed while loading. Refresh to review it.');
      checklist.push({id:activity.id,cityId:activity.city_id,title:activity.title,
        description:activity.description,category:activity.category,estimated_minutes:activity.estimated_minutes,address:activity.address??null,websiteUrl:activity.website_url??null,
        cityName:city.name,country:city.country,publicationStatus:'published'});
    }
  }
  // Race-safe read: the actual checklist must have the exact IDs AND order
  // recorded by the narrow revision RPC, not merely the same count.
  for(const id of ids){
    const revision=revisions[id];
    if(!revision?.activityIds||!sameCollectionActivityOrder(revision.activityIds,items[id].map((item)=>item.id)))throw new Error('A collection checklist changed while loading. Refresh to review it.');
  }
  return {userId,published,saved,items,revisions,achievements};
}

type PersonalQuest = {id:string;user_id:string;title:string;description:string | null;status:'planned' | 'completed';completed_at:string | null;created_at:string;updated_at:string};
type QuestPostSummary = {id:string;author_id:string;personal_experience_id:string;visibility:'public' | 'followers' | 'private'};
type QuestData = {userId:string;quests:PersonalQuest[];posts:QuestPostSummary[]};
type QuestEditor = {userId:string;questId:string | null;updatedAt:string | null;title:string;description:string};
type QuestShareDraft = {userId:string;questId:string;title:string;body:string;visibility:'public' | 'followers' | 'private';photo:ImagePicker.ImagePickerAsset | null};
type QuestAction = 'save' | 'status' | 'delete' | 'share' | 'private';
type QuestFeedback = {userId:string;questId:string | null;message:string;success:boolean};

async function loadQuestData(client:NonNullable<typeof supabase>,userId:string):Promise<QuestData> {
  const [quests,posts] = await Promise.all([
    readCataloguePages<PersonalQuest>((from,to) => client.from('personal_experiences')
      .select('id,user_id,title,description,status,completed_at,created_at,updated_at')
      .eq('user_id',userId).order('created_at',{ascending:false}).order('id').range(from,to)),
    readCataloguePages<QuestPostSummary>((from,to) => client.from('community_posts')
      .select('id,author_id,personal_experience_id,visibility').eq('author_id',userId)
      .not('personal_experience_id','is',null).order('id').range(from,to)),
  ]);
  if (quests.some((quest) => quest.user_id !== userId) || posts.some((post) => post.author_id !== userId)) {
    throw new Error('Could not verify ownership of your personal goals.');
  }
  return {userId,quests,posts};
}

// One canonical quest moves between My Ideas and private Profile Memories.
function questsForView(quests:PersonalQuest[],view:'ideas' | 'memories'):PersonalQuest[] {
  const status = view === 'ideas' ? 'planned' : 'completed';
  const matches = quests.filter((quest) => quest.status === status);
  return view === 'memories'
    ? matches.sort((a,b) => (b.completed_at || '').localeCompare(a.completed_at || ''))
    : matches;
}

function questStatusUpdate(status:PersonalQuest['status'],now:string) {
  return status === 'planned' ? {status:'completed',completed_at:now,updated_at:now}
    : {status:'planned',completed_at:null,updated_at:now};
}

function questPostPayload(draft:QuestShareDraft,imagePath:string | null) {
  // Only the explicitly previewed post fields are shared. Never copy private notes,
  // completion timestamps, or the private quest's other fields into the post.
  return {author_id:draft.userId,post_type:'travel_story',title:draft.title.trim() || null,
    body:draft.body.trim(),visibility:draft.visibility,image_path:imagePath,
    personal_experience_id:draft.questId,activity_id:null,city_id:null};
}

type CommunityPost = { id: string; authorId: string; authorName: string; username: string | null; avatarUrl: string | null; postType: 'completed_experience' | 'upcoming_adventure' | 'discovery' | 'recommendation' | 'travel_story' | 'inspired_by'; title: string | null; body: string; imageUrl: string | null; visibility: 'public' | 'followers' | 'private'; createdAt: string; likesCount: number; likedByMe: boolean; commentsCount: number; linkedActivity: Activity | null; isPersonalQuest?: boolean; earnedCityContext?:EarnedCityContext|null; earnedCollectionContext?:EarnedCollectionContext|null };
type LinkedExperienceDraft = { authorId: string; activity: Activity; body: string; postType: CommunityPost['postType']; visibility: CommunityPost['visibility']; photo: ImagePicker.ImagePickerAsset | null; listChoice:ListShareChoice };
type CommunityComment = { id: string; authorId: string; authorName: string; username: string | null; body: string; createdAt: string; updatedAt: string; deletedAt: string | null };
type PublicProfile = { id: string; display_name: string | null; username: string | null; bio: string | null; avatar_path: string | null; avatarUrl?: string | null; followers: number; followingCount: number; following: boolean };
type ProfileConnection = { id: string; display_name: string | null; username: string | null; bio: string | null };
type Badge = { badge_key: string; name: string; description: string; icon: string; earned_at: string };
type PointTransaction = { id: string; points: number; reason: string; created_at: string };
type DirectConversation = { id: string; peerId: string; peerName: string; peerUsername: string | null; lastMessage: string; updatedAt: string; unread: number };
type DirectMessage = { id: string; sender_id: string; body: string; created_at: string; read_at: string | null; share:CatalogueShareReference|null };
type ActiveDirectConversation={id:string;peerId:string;peerName:string;userId:string};
type SharedCatalogueTarget={kind:'experience';activity:Activity;city:CityIdentity}|{kind:'city';city:CityIdentity}|{kind:'collection';collection:CatalogueCollection};
type DirectThread={userId:string;conversationId:string;messages:DirectMessage[];targets:Map<string,SharedCatalogueTarget>;targetError:string};
const DIRECT_MESSAGE_FIELDS='id,sender_id,body,created_at,read_at,direct_message_catalogue_shares(target_kind,target_id)';

function directMessageFromRow(row:any):DirectMessage {
  return {id:row.id,sender_id:row.sender_id,body:row.body,created_at:row.created_at,read_at:row.read_at??null,share:parseCatalogueShare(row.direct_message_catalogue_shares)};
}
function activityShareIcon(activity:Activity):string{
  return activity.category==='Food & Drink'?'🍜':activity.category==='Culture'?'🏛️':activity.category==='Outdoors'?'🌿':'🌇';
}
function messageTargetPreview(target:SharedCatalogueTarget):CatalogueSharePreview {
  if(target.kind==='experience')return {kind:'experience',id:target.activity.id,title:target.activity.title,subtitle:[target.activity.cityName,target.activity.country].filter(Boolean).join(' · '),icon:activityShareIcon(target.activity)};
  if(target.kind==='city')return {kind:'city',id:target.city.id,title:target.city.name,subtitle:target.city.country,icon:cityVisuals[target.city.slug]?.icon??'📍'};
  return {kind:'collection',id:target.collection.id,title:target.collection.title,subtitle:target.collection.category??'Curated collection',icon:'🧭'};
}
// Resolve only public catalogue entries. In particular, an archived record
// accessible through the recipient's own historical saves is not a share target.
async function readSharedCatalogueTargets(client:NonNullable<typeof supabase>,references:readonly (CatalogueShareReference|null)[]):Promise<Map<string,SharedCatalogueTarget>> {
  const targets=new Map<string,SharedCatalogueTarget>();
  const unique=uniqueCatalogueShares(references);
  const jobs:Promise<void>[]=[];
  for(const kind of ['experience','city','collection'] as const){
    const ids=unique.filter(ref=>ref.kind===kind).map(ref=>ref.id);
    for(let offset=0;offset<ids.length;offset+=80){
      const batch=ids.slice(offset,offset+80),allowed=new Set(batch);
      jobs.push((async()=>{
        if(kind==='city'){
          const result=await client.from('cities').select('id,name,country,slug').in('id',batch);
          if(result.error)throw result.error;
          for(const city of result.data??[])if(allowed.has(city.id))targets.set(catalogueShareKey({kind,id:city.id}),{kind,city});
        }else if(kind==='experience'){
          const result=await client.from('activities').select('id,city_id,title,description,category,estimated_minutes,address,website_url,publication_status,is_official_city_list,cities(id,name,country,slug)').in('id',batch).eq('publication_status','published');
          if(result.error)throw result.error;
          for(const row of result.data??[]){
            const city=oneRelated<CityIdentity>(row.cities as unknown as CityIdentity|CityIdentity[]|null);
            if(!allowed.has(row.id)||row.publication_status!=='published'||!city||city.id!==row.city_id)continue;
            const activity:Activity={id:row.id,cityId:row.city_id,title:row.title,description:row.description,category:row.category,estimated_minutes:row.estimated_minutes,address:row.address??null,websiteUrl:row.website_url??null,cityName:city.name,country:city.country,publicationStatus:'published',officialCityList:row.is_official_city_list===true};
            targets.set(catalogueShareKey({kind,id:row.id}),{kind,activity,city});
          }
        }else{
          const result=await client.from('catalogue_collections').select('id,title,description,category,publication_status').in('id',batch).eq('publication_status','published');
          if(result.error)throw result.error;
          for(const row of result.data??[])if(allowed.has(row.id)&&row.publication_status==='published')targets.set(catalogueShareKey({kind,id:row.id}),{kind,collection:collectionFromRow(row)});
        }
      })());
    }
  }
  await Promise.all(jobs);return targets;
}
type SavedListGrouping = 'continent' | 'country' | 'interest' | 'all';
type IdeasSection = 'cities' | 'collections' | 'quests' | 'experiences';
const defaultIdeasSections:IdeasSection[]=['cities','collections','quests','experiences'];
const ideasSectionLabels:Record<IdeasSection,string>={cities:'Your cities',collections:'Your collections',quests:'Personal side quests',experiences:'Saved experiences'};
type IdeasSectionOrder={userId:string;sections:IdeasSection[]};
const ideasSectionOrderKey=(userId:string)=>'stc.my-ideas.section-order.v1.'+userId;
type IdeasDragItem={kind:'section';userId:string;section:IdeasSection} |
  {kind:'experience';userId:string;grouping:SavedListGrouping;groupKey:string;activityId:string};
function parseIdeasSectionOrder(raw:string|null):IdeasSection[] {
  if(raw===null)return [...defaultIdeasSections];
  const value:unknown=JSON.parse(raw);
  if(!Array.isArray(value)||value.length!==defaultIdeasSections.length||new Set(value).size!==value.length||
    !value.every((section)=>defaultIdeasSections.includes(section as IdeasSection)))throw new Error('Invalid My Ideas section order.');
  return value as IdeasSection[];
}
function moveIdeaItem<T>(items:T[],from:number,to:number):T[]|null {
  if(from<0||to<0||from>=items.length||to>=items.length||from===to)return null;
  const next=[...items];const [item]=next.splice(from,1);next.splice(to,0,item);return next;
}
function moveIdeasSection(sections:IdeasSection[],source:IdeasSection,target:IdeasSection):IdeasSection[]|null {
  return moveIdeaItem(sections,sections.indexOf(source),sections.indexOf(target));
}
function ideasDragKey(item:IdeasDragItem):string {
  return item.kind==='section'?'section:'+item.section:JSON.stringify(['experience',item.grouping,item.groupKey,item.activityId]);
}
function canDropIdeasItem(source:IdeasDragItem|null,target:IdeasDragItem,currentUserId:string|null):boolean {
  if(!source||!currentUserId||source.userId!==currentUserId||target.userId!==currentUserId||source.kind!==target.kind||ideasDragKey(source)===ideasDragKey(target))return false;
  return source.kind==='section'&&target.kind==='section' ||
    source.kind==='experience'&&target.kind==='experience'&&source.grouping===target.grouping&&source.groupKey===target.groupKey;
}
type SavedListGroup = { key: string; label: string; items: Activity[] };
type SavedIdeaOrder = {userId:string;ids:string[] | null};
const savedIdeaOrderKey=(userId:string)=>'stc.my-ideas.experience-order.v1.'+userId;

// An ordering preference, not a second copy of saved experiences. Always use canonical saved IDs.
function parseSavedIdeaOrder(raw:string | null):string[] | null {
  if(raw===null)return null;
  const value:unknown=JSON.parse(raw);
  if(!Array.isArray(value) || value.some((id:unknown)=>typeof id!=='string' || !id))throw new Error('Invalid saved experience order.');
  return [...new Set<string>(value)];
}
function orderSavedIdeas(items:Activity[],ids:string[] | null):Activity[] {
  if(ids===null)return items;
  const byId=new Map(items.map((item)=>[item.id,item]));
  const known=new Set(ids);
  // Newly saved items retain the usual newest-first behavior, ahead of the custom order.
  return [...items.filter((item)=>!known.has(item.id)),...ids.flatMap((id)=>byId.has(id)?[byId.get(id)!]:[])];
}
function groupSavedIdeas(items:Activity[],grouping:SavedListGrouping,ids:string[] | null):SavedListGroup[] {
  const grouped=new Map<string,Activity[]>();
  orderSavedIdeas(items,ids).forEach((activity)=>{
    const label=grouping==='continent'?continentForCountry(activity.country)
      :grouping==='country'?(activity.country||'Other destinations')
      :grouping==='interest'?(activity.category||'Other experiences'):'All saved experiences';
    const group=grouped.get(label)||[];
    group.push(activity);grouped.set(label,group);
  });
  return [...grouped.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([label,group])=>({
    key:label,label,items:ids===null && grouping!=='all'?[...group].sort((a,b)=>a.cityName.localeCompare(b.cityName)||a.title.localeCompare(b.title)):group
  }));
}
function moveSavedIdeaTo(items:Activity[],grouping:SavedListGrouping,ids:string[] | null,groupKey:string,activityId:string,targetId:string):string[] | null {
  const groups=groupSavedIdeas(items,grouping,ids);
  const group=groups.find((entry)=>entry.key===groupKey);
  if(!group)return null;
  const groupIds=group.items.map((item)=>item.id);
  const moved=moveIdeaItem(groupIds,groupIds.indexOf(activityId),groupIds.indexOf(targetId));
  if(!moved)return null;
  // Keep every other group's positions intact while moving the selected item within its group.
  const order=(ids===null?groups.flatMap((entry)=>entry.items):orderSavedIdeas(items,ids)).map((item)=>item.id);
  const members=new Set(groupIds);let nextIndex=0;
  return order.map((id)=>members.has(id)?moved[nextIndex++]:id);
}
function moveSavedIdea(items:Activity[],grouping:SavedListGrouping,ids:string[] | null,groupKey:string,activityId:string,direction:-1|1):string[] | null {
  const group=groupSavedIdeas(items,grouping,ids).find((entry)=>entry.key===groupKey);
  const index=group?.items.findIndex((item)=>item.id===activityId)??-1;
  const target=group?.items[index+direction];
  return index<0||!target?null:moveSavedIdeaTo(items,grouping,ids,groupKey,activityId,target.id);
}
type TravelPlan = { id: string; owner_id: string; name: string; destination_name: string; destination_country: string | null; destination_city_id?: string | null; description: string | null; start_date: string | null; end_date: string | null; created_at: string };
function continentForCountry(country: string) {
  const normalized = country.trim().toLowerCase();
  const continents: Record<string, string> = {
    france:'Europe', japan:'Asia', 'united states':'North America', canada:'North America', mexico:'North America',
    brazil:'South America', argentina:'South America', chile:'South America', peru:'South America',
    'united kingdom':'Europe', england:'Europe', italy:'Europe', spain:'Europe', germany:'Europe', portugal:'Europe',
    netherlands:'Europe', greece:'Europe', switzerland:'Europe', ireland:'Europe', iceland:'Europe', norway:'Europe',
    sweden:'Europe', denmark:'Europe', austria:'Europe', belgium:'Europe', croatia:'Europe', turkey:'Europe/Asia',
    china:'Asia', india:'Asia', thailand:'Asia', singapore:'Asia', indonesia:'Asia', vietnam:'Asia', 'south korea':'Asia',
    australia:'Oceania', 'new zealand':'Oceania', 'south africa':'Africa', morocco:'Africa', egypt:'Africa',
    kenya:'Africa', tanzania:'Africa', nigeria:'Africa'
  };
  return continents[normalized] || 'Other destinations';
}

const cityVisuals: Record<string, { icon: string; color: string }> = {
  paris: { icon: '🗼', color: '#F7E8DF' }, tokyo: { icon: '🏮', color: '#F5E5E9' }, 'new-york': { icon: '🗽', color: '#E5ECF5' },
  rome: { icon: '🏛️', color: '#F3E8D8' }, london: { icon: '🎡', color: '#E5EBF1' }, barcelona: { icon: '⛱️', color: '#F6E8D8' },
  vancouver: { icon: '🏔️', color: '#E4EEE9' }, 'cape-town': { icon: '🌅', color: '#F3E5DC' }, sydney: { icon: '🌊', color: '#E2EEF1' },
  marrakech: { icon: '🕌', color: '#F4E4D7' }, 'rio-de-janeiro': { icon: '🌴', color: '#E6EFE1' },
};
const COMMUNITY_PHOTO_LIMIT = 10 * 1024 * 1024;

// Match the existing private bucket's allowed formats and limit against the actual bytes.
function communityPhotoFormat(bytes: Uint8Array): { extension: string; contentType: string } {
  if (bytes.length > COMMUNITY_PHOTO_LIMIT) throw new Error('Choose a photo smaller than 10 MB.');
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return { extension: 'jpg', contentType: 'image/jpeg' };
  if (bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((value,index) => bytes[index] === value)) return { extension: 'png', contentType: 'image/png' };
  if (bytes.length >= 12 && [82,73,70,70].every((value,index) => bytes[index] === value) && [87,69,66,80].every((value,index) => bytes[index + 8] === value)) return { extension: 'webp', contentType: 'image/webp' };
  throw new Error('Please choose a JPG, PNG or WebP photo.');
}

async function uploadCommunityPhoto(client: NonNullable<typeof supabase>, userId: string, photo: ImagePicker.ImagePickerAsset, isCurrentUser: () => boolean) {
  if (photo.fileSize && photo.fileSize > COMMUNITY_PHOTO_LIMIT) throw new Error('Choose a photo smaller than 10 MB.');
  const buffer = await fetch(photo.uri).then((response) => response.arrayBuffer());
  const format = communityPhotoFormat(new Uint8Array(buffer));
  if (!isCurrentUser()) throw new Error('Your account changed. Please choose the photo again.');
  // A distinct owner-scoped folder prevents the Community read rule from exposing journal photos.
  const path = `${userId}/community/${Date.now()}-${Math.random().toString(36).slice(2,12)}.${format.extension}`;
  const { error } = await client.storage.from('memory-photos').upload(path, buffer, { contentType: format.contentType, upsert: false });
  if (error) throw error;
  return path;
}

// Clean up after a definitive database rejection, not an ambiguous network error.
async function cleanupRejectedCommunityPhoto(client: NonNullable<typeof supabase>, path: string | null, error: unknown, isCurrentUser: () => boolean) {
  if (!path || !isCurrentUser() || !error || typeof error !== 'object' || !('code' in error) || typeof error.code !== 'string' || !/^(22|23|42)[0-9A-Z]{3}$/.test(error.code)) return;
  try {
    const result = await client.storage.from('memory-photos').remove([path]);
    if (result.error) console.warn('Could not remove rejected Community photo:', result.error.message);
  } catch (cleanupError) { console.warn('Could not remove rejected Community photo:', cleanupError); }
}

// Publication is the availability gate. Never infer links from story titles or personal side quests.
function linkedCatalogueActivityId(row: { activity_id?: string | null; personal_experience_id?: string | null }): string | null {
  return !row.personal_experience_id && typeof row.activity_id === 'string' && row.activity_id.length > 0 ? row.activity_id : null;
}

// Search the entire already-authorized city set, not just the first viewport.
// Keep the selected city visible even when its label is filtered out.
function draftCitySearchKey(value:string):string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
}
function matchingDraftCities(cities:CityIdentity[],search:string):CityIdentity[] {
  const terms=draftCitySearchKey(search).trim().split(/\s+/).filter(Boolean);
  return cities.filter(city=>{
    const label=draftCitySearchKey(city.name+' '+city.country);
    return terms.every(term=>label.includes(term));
  });
}
function DraftCityPicker({cities,cityId,disabled,locked,onSelect}:{
  cities:CityIdentity[];cityId:string;disabled:boolean;locked:boolean;onSelect:(id:string)=>void;
}) {
  const [query,setQuery]=useState('');
  const [limit,setLimit]=useState(16);
  const selected=cities.find(city=>city.id===cityId);
  const matches=matchingDraftCities(cities,query);
  return <View style={{gap:8}}>
    <Text style={s.memoryFieldLabel}>City (required)</Text>
    <Text style={selected?s.profileCopy:s.sub}>{selected?'Selected: '+selected.name+' · '+selected.country:'Select a city below.'}</Text>
    {locked?<Text style={s.sub}>Existing drafts cannot be moved by a scoped administrator.</Text>:<>
      <TextInput style={[s.input,{marginTop:0}]} value={query} maxLength={160} editable={!disabled}
        autoCorrect={false} accessibilityLabel="Search draft cities" placeholder="Search city or country"
        onChangeText={value=>{setQuery(value);setLimit(16);}}/>
      <Text style={s.sub}>{matches.length} matching {matches.length===1?'city':'cities'}</Text>
      <View style={s.myListChipRow}>
        {matches.slice(0,limit).map(city=><TouchableOpacity key={city.id} accessibilityRole="button"
          accessibilityState={{selected:cityId===city.id,disabled}} disabled={disabled} onPress={()=>onSelect(city.id)}
          style={[s.myListChip,cityId===city.id&&s.myListChipActive]}>
          <Text style={[s.myListChipText,cityId===city.id&&s.myListChipTextActive]}>{city.name} · {city.country}</Text>
        </TouchableOpacity>)}
      </View>
      {matches.length===0&&<Text style={s.sub}>No matching cities. Try another city or country name.</Text>}
      {matches.length>limit&&<TouchableOpacity accessibilityRole="button" disabled={disabled}
        style={[s.secondaryButton,disabled&&s.disabled]} onPress={()=>setLimit(v=>v+16)}>
        <Text style={s.secondaryButtonText}>Show more cities ({matches.length-limit} remaining)</Text>
      </TouchableOpacity>}
    </>}
  </View>;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [tab, setTab] = useState<Tab>('Explore');
  const [exploreCategory, setExploreCategory] = useState<string|null>(null);
  const [exploreInterestLimit,setExploreInterestLimit] = useState(EXPLORE_INTEREST_PAGE_SIZE);
  const [exploreCityQuery,setExploreCityQuery] = useState('');
  const [exploreCountry,setExploreCountry] = useState<string|null>(null);
  const [exploreRegion,setExploreRegion] = useState<string|null>(null);
  const [exploreRegionLimit,setExploreRegionLimit] = useState(EXPLORE_REGION_PAGE_SIZE);
  const [exploreCountryPickerOpen,setExploreCountryPickerOpen] = useState(false);
  const [exploreCountryQuery,setExploreCountryQuery] = useState('');
  const [exploreCountryLimit,setExploreCountryLimit] = useState(12);
  const [alleyIndex, setAlleyIndex] = useState(0);
  const [areaIndex, setAreaIndex] = useState(0);
  const areaScrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const areaDragStartX = useRef(0);
  const [alleyAutoScroll, setAlleyAutoScroll] = useState(true);
  const alleyScrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const alleyDragStartX = useRef(0);
  const { width: windowWidth } = useWindowDimensions();
  const isWideExplore = windowWidth >= 900;
  const explorePanelWidth = (Math.min(windowWidth, 1240) - 60) / 2;
  const exploreCardWidth = isWideExplore ? explorePanelWidth - 36 : windowWidth - 80;
  const [allActivities, setAllActivities] = useState<Activity[]>([]);
  // Keep accessible historical activities for existing plan/list references, but never discover archived or draft items.
  const publishedActivities = useMemo(() => allActivities.filter((activity) => activity.publicationStatus === 'published'), [allActivities]);
  const exploreInterestChoices=useMemo(()=>exploreInterestOptions(publishedActivities),[publishedActivities]);
  const activeExploreInterest=exploreInterestChoices.find(choice=>choice.key===exploreCategory)??exploreInterestChoices[0];
  const matchingExploreInterests=useMemo(()=>exploreInterestMatches(publishedActivities,activeExploreInterest.key),[publishedActivities,activeExploreInterest.key]);
  const offGridCounts=useMemo(()=>offGridCountsByCity(allActivities),[allActivities]);
  const alleyPanResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponderCapture: (_event, gesture) =>
      Math.abs(gesture.dx) > 8 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
    onPanResponderGrant: () => {
      setAlleyAutoScroll(false);
      alleyDragStartX.current = alleyIndex * exploreCardWidth;
    },
    onPanResponderMove: (_event, gesture) => {
      alleyScrollRef.current?.scrollTo({ x: Math.max(0, alleyDragStartX.current - gesture.dx), animated: false });
    },
    onPanResponderRelease: (_event, gesture) => {
      const cardWidth = exploreCardWidth;
      const maxIndex = Math.max(0, Math.min(publishedActivities.length, 8) - 1);
      const nextIndex = Math.max(0, Math.min(maxIndex, Math.round((alleyDragStartX.current - gesture.dx) / cardWidth)));
      alleyScrollRef.current?.scrollTo({ x: nextIndex * cardWidth, animated: true });
      setAlleyIndex(nextIndex);
    },
    onPanResponderTerminate: () => {
      const cardWidth = exploreCardWidth;
      const maxIndex = Math.max(0, Math.min(publishedActivities.length, 8) - 1);
      const nextIndex = Math.max(0, Math.min(maxIndex, alleyIndex));
      alleyScrollRef.current?.scrollTo({ x: nextIndex * cardWidth, animated: true });
    },
    onPanResponderTerminationRequest: () => false,
  }), [alleyIndex, exploreCardWidth, publishedActivities.length]);
  const areaPanResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponderCapture: (_event, gesture) =>
      Math.abs(gesture.dx) > 8 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
    onPanResponderGrant: () => {
      areaDragStartX.current = areaIndex * exploreCardWidth;
    },
    onPanResponderMove: (_event, gesture) => {
      areaScrollRef.current?.scrollTo({ x: Math.max(0, areaDragStartX.current - gesture.dx), animated: false });
    },
    onPanResponderRelease: (_event, gesture) => {
      const cardWidth = exploreCardWidth;
      const nextIndex = Math.max(0, Math.min(2, Math.round((areaDragStartX.current - gesture.dx) / cardWidth)));
      areaScrollRef.current?.scrollTo({ x: nextIndex * cardWidth, animated: true });
      setAreaIndex(nextIndex);
    },
    onPanResponderTerminate: () => {
      const cardWidth = exploreCardWidth;
      const nextIndex = Math.max(0, Math.min(2, areaIndex));
      areaScrollRef.current?.scrollTo({ x: nextIndex * cardWidth, animated: true });
    },
    onPanResponderTerminationRequest: () => false,
  }), [areaIndex, exploreCardWidth]);
  const [authMode, setAuthMode] = useState<AuthMode>('signUp');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profilePublic, setProfilePublic] = useState(false);
  const [communitySearch, setCommunitySearch] = useState('');
  const [communitySection,setCommunitySection]=useState<CommunitySection>('stories');
  const [directoryScope,setDirectoryScope]=useState<string|null>(null);
  const [communityComposerOpen,setCommunityComposerOpen]=useState(false);
  const [communityComposerNotice,setCommunityComposerNotice]=useState('');
  const [explorers, setExplorers] = useState<Explorer[]>([]);
  const [communityLoading, setCommunityLoading] = useState(false);
  const [communityError, setCommunityError] = useState('');
  const [communityBusyId, setCommunityBusyId] = useState<string | null>(null);
  const [followerCount, setFollowerCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [notificationData,setNotificationData]=useState<NotificationSnapshot|null>(null);
  const [notificationScreen,setNotificationScreen]=useState(false);
  const notificationScreenRef=useRef(notificationScreen);
  notificationScreenRef.current=notificationScreen;
  const [notificationLimit,setNotificationLimit]=useState(20);
  const [notificationRefresh,setNotificationRefresh]=useState(0);
  const [notificationLoading,setNotificationLoading]=useState(false);
  const notificationRequestVersion=useRef(0);
  const notificationPendingRef=useRef<NotificationOperation|null>(null);
  const [notificationPending,setNotificationPending]=useState<NotificationOperation|null>(null);
  const [submissionNotificationFocus,setSubmissionNotificationFocus]=useState<SubmissionNotificationFocus|null>(null);
  const [nominationFocus,setNominationFocus]=useState<{userId:string;id:string;scope:'admin'|'member'}|null>(null);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [adminRole,setAdminRole]=useState<AdminRole|null>(null);
  const [adminRoleRefresh,setAdminRoleRefresh]=useState(0);
  const [geographicAccess,setGeographicAccess]=useState<GeographicAdminAccess|null>(null);
  const [administrationOwner,setAdministrationOwner]=useState<string|null>(null);
  const [administrationLoading,setAdministrationLoading]=useState(false);
  const [administrationError,setAdministrationError]=useState('');
  const [administrationRefresh,setAdministrationRefresh]=useState(0);
  const [manageAdministrators,setManageAdministrators]=useState(false);
  const [manageGeography,setManageGeography]=useState(false);
  const [manageCityOrder,setManageCityOrder]=useState(false);
  const [scopedSubmissionsOpen,setScopedSubmissionsOpen]=useState(false);
  const [scopedExperiencesOpen,setScopedExperiencesOpen]=useState(false);
  const [scopedNominationsOpen,setScopedNominationsOpen]=useState(false);
  const [scopedNominationFocus,setScopedNominationFocus]=useState<string|null>(null);
  const [scopedSubmissionData,setScopedSubmissionData]=useState<AdminDashboard|null>(null);
  const [scopedSubmissionLoading,setScopedSubmissionLoading]=useState(false);
  const [scopedSubmissionLoadError,setScopedSubmissionLoadError]=useState('');
  const [scopedSubmissionRefresh,setScopedSubmissionRefresh]=useState(0);
  const [scopedSubmissionFocus,setScopedSubmissionFocus]=useState<string|null>(null);
  const scopedSubmissionVisit=useRef(0);
  const [adminScreenOwner,setAdminScreenOwner]=useState<string|null>(null);
  const [adminDashboard,setAdminDashboard]=useState<AdminDashboard|null>(null);
  const [adminDashboardLoading,setAdminDashboardLoading]=useState(false);
  const [adminDashboardError,setAdminDashboardError]=useState('');
  const [adminDashboardRefresh,setAdminDashboardRefresh]=useState(0);
  const [adminView,setAdminView]=useState<AdminView>('experiences');
  const [adminFilter,setAdminFilter]=useState<AdminPublicationFilter>('all');
  const [adminCityFilter,setAdminCityFilter]=useState('');
  const [adminSearch,setAdminSearch]=useState('');
  const [adminDraftEditor,setAdminDraftEditor]=useState<AdminDraftEditor|null>(null);
  const [adminCorrection,setAdminCorrection]=useState<PublishedCorrectionEditor|null>(null);
  const [adminCorrectionError,setAdminCorrectionError]=useState('');
  const [adminCorrectionHistory,setAdminCorrectionHistory]=useState<CorrectionHistory|null>(null);
  const [adminLifecycle,setAdminLifecycle]=useState<LifecycleReview|null>(null);
  const [adminLifecycleError,setAdminLifecycleError]=useState('');
  const [adminCollectionDraft,setAdminCollectionDraft]=useState<CollectionDraftEditor|null>(null);
  const [adminCollectionDraftError,setAdminCollectionDraftError]=useState('');
  const [adminCollectionEditorial,setAdminCollectionEditorial]=useState<CollectionEditorialReview|null>(null);
  const [adminCollectionEditorialError,setAdminCollectionEditorialError]=useState('');
  const [adminCollectionManagement,setAdminCollectionManagement]=useState<CollectionManagementReview|null>(null);
  const [adminCollectionManagementError,setAdminCollectionManagementError]=useState('');
  const [adminCollectionManagementHistory,setAdminCollectionManagementHistory]=useState<CollectionManagementHistory|null>(null);
  const [adminCollectionRevision,setAdminCollectionRevision]=useState<CollectionRevisionEditor|null>(null);
  const [adminCollectionRevisionError,setAdminCollectionRevisionError]=useState('');
  const collectionManagementHistoryVersion=useRef(0);
  const correctionHistoryVersion=useRef(0);
  const adminDraftPendingRef=useRef<{userId:string}|null>(null);
  const [adminDraftPending,setAdminDraftPending]=useState<{userId:string}|null>(null);
  const [adminDraftError,setAdminDraftError]=useState('');
  const [adminDraftFeedback,setAdminDraftFeedback]=useState('');
  const [adminEditorialReview,setAdminEditorialReview]=useState<AdminEditorialReview|null>(null);
  const [adminEditorialError,setAdminEditorialError]=useState('');
  const [adminSubmissionReview,setAdminSubmissionReview]=useState<SubmissionReview|null>(null);
  const [adminSubmissionError,setAdminSubmissionError]=useState('');
  const [adminSubmissionLinkSearch,setAdminSubmissionLinkSearch]=useState('');
  const [adminSubmissionFilter,setAdminSubmissionFilter]=useState<SubmissionFilter>('all');
  const [submissionScreenOwner,setSubmissionScreenOwner]=useState<string|null>(null);
  const [memberSubmissionData,setMemberSubmissionData]=useState<MemberSubmissionData|null>(null);
  const [memberSubmissionLoading,setMemberSubmissionLoading]=useState(false);
  const [memberSubmissionLoadError,setMemberSubmissionLoadError]=useState('');
  const [memberSubmissionRefresh,setMemberSubmissionRefresh]=useState(0);
  const [suggestionEditor,setSuggestionEditor]=useState<SuggestionEditor|null>(null);
  const [submissionManagement,setSubmissionManagement]=useState<MemberSubmissionManagement|null>(null);
  const [showDismissedSubmissions,setShowDismissedSubmissions]=useState(false);
  const [suggestionError,setSuggestionError]=useState('');
  const [suggestionFeedback,setSuggestionFeedback]=useState('');
  const [suggestionCitySearch,setSuggestionCitySearch]=useState('');
  const suggestionVisitRef=useRef(0);
  const suggestionPendingRef=useRef<{userId:string}|null>(null);
  const [suggestionPending,setSuggestionPending]=useState<{userId:string}|null>(null);
  const [settingsScreen, setSettingsScreen] = useState(false);
  const [notificationError, setNotificationError] = useState('');
  const [messagesScreen, setMessagesScreen] = useState(false);
  const [conversationData,setConversationData]=useState<{userId:string;rows:DirectConversation[]}|null>(null);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState('');
  const [activeConversationState,setActiveConversation]=useState<ActiveDirectConversation|null>(null);
  const [threadSnapshot,setThreadSnapshot]=useState<DirectThread|null>(null);
  const [threadLoading,setThreadLoading]=useState(false);
  const [threadError,setThreadError]=useState('');
  const [threadRefresh,setThreadRefresh]=useState(0);
  const conversationListVersion=useRef(0);
  const conversationOpenVersion=useRef(0);
  const [messageDraft, setMessageDraft] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const sendMessageRef=useRef<{userId:string;conversationId:string}|null>(null);
  const [catalogueShareDraft,setCatalogueShareDraft]=useState<{userId:string;preview:CatalogueSharePreview}|null>(null);
  const [sharedCatalogueReturn,setSharedCatalogueReturn]=useState<(CatalogueShareReference&{userId:string;conversationId:string})|null>(null);
  const [openingSharedCatalogue,setOpeningSharedCatalogue]=useState<string|null>(null);
  const sharedOpenRef=useRef<{userId:string;conversationId:string;key:string}|null>(null);
  const [communityFeed, setCommunityFeed] = useState<CommunityPost[]>([]);
  const [communityFeedScope,setCommunityFeedScope]=useState<string|null>(null);
  const [communityTargetPostId, setCommunityTargetPostId] = useState<string | null>(null);
  const [communityLikeBusyId, setCommunityLikeBusyId] = useState<string | null>(null);
  const [expandedCommentsPostId, setExpandedCommentsPostId] = useState<string | null>(null);
  const [communityComments, setCommunityComments] = useState<Record<string, CommunityComment[]>>({});
  const [communityCommentsLoading, setCommunityCommentsLoading] = useState<string | null>(null);
  const [communityCommentDraft, setCommunityCommentDraft] = useState('');
  const [communityCommentBusy, setCommunityCommentBusy] = useState(false);
  const [communityDeleteConfirmation, setCommunityDeleteConfirmation] = useState<{ type: 'post'; post: CommunityPost } | { type: 'comment'; postId: string; commentId: string } | null>(null);
  const [editingCommunityPostId, setEditingCommunityPostId] = useState<string | null>(null);
  const [communityPostEditTitle, setCommunityPostEditTitle] = useState('');
  const [communityPostEditBody, setCommunityPostEditBody] = useState('');
  const [communityPostEditBusy, setCommunityPostEditBusy] = useState(false);
  const [editingCommunityCommentId, setEditingCommunityCommentId] = useState<string | null>(null);
  const [communityCommentEditDraft, setCommunityCommentEditDraft] = useState('');
  const [communityCommentEditBusy, setCommunityCommentEditBusy] = useState(false);
  const [communityEditError, setCommunityEditError] = useState('');
  const [communityFeedRefresh, setCommunityFeedRefresh] = useState(0);
  const [newCommunityPostType, setNewCommunityPostType] = useState<CommunityPost['postType']>('travel_story');
  const [newCommunityPostTitle, setNewCommunityPostTitle] = useState('');
  const [newCommunityPostBody, setNewCommunityPostBody] = useState('');
  const [newCommunityPostVisibility, setNewCommunityPostVisibility] = useState<'public' | 'followers' | 'private'>('public');
  const [creatingCommunityPost, setCreatingCommunityPost] = useState(false);
  const creatingCommunityPostRef = useRef(false);
  const [newCommunityPostPhoto, setNewCommunityPostPhoto] = useState<{ ownerId: string; asset: ImagePicker.ImagePickerAsset } | null>(null);
  const [communityComposerError, setCommunityComposerError] = useState('');
  const [choosingCommunityPhoto, setChoosingCommunityPhoto] = useState(false);
  const communityPhotoPickerRef = useRef(false);
  const [linkedExperienceDraft, setLinkedExperienceDraft] = useState<LinkedExperienceDraft | null>(null);
  const [linkedShareMessage, setLinkedShareMessage] = useState<{ authorId: string; activityId: string; message: string; success: boolean } | null>(null);
  const [sharingLinkedExperience, setSharingLinkedExperience] = useState(false);
  const linkedSharePendingRef = useRef(false);
  const [feedLinkedError, setFeedLinkedError] = useState(false);
  const [feedContextError,setFeedContextError]=useState(false);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState('');
  const [sharingMemoryId, setSharingMemoryId] = useState<string | null>(null);
  const [viewedProfileId, setViewedProfileId] = useState<string | null>(null);
  const [viewedProfile, setViewedProfile] = useState<PublicProfile | null>(null);
  const [viewedProfileMemories, setViewedProfileMemories] = useState<Activity[]>([]);
  const [viewedProfileLoading, setViewedProfileLoading] = useState(false);
  const [viewedProfileError, setViewedProfileError] = useState('');
  const [viewedProfileScope,setViewedProfileScope]=useState<string|null>(null);
  const [viewedProfileRefresh,setViewedProfileRefresh]=useState(0);
  const [viewedProfileMemoriesLoading,setViewedProfileMemoriesLoading]=useState(false);
  const [viewedProfileMemoriesError,setViewedProfileMemoriesError]=useState('');
  const [connectionListType, setConnectionListType] = useState<'followers' | 'following' | null>(null);
  const [connectionProfiles, setConnectionProfiles] = useState<ProfileConnection[]>([]);
  const [connectionLoading, setConnectionLoading] = useState(false);
  const [connectionError, setConnectionError] = useState('');
  const [profileBio, setProfileBio] = useState('');
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [editProfileName, setEditProfileName] = useState('');
  const [profileUsername, setProfileUsername] = useState('');
  const [editProfileUsername, setEditProfileUsername] = useState('');
  const [editProfileBio, setEditProfileBio] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState('');
  const [highlightActivityIds, setHighlightActivityIds] = useState<string[]>([]);
  const [editingHighlights, setEditingHighlights] = useState(false);
  const [savingHighlights, setSavingHighlights] = useState(false);
  const [wishlistActivityIds, setWishlistActivityIds] = useState<string[]>([]);
  const [editingWishlist, setEditingWishlist] = useState(false);
  const [savingWishlist, setSavingWishlist] = useState(false);
  const [cities, setCities] = useState<City[]>([]);
  const [catalogueRegions,setCatalogueRegions] = useState<ExploreRegion[]>([]);
  const [regionLoadError,setRegionLoadError] = useState('');
  const exploreCountries=useMemo(()=>exploreCountryOptions(cities),[cities]);
  const selectedExploreCountry=exploreCountries.find(country=>country.key===exploreCountry);
  const effectiveExploreCountry=selectedExploreCountry?.key??null;
  const exploreRegions=useMemo(()=>regionLoadError?[]:exploreRegionOptions(cities,catalogueRegions,effectiveExploreCountry),[cities,catalogueRegions,effectiveExploreCountry,regionLoadError]);
  const selectedExploreRegion=exploreRegions.find(region=>region.key===exploreRegion);
  const effectiveExploreRegion=selectedExploreRegion?.key??null;
  const matchingExploreCities=useMemo(()=>exploreCityMatches(cities,exploreCityQuery,effectiveExploreCountry,effectiveExploreRegion),[cities,exploreCityQuery,effectiveExploreCountry,effectiveExploreRegion]);
  const matchingExploreCountries=useMemo(()=>exploreCountries.filter(country=>country.key.includes(exploreSearchKey(exploreCountryQuery))),[exploreCountries,exploreCountryQuery]);
  const resetExploreDestinations=()=>{setExploreCityQuery('');setExploreCountry(null);setExploreRegion(null);setExploreRegionLimit(EXPLORE_REGION_PAGE_SIZE);setExploreCountryPickerOpen(false);setExploreCountryQuery('');setExploreCountryLimit(12);};
  const selectExploreCountry=(country:string|null)=>{if(country!==exploreCountry){setExploreRegion(null);setExploreRegionLimit(EXPLORE_REGION_PAGE_SIZE);}setExploreCountry(country);setExploreCountryPickerOpen(false);setExploreCountryQuery('');setExploreCountryLimit(12);};
  useEffect(()=>{
    setExploreCityQuery('');setExploreCountry(null);setExploreRegion(null);setExploreRegionLimit(EXPLORE_REGION_PAGE_SIZE);setExploreCountryPickerOpen(false);setExploreCountryQuery('');setExploreCountryLimit(12);
    setExploreCategory(null);setExploreInterestLimit(EXPLORE_INTEREST_PAGE_SIZE);
  },[session?.user?.id]);
  const [featuredActivities, setFeaturedActivities] = useState<Activity[]>([]);
  const [catalogueLoading, setCatalogueLoading] = useState(true);
  const [catalogueError, setCatalogueError] = useState('');
  const [catalogueRefresh,setCatalogueRefresh] = useState(0);
  const [screen, setScreen] = useState<'home' | 'city' | 'activity' | 'collection'>('home');
  const [selectedCity, setSelectedCity] = useState<City | null>(null);
  const [cityOrderRead,setCityOrderRead]=useState<{userId:string;cityId:string;refresh:number;ids:string[]|null;error:string}|null>(null);
  const [cityDiscovery, setCityDiscovery] = useState<CityDiscoveryState|null>(null);
  const [cityReturnTab, setCityReturnTab] = useState<'Explore' | 'My Lists'>('Explore');
  const [cityMembership, setCityMembership] = useState<CityMembership | null>(null);
  const [cityMembershipLoading, setCityMembershipLoading] = useState(false);
  const [cityMembershipError, setCityMembershipError] = useState<{userId:string;message:string} | null>(null);
  const [cityMembershipRefresh, setCityMembershipRefresh] = useState(0);
  const cityMembershipVersion = useRef(0);
  const [cityPending, setCityPending] = useState<{userId:string;cityId:string;action:CityAction} | null>(null);
  const cityPendingRef = useRef<typeof cityPending>(null);
  const [cityActionError, setCityActionError] = useState<{userId:string;cityId:string;message:string} | null>(null);
  const [cityIdeasFilter, setCityIdeasFilter] = useState<'saved' | 'visited' | 'completed'>('saved');
  const [collectionData,setCollectionData] = useState<CollectionData | null>(null);
  const [collectionLoading,setCollectionLoading] = useState(false);
  const [collectionError,setCollectionError] = useState<{userId:string;message:string} | null>(null);
  const [collectionRefresh,setCollectionRefresh] = useState(0);
  const collectionVersion = useRef(0);
  const [collectionPending,setCollectionPending] = useState<{userId:string;collectionId:string;action:CollectionAction} | null>(null);
  const collectionPendingRef = useRef<typeof collectionPending>(null);
  const [collectionActionError,setCollectionActionError] = useState<{userId:string;collectionId:string;message:string} | null>(null);
  const [selectedCollectionId,setSelectedCollectionId] = useState<string | null>(null);
  const [collectionReturnTab,setCollectionReturnTab] = useState<'Explore' | 'My Lists'>('Explore');
  const [activityCollectionReturnId,setActivityCollectionReturnId] = useState<string | null>(null);
  const [activityCityReturnId,setActivityCityReturnId] = useState<string | null>(null);
  const [questData,setQuestData] = useState<QuestData | null>(null);
  const [questLoading,setQuestLoading] = useState(false);
  const [questLoadError,setQuestLoadError] = useState<{userId:string;message:string} | null>(null);
  const [questRefresh,setQuestRefresh] = useState(0);
  const questVersion = useRef(0);
  const [questEditor,setQuestEditor] = useState<QuestEditor | null>(null);
  const [questShareDraft,setQuestShareDraft] = useState<QuestShareDraft | null>(null);
  const [questDeleteId,setQuestDeleteId] = useState<string | null>(null);
  const [questPending,setQuestPending] = useState<{userId:string;questId:string | null;action:QuestAction} | null>(null);
  const questPendingRef = useRef<typeof questPending>(null);
  const [questFeedback,setQuestFeedback] = useState<QuestFeedback | null>(null);
  const [selectedActivity, setSelectedActivity] = useState<Activity | null>(null);
  const [saveMessage, setSaveMessage] = useState('');
  const [savedActivities, setSavedActivities] = useState<Activity[]>([]);
  const [savedListOwner, setSavedListOwner] = useState<string | null>(null);
  const [savedListRefresh, setSavedListRefresh] = useState(0);
  const savedListVersion = useRef(0);
  const [savedCompletionIds, setSavedCompletionIds] = useState<string[]>([]);
  const [bucketPending, setBucketPending] = useState<{ userId: string; activityId: string } | null>(null);
  const bucketPendingRef = useRef<typeof bucketPending>(null);
  const [bucketError, setBucketError] = useState<{ userId: string; activityId: string; message: string } | null>(null);
  const currentUserId = session?.user.id ?? null;
  const currentUserIdRef = useRef(currentUserId);
  currentUserIdRef.current = currentUserId;
  const requestedCommunityScope=communityFeedKey(currentUserId,tab);
  const communityFeedReady=requestedCommunityScope!==null&&communityFeedScope===requestedCommunityScope;
  const visibleCommunityFeed=scopedCommunityRows(communityFeed,communityFeedScope,requestedCommunityScope);
  const requestedDirectoryScope=explorerDirectoryKey(currentUserId,communitySearch);
  const communityDirectoryReady=requestedDirectoryScope!==null&&directoryScope===requestedDirectoryScope;
  const visibleExplorers=scopedCommunityRows(explorers,directoryScope,requestedDirectoryScope);
  const requestedPublicExplorerScope=publicExplorerKey(currentUserId,viewedProfileId,tab);
  const requestedPublicExplorerScopeRef=useRef(requestedPublicExplorerScope);
  requestedPublicExplorerScopeRef.current=requestedPublicExplorerScope;
  const publicExplorerState=publicExplorerViewState(requestedPublicExplorerScope,viewedProfileScope,viewedProfileLoading,!!viewedProfile&&viewedProfile.id===viewedProfileId);
  const activeConversation=activeConversationState?.userId===currentUserId?activeConversationState:null;
  const conversations=conversationData&&conversationData.userId===currentUserId?conversationData.rows:[];
  const visibleThread=threadSnapshot&&threadSnapshot.userId===currentUserId&&threadSnapshot.conversationId===activeConversation?.id?threadSnapshot:null;
  const directMessages=visibleThread?.messages??[];
  const activeConversationRef=useRef(activeConversation);activeConversationRef.current=activeConversation;
  const messagesScreenRef=useRef(messagesScreen);messagesScreenRef.current=messagesScreen;
  const ownCatalogueShareDraft=catalogueShareDraft?.userId===currentUserId?catalogueShareDraft:null;
  const visibleNotificationData=notificationData?.userId===currentUserId?notificationData:null;
  const notifications=visibleNotificationData?.rows??[];
  const hasUnreadNotifications=(visibleNotificationData?.unreadCount??0)>0;
  const catalogueAdminAllowed=!!currentUserId&&!!adminRole&&adminRole.userId===currentUserId&&adminRole.allowed===true;
  const ownGeographicAccess=geographicAccess?.user_id===currentUserId?geographicAccess:null;
  const administrationAllowed=!!ownGeographicAccess&&(ownGeographicAccess.is_global||ownGeographicAccess.scopes.length>0);
  const administrationActive=!!currentUserId&&administrationOwner===currentUserId;
  const scopedSubmissionsActive=administrationActive&&scopedSubmissionsOpen;
  const scopedExperiencesActive=administrationActive&&scopedExperiencesOpen;
  const scopedExperiencesActiveRef=useRef(scopedExperiencesActive);scopedExperiencesActiveRef.current=scopedExperiencesActive;
  const scopedWorkspaceActive=scopedSubmissionsActive||scopedExperiencesActive;
  const scopedSubmissionsActiveRef=useRef(scopedSubmissionsActive);
  scopedSubmissionsActiveRef.current=scopedSubmissionsActive;
  useEffect(()=>{
    if(!scopedWorkspaceActive||!currentUserId||!supabase){setScopedSubmissionData(null);return;}
    const userId=currentUserId,client=supabase,visit=scopedSubmissionVisit.current;let active=true;
    const stillCurrent=()=>active&&currentUserIdRef.current===userId&&scopedSubmissionVisit.current===visit&&(scopedExperiencesActive?scopedExperiencesActiveRef.current:scopedSubmissionsActiveRef.current);
    setScopedSubmissionData(null);setScopedSubmissionLoading(true);setScopedSubmissionLoadError('');
    loadScopedSubmissionDashboard(client,userId,stillCurrent,!scopedExperiencesActive).then(data=>{
      if(stillCurrent()&&data)setScopedSubmissionData(data);
    }).catch(error=>{
      if(stillCurrent())setScopedSubmissionLoadError(error&&typeof error==='object'&&'message' in error?String(error.message):'Could not load assigned submissions.');
    }).finally(()=>{if(stillCurrent())setScopedSubmissionLoading(false);});
    return()=>{active=false;};
  },[scopedWorkspaceActive,scopedExperiencesActive,currentUserId,scopedSubmissionRefresh,adminRoleRefresh]);
  const adminScreenActive=!!currentUserId&&adminScreenOwner===currentUserId;
  useEffect(()=>{
    setAdministrationOwner(null);setGeographicAccess(null);setAdministrationError('');setManageAdministrators(false);setManageGeography(false);setManageCityOrder(false);setScopedExperiencesOpen(false);setScopedNominationsOpen(false);setScopedNominationFocus(null);scopedSubmissionVisit.current++;setScopedSubmissionsOpen(false);setScopedSubmissionData(null);setScopedSubmissionFocus(null);
  },[currentUserId]);
  useEffect(()=>{
    setGeographicAccess(null);setAdministrationError('');
    if(!currentUserId||!supabase){setAdministrationLoading(false);return;}
    const userId=currentUserId,client=supabase;let active=true;
    setAdministrationLoading(true);
    void (async()=>{
      try{
        const {data,error}=await client.rpc('read_my_catalogue_admin_access');
        if(error)throw error;
        const access=parseGeographicAdminAccess(data,userId);
        if(active&&currentUserIdRef.current===userId)setGeographicAccess(access);
      }catch{
        if(active&&currentUserIdRef.current===userId)setAdministrationError('Could not verify administrator access. Please retry.');
      }finally{
        if(active&&currentUserIdRef.current===userId)setAdministrationLoading(false);
      }
    })();
    return()=>{active=false;};
  },[currentUserId,adminRoleRefresh,administrationRefresh]);
  const adminScreenActiveRef=useRef(adminScreenActive);
  adminScreenActiveRef.current=adminScreenActive;
  const submissionScreenActive=!!currentUserId&&submissionScreenOwner===currentUserId;
  useEffect(()=>{
    adminDraftPendingRef.current=null;setAdminDraftPending(null);
    notificationRequestVersion.current++;
    notificationPendingRef.current=null;setNotificationPending(null);setNotificationData(null);setNotificationError('');
    setNotificationLimit(20);setFollowerCount(0);setFollowingCount(0);setNotificationLoading(false);setNotificationScreen(false);setSubmissionNotificationFocus(null);setNominationFocus(null);
    setAdminScreenOwner(null);setAdminDashboard(null);setAdminDashboardError('');setAdminDashboardLoading(false);
    setAdminView('experiences');setAdminFilter('all');setAdminCityFilter('');setAdminSearch('');
    setAdminDraftEditor(null);setAdminDraftError('');setAdminDraftFeedback('');
    correctionHistoryVersion.current++;setAdminCorrection(null);setAdminCorrectionError('');setAdminCorrectionHistory(null);
    setAdminEditorialReview(null);setAdminEditorialError('');
    setAdminLifecycle(null);setAdminLifecycleError('');setAdminCollectionDraft(null);setAdminCollectionDraftError('');setAdminCollectionEditorial(null);setAdminCollectionEditorialError('');collectionManagementHistoryVersion.current++;setAdminCollectionManagement(null);setAdminCollectionManagementError('');setAdminCollectionManagementHistory(null);setAdminCollectionRevision(null);setAdminCollectionRevisionError('');
    setAdminSubmissionReview(null);setAdminSubmissionError('');setAdminSubmissionLinkSearch('');setAdminSubmissionFilter('all');
    suggestionVisitRef.current++;
    setSubmissionNotificationFocus(null);
    setSubmissionScreenOwner(null);setMemberSubmissionData(null);setMemberSubmissionLoading(false);setMemberSubmissionLoadError('');
    setSuggestionEditor(null);setSubmissionManagement(null);setShowDismissedSubmissions(false);setSuggestionError('');setSuggestionFeedback('');setSuggestionCitySearch('');
  },[currentUserId]);
  useEffect(()=>{
    if(!adminScreenActive){correctionHistoryVersion.current++;setAdminCorrection(null);setAdminCorrectionError('');setAdminCorrectionHistory(null);setAdminLifecycle(null);setAdminLifecycleError('');setAdminCollectionDraft(null);setAdminCollectionDraftError('');setAdminCollectionEditorial(null);setAdminCollectionEditorialError('');collectionManagementHistoryVersion.current++;setAdminCollectionManagement(null);setAdminCollectionManagementError('');setAdminCollectionManagementHistory(null);setAdminCollectionRevision(null);setAdminCollectionRevisionError('');}
  },[adminScreenActive]);
  useEffect(()=>{
    setAdminRole(null);
    if(!currentUserId||!supabase)return;
    const userId=currentUserId,client=supabase;
    let active=true;
    checkCatalogueAdmin(client).then((allowed)=>{
      if(active&&currentUserIdRef.current===userId)setAdminRole({userId,allowed});
    }).catch(()=>{
      if(active&&currentUserIdRef.current===userId)setAdminRole({userId,allowed:false});
    });
    return()=>{active=false;};
  },[currentUserId,adminRoleRefresh]);
  useEffect(()=>{
    if(!adminScreenActive||!currentUserId||!supabase)return;
    const userId=currentUserId,client=supabase;let active=true;
    setAdminDashboard(null);setAdminDashboardLoading(true);setAdminDashboardError('');
    loadAdminDashboard(client,userId,()=>active&&currentUserIdRef.current===userId).then((data)=>{
      if(!active||currentUserIdRef.current!==userId)return;
      if(!data){setAdminRole({userId,allowed:false});setAdminDashboardError('Catalogue administrator access is required.');return;}
      setAdminRole({userId,allowed:true});setAdminDashboard(data);
    }).catch((error)=>{
      if(active&&currentUserIdRef.current===userId)setAdminDashboardError(error&&typeof error==='object'&&'message' in error&&typeof error.message==='string'?error.message:'Could not load the catalogue.');
    }).finally(()=>{if(active&&currentUserIdRef.current===userId)setAdminDashboardLoading(false);});
    return()=>{active=false;};
  },[adminScreenActive,currentUserId,adminDashboardRefresh]);
  useEffect(()=>{
    if(!submissionScreenActive||!currentUserId||!supabase)return;
    const userId=currentUserId,client=supabase,visit=suggestionVisitRef.current;let active=true;
    const stillCurrent=()=>active&&currentUserIdRef.current===userId&&suggestionVisitRef.current===visit;
    setMemberSubmissionData(null);setMemberSubmissionLoading(true);setMemberSubmissionLoadError('');
    loadMemberSubmissions(client,userId,stillCurrent).then((data)=>{
      if(stillCurrent()&&data)setMemberSubmissionData(data);
    }).catch((error)=>{
      if(stillCurrent())setMemberSubmissionLoadError(error&&typeof error==='object'&&'message' in error&&typeof error.message==='string'?error.message:'Could not load your submissions.');
    }).finally(()=>{if(stillCurrent())setMemberSubmissionLoading(false);});
    return()=>{active=false;};
  },[submissionScreenActive,currentUserId,memberSubmissionRefresh]);
  const generalCommunityPhoto = newCommunityPostPhoto?.ownerId === currentUserId ? newCommunityPostPhoto?.asset ?? null : null;
  const savedListReady = currentUserId !== null && savedListOwner === currentUserId;
  const savedActivityIds = useMemo(() => new Set(savedListReady ? savedActivities.map((activity) => activity.id) : []), [savedActivities, savedListReady]);
  const cityMembershipReady = currentUserId !== null && cityMembership !== null && cityMembership.userId === currentUserId;
  const savedCities = cityMembershipReady && cityMembership ? cityMembership.saved : [];
  const visitedCities = cityMembershipReady && cityMembership ? cityMembership.visited : [];
  const cityAchievements = cityMembershipReady && cityMembership ? cityMembership.achievements : [];
  const cityAchievementMap = new Map(cityAchievements.map((entry)=>[entry.city.id,entry]));
  const savedCityIds = new Set(savedCities.map((city) => city.id));
  const visitedCityIds = new Set(visitedCities.map((city) => city.id));
  const cityLoadError = cityMembershipError?.userId === currentUserId ? cityMembershipError?.message || '' : '';
  const cityActionsDisabled = !cityMembershipReady || cityMembershipLoading || !!cityLoadError || !!cityPending;
  const collectionDataReady = currentUserId !== null && collectionData?.userId === currentUserId;
  const publishedCollections = collectionDataReady && collectionData ? collectionData.published : [];
  const savedCollections = collectionDataReady && collectionData ? collectionData.saved : [];
  const collectionItems = collectionDataReady && collectionData ? collectionData.items : {};
  const collectionRevisions = collectionDataReady && collectionData ? collectionData.revisions : {};
  const collectionAchievements = collectionDataReady && collectionData ? collectionData.achievements : {};
  const collectionLoadError = collectionError?.userId === currentUserId ? collectionError?.message || '' : '';
  const collectionActionsDisabled = !collectionDataReady || collectionLoading || !!collectionLoadError || !!collectionPending;
  const savedCollectionMap = new Map(savedCollections.map((record) => [record.collection.id,record]));
  const collectionCompletedIds = useMemo(() => new Set(savedListReady ? savedCompletionIds : []), [savedListReady,savedCompletionIds]);
  const questDataReady = currentUserId !== null && questData?.userId === currentUserId;
  const personalQuests = questDataReady && questData ? questData.quests : [];
  const questPosts = questDataReady && questData ? questData.posts : [];
  const personalQuestError = questLoadError?.userId === currentUserId ? questLoadError?.message || '' : '';
  const questActionsDisabled = !questDataReady || questLoading || !!personalQuestError || !!questPending || choosingCommunityPhoto;
  const ownQuestEditor = questEditor?.userId === currentUserId ? questEditor : null;
  const ownQuestShareDraft = questShareDraft?.userId === currentUserId ? questShareDraft : null;
  const savedIdeaCount = (savedListReady ? savedActivities.length : 0) + savedCities.length + savedCollections.length;
  const savedDestinationCount = new Set([...(savedListReady ? savedActivities.map((activity) => activity.cityId) : []), ...savedCities.map((city) => city.id)]).size;
  const savedContinentCount = new Set([...(savedListReady ? savedActivities.map((activity) => continentForCountry(activity.country)) : []), ...savedCities.map((city) => continentForCountry(city.country))]).size;
  // Clear unsent drafts on account changes, not ordinary tab navigation.
  useEffect(() => {
    setNewCommunityPostTitle(''); setNewCommunityPostBody(''); setNewCommunityPostType('travel_story');
    setNewCommunityPostVisibility('public'); setNewCommunityPostPhoto(null); setCommunityComposerError('');
    setCommunitySection('stories');setCommunityComposerOpen(false);setCommunityComposerNotice('');
    setCommunitySearch('');setDirectoryScope(null);setExplorers([]);setCommunityFeedScope(null);
    setViewedProfileId(null);setViewedProfileScope(null);setViewedProfile(null);setViewedProfileMemories([]);
    setViewedProfileLoading(false);setViewedProfileError('');setViewedProfileMemoriesLoading(false);setViewedProfileMemoriesError('');
    setConnectionListType(null);setConnectionProfiles([]);setConnectionError('');setConnectionLoading(false);
    setCommunityComments({});setCommunityCommentsLoading(null);setCommunityBusyId(null);setEditingCommunityPostId(null);setEditingCommunityCommentId(null);setCommunityDeleteConfirmation(null);
    setLinkedExperienceDraft(null); setLinkedShareMessage(null);
    setCityIdeasFilter('saved'); setCityActionError(null); setCollapsedIdeasSections({});
    collectionVersion.current++;collectionPendingRef.current=null;setCollectionPending(null);setCollectionData(null);setCollectionLoading(false);setCollectionError(null);
    setCollectionActionError(null); setSelectedCollectionId(null); setActivityCollectionReturnId(null); setActivityCityReturnId(null);
    setCollectionReturnTab('Explore');
    setQuestEditor(null); setQuestShareDraft(null); setQuestDeleteId(null); setQuestFeedback(null);
    if (screen === 'collection' || activityCollectionReturnId || activityCityReturnId) setScreen('home');
  }, [currentUserId]);
  const [myListSection, setMyListSection] = useState<'ideas' | 'plans'>('ideas');
  const [collapsedIdeasSections,setCollapsedIdeasSections] = useState<Partial<Record<IdeasSection,boolean>>>({});
  const [travelPlans, setTravelPlans] = useState<TravelPlan[]>([]);
  const [travelPlanRefresh, setTravelPlanRefresh] = useState(0);
  const [pendingPlanInvitations, setPendingPlanInvitations] = useState<{id:string;plan_id:string;plan_name:string;destination_name:string;invited_by:string;created_at:string}[]>([]);
  const [focusedPlanInvitationId, setFocusedPlanInvitationId] = useState<string | null>(null);
  const [travelPlanInvitationMessage, setTravelPlanInvitationMessage] = useState('');
  const [acceptingPlanInvitation, setAcceptingPlanInvitation] = useState<string | null>(null);
  const [showManageTravelGroup, setShowManageTravelGroup] = useState(false);
  const [travelPlanInviteUsername, setTravelPlanInviteUsername] = useState('');
  const [sendingPlanInvitation, setSendingPlanInvitation] = useState(false);
  const [travelPlanInviteMessage, setTravelPlanInviteMessage] = useState('');
  const [travelPlansLoading, setTravelPlansLoading] = useState(false);
  const [travelPlansError, setTravelPlansError] = useState('');
  const [showCreatePlan, setShowCreatePlan] = useState(false);
  const [newPlanName, setNewPlanName] = useState('');
  const [newPlanDestination, setNewPlanDestination] = useState('');
  const [creatingPlan, setCreatingPlan] = useState(false);
  const [deletingTravelPlan, setDeletingTravelPlan] = useState(false);
  const [travelPlanSelection,setTravelPlanSelection] = useState<{userId:string;plan:TravelPlan}|null>(null);
  const activeTravelPlan = travelPlanSelection&&travelPlanSelection.userId===currentUserId?travelPlanSelection.plan:null;
  const setActiveTravelPlan = (plan:TravelPlan|null)=>setTravelPlanSelection(plan&&currentUserId?{userId:currentUserId,plan}:null);
  const [travelPlanListOwner,setTravelPlanListOwner]=useState<string|null>(null);
  const [travelPlanAreas, setTravelPlanAreas] = useState<{id:string;name:string;position:number}[]>([]);
  const [travelPlanItems,setTravelPlanItems]=useState<PlanExperience[]>([]);
  const [travelPlanLogistics,setTravelPlanLogistics]=useState<PlanLogistics[]>([]);
  const [travelPlanDetailKey,setTravelPlanDetailKey]=useState<string|null>(null);
  const [travelPlanDetailError,setTravelPlanDetailError]=useState('');
  const [travelPlanDetailRevision,setTravelPlanDetailRevision]=useState(0);
  const [logisticsEditor,setLogisticsEditor]=useState<{id:string|null;anchor:string;initial:LogisticsDraft;updatedAt?:string}|null>(null);
  const [travelItineraryBusyKey,setTravelItineraryBusyKey]=useState<string|null>(null);
  const travelItineraryWriteRef=useRef<{scope:string}|null>(null);
  const travelPlanScopeKey=activeTravelPlan&&currentUserId&&tab==='My Lists'&&myListSection==='plans'?currentUserId+':'+activeTravelPlan.id:null;
  const travelPlanScopeRef=useRef(travelPlanScopeKey);travelPlanScopeRef.current=travelPlanScopeKey;
  const travelPlanDetailReady=!!travelPlanScopeKey&&travelPlanDetailKey===travelPlanScopeKey;
  const travelItineraryBusy=!!travelPlanScopeKey&&travelItineraryBusyKey===travelPlanScopeKey;
  const mixedItinerary=itineraryRows(travelPlanItems,travelPlanLogistics);
  const itineraryDays=itineraryDates(mixedItinerary);
  const [travelPlanDetailLoading, setTravelPlanDetailLoading] = useState(false);
  const [newAreaName, setNewAreaName] = useState('');
  const [addingArea, setAddingArea] = useState(false);
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);
  const [editingAreaName, setEditingAreaName] = useState('');
  const [savingAreaName, setSavingAreaName] = useState(false);
  const [collapsedTravelSections,setCollapsedTravelSections]=useState<('essentials'|'neighbourhoods'|'days'|'add-neighbourhood')[]>([]);
  const [collapsedTravelPlanAreas, setCollapsedTravelPlanAreas] = useState<string[]>([]);
  const [collapsedTravelPlanDays, setCollapsedTravelPlanDays] = useState<string[]>([]);
  const [draggingTravelPlanAreaId, setDraggingTravelPlanAreaId] = useState<string | null>(null);
  const draggedTravelPlanAreaId = useRef<string | null>(null);
  const [showPlanIdeas, setShowPlanIdeas] = useState(false);
  const [addingPlanActivity, setAddingPlanActivity] = useState<string | null>(null);
  const [openDatePickerItemId, setOpenDatePickerItemId] = useState<string | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [timePicker, setTimePicker] = useState<{itemId:string;hour:number;minute:number;period:'AM'|'PM'} | null>(null);
  const [dayTimePickerItemId, setDayTimePickerItemId] = useState<string | null>(null);
  const timePickerScrollTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const timePickerPointerDrags = useRef<Record<string, {pointerId:number;startY:number;startScrollTop:number}>>({});
  const [draggingTravelPlanItemId, setDraggingTravelPlanItemId] = useState<string | null>(null);
  const draggedTravelPlanItemId = useRef<string | null>(null);
  const [savedListGrouping, setSavedListGrouping] = useState<SavedListGrouping>('continent');
  const [expandedSavedGroups, setExpandedSavedGroups] = useState<Record<string, boolean>>({});
  const [savedIdeaOrder,setSavedIdeaOrder]=useState<SavedIdeaOrder|null>(null);
  const savedIdeaOrderRef=useRef<SavedIdeaOrder|null>(null);
  const [reorderingSavedIdeas,setReorderingSavedIdeas]=useState(false);
  const [savedIdeaOrderError,setSavedIdeaOrderError]=useState('');
  const [ideasSectionOrder,setIdeasSectionOrder]=useState<IdeasSectionOrder|null>(null);
  const ideasSectionOrderRef=useRef<IdeasSectionOrder|null>(null);
  const [customizingIdeaSections,setCustomizingIdeaSections]=useState(false);
  const [ideasSectionOrderError,setIdeasSectionOrderError]=useState('');
  const ideasDragRef=useRef<IdeasDragItem|null>(null);
  const [ideasDragSource,setIdeasDragSource]=useState<string|null>(null);
  const [ideasDragHover,setIdeasDragHover]=useState<string|null>(null);
  useEffect(()=>{
    setReorderingSavedIdeas(false);setSavedIdeaOrderError('');
    setCustomizingIdeaSections(false);setIdeasSectionOrderError('');
    ideasSectionOrderRef.current=null;setIdeasSectionOrder(null);
    savedIdeaOrderRef.current=null;setSavedIdeaOrder(null);
    if(!currentUserId)return;
    let ids:string[]|null=null;
    try{ids=parseSavedIdeaOrder(localStorage.getItem(savedIdeaOrderKey(currentUserId)));}
    catch{setSavedIdeaOrderError('Could not load the order saved on this device. You can try reordering again.');}
    const record={userId:currentUserId,ids};
    savedIdeaOrderRef.current=record;setSavedIdeaOrder(record);
    let sections=[...defaultIdeasSections];
    try{sections=parseIdeasSectionOrder(localStorage.getItem(ideasSectionOrderKey(currentUserId)));}
    catch{setIdeasSectionOrderError('Could not load your section order. You can customize it again.');}
    const layout={userId:currentUserId,sections};
    ideasSectionOrderRef.current=layout;setIdeasSectionOrder(layout);
  },[currentUserId]);
  useEffect(()=>{
    ideasDragRef.current=null;setIdeasDragSource(null);setIdeasDragHover(null);
  },[currentUserId,tab,screen,savedListGrouping,reorderingSavedIdeas,customizingIdeaSections]);
  const ideasSectionOrderReady=!!currentUserId&&ideasSectionOrder?.userId===currentUserId;
  const orderedIdeasSections=ideasSectionOrderReady?ideasSectionOrder?.sections??defaultIdeasSections:defaultIdeasSections;
  const savedIdeaOrderReady=!!currentUserId && savedIdeaOrder?.userId===currentUserId;
  const customSavedIdeaIds=savedIdeaOrderReady?savedIdeaOrder?.ids??null:null;
  const savedListGroups=useMemo(()=>groupSavedIdeas(savedActivities,savedListGrouping,customSavedIdeaIds),
    [savedActivities,savedListGrouping,customSavedIdeaIds]);
  const [listsLoading, setListsLoading] = useState(false);
  const [listsError, setListsError] = useState('');
  const [completedActivities, setCompletedActivities] = useState<Activity[]>([]);
  const [memoryContextError,setMemoryContextError]=useState(false);
  useEffect(()=>{setCompletedActivities([]);setMemoryContextError(false);setCommunityFeed([]);setFeedContextError(false);},[currentUserId]);
  const [completingActivity, setCompletingActivity] = useState(false);
  const [completionMessage, setCompletionMessage] = useState('');
  const [showMemoryComposer, setShowMemoryComposer] = useState(false);
  const [memoryStory, setMemoryStory] = useState('');
  const [memoryRating, setMemoryRating] = useState<number | null>(null);
  const [publicRatingConsent,setPublicRatingConsent]=useState<ExperienceRatingScope|null>(null);
  const [publicRatingData,setPublicRatingData]=useState<ExperienceRatingData|null>(null);
  const [publicRatingLoading,setPublicRatingLoading]=useState(false);
  const [publicRatingError,setPublicRatingError]=useState<{userId:string;message:string}|null>(null);
  const [publicRatingRefresh,setPublicRatingRefresh]=useState(0);
  const publicRatingVersion=useRef(0);
  const [publicRatingDraft,setPublicRatingDraft]=useState<ExperienceRatingDraft|null>(null);
  const [publicRatingPending,setPublicRatingPending]=useState<ExperienceRatingScope|null>(null);
  const publicRatingPendingRef=useRef<ExperienceRatingScope|null>(null);
  const [publicRatingNotice,setPublicRatingNotice]=useState<ExperienceRatingNotice|null>(null);
  const completionWriteRef=useRef<ExperienceRatingScope|null>(null);
  const visiblePublicRatingData=publicRatingData?.userId===currentUserId?publicRatingData:null;
  const visibleRatingError=publicRatingError?.userId===currentUserId?publicRatingError.message:'';
  const publicRatingBusy=publicRatingPending?.userId===currentUserId;

  function refreshPublicRatings(){
    publicRatingVersion.current++;
    setPublicRatingData(null);
    setPublicRatingError(null);
    setPublicRatingLoading(true);
    setPublicRatingRefresh(value=>value+1);
  }

  useEffect(()=>{
    setPublicRatingConsent(null);
    setPublicRatingDraft(null);
    setPublicRatingNotice(null);
  },[currentUserId,selectedActivity?.id,screen]);

  useEffect(()=>{
    const client=supabase,userId=currentUserId,version=++publicRatingVersion.current;
    let active=true;
    const stillCurrent=()=>active&&version===publicRatingVersion.current&&currentUserIdRef.current===userId;
    setPublicRatingData(null);
    setPublicRatingError(null);
    if(!client||!userId){setPublicRatingLoading(false);return;}
    setPublicRatingLoading(true);
    if(catalogueLoading)return;
    const ids=publishedActivities.map(activity=>activity.id);
    if(selectedActivity?.publicationStatus==='published')ids.push(selectedActivity.id);
    readPublicExperienceRatings(client,userId,ids,stillCurrent).then(result=>{
      if(result&&stillCurrent()){setPublicRatingData(result);setPublicRatingLoading(false);}
    }).catch(()=>{
      if(stillCurrent()){
        setPublicRatingError({userId,message:'Public ratings could not be loaded. Please refresh to try again.'});
        setPublicRatingLoading(false);
      }
    });
    return ()=>{active=false;};
  },[currentUserId,publishedActivities,catalogueLoading,tab,screen,selectedActivity?.id,selectedActivity?.publicationStatus,publicRatingRefresh]);

  const [memoryVisitedOn, setMemoryVisitedOn] = useState(new Date().toISOString().slice(0, 10));
  const [memoryPhoto, setMemoryPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [shareCompletionToCommunity, setShareCompletionToCommunity] = useState(false);
  const [memoryShareChoice,setMemoryShareChoice]=useState<ListShareChoice>({kind:'default'});
  useEffect(()=>{setMemoryShareChoice({kind:'default'});},[currentUserId,selectedActivity?.id]);
  const [totalPoints, setTotalPoints] = useState(0);
  const [pointHistory, setPointHistory] = useState<PointTransaction[]>([]);
  const [completedCount, setCompletedCount] = useState(0);
  const [earnedBadges, setEarnedBadges] = useState<Badge[]>([]);
  const [progressLoading, setProgressLoading] = useState(false);
  const [progressError, setProgressError] = useState('');
  const [progressOwnerId,setProgressOwnerId]=useState<string|null>(null);
  const profileProgressReady=!!currentUserId&&progressOwnerId===currentUserId&&!progressLoading&&!progressError;
  const [scratchProgress, setScratchProgress] = useState(0);
  const rewardRevealAnim = useRef(new Animated.Value(0)).current;
  const scratchProgressRef = useRef(0);
  const scratchDistanceRef = useRef(0);

  useEffect(() => {
    if (!alleyAutoScroll || tab !== 'Explore' || screen !== 'home' || publishedActivities.length < 2) return;
    const cardWidth = exploreCardWidth;
    const timer = setInterval(() => {
      const nextIndex = (alleyIndex + 1) % Math.min(publishedActivities.length, 8);
      alleyScrollRef.current?.scrollTo({ x: nextIndex * cardWidth, animated: true });
      setAlleyIndex(nextIndex);
    }, 6500);
    return () => clearInterval(timer);
  }, [alleyAutoScroll, alleyIndex, publishedActivities.length, tab, screen, exploreCardWidth]);

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) console.warn('Could not restore session:', error.message);
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecovery(true);
        setPassword('');
        setAuthMessage('Choose a new password for your account.');
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user) {
      setProfileName('');
      setProfileUsername('');
      setEditProfileUsername('');
      setProfileBio('');
      setProfileAvatarUrl(null);
      setHighlightActivityIds([]);
      return;
    }
    let active = true;
    const client = supabase;
    client.from('profiles').select('display_name, username, bio, avatar_path, highlight_activity_ids, wishlist_activity_ids, is_public').eq('id', session.user.id).maybeSingle()
      .then(async ({ data, error }) => {
        if (!active) return;
        if (error) console.warn('Profile lookup:', error.message);
        setProfileName(data?.display_name || data?.username || session.user.email || 'Traveller');
        setProfileUsername(data?.username || '');
        setEditProfileUsername(data?.username || '');
        setProfileBio(data?.bio || '');
        setProfilePublic(data?.is_public === true);
        setEditProfileName(data?.display_name || data?.username || '');
        setEditProfileBio(data?.bio || '');
        setHighlightActivityIds(Array.isArray(data?.highlight_activity_ids) ? data.highlight_activity_ids.slice(0, 3) : []);
        setWishlistActivityIds(Array.isArray(data?.wishlist_activity_ids) ? data.wishlist_activity_ids.slice(0, 3) : []);
        if (data?.avatar_path) {
          const signed = await client.storage.from('memory-photos').createSignedUrl(data.avatar_path, 3600);
          if (active) setProfileAvatarUrl(signed.data?.signedUrl || null);
        } else {
          setProfileAvatarUrl(null);
        }
      });
    return () => { active = false; };
  }, [session]);

  useEffect(() => {
    if (!session?.user || !supabase) return;
    let active = true;
    async function loadCatalogue() {
      setCatalogueLoading(true);
      setCatalogueError('');
      const [cityRows,activityRows,regionRows] = await Promise.all([
        readCataloguePages<CityIdentity & {region_id:string|null}>((from,to)=>supabase!.from('cities').select('id,name,country,slug,region_id').order('name').order('id').range(from,to)),
        readCataloguePages<any>((from,to)=>supabase!.from('activities').select('id,title,description,category,estimated_minutes,address,website_url,city_id,created_at,publication_status,is_official_city_list').order('created_at').order('id').range(from,to)),
        readCataloguePages<ExploreRegion>((from,to)=>supabase!.from('catalogue_regions').select('id,country,name,region_kind').order('country').order('name').order('id').range(from,to)).catch(()=>null),
      ]);
      if (!active) return;
      const counts = new Map<string, number>();
      activityRows.filter((activity)=>activity.publication_status==='published' && activity.is_official_city_list===true)
        .forEach((activity)=>counts.set(activity.city_id,(counts.get(activity.city_id)||0)+1));
      try {
        if(regionRows===null)throw new Error('Regions unavailable.');
        const linkedCities=linkExploreRegions(cityRows,regionRows);
        setCities(linkedCities.map(({region_id,...city})=>({...city,activityCount:counts.get(city.id)||0})));
        setCatalogueRegions(regionRows);
        setRegionLoadError('');
      } catch {
        // Never infer membership or classify cities as unassigned on a failed region read.
        setCities(cityRows.map(({region_id,...city})=>({...city,regionId:region_id,regionName:null,activityCount:counts.get(city.id)||0})));
        setCatalogueRegions([]);
        setRegionLoadError('Could not load regions. City and country browsing remain available.');
      }
      const cityById = new Map(cityRows.map((city)=>[city.id,city]));
      const mappedActivities:Activity[] = activityRows.map((activity)=>{
        const city=cityById.get(activity.city_id);
        return {id:activity.id,cityId:activity.city_id,title:activity.title,description:activity.description,category:activity.category,
          estimated_minutes:activity.estimated_minutes,address:activity.address??null,websiteUrl:activity.website_url??null,cityName:city?.name||'Unknown city',country:city?.country||'',
          publicationStatus:activity.publication_status as Activity['publicationStatus'],officialCityList:activity.is_official_city_list===true};
      });
      setAllActivities(mappedActivities);
      setFeaturedActivities(mappedActivities.filter((activity) => activity.publicationStatus === 'published').slice(0, 6));
      setCatalogueLoading(false);
    }
    loadCatalogue().catch((error) => {
      if (active) {
        setCatalogueError(error && typeof error==='object' && 'message' in error && typeof error.message==='string'?error.message:'Could not load the city catalogue.');
        setCatalogueLoading(false);
      }
    });
    return () => { active = false; };
  }, [session,catalogueRefresh]);

  const cityOrderReadId=tab==='Explore'&&screen==='city'&&!administrationActive&&!adminScreenActive&&!submissionScreenActive?selectedCity?.id??null:null;
  useEffect(()=>{
    setCityOrderRead(null);
    if(!currentUserId||!cityOrderReadId||!supabase)return;
    const userId=currentUserId,cityId=cityOrderReadId,client=supabase,refresh=catalogueRefresh;
    let active=true;
    void (async()=>{
      try{
        const {data,error}=await client.rpc('read_official_city_list_order',{p_city_id:cityId});
        if(error)throw error;
        const ids=parseCityOrder(data);
        if(active&&currentUserIdRef.current===userId)setCityOrderRead({userId,cityId,refresh,ids,error:''});
      }catch{
        if(active&&currentUserIdRef.current===userId)setCityOrderRead({userId,cityId,refresh,ids:null,error:'Could not verify the official list order.'});
      }
    })();
    return()=>{active=false;};
  },[currentUserId,cityOrderReadId,catalogueRefresh]);

  async function submitAuth() {
    if (!supabase) {
      setAuthMessage('Add your Supabase Project URL and publishable key to the .env file, then restart Expo.');
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setAuthMessage('Enter your email address and password to continue.');
      return;
    }
    if (password.length < 6) {
      setAuthMessage('Your password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    setAuthMessage('');
    try {
      if (authMode === 'signUp') {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: { data: { display_name: displayName.trim() } },
        });
        if (error) throw error;
        if (!data.session) {
          setAuthMessage('Account created! Check your email for a confirmation link, then come back and sign in.');
        } else {
          setAuthMessage('Welcome to Scratch the City!');
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
        if (error) throw error;
      }
    } catch (error) {
      setAuthMessage(error instanceof Error ? error.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function requestPasswordReset() {
    if (!supabase) { setAuthMessage('Supabase is not configured. Check your local .env file.'); return; }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) { setAuthMessage('Enter the email address for your account first.'); return; }
    setBusy(true); setAuthMessage('');
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail);
      if (error) throw error;
      setAuthMessage('If an account exists for that email, a password reset link has been sent. Check your inbox and spam folder.');
    } catch (error) { setAuthMessage(error instanceof Error ? error.message : 'Could not send the reset email. Please try again.'); }
    finally { setBusy(false); }
  }

  async function saveNewPassword() {
    if (!supabase) return;
    if (password.length < 6) { setAuthMessage('Your new password must be at least 6 characters.'); return; }
    setBusy(true); setAuthMessage('');
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setPasswordRecovery(false); setPassword('');
      setAuthMessage('Your password has been updated. You are now signed in.');
    } catch (error) { setAuthMessage(error instanceof Error ? error.message : 'Could not update your password. Please try again.'); }
    finally { setBusy(false); }
  }
  // A single mutation path is shared by the Explore cards and the experience detail.
  // City membership is separate from experience saves/completions and is scoped to the signed-in owner.
  useEffect(() => {
    if (!currentUserId || !supabase) {
      setCityMembership(null); setCityMembershipError(null); setCityMembershipLoading(false);
      return;
    }
    // If a mutation was finishing on another tab, reload the next time city membership is visible.
    if (tab !== 'Explore' && tab !== 'My Lists' && !messagesScreen) return;
    const userId = currentUserId;
    const client = supabase;
    const version = cityMembershipVersion.current;
    let active = true;
    const stillCurrent = () => active && currentUserIdRef.current === userId && cityMembershipVersion.current === version;
    async function loadCityMembership() {
      setCityMembershipLoading(true);
      setCityMembershipError(null);
      try {
        const [saved,visited,achievements] = await Promise.all([
          readCataloguePages<any>((from,to)=>client.from('user_saved_cities').select('city_id,cities(id,name,country,slug)').eq('user_id',userId).order('saved_at',{ascending:false}).order('city_id').range(from,to)),
          readCataloguePages<any>((from,to)=>client.from('user_city_visits').select('city_id,cities(id,name,country,slug)').eq('user_id',userId).order('visited_at',{ascending:false}).order('city_id').range(from,to)),
          readCataloguePages<any>((from,to)=>client.from('user_city_completions').select('city_id,completed_at,completed_item_count,completed_activity_ids,cities(id,name,country,slug)')
            .eq('user_id',userId).order('completed_at',{ascending:false}).order('city_id').range(from,to)),
        ]);
        if (!stillCurrent()) return;
        setCityMembership({userId,saved:cityMembershipFromRows(saved),visited:cityMembershipFromRows(visited),
          achievements:cityAchievementsFromRows(achievements)});

      } catch (error) {
        if (stillCurrent()) setCityMembershipError({
          userId,
          message: error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
            ? error.message : 'Could not load your saved, visited and completed cities.',
        });
      } finally {
        if (stillCurrent()) setCityMembershipLoading(false);
      }
    }
    void loadCityMembership();
    return () => { active = false; };
  }, [tab,currentUserId,cityMembershipRefresh,messagesScreen]);

  // Collections have their own owner-scoped state. They never write list_activities.
  useEffect(() => {
    if (!currentUserId || !supabase) {
      setCollectionData(null); setCollectionLoading(false); setCollectionError(null);
      return;
    }
    const userId = currentUserId;
    const client = supabase;
    const version = collectionVersion.current;
    let active = true;
    const stillCurrent = () => active && currentUserIdRef.current === userId && collectionVersion.current === version;
    setCollectionLoading(true);
    setCollectionError(null);
    void loadCollectionData(client,userId).then((data) => {
      if (stillCurrent()) setCollectionData(data);
    }).catch((error) => {
      if (stillCurrent()) setCollectionError({userId,message:error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
        ? error.message : 'Could not load collections. Please try again.'});
    }).finally(() => {
      if (stillCurrent()) setCollectionLoading(false);
    });
    return () => {active=false;};
  }, [currentUserId,tab,collectionRefresh]);

  // Personal goals and their owner's shared-post metadata are never part of catalogue queries.
  useEffect(() => {
    if (!currentUserId || !supabase) {
      setQuestData(null);setQuestLoading(false);setQuestLoadError(null);return;
    }
    if (tab !== 'My Lists' && tab !== 'Profile') return;
    const userId=currentUserId;
    const client=supabase;
    const version=questVersion.current;
    let active=true;
    const stillCurrent=()=>active && currentUserIdRef.current===userId && questVersion.current===version;
    setQuestLoading(true);setQuestLoadError(null);
    void loadQuestData(client,userId).then((data)=>{
      if(stillCurrent())setQuestData(data);
    }).catch((error)=>{
      if(stillCurrent())setQuestLoadError({userId,message:error && typeof error==='object' && 'message' in error && typeof error.message==='string'?error.message:'Could not load your personal side quests.'});
    }).finally(()=>{if(stillCurrent())setQuestLoading(false);});
    return ()=>{active=false;};
  },[currentUserId,tab,questRefresh,communityFeedRefresh]);

  // Serialize writes, validate ownership at every entry point, and reload from the server.
  async function runQuestAction(questId:string | null,action:QuestAction,successMessage:string,
    work:(client:NonNullable<typeof supabase>,userId:string,isCurrentUser:()=>boolean)=>Promise<void>):Promise<boolean> {
    if(!supabase || !currentUserId || currentUserIdRef.current!==currentUserId || !questDataReady || questLoading || personalQuestError || questPendingRef.current || communityPhotoPickerRef.current) return false;
    const userId=currentUserId;
    const operation={userId,questId,action};
    const isCurrentUser=()=>currentUserIdRef.current===userId;
    const client=supabase;
    if(questId && !personalQuests.some((quest)=>quest.id===questId && quest.user_id===userId))return false;
    questPendingRef.current=operation;setQuestPending(operation);setQuestFeedback(null);
    try{
      await work(client,userId,isCurrentUser);
      if(!isCurrentUser())return false;
      setQuestFeedback({userId,questId,message:successMessage,success:true});
      if(action==='share' || action==='private' || action==='delete')setCommunityFeedRefresh((value)=>value+1);
      return true;
    }catch(error){
      if(isCurrentUser())setQuestFeedback({userId,questId,message:error && typeof error==='object' && 'message' in error && typeof error.message==='string'?error.message:'Could not update your side quest. Please try again.',success:false});
      return false;
    }finally{
      if(questPendingRef.current===operation){questPendingRef.current=null;setQuestPending(null);}
      if(isCurrentUser()){questVersion.current+=1;setQuestLoading(true);setQuestRefresh((value)=>value+1);}
    }
  }

  function openQuestEditor(quest?:PersonalQuest){
    if(!currentUserId || questActionsDisabled || (quest && quest.user_id!==currentUserId))return;
    setQuestFeedback(null);setQuestShareDraft(null);setQuestDeleteId(null);
    setQuestEditor({userId:currentUserId,questId:quest?.id??null,updatedAt:quest?.updated_at??null,title:quest?.title??'',description:quest?.description??''});
  }

  async function saveQuest(){
    const draft=ownQuestEditor;
    if(!draft || !draft.title.trim() || (draft.questId && !draft.updatedAt))return;
    const saved=await runQuestAction(draft.questId,'save',draft.questId?'Side quest updated.':'Private side quest created.',async(client,userId)=>{
      const fields={title:draft.title.trim(),description:draft.description.trim()||null,updated_at:new Date().toISOString()};
      const result=draft.questId
        ? await client.from('personal_experiences').update(fields).eq('id',draft.questId).eq('user_id',userId).eq('updated_at',draft.updatedAt ?? '').select('id').maybeSingle()
        : await client.from('personal_experiences').insert({...fields,user_id:userId,status:'planned',completed_at:null}).select('id').maybeSingle();
      if(result.error)throw result.error;
      if(!result.data)throw new Error('This side quest may have changed. Refresh and try again.');
    });
    if(saved && currentUserIdRef.current===draft.userId)setQuestEditor(null);
  }

  async function toggleQuestStatus(quest:PersonalQuest){
    if(quest.user_id!==currentUserId)return;
    const next=quest.status==='planned'?'completed':'planned';
    const changed=await runQuestAction(quest.id,'status',next==='completed'?'Side quest completed! It is now in your Profile Memories.':'Side quest returned to My Ideas.',async(client,userId)=>{
      const result=await client.from('personal_experiences').update(questStatusUpdate(quest.status,new Date().toISOString()))
        .eq('id',quest.id).eq('user_id',userId).eq('updated_at',quest.updated_at).select('id').maybeSingle();
      if(result.error)throw result.error;
      if(!result.data)throw new Error('This side quest changed. Refresh and try again.');
    });
    if(changed && currentUserIdRef.current===quest.user_id){setQuestEditor(null);setQuestShareDraft(null);}
  }

  async function deleteQuest(quest:PersonalQuest){
    if(quest.user_id!==currentUserId || questDeleteId!==quest.id)return;
    const deleted=await runQuestAction(quest.id,'delete','Side quest removed. Existing Community stories were not deleted.',async(client,userId)=>{
      const result=await client.from('personal_experiences').delete().eq('id',quest.id).eq('user_id',userId).select('id').maybeSingle();
      if(result.error)throw result.error;
      if(!result.data)throw new Error('The side quest was not removed. Refresh and try again.');
    });
    if(deleted && currentUserIdRef.current===quest.user_id){setQuestDeleteId(null);setQuestEditor(null);setQuestShareDraft(null);}
  }

  function openQuestShare(quest:PersonalQuest){
    if(!currentUserId || questActionsDisabled || quest.user_id!==currentUserId)return;
    setQuestEditor(null);setQuestDeleteId(null);setQuestFeedback(null);
    setQuestShareDraft({userId:currentUserId,questId:quest.id,title:quest.title,body:'',visibility:'private',photo:null});
  }

  async function chooseQuestPhoto(questId:string){
    const draft=ownQuestShareDraft;
    if(!draft || draft.questId!==questId || !currentUserId || questActionsDisabled
        || communityPhotoPickerRef.current || creatingCommunityPostRef.current || linkedSharePendingRef.current)return;
    const userId=currentUserId;
    communityPhotoPickerRef.current=true;setChoosingCommunityPhoto(true);setQuestFeedback(null);
    try{
      const result=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],allowsEditing:false,quality:0.8});
      if(result.canceled || !result.assets.length || currentUserIdRef.current!==userId)return;
      const photo=result.assets[0];
      if(photo.fileSize && photo.fileSize>COMMUNITY_PHOTO_LIMIT)throw new Error('Choose a photo smaller than 10 MB.');
      if(photo.mimeType && !['image/jpeg','image/png','image/webp'].includes(photo.mimeType.toLowerCase()))throw new Error('Please choose a JPG, PNG or WebP photo.');
      setQuestShareDraft((current)=>current && current.userId===userId && current.questId===questId?{...current,photo}:current);
    }catch(error){
      if(currentUserIdRef.current===userId)setQuestFeedback({userId,questId,message:error instanceof Error?error.message:'Could not open your photo library.',success:false});
    }finally{communityPhotoPickerRef.current=false;setChoosingCommunityPhoto(false);}
  }

  async function publishQuestStory(){
    const draft=ownQuestShareDraft;
    if(!draft || !draft.body.trim() || (draft.visibility!=='private' && !profilePublic))return;
    const shared=await runQuestAction(draft.questId,'share',draft.visibility==='private'?'Private story saved.':'Side quest story shared with Community.',async(client,userId,isCurrentUser)=>{
      // Recheck the quest's owner and existence, without reading or copying its private details.
      const owned=await client.from('personal_experiences').select('id').eq('id',draft.questId).eq('user_id',userId).maybeSingle();
      if(owned.error)throw owned.error;
      if(!owned.data)throw new Error('This side quest no longer exists.');
      let imagePath:string | null=null;
      try{
        if(draft.photo)imagePath=await uploadCommunityPhoto(client,userId,draft.photo,isCurrentUser);
        if(!isCurrentUser())return;
        const result=await client.from('community_posts').insert(questPostPayload(draft,imagePath));
        if(result.error)throw result.error;
      }catch(error){
        await cleanupRejectedCommunityPhoto(client,imagePath,error,isCurrentUser);
        throw error;
      }
    });
    if(shared && currentUserIdRef.current===draft.userId)setQuestShareDraft(null);
  }

  async function makeQuestStoriesPrivate(quest:PersonalQuest){
    if(quest.user_id!==currentUserId)return;
    await runQuestAction(quest.id,'private','Shared stories are now private. Your goal and stories were kept.',async(client,userId)=>{
      const result=await client.from('community_posts').update({visibility:'private',updated_at:new Date().toISOString()})
        .eq('author_id',userId).eq('personal_experience_id',quest.id).in('visibility',['public','followers']).select('id');
      if(result.error)throw result.error;
    });
  }

  function openCollection(collection:CatalogueCollection, from:'Explore' | 'My Lists') {
    setSelectedCollectionId(collection.id);
    setActivityCityReturnId(null);setActivityCollectionReturnId(null);
    setCollectionReturnTab(from);
    setCollectionActionError(null);
    collectionVersion.current++;setCollectionLoading(true);setCollectionRefresh((value)=>value+1);
    setTab('Explore');
    setScreen('collection');
  }

  function openCollectionActivity(activity:Activity, collectionId:string) {
    setActivityCityReturnId(null);setSelectedActivity(activity);
    setActivityCollectionReturnId(collectionId);
    setSaveMessage('');
    setCompletionMessage('');
    setShowMemoryComposer(false);
    setScreen('activity');
  }

  function backFromCollectionActivity(fallback:'city' | 'profile') {
    if(selectedActivity&&isSharedDestination('experience',selectedActivity.id)){returnToSharedConversation();return;}
    if (activityCollectionReturnId) {
      setSelectedCollectionId(activityCollectionReturnId);
      setActivityCollectionReturnId(null);
      setScreen('collection');
      return;
    }
    if (activityCityReturnId) {setActivityCityReturnId(null);setScreen('city');return;}
    if (fallback === 'profile') {setTab('Profile');setScreen('home');}
    else setScreen('city');
  }

  async function mutateCollection(collection:CatalogueCollection, action:CollectionAction) {
    if (!supabase || !currentUserId || !collectionDataReady || collectionLoading || collectionLoadError || collectionPendingRef.current) return;
    const userId = currentUserId;
    const client = supabase;
    const saved = savedCollectionMap.get(collection.id);
    const published = publishedCollections.some((entry) => entry.id === collection.id);
    const revision=collectionRevisions[collection.id],history=collectionAchievements[collection.id]??[];
    if (action === 'confirm') {
      if(!saved||!published||!revision||!savedListReady||listsLoading||listsError||completingActivity||
        !collectionRevisionCanConfirm(revision,collectionItems[collection.id]||[],history,collectionCompletedIds))return;
    } else {
      if (saved&&(saved.completedAt||history.length>0) || (!saved && !published)) return;
    }
    const operation = {userId,collectionId:collection.id,action};
    collectionPendingRef.current = operation;
    setCollectionPending(operation);
    setCollectionActionError(null);
    try {
      if (action === 'confirm') {
        // Confirm the exact version the member reviewed, not a possibly newer one.
        if(!revision)throw new Error('Refresh the collection to review its current revision.');
        await confirmCurrentCollectionRevision(client,revision);
      } else if (saved) {
        // Never delete an earned achievement, even if a different device confirmed it after loading.
        const result = await client.from('user_saved_collections').delete().eq('user_id',userId)
          .eq('collection_id',collection.id).is('completed_at',null).select('collection_id').maybeSingle();
        if (result.error) throw result.error;
        if (!result.data) throw new Error('Your collection status changed. Refresh to check it.');
      } else {
        const result = await client.from('user_saved_collections')
          .upsert({user_id:userId,collection_id:collection.id},{onConflict:'user_id,collection_id',ignoreDuplicates:true});
        if (result.error) throw result.error;
      }
    } catch (error) {
      if (currentUserIdRef.current === userId&&collectionPendingRef.current===operation) setCollectionActionError({userId,collectionId:collection.id,
        message:error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
          ? error.message : 'Could not update your collection.'});
    } finally {
      const activeOperation=collectionPendingRef.current===operation;
      if(activeOperation){collectionPendingRef.current=null;setCollectionPending(null);}
      if(activeOperation&&currentUserIdRef.current===userId){
        collectionVersion.current += 1;
        setCollectionLoading(true);
        setCollectionRefresh((value) => value + 1);
      }
    }
  }

  function openCity(city: CityIdentity, from: 'Explore' | 'My Lists') {
    const canonical = cities.find((item) => item.id === city.id);
    setSelectedCity(canonical || {...city,activityCount:officialCityItems(allActivities,city.id).length});
    setCityDiscovery(newCityDiscovery(currentUserId,city.id));
    setCatalogueLoading(true);setCatalogueRefresh((value)=>value+1);
    setCityReturnTab(from);
    setSaveMessage('');
    setTab('Explore');
    setScreen('city');
  }

  async function toggleCityMembership(city: CityIdentity, action: 'save' | 'visit') {
    if (!supabase || !currentUserId || !cityMembershipReady || cityMembershipLoading || cityLoadError || cityPendingRef.current) return;
    const userId = currentUserId;
    const client = supabase;
    const table = action === 'save' ? 'user_saved_cities' : 'user_city_visits';
    const key = action === 'save' ? 'saved' : 'visited';
    const alreadySet = (action === 'save' ? savedCityIds : visitedCityIds).has(city.id);
    const operation = {userId,cityId:city.id,action};
    cityPendingRef.current = operation;
    setCityPending(operation);
    setCityActionError(null);
    try {
      // ON CONFLICT DO NOTHING prevents duplicate records and preserves existing visit timestamps.
      const result = alreadySet
        ? await client.from(table).delete().eq('user_id',userId).eq('city_id',city.id)
        : await client.from(table).upsert({user_id:userId,city_id:city.id},{onConflict:'user_id,city_id',ignoreDuplicates:true});
      if (result.error) throw result.error;
      if (currentUserIdRef.current !== userId) return;
      setCityMembership((current) => {
        if (!current || current.userId !== userId) return current;
        const records = current[key];
        return {...current,[key]:alreadySet ? records.filter((item) => item.id !== city.id)
          : records.some((item) => item.id === city.id) ? records : [city,...records]};
      });
    } catch (error) {
      if (currentUserIdRef.current !== userId) return;
      const message = error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
        ? error.message : 'Could not update your city. Please try again.';
      setCityActionError({userId,cityId:city.id,message});
    } finally {
      if (cityPendingRef.current === operation) {
        cityPendingRef.current = null;
        setCityPending(null);
      }
      if (currentUserIdRef.current === userId) {
        cityMembershipVersion.current += 1;
        setCityMembershipLoading(true);
        setCityMembershipRefresh((value) => value + 1);
      }
    }
  }

  async function confirmCityAchievement(city:CityIdentity) {
    if (!supabase || !currentUserId || currentUserIdRef.current!==currentUserId || !cityMembershipReady
        || cityMembershipLoading || cityLoadError || cityPendingRef.current || cityAchievementMap.has(city.id)
        || !savedListReady || listsLoading || listsError || completingActivity || catalogueLoading || catalogueError
        || !officialCityProgress(allActivities,city.id,collectionCompletedIds).ready) return;
    const userId=currentUserId;
    const client=supabase;
    const operation={userId,cityId:city.id,action:'complete' as const};
    cityPendingRef.current=operation;setCityPending(operation);setCityActionError(null);
    try {
      const result=await client.rpc('confirm_city_completion',{p_city_id:city.id});
      if(result.error)throw result.error;
      if(!result.data?.success)throw new Error('The database did not confirm the city achievement.');
      const record=parseCityAchievement(city,result.data);
      if(currentUserIdRef.current!==userId)return;
      setCityMembership((current)=>current?.userId===userId?{...current,achievements:
        [record,...current.achievements.filter((entry)=>entry.city.id!==city.id)]}:current);
    }catch(error){
      if(currentUserIdRef.current===userId)setCityActionError({userId,cityId:city.id,
        message:error && typeof error==='object' && 'message' in error && typeof error.message==='string'?error.message:'Could not confirm your city achievement.'});
    }finally{
      if(cityPendingRef.current===operation){cityPendingRef.current=null;setCityPending(null);}
      if(currentUserIdRef.current===userId){
        cityMembershipVersion.current+=1;setCityMembershipLoading(true);setCityMembershipRefresh((value)=>value+1);
        // Reload the current official list and completions if another device/editor changed them.
        setCatalogueLoading(true);setCatalogueRefresh((value)=>value+1);
        savedListVersion.current+=1;setListsLoading(true);setSavedListRefresh((value)=>value+1);
      }
    }
  }

  function renderCityLoadError() {
    return cityLoadError && !cityMembershipLoading ? <View style={s.catalogueStatus}>
      <Text style={s.catalogueError}>Could not load your saved, visited and completed cities.</Text>
      <TouchableOpacity onPress={() => setCityMembershipRefresh((value) => value + 1)}><Text style={s.seeAll}>Try again</Text></TouchableOpacity>
    </View> : null;
  }

  function renderCityError(city: CityIdentity) {
    return cityActionError?.userId === currentUserId && cityActionError?.cityId === city.id
      ? <Text style={s.catalogueError} accessibilityRole="alert">{cityActionError.message}</Text> : null;
  }

  // Serialize taps, use the member's existing default list, and only update the UI after the write succeeds.
  async function toggleSavedActivity(activity: Activity, fromDetail = false) {
    if (!supabase || !currentUserId || !savedListReady || listsLoading || listsError || bucketPendingRef.current || completingActivity) return;
    const client = supabase;
    const userId = currentUserId;
    const wasSaved = savedActivityIds.has(activity.id);
    if (!wasSaved && (activity.publicationStatus !== 'published' || savedCompletionIds.includes(activity.id))) return;
    const operation = { userId, activityId: activity.id };
    bucketPendingRef.current = operation;
    setBucketPending(operation);
    setBucketError(null);
    if (fromDetail) setSaveMessage('');
    else if (tab === 'Explore') setAlleyAutoScroll(false);
    try {
      let { data: list, error: listError } = await client
        .from('user_lists').select('id').eq('user_id', userId).eq('is_default', true).maybeSingle();
      if (listError) throw listError;
      if (currentUserIdRef.current !== userId) return;
      if (!list && !wasSaved) {
        const created = await client.from('user_lists')
          .insert({ user_id: userId, name: 'My Bucket List', is_default: true }).select('id').single();
        if (created.error) throw created.error;
        list = created.data;
      }
      if (currentUserIdRef.current !== userId) return;
      if (wasSaved) {
        if (list) {
          const removed = await client.from('list_activities').delete().eq('list_id', list.id).eq('activity_id', activity.id);
          if (removed.error) throw removed.error;
        }
      } else if (list) {
        const saved = await client.from('list_activities')
          .upsert({ list_id: list.id, activity_id: activity.id }, { onConflict: 'list_id,activity_id', ignoreDuplicates: true });
        if (saved.error) throw saved.error;
      } else {
        throw new Error('Could not open your default list.');
      }
      if (currentUserIdRef.current !== userId) return;
      setSavedActivities((current) => wasSaved ? current.filter((item) => item.id !== activity.id)
        : current.some((item) => item.id === activity.id) ? current : [activity, ...current]);
      if (fromDetail) setSaveMessage(wasSaved ? 'Removed from My Lists.' : 'Saved to My Lists!');
    } catch (error) {
      if (currentUserIdRef.current !== userId) return;
      const message = error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
        ? error.message : 'Could not update My Ideas. Please try again.';
      if (fromDetail) setSaveMessage(message);
      else setBucketError({ userId, activityId: activity.id, message });
    } finally {
      if (bucketPendingRef.current === operation) {
        bucketPendingRef.current = null;
        setBucketPending(null);
      }
      if (currentUserIdRef.current === userId) {
        savedListVersion.current += 1;
        setListsLoading(true);
        setSavedListRefresh((value) => value + 1);
      }
    }
  }

  function renderBucketButton(activity: Activity) {
    const saved = savedActivityIds.has(activity.id);
    const completed = savedListReady && !saved && savedCompletionIds.includes(activity.id);
    const pending = bucketPending !== null && bucketPending.userId === currentUserId && bucketPending.activityId === activity.id;
    const disabled = !savedListReady || listsLoading || !!listsError || !!bucketPending || completingActivity || completed;
    return <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={completed ? `${activity.title} is completed` : saved ? `Remove ${activity.title} from My Ideas` : `Save ${activity.title} to My Ideas`}
      accessibilityState={{ selected: saved, disabled, busy: pending }}
      onPress={() => void toggleSavedActivity(activity)}
      disabled={disabled}
      style={[s.bucketButton, saved && s.bucketButtonSaved, disabled && !saved && s.bucketButtonDisabled]}
    >
      {pending ? <ActivityIndicator size="small" color="#A97919" /> : completed ? <Text style={s.bucketCompleted}>✓</Text> : renderBucketGlyph(saved)}
    </TouchableOpacity>;
  }

  function renderBucketGlyph(saved: boolean) {
    return <View style={s.bucketIcon}>
      <View style={[s.bucketHandle,saved && s.bucketHandleSaved]} />
      <View style={[s.bucketBody,saved && s.bucketBodySaved]} />
    </View>;
  }

  function renderCityBucket(city: CityIdentity) {
    const saved = savedCityIds.has(city.id);
    const pending = cityPending?.userId === currentUserId && cityPending?.cityId === city.id && cityPending?.action === 'save';
    return <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={saved ? `Remove city ${city.name} from My Ideas` : `Save city ${city.name} to My Ideas`}
      accessibilityState={{selected:saved,disabled:cityActionsDisabled,busy:pending}}
      disabled={cityActionsDisabled}
      onPress={() => void toggleCityMembership(city,'save')}
      style={[s.bucketButton,saved && s.bucketButtonSaved,cityActionsDisabled && !saved && s.bucketButtonDisabled]}
    >
      {pending ? <ActivityIndicator size="small" color="#A97919" /> : renderBucketGlyph(saved)}
    </TouchableOpacity>;
  }

  function renderCityActions(city: CityIdentity) {
    const saved = savedCityIds.has(city.id);
    const visited = visitedCityIds.has(city.id);
    const saving = cityPending?.userId === currentUserId && cityPending?.cityId === city.id && cityPending?.action === 'save';
    const visiting = cityPending?.userId === currentUserId && cityPending?.cityId === city.id && cityPending?.action === 'visit';
    return <>
      {renderCityLoadError()}
      <View style={[s.cityActionsRow,windowWidth<400 && {flexDirection:'column'}]}>
        <TouchableOpacity
          style={[s.cityAction,saved && s.citySaveSelected,cityActionsDisabled && s.cityActionDisabled]}
          accessibilityRole="button" accessibilityState={{selected:saved,disabled:cityActionsDisabled,busy:saving}}
          accessibilityLabel={saved ? `Remove ${city.name} from saved cities` : `Save ${city.name} to My Ideas`}
          disabled={cityActionsDisabled} onPress={() => void toggleCityMembership(city,'save')}>
          {saving ? <ActivityIndicator size="small" color="#A97919" /> : renderBucketGlyph(saved)}
          <View style={{flex:1,minWidth:0}}>
            <Text style={s.cityActionTitle}>{saved ? 'City saved' : 'Save city'}</Text>
            <Text style={s.cityActionHint}>{saved ? 'Tap to remove' : 'Add to My Ideas'}</Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity
          style={[s.cityAction,visited && s.cityVisitSelected,cityActionsDisabled && s.cityActionDisabled]}
          accessibilityRole="button" accessibilityState={{selected:visited,disabled:cityActionsDisabled,busy:visiting}}
          accessibilityLabel={visited ? `Undo visited status for ${city.name}` : `Mark ${city.name} as visited`}
          disabled={cityActionsDisabled} onPress={() => void toggleCityMembership(city,'visit')}>
          {visiting ? <ActivityIndicator size="small" color="#397454" /> : <View style={[s.cityVisitIcon,visited&&s.cityVisitIconSelected]}><Text style={[s.cityVisitIconText,visited&&s.cityVisitIconTextSelected]}>{visited ? '✓' : '⌖'}</Text></View>}
          <View style={{flex:1,minWidth:0}}>
            <Text style={s.cityActionTitle}>{visited ? 'Visited' : 'Mark as visited'}</Text>
            <Text style={s.cityActionHint}>{visited ? 'Tap to undo' : 'Record your visit'}</Text>
          </View>
        </TouchableOpacity>
      </View>
      {!cityMembershipReady && !cityLoadError && <Text style={s.sub}>Loading your city status…</Text>}
      {renderOfficialCityProgress(city)}
      {renderCityError(city)}
    </>;
  }

  function renderOfficialCityProgress(city:CityIdentity) {
    const snapshot=cityAchievementMap.get(city.id);
    const progress=officialCityProgress(allActivities,city.id,collectionCompletedIds);
    const ready=savedListReady && !listsLoading && !listsError && !catalogueLoading && !catalogueError;
    const confirming=cityPending?.userId===currentUserId && cityPending?.cityId===city.id && cityPending?.action==='complete';
    const disabled=cityActionsDisabled || !ready || completingActivity;
    return <View style={[s.collectionProgress,{marginTop:16}]}>
      <Text style={s.activityTitle}>Official city list</Text>
      {!!snapshot && <>
        <Text style={s.collectionEarned}>✓ City completed! · {snapshot.completedItemCount} official experiences when earned</Text>
        <Text style={s.sub}>Earned {new Date(snapshot.completedAt).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'})}. Your achievement stays with you even if the list changes.</Text>
      </>}
      {!ready ? <Text style={s.sub}>{listsError || catalogueError ? 'Progress unavailable. Try again.' : 'Updating your progress…'}</Text> :
        progress.total===0 ? <Text style={s.sub}>No official experiences yet.</Text> : <>
          <Text style={s.collectionProgressText}>{progress.done} of {progress.total} official experiences completed · {progress.percent}%</Text>
          <View style={s.collectionProgressTrack}><View style={[s.collectionProgressFill,{width:(progress.percent+'%') as `${number}%`}]} /></View>
          {!snapshot && progress.ready && <TouchableOpacity style={[s.cta,{marginTop:12},disabled && s.disabled]} accessibilityRole="button"
            accessibilityState={{disabled,busy:confirming}} disabled={disabled} onPress={()=>void confirmCityAchievement(city)}>
            <Text style={s.ctaText}>{confirming?'Confirming…':'✓ Confirm city completion'}</Text>
          </TouchableOpacity>}
        </>}
    </View>;
  }

  function saveIdeaOrder(ids:string[]|null) {
    const userId=currentUserId;
    if(!userId || currentUserIdRef.current!==userId || savedIdeaOrderRef.current?.userId!==userId)return;
    try{
      const key=savedIdeaOrderKey(userId);
      if(ids===null)localStorage.removeItem(key);
      else localStorage.setItem(key,JSON.stringify(ids));
      const record={userId,ids};
      savedIdeaOrderRef.current=record;setSavedIdeaOrder(record);setSavedIdeaOrderError('');
    }catch{setSavedIdeaOrderError('Could not save your custom order on this device. Your saved experiences are unchanged.');}
  }

  function reorderSavedExperience(groupKey:string,activityId:string,direction:-1|1) {
    const record=savedIdeaOrderRef.current;
    if(!currentUserId || currentUserIdRef.current!==currentUserId || record?.userId!==currentUserId ||
       !reorderingSavedIdeas || !savedListReady || listsLoading || listsError || bucketPendingRef.current || completingActivity)return;
    const next=moveSavedIdea(savedActivities,savedListGrouping,record.ids,groupKey,activityId,direction);
    if(next)saveIdeaOrder(next);
  }

  function saveIdeasSectionOrder(sections:IdeasSection[],reset=false) {
    const userId=currentUserId;
    if(!userId||currentUserIdRef.current!==userId||ideasSectionOrderRef.current?.userId!==userId)return;
    try{
      const key=ideasSectionOrderKey(userId);
      if(reset)localStorage.removeItem(key);
      else localStorage.setItem(key,JSON.stringify(sections));
      const record={userId,sections};
      ideasSectionOrderRef.current=record;setIdeasSectionOrder(record);setIdeasSectionOrderError('');
    }catch{setIdeasSectionOrderError('Could not save your section order on this device. Your layout is unchanged.');}
  }

  function reorderIdeasSection(source:IdeasSection,target:IdeasSection) {
    const record=ideasSectionOrderRef.current;
    if(!customizingIdeaSections||!currentUserId||currentUserIdRef.current!==currentUserId||record?.userId!==currentUserId)return;
    const next=moveIdeasSection(record.sections,source,target);
    if(next)saveIdeasSectionOrder(next);
  }

  function ideasDragEnabled(item:IdeasDragItem) {
    if(Platform.OS!=='web'||!currentUserId||currentUserIdRef.current!==currentUserId||item.userId!==currentUserId)return false;
    return item.kind==='section'?customizingIdeaSections&&ideasSectionOrderReady:
      !customizingIdeaSections&&reorderingSavedIdeas&&savedIdeaOrderReady&&savedListReady&&!listsLoading&&!listsError&&!bucketPendingRef.current&&!completingActivity&&item.grouping===savedListGrouping;
  }

  function clearIdeasDrag() {
    ideasDragRef.current=null;setIdeasDragSource(null);setIdeasDragHover(null);
  }

  function dropIdeasItem(target:IdeasDragItem) {
    const source=ideasDragRef.current;
    clearIdeasDrag();
    if(!source||!ideasDragEnabled(target)||!canDropIdeasItem(source,target,currentUserId))return;
    if(source.kind==='section'&&target.kind==='section'){reorderIdeasSection(source.section,target.section);return;}
    if(source.kind==='experience'&&target.kind==='experience'){
      const record=savedIdeaOrderRef.current;
      if(!record||record.userId!==currentUserId)return;
      const next=moveSavedIdeaTo(savedActivities,savedListGrouping,record.ids,target.groupKey,source.activityId,target.activityId);
      if(next)saveIdeaOrder(next);
    }
  }

  function renderIdeasDragHandle(item:IdeasDragItem) {
    if(!ideasDragEnabled(item))return null;
    const key=ideasDragKey(item);
    return React.createElement('div' as any,{
      draggable:true,title:'Click and drag to reorder','aria-hidden':true,
      onDragStart:(event:any)=>{
        if(!ideasDragEnabled(item)){event.preventDefault();return;}
        event.stopPropagation();
        event.dataTransfer.setData('application/x-stc-ideas-order','move');
        event.dataTransfer.effectAllowed='move';
        ideasDragRef.current=item;setIdeasDragSource(key);setIdeasDragHover(null);
      },
      onDragEnd:clearIdeasDrag,
      style:{cursor:ideasDragSource===key?'grabbing':'grab',userSelect:'none',padding:'10px 7px',color:'#174B65',fontSize:23,lineHeight:1,flexShrink:0}
    },'⠿');
  }

  function renderIdeasDropTarget(item:IdeasDragItem,content:React.ReactNode) {
    const key=ideasDragKey(item);
    if(!ideasDragEnabled(item))return <React.Fragment key={key}>{content}</React.Fragment>;
    return React.createElement('div' as any,{
      key,
      onDragOver:(event:any)=>{
        if(!ideasDragEnabled(item)||!canDropIdeasItem(ideasDragRef.current,item,currentUserId))return;
        event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect='move';
        setIdeasDragHover((current)=>current===key?current:key);
      },
      onDragLeave:(event:any)=>{
        if(event.relatedTarget?.nodeType && event.currentTarget.contains(event.relatedTarget))return;
        setIdeasDragHover((current)=>current===key?null:current);
      },
      onDrop:(event:any)=>{
        if(!ideasDragRef.current)return;
        event.preventDefault();event.stopPropagation();dropIdeasItem(item);
      },
      style:{borderRadius:12,outline:ideasDragHover===key?'2px solid #397454':'none',outlineOffset:-2,
        opacity:ideasDragSource===key?0.6:1}
    },content);
  }

  function renderSavedIdeaMoveButton(groupKey:string,activity:Activity,direction:-1|1,disabled:boolean) {
    return <TouchableOpacity style={[s.ideaMoveButton,disabled && s.disabled]} accessibilityRole="button"
      accessibilityLabel={`Move ${activity.title} ${direction===-1?'up':'down'}`} accessibilityState={{disabled}}
      disabled={disabled} onPress={()=>reorderSavedExperience(groupKey,activity.id,direction)}>
      <Text style={s.ideaMoveText}>{direction===-1?'↑':'↓'}</Text>
    </TouchableOpacity>;
  }

  function renderSavedIdeasExperiences() {
    return <View style={s.myListCitiesSection}>
            {renderIdeasSectionHeader('experiences','Saved experiences',savedListReady && !listsError ? savedActivities.length+' saved' : '')}
            {!collapsedIdeasSections.experiences && <>
            <View style={s.myListControls}>
              <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8,marginBottom:10}}>
                <Text style={[s.myListControlTitle,{marginBottom:0,flex:1}]}>ORGANISE YOUR ADVENTURES</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityState={{selected:reorderingSavedIdeas}} 
                  style={[s.myListChip,reorderingSavedIdeas && s.myListChipActive,(!reorderingSavedIdeas && (!savedIdeaOrderReady || !savedListReady || listsLoading || !!listsError || savedActivities.length<2)) && s.disabled]}
                  disabled={!reorderingSavedIdeas && (!savedIdeaOrderReady || !savedListReady || listsLoading || !!listsError || savedActivities.length<2)}
                  onPress={()=>setReorderingSavedIdeas((value)=>!value)}>
                  <Text style={[s.myListChipText,reorderingSavedIdeas && s.myListChipTextActive]}>{reorderingSavedIdeas?'Done':'Reorder'}</Text>
                </TouchableOpacity>
              </View>
              <View style={s.myListChipRow}>
                {([['continent','Continent'],['country','Country'],['interest','Interest'],['all','All items']] as [SavedListGrouping,string][]).map(([value,label]) => <TouchableOpacity key={value} style={[s.myListChip, savedListGrouping === value && s.myListChipActive]} onPress={() => { setSavedListGrouping(value); setExpandedSavedGroups({}); }}><Text style={[s.myListChipText, savedListGrouping === value && s.myListChipTextActive]}>{label}</Text></TouchableOpacity>)}
                <View style={[s.myListChip, s.myListChipDisabled]}><Text style={s.myListChipDisabledText}>Distance · soon</Text></View>
              </View>
              {savedListGrouping !== 'all' && <Text style={s.myListPrivacyNote}>Distance sorting will be available when you choose an optional, private home city. No location tracking required.</Text>}
              {reorderingSavedIdeas && <>
                <Text style={s.sub}>{Platform.OS==='web'?'Drag the grip or use the arrows to move experiences within a group.':'Use the arrows to move experiences within a group.'} Choose All items to arrange your whole list. Order is saved on this device.</Text>
                {customSavedIdeaIds!==null && <TouchableOpacity accessibilityRole="button" style={{alignSelf:'flex-start',paddingVertical:10}}
                  onPress={()=>saveIdeaOrder(null)}><Text style={s.seeAll}>Reset to default order</Text></TouchableOpacity>}
              </>}
              {!!savedIdeaOrderError && <Text style={s.catalogueError}>{savedIdeaOrderError}</Text>}
            </View>
            {(!savedListReady && !listsError) || listsLoading ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Loading your list…</Text></View> : listsError ? <Text style={s.catalogueError}>{listsError}</Text> : savedActivities.length === 0 ? <View style={s.empty}>
              <Text style={{fontSize:52, marginBottom:16}}>🧳</Text>
              <Text style={s.emptyText}>No individual experiences saved yet. Explore a city and save an experience.</Text>
              <TouchableOpacity style={s.cta} onPress={() => { setTab('Explore'); setScreen('home'); }}><Text style={s.ctaText}>Discover experiences  →</Text></TouchableOpacity>
            </View> : savedListGroups.map((group) => <View key={group.key} style={s.myListGroup}>
              <TouchableOpacity style={s.myListGroupHeader} accessibilityRole="button" accessibilityState={{expanded:expandedSavedGroups[group.key]!==false}} onPress={() => setExpandedSavedGroups((current) => ({ ...current, [group.key]: current[group.key] === false ? true : false }))}>
                <View style={{flex:1}}><Text style={s.myListGroupTitle}>{group.label}</Text><Text style={s.myListGroupCount}>{group.items.length} {group.items.length === 1 ? 'experience' : 'experiences'}</Text></View>
                <Text style={s.myListGroupChevron}>{expandedSavedGroups[group.key] === false ? '+' : '−'}</Text>
              </TouchableOpacity>
              {expandedSavedGroups[group.key] !== false && group.items.map((activity,index)=>{
                const dragItem:IdeasDragItem={kind:'experience',userId:currentUserId??'',grouping:savedListGrouping,groupKey:group.key,activityId:activity.id};
                return renderIdeasDropTarget(dragItem,<View style={s.myListActivity}>
                {renderIdeasDragHandle(dragItem)}
                <TouchableOpacity style={s.activityDetailLink} accessibilityRole="button" onPress={() => { setActivityCityReturnId(null); setActivityCollectionReturnId(null); setSelectedActivity(activity); setSaveMessage('Saved to My Lists!'); setTab('Explore'); setScreen('activity'); }}>
                  <View style={s.myListActivityIcon}><Text style={{fontSize:22}}>♡</Text></View>
                  <View style={{flex:1,paddingHorizontal:12}}><Text style={s.tag}>{(activity.category || 'EXPERIENCE').toUpperCase()}</Text><Text style={s.activityTitle}>{activity.title}</Text><Text style={s.sub}>{activity.cityName} · {activity.country}</Text>{renderPublicRatingSummary(activity)}{activity.publicationStatus==='archived'&&<Text style={s.sub}>Archived · No longer available</Text>}</View>
                  {!reorderingSavedIdeas && <Text style={s.plus}>›</Text>}
                </TouchableOpacity>
                {reorderingSavedIdeas && <View style={{flexDirection:'row',gap:4}}>
                  {renderSavedIdeaMoveButton(group.key,activity,-1,index===0 || !savedIdeaOrderReady || !!bucketPending || completingActivity)}
                  {renderSavedIdeaMoveButton(group.key,activity,1,index===group.items.length-1 || !savedIdeaOrderReady || !!bucketPending || completingActivity)}
                </View>}
              </View>);
              })}
            </View>)}
            </>}
            </View>;
  }

  function renderIdeasSectionCustomization() {
    const custom=orderedIdeasSections.some((section,index)=>section!==defaultIdeasSections[index]);
    return <View style={s.ideasLayoutTools}>
      <View style={{flexDirection:'row',alignItems:'center',justifyContent:customizingIdeaSections?'space-between':'flex-end',gap:8}}>
        {customizingIdeaSections && <Text style={s.sub}>Arrange your My Ideas sections</Text>}
        <TouchableOpacity accessibilityRole="button" accessibilityState={{selected:customizingIdeaSections,disabled:!ideasSectionOrderReady}}
          disabled={!ideasSectionOrderReady} style={[s.myListChip,customizingIdeaSections&&s.myListChipActive,!ideasSectionOrderReady&&s.disabled]}
          onPress={()=>{clearIdeasDrag();setCustomizingIdeaSections((current)=>!current);setReorderingSavedIdeas(false);}}>
          <Text style={[s.myListChipText,customizingIdeaSections&&s.myListChipTextActive]}>{customizingIdeaSections?'Done':'Customize sections'}</Text>
        </TouchableOpacity>
      </View>
      {customizingIdeaSections && <>
        <Text style={s.sub}>{Platform.OS==='web'?'Drag the grips or use the arrows to arrange your sections.':'Use the arrows to arrange your sections.'} Order is saved on this device.</Text>
        {orderedIdeasSections.map((section,index)=>{
          const dragItem:IdeasDragItem={kind:'section',section,userId:currentUserId??''};
          return renderIdeasDropTarget(dragItem,<View style={s.ideasLayoutRow}>
            {renderIdeasDragHandle(dragItem)}
            <Text style={[s.activityTitle,{flex:1,minWidth:0}]}>{ideasSectionLabels[section]}</Text>
            {([-1,1] as const).map((direction)=>{
              const target=orderedIdeasSections[index+direction];const disabled=!target||!ideasSectionOrderReady;
              return <TouchableOpacity key={direction} style={[s.ideaMoveButton,disabled&&s.disabled]} accessibilityRole="button"
                accessibilityLabel={`Move ${ideasSectionLabels[section]} ${direction===-1?'up':'down'}`} accessibilityState={{disabled}}
                disabled={disabled} onPress={()=>{if(target)reorderIdeasSection(section,target);}}>
                <Text style={s.ideaMoveText}>{direction===-1?'↑':'↓'}</Text>
              </TouchableOpacity>;
            })}
          </View>);
        })}
        {custom&&<TouchableOpacity accessibilityRole="button" style={{alignSelf:'flex-start',paddingVertical:6}}
          onPress={()=>saveIdeasSectionOrder([...defaultIdeasSections],true)}><Text style={s.seeAll}>Reset section order</Text></TouchableOpacity>}
      </>}
      {!!ideasSectionOrderError && <Text style={s.catalogueError}>{ideasSectionOrderError}</Text>}
    </View>;
  }

  function closeSubmissionScreen() {
    closeLifecycleReview();setManageGeography(false);setManageCityOrder(false);setAdministrationOwner(null);setScopedExperiencesOpen(false);setScopedNominationsOpen(false);setScopedNominationFocus(null);scopedSubmissionVisit.current++;setScopedSubmissionsOpen(false);setScopedSubmissionData(null);setScopedSubmissionFocus(null);
    setNominationFocus(null);
    suggestionVisitRef.current++;
    setSubmissionScreenOwner(null);setMemberSubmissionData(null);setMemberSubmissionLoading(false);setMemberSubmissionLoadError('');
    setSuggestionEditor(null);setSubmissionManagement(null);setShowDismissedSubmissions(false);setSuggestionError('');setSuggestionFeedback('');setSuggestionCitySearch('');
    setSubmissionNotificationFocus((current)=>current?.scope==='member'?null:current);
  }

  function openSubmissionScreen(cityId?:string,focusId?:string,nominationId?:string) {
    if(!currentUserId||currentUserIdRef.current!==currentUserId||suggestionPendingRef.current)return;
    closeSubmissionScreen();
    setShowAccountMenu(false);setAdminScreenOwner(null);setMessagesScreen(false);setNotificationScreen(false);setSettingsScreen(false);
    setMemberSubmissionLoading(true);setSubmissionScreenOwner(currentUserId);
    if(focusId)setSubmissionNotificationFocus({userId:currentUserId,submissionId:focusId,scope:'member'});
    if(nominationId)setNominationFocus({userId:currentUserId,id:nominationId,scope:'member'});
    if(cityId)setSuggestionEditor({userId:currentUserId,original:null,values:emptyProposal(cityId)});
    setMemberSubmissionRefresh((value)=>value+1);
    setCatalogueRefresh((value)=>value+1);
  }

  function openSuggestionEditor(row?:AdminSubmissionRow) {
    if(!currentUserId||memberSubmissionData?.userId!==currentUserId||suggestionPendingRef.current||
      (row&&!canEditSuggestion(row,currentUserId)))return;
    setSubmissionManagement(null);setSuggestionError('');setSuggestionFeedback('');setSuggestionCitySearch('');
    setSuggestionEditor({userId:currentUserId,original:row??null,values:{
      cityId:row?.city_id??'',title:row?.proposed_title??'',description:row?.proposed_description??'',websiteUrl:row?.proposed_website_url??'',
      category:row?.proposed_category??'',address:row?.proposed_address??'',estimatedMinutes:row?.proposed_estimated_minutes==null?'':String(row.proposed_estimated_minutes)
    }});
  }

  function editSuggestionField<K extends keyof SuggestionValues>(field:K,value:SuggestionValues[K]) {
    if(suggestionPendingRef.current)return;
    setSuggestionEditor((current)=>current&&current.userId===currentUserId?{...current,values:{...current.values,[field]:value}}:current);
    setSuggestionError('');
  }

  async function confirmSuggestion() {
    const userId=currentUserId,client=supabase,editor=suggestionEditor,data=memberSubmissionData;
    if(!userId||!client||!submissionScreenActive||currentUserIdRef.current!==userId||!editor||editor.userId!==userId||data?.userId!==userId||suggestionPendingRef.current)return;
    const visit=suggestionVisitRef.current,operation={userId};suggestionPendingRef.current=operation;setSuggestionPending(operation);
    const stillCurrent=()=>currentUserIdRef.current===userId&&suggestionVisitRef.current===visit;
    setSuggestionError('');setSuggestionFeedback('');
    try{
      await saveMemberSuggestion(client,editor,data.cities,stillCurrent);
      if(!stillCurrent())return;
      setSuggestionEditor(null);setSuggestionCitySearch('');setSuggestionFeedback(editor.original?'Updated and sent for review.':'Suggestion sent for review.');
      setMemberSubmissionLoading(true);setMemberSubmissionRefresh((value)=>value+1);
    }catch(error){
      if(stillCurrent())setSuggestionError(error&&typeof error==='object'&&'message' in error&&typeof error.message==='string'?error.message:'Could not send the suggestion.');
    }finally{
      if(suggestionPendingRef.current===operation){suggestionPendingRef.current=null;setSuggestionPending(null);}
    }
  }

  function openSubmissionManagement(row:AdminSubmissionRow,action:SubmissionManagementAction) {
    if(!currentUserId||currentUserIdRef.current!==currentUserId||!submissionScreenActive||memberSubmissionData?.userId!==currentUserId||
      suggestionPendingRef.current||!memberSubmissionActions(row,currentUserId).includes(action))return;
    setSuggestionError('');setSuggestionFeedback('');
    setSubmissionManagement({userId:currentUserId,row,action});
  }

  async function confirmSubmissionManagement() {
    const userId=currentUserId,client=supabase,management=submissionManagement,data=memberSubmissionData;
    if(!userId||!client||!submissionScreenActive||currentUserIdRef.current!==userId||!management||
      management.userId!==userId||data?.userId!==userId||suggestionPendingRef.current)return;
    const fresh=data.rows.find((row)=>row.id===management.row.id);
    if(!fresh||fresh.updated_at!==management.row.updated_at||!memberSubmissionActions(fresh,userId).includes(management.action)){
      setSubmissionManagement(null);setSuggestionError('This submission has changed. Refresh before managing it.');return;
    }
    const visit=suggestionVisitRef.current,operation={userId};
    suggestionPendingRef.current=operation;setSuggestionPending(operation);
    const stillCurrent=()=>currentUserIdRef.current===userId&&suggestionVisitRef.current===visit&&suggestionPendingRef.current===operation;
    setSuggestionError('');setSuggestionFeedback('');
    try{
      await manageOwnSubmission(fresh,userId,management.action,stillCurrent,(name,args)=>client.rpc(name,args));
      if(!stillCurrent())return;
      setSubmissionManagement(null);setSuggestionFeedback(managementFeedback[management.action]);
      if(management.action==='dismiss')setSubmissionNotificationFocus((current)=>
        current?.scope==='member'&&current.userId===userId&&current.submissionId===fresh.id?null:current);
      setMemberSubmissionLoading(true);setMemberSubmissionRefresh((value)=>value+1);
    }catch(error){
      if(stillCurrent())setSuggestionError(error&&typeof error==='object'&&'message' in error&&typeof error.message==='string'?error.message:'Could not manage the submission. Refresh before trying again.');
    }finally{
      if(suggestionPendingRef.current===operation){suggestionPendingRef.current=null;setSuggestionPending(null);}
    }
  }

  function openAdminDraftFromSubmissions() {
    if(!catalogueAdminAllowed||!currentUserId||currentUserIdRef.current!==currentUserId||suggestionPendingRef.current||adminDraftPendingRef.current)return;
    openCatalogueAdmin();
    setAdminView('experiences');setAdminFilter('draft');setAdminCityFilter('');setAdminSearch('');
    setAdminDraftEditor({userId:currentUserId,original:null,values:emptyProposal()});
  }

  function renderSuggestionEditor(editor:SuggestionEditor,data:MemberSubmissionData) {
    const values=editor.values,selected=data.cities.find((city)=>city.id===values.cityId);
    const disabled=!!suggestionPending,busy=suggestionPending?.userId===currentUserId;
    const query=suggestionCitySearch.trim().toLowerCase();
    const matches=data.cities.filter((city)=>(city.name+' '+city.country).toLowerCase().includes(query));
    const possibleMatches=!catalogueLoading&&!catalogueError?findProposalMatches(values,publishedActivities,'public'):[];
    return <View style={s.adminRecord}>
      <Text style={s.sectionTitle}>{editor.original?'Revise suggestion':'Suggest an experience'}</Text>
      <Text style={s.sub}>Suggest a real experience in an existing city. Add as much detail as you like, or just a title and city. Your submission and review feedback stay private to you and catalogue administrators until a separate publication decision.</Text>
      {catalogueAdminAllowed&&<Text style={s.sub}>As an administrator, use Create catalogue draft from My submissions for editorial entries. Member suggestions require another administrator's review.</Text>}
      {!!editor.original?.review_notes&&<View style={s.questComposer}><Text style={s.activityTitle}>Administrator feedback</Text><Text style={s.profileCopy}>{editor.original.review_notes}</Text></View>}
      <Text style={s.memoryFieldLabel}>City (required)</Text>
      <Text style={s.activityTitle}>{selected?selected.name+' · '+selected.country:'Choose a city'}</Text>
      <TextInput style={s.input} value={suggestionCitySearch} editable={!disabled} onChangeText={setSuggestionCitySearch} placeholder="Search cities or countries" accessibilityLabel="Search cities for suggestion"/>
      <View style={s.myListChipRow}>
        {matches.slice(0,40).map((city)=><TouchableOpacity key={city.id} accessibilityRole="button" accessibilityState={{selected:values.cityId===city.id,disabled}}
          disabled={disabled} onPress={()=>editSuggestionField('cityId',city.id)} style={[s.myListChip,values.cityId===city.id&&s.myListChipActive]}>
          <Text style={[s.myListChipText,values.cityId===city.id&&s.myListChipTextActive]}>{city.name} · {city.country}</Text></TouchableOpacity>)}
      </View>
      {matches.length===0&&<Text style={s.sub}>No matching catalogue cities.</Text>}
      {matches.length>40&&<Text style={s.sub}>Refine your search to see more cities.</Text>}
      <Text style={s.memoryFieldLabel}>Experience title (required)</Text>
      <TextInput style={s.input} value={values.title} maxLength={160} editable={!disabled} accessibilityLabel="Suggested experience title"
        placeholder="What should fellow explorers try?" onChangeText={(value)=>editSuggestionField('title',value)}/>
      <Text style={s.memoryFieldLabel}>Description (optional)</Text>
      <TextInput style={[s.input,s.storyInput]} value={values.description} maxLength={4000} multiline editable={!disabled} accessibilityLabel="Suggestion description"
        placeholder="What makes this experience worth discovering?" onChangeText={(value)=>editSuggestionField('description',value)}/>
      <Text style={s.memoryFieldLabel}>Official website (optional)</Text>
      <TextInput style={s.input} value={values.websiteUrl} maxLength={1000} autoCapitalize="none" autoCorrect={false} keyboardType="url"
        editable={!disabled} accessibilityLabel="Suggestion website" placeholder="https://" onChangeText={(value)=>editSuggestionField('websiteUrl',value)}/>
      <Text style={s.memoryFieldLabel}>Category (optional)</Text>
      <View style={s.myListChipRow}>
        {['',...catalogueDraftCategories].map((category)=><TouchableOpacity key={category||'none'} accessibilityRole="button"
          accessibilityState={{selected:values.category===category,disabled}} disabled={disabled}
          style={[s.myListChip,values.category===category&&s.myListChipActive]} onPress={()=>editSuggestionField('category',category)}>
          <Text style={[s.myListChipText,values.category===category&&s.myListChipTextActive]}>{category||'Not specified'}</Text>
        </TouchableOpacity>)}
      </View>
      {!!values.category&&!catalogueDraftCategories.includes(values.category)&&<Text style={s.sub}>Previous category: {values.category}. Choose a current category or Not specified.</Text>}
      <Text style={s.memoryFieldLabel}>Address (optional)</Text>
      <TextInput style={s.input} value={values.address} maxLength={240} editable={!disabled} accessibilityLabel="Suggested experience address"
        placeholder="Street address or meeting point" onChangeText={(value)=>editSuggestionField('address',value)}/>
      <Text style={s.memoryFieldLabel}>Estimated duration in minutes (optional)</Text>
      <TextInput style={s.input} value={values.estimatedMinutes} maxLength={5} keyboardType="number-pad" editable={!disabled}
        accessibilityLabel="Suggested experience duration in minutes" placeholder="e.g. 90" onChangeText={(value)=>editSuggestionField('estimatedMinutes',value)}/>
      {!!selected&&!!values.title.trim()&&(catalogueLoading||catalogueError?<Text style={s.sub}>Published match suggestions are {catalogueLoading?'loading':'temporarily unavailable'}. The administrator will still review your submission for duplicates.</Text>:
        possibleMatches.length>0&&<View style={s.questComposer}>
          <Text style={s.activityTitle}>Already in the catalogue?</Text>
          {possibleMatches.slice(0,6).map(({candidate,reasons})=><View key={candidate.id}>
            <Text style={s.activityTitle}>{candidate.title}</Text>
            <Text style={s.sub}>{reasons.join(' · ')}</Text>
          </View>)}
          {possibleMatches.length>6&&<Text style={s.sub}>{possibleMatches.length-6} more possible matches.</Text>}
          <Text style={s.sub}>If this is the same experience, consider saving the existing one instead. Different experiences at the same location are welcome; your submission will still be reviewed.</Text>
        </View>)}
      {!!suggestionError&&<Text style={s.catalogueError} accessibilityRole="alert">{suggestionError}</Text>}
      <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled:disabled||!selected||!values.title.trim(),busy}}
        style={[s.cta,(disabled||!selected||!values.title.trim())&&s.disabled]} disabled={disabled||!selected||!values.title.trim()} onPress={()=>void confirmSuggestion()}>
        <Text style={s.ctaText}>{busy?'Sending…':editor.original?'Send updated suggestion':'Submit for review'}</Text></TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" disabled={busy} style={[s.secondaryButton,busy&&s.disabled]}
        onPress={()=>{setSuggestionEditor(null);setSuggestionError('');setSuggestionCitySearch('');setMemberSubmissionRefresh((value)=>value+1);}}>
        <Text style={s.secondaryButtonText}>Cancel and return to submissions</Text></TouchableOpacity>
    </View>;
  }

  function renderMemberSubmissions() {
    const data=memberSubmissionData?.userId===currentUserId?memberSubmissionData:null;
    const editor=suggestionEditor?.userId===currentUserId?suggestionEditor:null;
    const busy=suggestionPending?.userId===currentUserId;
    const focusId=submissionNotificationFocus?.userId===currentUserId&&submissionNotificationFocus.scope==='member'?submissionNotificationFocus.submissionId:null;
    const management=submissionManagement?.userId===currentUserId?submissionManagement:null;
    const dismissedCount=data?.rows.filter((row)=>row.dismissed_at!==null).length??0;
    const visibleRows=data?visibleMemberSubmissions(data.rows,data.userId,showDismissedSubmissions,focusId):[];
    return <View style={s.listPage}>
      <TouchableOpacity accessibilityRole="button" disabled={busy} style={s.backLink} onPress={()=>{
        if(editor){setSuggestionEditor(null);setSuggestionError('');setSuggestionCitySearch('');}
        else if(management){setSubmissionManagement(null);setSuggestionError('');}
        else closeSubmissionScreen();
      }}><Text style={s.backText}>← {editor?'My submissions':management?'Cancel action':'Back'}</Text></TouchableOpacity>
      <View style={s.adminHero}><Text style={s.cityHeroTitle}>My submissions</Text><Text style={s.sub}>Help Scratch the City discover experiences worth sharing.</Text></View>
      {!!suggestionFeedback&&<Text style={s.cityStatusText} accessibilityRole="alert">{suggestionFeedback}</Text>}
      {memberSubmissionLoading?<View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F"/><Text style={s.sub}>Loading your submissions…</Text></View>:
        memberSubmissionLoadError?<View style={s.adminRecord}><Text style={s.catalogueError} accessibilityRole="alert">{memberSubmissionLoadError}</Text><TouchableOpacity style={s.secondaryButton} accessibilityRole="button" onPress={()=>setMemberSubmissionRefresh((value)=>value+1)}><Text style={s.secondaryButtonText}>Try again</Text></TouchableOpacity></View>:
        data?(editor?renderSuggestionEditor(editor,data):<>
          {catalogueAdminAllowed&&<View style={s.questComposer}>
            <Text style={s.activityTitle}>Adding an experience as an administrator?</Text>
            <Text style={s.sub}>Create a private catalogue draft directly. Member suggestions need independent review, even if you are an administrator.</Text>
            <TouchableOpacity accessibilityRole="button" disabled={!!suggestionPending||!!adminDraftPending} style={[s.secondaryButton,(!!suggestionPending||!!adminDraftPending)&&s.disabled]} onPress={openAdminDraftFromSubmissions}><Text style={s.secondaryButtonText}>Create catalogue draft →</Text></TouchableOpacity>
          </View>}
          {!!suggestionError&&!management&&<Text style={s.catalogueError} accessibilityRole="alert">{suggestionError}</Text>}
          <View style={s.questActions}>
            <TouchableOpacity accessibilityRole="button" disabled={!!suggestionPending} style={[s.cta,!!suggestionPending&&s.disabled]} onPress={()=>openSuggestionEditor()}><Text style={s.ctaText}>＋ Suggest an experience</Text></TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" disabled={!!suggestionPending} style={{padding:8,alignSelf:'center'}} onPress={()=>{setSubmissionManagement(null);setSuggestionError('');setMemberSubmissionLoading(true);setMemberSubmissionRefresh((value)=>value+1);setCatalogueRefresh((value)=>value+1);}}><Text style={s.seeAll}>Refresh</Text></TouchableOpacity>
          </View>
          {dismissedCount>0&&<TouchableOpacity accessibilityRole="button" accessibilityState={{expanded:showDismissedSubmissions,disabled:!!suggestionPending}} disabled={!!suggestionPending} style={[s.secondaryButton,!!suggestionPending&&s.disabled]} onPress={()=>{setSubmissionManagement(null);setSuggestionError('');setShowDismissedSubmissions((value)=>!value);}}><Text style={s.secondaryButtonText}>{showDismissedSubmissions?'Hide dismissed submissions':`Show dismissed (${dismissedCount})`}</Text></TouchableOpacity>}
          {focusId&&!data.rows.some((row)=>row.id===focusId)&&<Text style={s.sub}>This submission is no longer available.</Text>}
          {visibleRows.length===0?<View style={s.profileEmptyCard}><Text style={s.profileCopy}>{data.rows.length===0?"You haven't submitted any experiences yet.":'No visible submissions. Show dismissed to view your history.'}</Text></View>:
            prioritizeSubmission(visibleRows,focusId).map((row)=>{
              const city=data.cities.find((entry)=>entry.id===row.city_id);
              const published=row.status==='approved'?publishedActivities.find((a)=>a.id===row.resulting_activity_id):undefined;
              const approval=approvalMessage(row,published?.title),actions=memberSubmissionActions(row,data.userId);
              const selectedManagement=management?.row.id===row.id?management:null;
              return <View key={row.id} style={[s.adminRecord,row.id===focusId&&s.notificationTargetCard]}>
                {row.id===focusId&&<Text style={s.adminStatus}>Selected submission</Text>}
                <Text style={s.activityTitle}>{row.proposed_title}</Text><Text style={s.sub}>{city?city.name+' · '+city.country:'Unknown city'} · {new Date(row.created_at).toLocaleDateString()}</Text>
                <View style={s.myListChipRow}><Text style={s.adminStatus}>{approvalLabel(row)??submissionStatusLabels[row.status]}</Text>{row.dismissed_at!==null&&<Text style={s.adminStatus}>Dismissed</Text>}</View>
                {!!row.proposed_description&&<Text style={s.profileCopy}>{row.proposed_description}</Text>}
                {!!row.proposed_category&&<Text style={s.sub}>Category: {row.proposed_category}</Text>}
                {!!row.proposed_address&&<Text style={s.sub}>Address: {row.proposed_address}</Text>}
                {row.proposed_estimated_minutes!==null&&<Text style={s.sub}>Duration: {row.proposed_estimated_minutes} minutes</Text>}
                {!!row.proposed_website_url&&<Text style={s.sub}>Website: {row.proposed_website_url}</Text>}
                {!!row.review_notes&&<View style={s.questComposer}><Text style={s.activityTitle}>Administrator feedback</Text><Text style={s.profileCopy}>{row.review_notes}</Text></View>}
                {!!approval&&<Text style={s.sub}>{approval}</Text>}
                {catalogueAdminAllowed&&isAwaitingSubmissionReview(row)&&<Text style={s.sub}>Another administrator must review your member suggestion. You can withdraw it and create a catalogue draft separately if appropriate.</Text>}
                {published&&<TouchableOpacity accessibilityRole="button" disabled={!!suggestionPending} style={[s.questButton,!!suggestionPending&&s.disabled]} onPress={()=>{
                  closeSubmissionScreen();setViewedProfileId(null);setViewedProfile(null);setActivityCityReturnId(null);setActivityCollectionReturnId(null);
                  setSelectedActivity(published);setSaveMessage('');setTab('Explore');setScreen('activity');
                }}><Text style={s.questButtonText}>View published experience →</Text></TouchableOpacity>}
                {canEditSuggestion(row,data.userId)&&<TouchableOpacity accessibilityRole="button" disabled={!!suggestionPending}
                  style={[s.questButton,!!suggestionPending&&s.disabled]} onPress={()=>openSuggestionEditor(row)}>
                  <Text style={s.questButtonText}>{row.status==='changes_requested'?'Revise and resubmit':'Edit suggestion'}</Text></TouchableOpacity>}
                {!selectedManagement&&actions.map((action)=><TouchableOpacity key={action} accessibilityRole="button" disabled={!!suggestionPending}
                  style={[s.questButton,action==='withdraw'&&s.questDangerButton,!!suggestionPending&&s.disabled]} onPress={()=>openSubmissionManagement(row,action)}>
                  <Text style={[s.questButtonText,action==='withdraw'&&s.questDangerText]}>{managementLabels[action]}</Text>
                </TouchableOpacity>)}
                {selectedManagement&&<View style={s.questComposer}>
                  <Text style={s.activityTitle}>{managementLabels[selectedManagement.action]}</Text>
                  <Text style={s.profileCopy}>{managementDescriptions[selectedManagement.action]}</Text>
                  {!!suggestionError&&<View><Text style={s.catalogueError} accessibilityRole="alert">{suggestionError}</Text><TouchableOpacity accessibilityRole="button" disabled={!!suggestionPending} style={s.secondaryButton} onPress={()=>{setSubmissionManagement(null);setSuggestionError('');setMemberSubmissionLoading(true);setMemberSubmissionRefresh((value)=>value+1);}}><Text style={s.secondaryButtonText}>Refresh submissions</Text></TouchableOpacity></View>}
                  <TouchableOpacity accessibilityRole="button" accessibilityState={{busy,disabled:!!suggestionPending}} disabled={!!suggestionPending}
                    style={[s.cta,!!suggestionPending&&s.disabled]} onPress={()=>void confirmSubmissionManagement()}><Text style={s.ctaText}>{busy?'Saving…':'Confirm '+(selectedManagement.action==='withdraw'?'withdrawal':selectedManagement.action==='dismiss'?'dismissal':'restore')}</Text></TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button" disabled={!!suggestionPending} style={[s.secondaryButton,!!suggestionPending&&s.disabled]} onPress={()=>{setSubmissionManagement(null);setSuggestionError('');}}><Text style={s.secondaryButtonText}>Cancel</Text></TouchableOpacity>
                </View>}
              </View>;
            })}
        </>):null}
      {currentUserId&&!editor&&!management&&<OfficialNominations key={'member-nominations:'+currentUserId+':'+(nominationFocus?.userId===currentUserId&&nominationFocus.scope==='member'?nominationFocus.id:'')} userId={currentUserId}
        focusId={nominationFocus?.userId===currentUserId&&nominationFocus.scope==='member'?nominationFocus.id:null}
        mode="member" activities={publishedActivities} cities={cities} isAdmin={catalogueAdminAllowed}
        onOpenActivity={(id)=>{const published=publishedActivities.find(a=>a.id===id);if(!published||currentUserIdRef.current!==currentUserId)return;
          closeSubmissionScreen();setViewedProfileId(null);setViewedProfile(null);setActivityCityReturnId(null);setActivityCollectionReturnId(null);
          setSelectedActivity(published);setSaveMessage('');setTab('Explore');setScreen('activity');}}/>}
    </View>;
  }

  function openAdministration(){
    if(!currentUserId||currentUserIdRef.current!==currentUserId||!administrationAllowed||adminDraftPendingRef.current)return;
    closeSubmissionScreen();setAdminScreenOwner(null);setShowAccountMenu(false);
    setMessagesScreen(false);setNotificationScreen(false);setSettingsScreen(false);
    setManageAdministrators(false);setManageGeography(false);setManageCityOrder(false);setScopedSubmissionsOpen(false);setAdministrationOwner(currentUserId);setGeographicAccess(null);setAdministrationLoading(true);setAdministrationRefresh(value=>value+1);
  }
  function openScopedExperiences(userId:string){
    if(currentUserIdRef.current!==userId||!administrationAllowed||adminDraftPendingRef.current)return;
    closeSubmissionScreen();setAdminScreenOwner(null);setShowAccountMenu(false);setMessagesScreen(false);setNotificationScreen(false);setSettingsScreen(false);
    setManageAdministrators(false);setManageGeography(false);setAdminDraftEditor(null);setAdminDraftError('');closeCorrectionViews();closeLifecycleReview();setAdminEditorialReview(null);setAdminEditorialError('');setAdminDraftFeedback('');
    setAdminCityFilter('');setAdminFilter('all');setAdminSearch('');setScopedSubmissionData(null);setScopedSubmissionLoadError('');setScopedSubmissionLoading(true);
    setAdministrationOwner(userId);setScopedExperiencesOpen(true);setScopedSubmissionRefresh(v=>v+1);
  }
  function refreshScopedExperiences(){
    setAdminDraftEditor(null);setAdminDraftError('');closeCorrectionViews();closeLifecycleReview();setAdminEditorialReview(null);setAdminEditorialError('');
    setScopedSubmissionData(null);setScopedSubmissionLoading(true);setScopedSubmissionRefresh(v=>v+1);
  }
  function renderScopedExperiences(){
    const data=scopedSubmissionData?.userId===currentUserId?scopedSubmissionData:null;
    const editor=adminDraftEditor?.userId===currentUserId?adminDraftEditor:null;
    const editorial=adminEditorialReview?.userId===currentUserId?adminEditorialReview:null;
    const lifecycle=adminLifecycle?.userId===currentUserId&&adminLifecycle.scoped?adminLifecycle:null;
    const correction=adminCorrection?.userId===currentUserId?adminCorrection:null;
    const history=adminCorrectionHistory?.userId===currentUserId?adminCorrectionHistory:null;
    const allowedIds=ownGeographicAccess?.city_ids??[];
    const busy=!!adminDraftPending;
    const cityLabel=(id:string)=>{const c=data?.cities.find(city=>city.id===id);return c?c.name+' · '+c.country:'Unknown city';};
    const rows=(data?.activities??[]).filter(row=>allowedIds.includes(row.city_id)&&(!adminCityFilter||row.city_id===adminCityFilter)&&
      (adminFilter==='all'||row.publication_status===adminFilter)&&(row.title+' '+cityLabel(row.city_id)).toLowerCase().includes(adminSearch.trim().toLowerCase()))
      .sort((a,b)=>cityLabel(a.city_id).localeCompare(cityLabel(b.city_id))||a.title.localeCompare(b.title));
    const authorizedData=data?{...data,cities:data.cities.filter(city=>allowedIds.includes(city.id)),activities:data.activities.filter(row=>allowedIds.includes(row.city_id))}:null;
    return <View style={s.listPage}>
      <TouchableOpacity accessibilityRole="button" disabled={busy} style={s.backLink} onPress={()=>{
        if(editor){setAdminDraftEditor(null);setAdminDraftError('');}
        else if(editorial){setAdminEditorialReview(null);setAdminEditorialError('');}
        else if(lifecycle){closeLifecycleReview();}
        else if(correction?.review){setAdminCorrection({...correction,review:null});setAdminCorrectionError('');}
        else if(correction||history){closeCorrectionViews();}
        else{scopedSubmissionVisit.current++;setScopedExperiencesOpen(false);setScopedSubmissionData(null);setAdminDraftFeedback('');}
      }}><Text style={s.backText}>← {editor||editorial||lifecycle||correction||history?'Assigned experiences':'Administration'}</Text></TouchableOpacity>
      <Text style={s.tag}>STC ADMINISTRATION</Text><Text style={s.sectionTitle}>Assigned experiences</Text>
      <Text style={s.sub}>Create, review, verify, publish, archive and restore experiences within your authorized cities.</Text>
      {scopedSubmissionLoading||administrationLoading?<ActivityIndicator color="#C96E4F"/>:scopedSubmissionLoadError?<Text style={s.catalogueError}>{scopedSubmissionLoadError}</Text>:!authorizedData||!administrationAllowed?<Text style={s.sub}>Administrator access is required. Refresh your assignments.</Text>:
      editor&&(!editor.original||authorizedData.activities.some(row=>row.id===editor.original?.id))?renderCatalogueDraftEditor(editor,authorizedData,true):
      editorial&&authorizedData.activities.some(row=>row.id===editorial.row.id)?renderEditorialReview(editorial,authorizedData,true):
      lifecycle&&authorizedData.activities.some(row=>row.id===lifecycle.row.id)?renderLifecycleReview(lifecycle,authorizedData):
      correction&&authorizedData.activities.some(row=>row.id===correction.original.id)?renderPublishedCorrection(correction,authorizedData,true):
      history&&authorizedData.activities.some(row=>row.id===history.activityId)?renderPublishedCorrectionHistory(history,true):<>
        {!!adminDraftFeedback&&<Text style={s.profileCopy}>{adminDraftFeedback}</Text>}
        {!authorizedData.publishedCollectionDependencies&&<Text style={s.sub}>Published collection membership could not be prechecked. The server will still prevent archiving experiences in published collections.</Text>}
        <TouchableOpacity accessibilityRole="button" disabled={busy||!authorizedData.cities.length} style={[s.cta,(busy||!authorizedData.cities.length)&&s.disabled]} onPress={()=>openCatalogueDraft(undefined,true)}><Text style={s.ctaText}>Create experience draft</Text></TouchableOpacity>
        <TextInput style={s.input} value={adminSearch} onChangeText={setAdminSearch} placeholder="Search by title or city"/>
        <View style={s.myListChipRow}>{[{id:'',name:'All assigned cities'},...authorizedData.cities].map(city=><TouchableOpacity key={city.id||'all'} style={[s.myListChip,adminCityFilter===city.id&&s.myListChipActive]} onPress={()=>setAdminCityFilter(city.id)}><Text style={[s.myListChipText,adminCityFilter===city.id&&s.myListChipTextActive]}>{city.name}</Text></TouchableOpacity>)}</View>
        <View style={s.myListChipRow}>{(['all','draft','published','archived'] as const).map(filter=><TouchableOpacity key={filter} style={[s.myListChip,adminFilter===filter&&s.myListChipActive]} onPress={()=>setAdminFilter(filter)}><Text style={[s.myListChipText,adminFilter===filter&&s.myListChipTextActive]}>{filter==='all'?'All statuses':filter[0].toUpperCase()+filter.slice(1)}</Text></TouchableOpacity>)}</View>
        {!rows.length&&<Text style={s.sub}>No matching experiences in your assigned cities.</Text>}
        {rows.map(row=>{const action=lifecycleAction(row),blocked=lifecycleBlockReason(row,authorizedData,true);return <View key={row.id} style={s.adminRecord}>
          <Text style={s.activityTitle}>{row.title}</Text><Text style={s.sub}>{cityLabel(row.city_id)}</Text>
          <View style={s.myListChipRow}><Text style={s.adminStatus}>{row.publication_status}</Text><Text style={s.adminStatus}>{row.verification_status}</Text>{row.is_official_city_list&&<Text style={s.adminStatus}>{row.publication_status==='archived'?'Official selection retained':'Official city list'}</Text>}</View>
          {!!row.description&&<Text style={s.profileCopy}>{row.description}</Text>}
          {isEditableCatalogueDraft(row)&&<TouchableOpacity accessibilityRole="button" disabled={busy} style={s.questButton} onPress={()=>openCatalogueDraft(row,true)}><Text style={s.questButtonText}>Edit private draft →</Text></TouchableOpacity>}
          {availableCatalogueActions(row).map(action=><TouchableOpacity key={action} accessibilityRole="button" disabled={busy} style={s.questButton} onPress={()=>openEditorialReview(row,action,true)}><Text style={s.questButtonText}>{editorialActionLabels[action]} →</Text></TouchableOpacity>)}
          {row.publication_status==='published'&&<TouchableOpacity accessibilityRole="button" disabled={busy} style={s.questButton} onPress={()=>openPublishedCorrection(row,true)}><Text style={s.questButtonText}>Edit published experience →</Text></TouchableOpacity>}
          <TouchableOpacity accessibilityRole="button" disabled={busy} style={s.questButton} onPress={()=>void openPublishedCorrectionHistory(row,true)}><Text style={s.questButtonText}>Edit history →</Text></TouchableOpacity>
          {action&&<TouchableOpacity accessibilityRole="button" accessibilityState={{disabled:busy||!!blocked}} disabled={busy||!!blocked}
            style={[s.questButton,action==='archive'&&s.questDangerButton,(busy||!!blocked)&&s.disabled]} onPress={()=>openLifecycleReview(row,action,true)}>
            <Text style={[s.questButtonText,action==='archive'&&s.questDangerText]}>{action==='archive'?'Archive experience':'Restore experience'}</Text>
          </TouchableOpacity>}
          {!!blocked&&<Text style={s.sub}>{blocked}</Text>}
        </View>;})}
      </>}
      {!editor&&!editorial&&!lifecycle&&!correction&&!history&&<TouchableOpacity accessibilityRole="button" disabled={busy||scopedSubmissionLoading} style={s.backLink} onPress={()=>{refreshScopedExperiences();setAdminRoleRefresh(v=>v+1);}}><Text style={s.backText}>Refresh assigned experiences</Text></TouchableOpacity>}
    </View>;
  }
  function openScopedNominations(userId:string,focusId?:string){
    if(currentUserIdRef.current!==userId||adminDraftPendingRef.current)return;
    closeSubmissionScreen();setAdminScreenOwner(null);setShowAccountMenu(false);setMessagesScreen(false);setNotificationScreen(false);setSettingsScreen(false);
    setManageAdministrators(false);setManageGeography(false);setAdministrationOwner(userId);setScopedNominationFocus(focusId??null);setScopedNominationsOpen(true);
  }
  function openScopedSubmissions(userId:string,focusId?:string){
    if(currentUserIdRef.current!==userId||adminDraftPendingRef.current)return;
    closeSubmissionScreen();setAdminScreenOwner(null);setShowAccountMenu(false);setMessagesScreen(false);setNotificationScreen(false);setSettingsScreen(false);
    setManageAdministrators(false);setManageGeography(false);setAdminSubmissionReview(null);setAdminSubmissionError('');setAdminSubmissionLinkSearch('');
    setAdminDraftFeedback('');setAdminSubmissionFilter('awaiting');setAdminCityFilter('');setAdminSearch('');
    setScopedSubmissionFocus(focusId??null);if(focusId)setAdminSubmissionFilter('all');
    setScopedSubmissionData(null);setScopedSubmissionLoadError('');setScopedSubmissionLoading(true);setAdministrationOwner(userId);setScopedSubmissionsOpen(true);setScopedSubmissionRefresh(v=>v+1);
  }
  function refreshScopedSubmissions(){
    setAdminSubmissionReview(null);setAdminSubmissionError('');setAdminSubmissionLinkSearch('');
    setScopedSubmissionData(null);setScopedSubmissionLoading(true);setScopedSubmissionRefresh(v=>v+1);
  }
  function renderScopedSubmissions(){
    const data=scopedSubmissionData?.userId===currentUserId?scopedSubmissionData:null;
    const review=adminSubmissionReview?.userId===currentUserId?adminSubmissionReview:null;
    const busy=!!adminDraftPending;
    const cityLabel=(id:string)=>{const c=data?.cities.find(city=>city.id===id);return c?c.name+' · '+c.country:'Unknown city';};
    const rows=prioritizeSubmission((data?.submissions??[]).filter(row=>(!adminCityFilter||row.city_id===adminCityFilter)&&
      (adminSubmissionFilter==='all'||(adminSubmissionFilter==='awaiting'?isAwaitingSubmissionReview(row):row.status===adminSubmissionFilter))&&
      (row.proposed_title+' '+cityLabel(row.city_id)).toLowerCase().includes(adminSearch.trim().toLowerCase()))
      .sort((a,b)=>Number(isAwaitingSubmissionReview(b))-Number(isAwaitingSubmissionReview(a))||b.created_at.localeCompare(a.created_at)),scopedSubmissionFocus);
    return <View style={s.listPage}>
      <TouchableOpacity accessibilityRole="button" disabled={busy} style={s.backLink} onPress={()=>{
        if(review){setAdminSubmissionReview(null);setAdminSubmissionError('');setAdminSubmissionLinkSearch('');}
        else{scopedSubmissionVisit.current++;setScopedSubmissionsOpen(false);setScopedSubmissionData(null);setScopedSubmissionFocus(null);setAdminDraftFeedback('');}
      }}><Text style={s.backText}>← {review?'Back to submissions':'Administration'}</Text></TouchableOpacity>
      <Text style={s.tag}>STC ADMINISTRATION</Text><Text style={s.sectionTitle}>Assigned submissions</Text>
      <Text style={s.sub}>Review member proposals in your authorized cities. Approval does not publish an experience.</Text>
      {scopedSubmissionLoading||administrationLoading?<ActivityIndicator color="#C96E4F"/>:scopedSubmissionLoadError?<Text style={s.catalogueError}>{scopedSubmissionLoadError}</Text>:!data||!administrationAllowed?<Text style={s.sub}>Administrator access is required. Refresh to check your assignments.</Text>:review&&data.submissions.some(row=>row.id===review.row.id&&row.city_id===review.row.city_id)?renderAdminSubmissionReview(review,data,true):<>
        {!!adminDraftFeedback&&<Text style={s.profileCopy}>{adminDraftFeedback}</Text>}
        <TextInput style={s.input} value={adminSearch} onChangeText={setAdminSearch} placeholder="Search by title or city"/>
        <View style={s.myListChipRow}>{[{id:'',name:'All assigned cities'},...data.cities].map(city=><TouchableOpacity key={city.id||'all'} style={[s.myListChip,adminCityFilter===city.id&&s.myListChipActive]} onPress={()=>setAdminCityFilter(city.id)}><Text style={[s.myListChipText,adminCityFilter===city.id&&s.myListChipTextActive]}>{city.name}</Text></TouchableOpacity>)}</View>
        <View style={s.myListChipRow}>{([['awaiting','Awaiting review'],['all','All submissions'],['changes_requested','Changes requested'],['approved','Approved'],['declined','Declined'],['withdrawn','Withdrawn']] as [SubmissionFilter,string][]).map(([filter,label])=><TouchableOpacity key={filter} style={[s.myListChip,adminSubmissionFilter===filter&&s.myListChipActive]} onPress={()=>setAdminSubmissionFilter(filter)}><Text style={[s.myListChipText,adminSubmissionFilter===filter&&s.myListChipTextActive]}>{label}</Text></TouchableOpacity>)}</View>
        {scopedSubmissionFocus&&!data.submissions.some(row=>row.id===scopedSubmissionFocus)&&<Text style={s.sub}>This notification's submission is no longer available within your assignments.</Text>}
        {!rows.length&&<Text style={s.sub}>No matching submissions in your assigned cities.</Text>}
        {rows.map(row=><View key={row.id} style={[s.adminRecord,row.id===scopedSubmissionFocus&&s.notificationTargetCard]}>
          {row.id===scopedSubmissionFocus&&<Text style={s.adminStatus}>From notification</Text>}
          <Text style={s.activityTitle}>{row.proposed_title}</Text><Text style={s.sub}>{cityLabel(row.city_id)} · {new Date(row.created_at).toLocaleDateString()}</Text>
          <Text style={s.adminStatus}>{approvalLabel(row)??submissionStatusLabels[row.status]}</Text>
          {!!row.proposed_description&&<Text style={s.profileCopy}>{row.proposed_description}</Text>}
          {!!row.review_notes&&<Text style={s.profileCopy}>Feedback: {row.review_notes}</Text>}
          {isAwaitingSubmissionReview(row)&&(row.submitter_id===currentUserId?<Text style={s.sub}>Another administrator must review your own submission.</Text>:<TouchableOpacity accessibilityRole="button" disabled={busy} style={s.questButton} onPress={()=>openSubmissionReview(row,true)}><Text style={s.questButtonText}>Review submission →</Text></TouchableOpacity>)}
        </View>)}
      </>}
      {!review&&<TouchableOpacity accessibilityRole="button" disabled={busy||scopedSubmissionLoading} style={s.backLink} onPress={()=>{refreshScopedSubmissions();setAdminRoleRefresh(v=>v+1);}}><Text style={s.backText}>Refresh assigned submissions</Text></TouchableOpacity>}
    </View>;
  }

  function renderAdministration(){
    const access=ownGeographicAccess;
    const authorizedCities=access?cities.filter(city=>access.city_ids.includes(city.id)):[];
    if(scopedExperiencesOpen)return renderScopedExperiences();
    if(scopedNominationsOpen)return <View style={s.listPage}>
      <TouchableOpacity accessibilityRole="button" style={s.backLink} onPress={()=>{setScopedNominationsOpen(false);setScopedNominationFocus(null);}}><Text style={s.backText}>← Administration</Text></TouchableOpacity>
      <Text style={s.tag}>STC ADMINISTRATION</Text><Text style={s.sectionTitle}>Assigned nominations</Text>
      <Text style={s.sub}>Review official city-list nominations in your authorized cities.</Text>
      {administrationLoading?<ActivityIndicator color="#C96E4F"/>:administrationAllowed&&currentUserId?<OfficialNominations key={'scoped:'+currentUserId+':'+(scopedNominationFocus??'')} userId={currentUserId} mode="admin" scopedAdmin cities={authorizedCities} focusId={scopedNominationFocus}
        onAccepted={(activityId)=>{setSelectedActivity(current=>current?.id===activityId?{...current,officialCityList:true}:current);setCatalogueLoading(true);setCatalogueRefresh(v=>v+1);}}/>:<Text style={s.sub}>Administrator access is required.</Text>}
      <TouchableOpacity accessibilityRole="button" style={s.backLink} onPress={()=>{setGeographicAccess(null);setAdministrationLoading(true);setAdminRoleRefresh(v=>v+1);}}><Text style={s.backText}>Refresh assignments</Text></TouchableOpacity>
    </View>;
    if(scopedSubmissionsOpen)return renderScopedSubmissions();
    if(manageCityOrder&&administrationAllowed&&access&&currentUserId&&supabase&&!administrationLoading){
      const userId=currentUserId;
      return <CityListOrderManagement key={'city-order:'+userId} client={supabase} userId={userId} cities={authorizedCities}
        isCurrentUser={()=>currentUserIdRef.current===userId}
        onChanged={()=>{if(currentUserIdRef.current===userId){setCatalogueLoading(true);setCatalogueRefresh(v=>v+1);}}}
        onBack={()=>{if(currentUserIdRef.current===userId)setManageCityOrder(false);}}/>;
    }
    if(manageGeography&&access?.is_global&&currentUserId&&supabase&&!administrationLoading){
      const userId=currentUserId;
      return <GeographyManagement key={'geography:'+userId} client={supabase} userId={userId}
        isCurrentUser={()=>currentUserIdRef.current===userId}
        onChanged={()=>{if(currentUserIdRef.current===userId){setCatalogueLoading(true);setCatalogueRefresh(v=>v+1);}}}
        onBack={()=>{if(currentUserIdRef.current===userId){setManageGeography(false);setGeographicAccess(null);setAdministrationLoading(true);setAdministrationRefresh(v=>v+1);}}}/>;
    }
    if(manageAdministrators&&access?.is_global&&currentUserId&&supabase&&!administrationLoading)return <AdministratorManagement key={currentUserId} client={supabase} userId={currentUserId} onBack={()=>setManageAdministrators(false)}/>;
    return <View style={s.listPage}>
      <TouchableOpacity accessibilityRole="button" style={s.backLink} onPress={()=>setAdministrationOwner(null)}><Text style={s.backText}>← Back</Text></TouchableOpacity>
      <Text style={s.tag}>SCRATCH THE CITY · ADMINISTRATION</Text>
      <Text style={s.sectionTitle}>Administration</Text>
      <Text style={s.sub}>Your editorial responsibilities and geographic authority.</Text>
      {administrationLoading?<ActivityIndicator color="#C96E4F"/>:administrationError?<Text style={s.sub}>{administrationError}</Text>:!administrationAllowed||!access?<Text style={s.sub}>Administrator access is required.</Text>:<>
        <View style={s.profileCard}>
          <Text style={s.tag}>YOUR ROLE</Text>
          <Text style={s.activityTitle}>{access.is_global?'Global administrator':'Geographic administrator'}</Text>
          <Text style={s.sub}>{access.is_global?'Worldwide catalogue authority.':'Authority is limited to your active geographic assignments.'}</Text>
          {access.scopes.map((scope,index)=><Text key={index} style={s.sub}>{scope.scope_type==='country'?'Country':scope.scope_type==='region'?'Region':'City'} assignment{scope.scope_type==='city'?' · '+(cities.find(city=>city.id===scope.city_id)?.name??'City not in current catalogue'):''}</Text>)}
        </View>
        <View style={s.profileCard}>
          <Text style={s.tag}>GEOGRAPHIC AUTHORITY</Text>
          <Text style={s.activityTitle}>{access.city_ids.length} authorized {access.city_ids.length===1?'city':'cities'}</Text>
          {authorizedCities.map(city=><Text key={city.id} style={s.sub}>{city.name}, {city.country}</Text>)}
          {access.city_ids.length===0&&<Text style={s.sub}>No cities currently fall within your assignments.</Text>}
          {authorizedCities.length<access.city_ids.length&&<Text style={s.sub}>Some authorized cities are not in the currently loaded catalogue.</Text>}
        </View>
        <TouchableOpacity accessibilityRole="button" style={s.cta} onPress={()=>{if(currentUserId)openScopedSubmissions(currentUserId);}}><Text style={s.ctaText}>Review assigned submissions →</Text></TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" style={s.cta} onPress={()=>{if(currentUserId)openScopedNominations(currentUserId);}}><Text style={s.ctaText}>Review assigned nominations →</Text></TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" style={s.cta} onPress={()=>{if(currentUserId)openScopedExperiences(currentUserId);}}><Text style={s.ctaText}>Manage assigned experiences →</Text></TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" style={s.cta} onPress={()=>setManageCityOrder(true)}><Text style={s.ctaText}>Order official city lists →</Text></TouchableOpacity>
        {access.is_global&&<TouchableOpacity accessibilityRole="button" style={s.cta} onPress={()=>{setManageAdministrators(false);setManageGeography(true);}}><Text style={s.ctaText}>Manage geography →</Text></TouchableOpacity>}
        {access.is_global&&<TouchableOpacity accessibilityRole="button" style={s.cta} onPress={()=>setManageAdministrators(true)}><Text style={s.ctaText}>Manage administrators →</Text></TouchableOpacity>}
        {access.is_global&&catalogueAdminAllowed&&<TouchableOpacity accessibilityRole="button" style={s.cta} onPress={()=>openCatalogueAdmin()}><Text style={s.ctaText}>Open catalogue workspace →</Text></TouchableOpacity>}
      </>}
      <TouchableOpacity accessibilityRole="button" style={s.backLink} onPress={()=>{setGeographicAccess(null);setAdministrationLoading(true);setAdminRoleRefresh(value=>value+1);}}><Text style={s.backText}>Refresh access</Text></TouchableOpacity>
    </View>;
  }

  function openCatalogueAdmin(focusId?:string,verifiedUserId?:string,nominationId?:string) {
    if(!currentUserId||currentUserIdRef.current!==currentUserId||(!catalogueAdminAllowed&&verifiedUserId!==currentUserId)||adminDraftPendingRef.current)return;
    closeSubmissionScreen();
    setShowAccountMenu(false);setMessagesScreen(false);setNotificationScreen(false);setSettingsScreen(false);
    setAdminDashboard(null);setAdminDashboardLoading(true);setAdminDashboardError('');
    setAdminDraftEditor(null);setAdminDraftError('');setAdminDraftFeedback('');
    correctionHistoryVersion.current++;setAdminCorrection(null);setAdminCorrectionError('');setAdminCorrectionHistory(null);
    setAdminEditorialReview(null);setAdminEditorialError('');
    setAdminLifecycle(null);setAdminLifecycleError('');setAdminCollectionDraft(null);setAdminCollectionDraftError('');setAdminCollectionEditorial(null);setAdminCollectionEditorialError('');collectionManagementHistoryVersion.current++;setAdminCollectionManagement(null);setAdminCollectionManagementError('');setAdminCollectionManagementHistory(null);setAdminCollectionRevision(null);setAdminCollectionRevisionError('');
    setAdminSubmissionReview(null);setAdminSubmissionError('');setAdminSubmissionLinkSearch('');
    if(focusId){setSubmissionNotificationFocus({userId:currentUserId,submissionId:focusId,scope:'admin'});setAdminView('submissions');setAdminSubmissionFilter('all');setAdminCityFilter('');setAdminSearch('');}
    if(nominationId){setNominationFocus({userId:currentUserId,id:nominationId,scope:'admin'});setAdminView('nominations');}
    setAdminScreenOwner(currentUserId);setAdminDashboardRefresh((value)=>value+1);
  }

  function closeCollectionEditorialReview(){
    setAdminCollectionEditorial(null);setAdminCollectionEditorialError('');
  }

  async function openCollectionEditorialReview(row:AdminCollectionRow,action:CollectionEditorialAction){
    const userId=currentUserId,client=supabase;
    if(!client||!userId||currentUserIdRef.current!==userId||!catalogueAdminAllowed||!adminScreenActiveRef.current||
      adminDashboard?.userId!==userId||adminDraftPendingRef.current||!collectionEditorialActions(row).includes(action))return;
    closeCollectionEditorialReview();setAdminCollectionDraftError('');setAdminDraftFeedback('');
    const operation={userId};adminDraftPendingRef.current=operation;setAdminDraftPending(operation);
    const stillCurrent=()=>currentUserIdRef.current===userId&&adminDraftPendingRef.current===operation&&adminScreenActiveRef.current;
    try{
      const snapshot=await readCollectionEditorialReview(client,row.id,stillCurrent);
      if(!stillCurrent())return;
      if(!collectionEditorialActions(snapshot.collection).includes(action))throw new Error('The collection status changed. Refresh and review again.');
      setAdminCollectionEditorial({userId,action,snapshot});
    }catch(error){
      if(stillCurrent())setAdminCollectionEditorialError(error&&typeof error==='object'&&'message'in error&&typeof error.message==='string'?error.message:'Could not load the collection review.');
    }finally{
      if(adminDraftPendingRef.current===operation){adminDraftPendingRef.current=null;setAdminDraftPending(null);}
    }
  }

  async function confirmCollectionEditorialReview(){
    const review=adminCollectionEditorial,data=adminDashboard,userId=currentUserId,client=supabase;
    if(!client||!userId||!catalogueAdminAllowed||!adminScreenActiveRef.current||currentUserIdRef.current!==userId||
      !review||review.userId!==userId||data?.userId!==userId||adminDraftPendingRef.current)return;
    const operation={userId};adminDraftPendingRef.current=operation;setAdminDraftPending(operation);
    setAdminCollectionEditorialError('');setAdminDraftFeedback('');
    const ownerCurrent=()=>currentUserIdRef.current===userId&&adminDraftPendingRef.current===operation;
    try{
      const snapshot=await applyCollectionEditorialReview(client,review,data,()=>ownerCurrent()&&adminScreenActiveRef.current);
      if(!ownerCurrent())return;
      // Refresh member discovery and saved collection read models, not member data.
      if(snapshot.collection.publication_status==='published')setCollectionRefresh((value)=>value+1);
      if(!adminScreenActiveRef.current)return;
      closeCollectionEditorialReview();
      setAdminDraftFeedback(review.action==='verify'?(snapshot.collection.publication_status==='draft'?'Verified. The collection remains private until you publish it.':'Published collection verified. Its availability and checklist are unchanged.'):
        review.action==='return_to_review'?'Collection draft returned to editing. It remains private.':'Collection published! Explorers can now discover, save and complete the checklist.');
      setAdminView('collections');setAdminFilter(snapshot.collection.publication_status);setAdminCityFilter('');setAdminSearch('');
      setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);
    }catch(error){
      if(ownerCurrent()&&adminScreenActiveRef.current)setAdminCollectionEditorialError(error&&typeof error==='object'&&'message'in error&&typeof error.message==='string'?error.message:'Could not confirm the collection action. Refresh before retrying.');
    }finally{
      if(adminDraftPendingRef.current===operation){adminDraftPendingRef.current=null;setAdminDraftPending(null);}
    }
  }

  function renderCollectionEditorialReview(review:CollectionEditorialReview,data:AdminDashboard){
    const {collection:row,links}=review.snapshot,action=review.action;
    const busy=adminDraftPending?.userId===currentUserId,blocked=collectionEditorialBlockReason(review,data);
    const disabled=!!adminDraftPending||!catalogueAdminAllowed||!!blocked||!!adminCollectionEditorialError;
    const cities=new Map(data.cities.map((city)=>[city.id,city]));
    return <View style={s.adminRecord}>
      <Text style={s.sectionTitle}>{collectionEditorialLabels[action]}</Text>
      <Text style={s.activityTitle}>{row.title}</Text>
      <View style={s.myListChipRow}><Text style={s.adminStatus}>{row.publication_status.toUpperCase()}</Text><Text style={s.adminStatus}>{row.verification_status.toUpperCase()}</Text></View>
      {!!row.description&&<Text style={s.profileCopy}>{row.description}</Text>}
      {!!row.category&&<Text style={s.sub}>{row.category}</Text>}
      {!!row.verified_at&&<Text style={s.sub}>Verified {new Date(row.verified_at).toLocaleString()}</Text>}
      <View style={s.questComposer}>
        <Text style={s.activityTitle}>Before you confirm</Text>
        <Text style={s.profileCopy}>{action==='verify'?'Review the collection description and ordered checklist for accuracy. This records your approval of the collection, not independent verification of each experience. Its current publication status will not change.':
          action==='return_to_review'?'This clears the collection verification so you can edit its private draft and reorder or change its checklist. It remains private and must be verified again before publication.':
          'This publishes the same verified collection and its ordered checklist. Members can discover, save and track it using existing individual completions. It does not add any experiences to their saved ideas automatically.'}</Text>
      </View>
      <Text style={s.sectionTitle}>Review checklist · {links.length}</Text>
      {links.length===0&&<Text style={s.sub}>No experiences in this collection yet.</Text>}
      {links.map((link)=>{
        const activity=link.activity,city=cities.get(activity.city_id);
        return <View key={link.activity_id} style={s.adminRecord}>
          <Text style={s.activityTitle}>{link.position}. {activity.title}</Text>
          <Text style={s.sub}>{city?city.name+' · '+city.country:'Unknown city'}</Text>
          <View style={s.myListChipRow}><Text style={s.adminStatus}>{activity.publication_status.toUpperCase()}</Text><Text style={s.adminStatus}>EXPERIENCE {activity.verification_status.toUpperCase()}</Text></View>
          {!!activity.description&&<Text style={s.sub}>{activity.description}</Text>}
        </View>;
      })}
      {!!blocked&&<Text style={s.catalogueError} accessibilityRole="alert">{blocked}</Text>}
      {!!adminCollectionEditorialError&&<View><Text style={s.catalogueError} accessibilityRole="alert">{adminCollectionEditorialError}</Text><TouchableOpacity accessibilityRole="button" disabled={busy} style={s.secondaryButton} onPress={()=>{closeCollectionEditorialReview();setCollectionRefresh((value)=>value+1);setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);}}><Text style={s.secondaryButtonText}>Refresh catalogue and review again</Text></TouchableOpacity></View>}
      <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled,busy}} disabled={disabled} style={[s.cta,disabled&&s.disabled]} onPress={()=>void confirmCollectionEditorialReview()}>
        <Text style={s.ctaText}>{busy?'Confirming…':action==='verify'?'Confirm verification':action==='return_to_review'?'Confirm return to editing':'Confirm publication'}</Text>
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" disabled={busy} style={[s.secondaryButton,busy&&s.disabled]} onPress={closeCollectionEditorialReview}><Text style={s.secondaryButtonText}>Cancel</Text></TouchableOpacity>
    </View>;
  }

  function closeCollectionManagementViews(){
    collectionManagementHistoryVersion.current++;
    setAdminCollectionManagement(null);setAdminCollectionManagementError('');setAdminCollectionManagementHistory(null);
  }

  async function openCollectionManagementReview(row:AdminCollectionRow,action:CollectionManagementAction){
    const userId=currentUserId,client=supabase;
    if(!client||!userId||currentUserIdRef.current!==userId||!catalogueAdminAllowed||!adminScreenActiveRef.current||
      adminDashboard?.userId!==userId||adminDraftPendingRef.current||!collectionManagementActions(row).includes(action))return;
    closeCollectionManagementViews();setAdminCollectionDraftError('');setAdminCollectionEditorialError('');setAdminDraftFeedback('');
    const operation={userId};adminDraftPendingRef.current=operation;setAdminDraftPending(operation);
    const version=collectionManagementHistoryVersion.current;
    const stillCurrent=()=>currentUserIdRef.current===userId&&adminDraftPendingRef.current===operation&&adminScreenActiveRef.current&&collectionManagementHistoryVersion.current===version;
    try{
      const snapshot=await readCollectionManagementReview(client,row.id,stillCurrent);
      if(!stillCurrent())return;
      if(!collectionManagementActions(snapshot.collection).includes(action))throw new Error('The collection status changed. Refresh and review again.');
      const original=snapshot.collection;
      setAdminCollectionManagement({userId,action,snapshot,values:{title:original.title,description:original.description??'',category:original.category??''},reason:''});
    }catch(error){
      if(stillCurrent())setAdminCollectionManagementError(error&&typeof error==='object'&&'message'in error&&typeof error.message==='string'?error.message:'Could not load the collection review.');
    }finally{
      if(adminDraftPendingRef.current===operation){adminDraftPendingRef.current=null;setAdminDraftPending(null);}
    }
  }

  function editCollectionManagementValues(changes:Partial<CollectionCorrectionValues>){
    if(adminDraftPendingRef.current||adminCollectionManagementError)return;
    setAdminCollectionManagement((current)=>current?.userId===currentUserId&&current.action==='edit_details'?{...current,values:{...current.values,...changes}}:current);
  }

  async function confirmCollectionManagementReview(){
    const review=adminCollectionManagement,data=adminDashboard,userId=currentUserId,client=supabase;
    if(!client||!userId||!catalogueAdminAllowed||!adminScreenActiveRef.current||currentUserIdRef.current!==userId||
      !review||review.userId!==userId||data?.userId!==userId||adminDraftPendingRef.current||adminCollectionManagementError)return;
    const operation={userId};adminDraftPendingRef.current=operation;setAdminDraftPending(operation);
    setAdminCollectionManagementError('');setAdminDraftFeedback('');
    const ownerCurrent=()=>currentUserIdRef.current===userId&&adminDraftPendingRef.current===operation;
    try{
      const snapshot=await applyCollectionManagementReview(client,review,data,()=>ownerCurrent()&&adminScreenActiveRef.current);
      if(!ownerCurrent())return;
      // Refresh public discovery AND existing saved collections for every action.
      setCollectionLoading(true);setCollectionRefresh((value)=>value+1);
      if(!adminScreenActiveRef.current)return;
      closeCollectionManagementViews();
      setAdminDraftFeedback(review.action==='edit_details'?'Published collection details updated. Its checklist, saves and earned achievements are unchanged.':
        review.action==='archive'?'Collection archived. Removed from discovery; existing saves and earned achievements are retained.':
        'Collection restored to discovery with its original checklist, verification and saved history.');
      setAdminView('collections');setAdminFilter(snapshot.collection.publication_status);setAdminCityFilter('');setAdminSearch('');
      setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);
    }catch(error){
      if(ownerCurrent()){
        // A network/response error can leave the commit outcome uncertain.
        setCollectionLoading(true);setCollectionRefresh((value)=>value+1);
        if(adminScreenActiveRef.current)setAdminCollectionManagementError(error&&typeof error==='object'&&'message'in error&&typeof error.message==='string'?error.message:'Could not confirm the collection change. Refresh before retrying.');
      }
    }finally{
      if(adminDraftPendingRef.current===operation){adminDraftPendingRef.current=null;setAdminDraftPending(null);}
    }
  }

  function renderCollectionManagementChanges(before:CollectionCorrectionPayload,after:CollectionCorrectionPayload){
    return collectionCorrectionFields.filter((key)=>before[key]!==after[key]).map((key)=><View key={key} style={s.questComposer}>
      <Text style={s.memoryFieldLabel}>{collectionCorrectionLabels[key]}</Text>
      <Text style={s.sub}>Before: {before[key]??'Not set'}</Text>
      <Text style={s.profileCopy}>After: {after[key]??'Not set'}</Text>
    </View>);
  }

  function renderCollectionManagementReview(review:CollectionManagementReview,data:AdminDashboard){
    const {collection:row,links}=review.snapshot,action=review.action,edit=action==='edit_details',archive=action==='archive';
    const busy=adminDraftPending?.userId===currentUserId;
    const unavailable=!!adminDraftPending||!catalogueAdminAllowed||!!adminCollectionManagementError;
    const blocked=collectionManagementBlockReason(review,data);
    const disabled=unavailable||!!blocked||!review.reason.trim()||review.reason.trim().length>500;
    const proposed=collectionCorrectionPayload(review.values);
    const cities=new Map(data.cities.map((city)=>[city.id,city]));
    return <View style={s.adminRecord}>
      <Text style={s.sectionTitle}>{collectionManagementLabels[action]}</Text>
      <Text style={s.activityTitle}>{row.title}</Text>
      <View style={s.myListChipRow}><Text style={s.adminStatus}>{row.publication_status.toUpperCase()}{edit?'':archive?' → ARCHIVED':' → PUBLISHED'}</Text><Text style={s.adminStatus}>{row.verification_status.toUpperCase()}</Text></View>
      {!!row.verified_at&&<Text style={s.sub}>Verified {new Date(row.verified_at).toLocaleString()}</Text>}
      <View style={s.questComposer}>
        <Text style={s.activityTitle}>Before you confirm</Text>
        <Text style={s.profileCopy}>{edit?'Correct details for the same collection. Its identity, image, verification, ordered checklist, member saves and earned achievements will stay unchanged.':
          archive?'Hide this collection from Explore and prevent new saves and new collection achievements. Existing saved collections and earned achievements stay with their members. Individual experiences remain available unless separately archived.':
          'Restore the same collection to Explore, without changing its checklist or verification. All linked experiences must currently be published. Existing saved collections and earned achievements are retained.'}</Text>
      </View>
      {edit?<><Text style={s.memoryFieldLabel}>Collection title</Text>
        <TextInput style={s.input} value={review.values.title} maxLength={160} editable={!unavailable} accessibilityLabel="Collection title" onChangeText={(title)=>editCollectionManagementValues({title})}/>
        <Text style={s.memoryFieldLabel}>Description</Text>
        <TextInput style={[s.input,s.storyInput]} value={review.values.description} maxLength={4000} multiline editable={!unavailable} accessibilityLabel="Collection description" onChangeText={(description)=>editCollectionManagementValues({description})}/>
        <Text style={s.memoryFieldLabel}>Category</Text>
        <TextInput style={s.input} value={review.values.category} maxLength={80} editable={!unavailable} accessibilityLabel="Collection category" onChangeText={(category)=>editCollectionManagementValues({category})}/>
        {collectionCorrectionFields.some((key)=>row[key]!==proposed[key])&&<><Text style={s.sectionTitle}>Review changes</Text>{renderCollectionManagementChanges(row,proposed)}</>}
      </>:<>{!!row.description&&<Text style={s.profileCopy}>{row.description}</Text>}{!!row.category&&<Text style={s.sub}>{row.category}</Text>}</>}
      <Text style={s.memoryFieldLabel}>Reason for {edit?'correction':archive?'archiving':'restoring'} (required)</Text>
      <TextInput style={[s.input,{minHeight:80,textAlignVertical:'top'}]} value={review.reason} maxLength={500} multiline editable={!unavailable} accessibilityLabel="Collection change reason" placeholder="Why is this change needed?"
        onChangeText={(reason)=>{if(!adminDraftPendingRef.current&&!adminCollectionManagementError)setAdminCollectionManagement((current)=>current?.userId===currentUserId?{...current,reason}:current);}}/>
      <Text style={s.sectionTitle}>Protected checklist · {links.length}</Text>
      <Text style={s.sub}>Membership and order cannot be changed here.</Text>
      {links.length===0&&<Text style={s.sub}>This collection currently has no experiences.</Text>}
      {links.map((link)=>{const activity=link.activity,city=cities.get(activity.city_id);return <View key={link.activity_id} style={s.adminRecord}>
        <Text style={s.activityTitle}>{link.position}. {activity.title}</Text>
        <Text style={s.sub}>{city?city.name+' · '+city.country:'Unknown city'} · {activity.publication_status}</Text>
      </View>;})}
      {!!blocked&&<Text style={blocked==='No collection details have changed.'?s.sub:s.catalogueError}>{blocked}</Text>}
      {!!adminCollectionManagementError&&<><Text style={s.catalogueError} accessibilityRole="alert">{adminCollectionManagementError}</Text><TouchableOpacity accessibilityRole="button" disabled={busy} style={s.secondaryButton} onPress={()=>{closeCollectionManagementViews();setCollectionRefresh((value)=>value+1);setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);}}><Text style={s.secondaryButtonText}>Refresh catalogue and review again</Text></TouchableOpacity></>}
      <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled,busy}} disabled={disabled} style={[s.cta,disabled&&s.disabled]} onPress={()=>void confirmCollectionManagementReview()}>
        <Text style={s.ctaText}>{busy?'Confirming…':edit?'Confirm correction':archive?'Confirm archive':'Confirm restore'}</Text>
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" disabled={busy} style={[s.secondaryButton,busy&&s.disabled]} onPress={closeCollectionManagementViews}><Text style={s.secondaryButtonText}>Cancel</Text></TouchableOpacity>
    </View>;
  }

  async function openCollectionManagementHistory(row:Pick<AdminCollectionRow,'id'|'title'>){
    const userId=currentUserId,client=supabase;
    if(!client||!userId||currentUserIdRef.current!==userId||!catalogueAdminAllowed||!adminScreenActiveRef.current||
      adminDashboard?.userId!==userId||adminDraftPendingRef.current)return;
    closeCollectionManagementViews();setAdminDraftFeedback('');
    const version=collectionManagementHistoryVersion.current;
    const stillCurrent=()=>currentUserIdRef.current===userId&&adminScreenActiveRef.current&&collectionManagementHistoryVersion.current===version;
    setAdminCollectionManagementHistory({userId,collectionId:row.id,title:row.title,rows:[],revisions:[],loading:true,error:''});
    try{
      const [rows,revisions]=await Promise.all([readCollectionManagementHistory(client,row.id,userId,stillCurrent),readCollectionRevisionHistory(client,row.id,userId,stillCurrent)]);
      if(stillCurrent())setAdminCollectionManagementHistory({userId,collectionId:row.id,title:row.title,rows:rows??[],revisions:revisions??[],loading:false,error:rows&&revisions?'':'Administrator access is required to view collection history.'});
    }catch(error){
      if(stillCurrent())setAdminCollectionManagementHistory({userId,collectionId:row.id,title:row.title,rows:[],revisions:[],loading:false,error:error&&typeof error==='object'&&'message'in error&&typeof error.message==='string'?error.message:'Could not load collection history.'});
    }
  }

  function renderCollectionManagementHistory(history:CollectionManagementHistory,data:AdminDashboard){
    const activities=new Map(data.activities.map((activity)=>[activity.id,activity]));
    const activityLabel=(id:string)=>activities.get(id)?.title??'Experience '+id.slice(0,8);
    return <View style={s.adminRecord}>
      <Text style={s.sectionTitle}>Collection edit history</Text><Text style={s.activityTitle}>{history.title}</Text>
      <Text style={s.sub}>Private catalogue administrator record.</Text>
      {!history.loading&&!history.error&&<>
        <Text style={s.sectionTitle}>Checklist revisions</Text>
        <Text style={s.sub}>Each version retains its exact ordered experience IDs. Experience names below reflect the current catalogue.</Text>
        {history.revisions.map((revision,index)=>{
          const previous=history.revisions[index+1],previousIds=previous?.activity_ids??[];
          const added=previous?revision.activity_ids.filter((id)=>!previousIds.includes(id)):[];
          const removed=previousIds.filter((id)=>!revision.activity_ids.includes(id));
          const moved=previous?revision.activity_ids.filter((id,i)=>previousIds.includes(id)&&previousIds.indexOf(id)!==i).length:0;
          return <View key={revision.revision_number} style={s.adminRecord}>
            <Text style={s.activityTitle}>Revision {revision.revision_number}{index===0?' · Latest':''}</Text>
            <Text style={s.sub}>{revision.editorName} · {new Date(revision.recorded_at).toLocaleString()} · {revision.source==='baseline'?'Introduced with versioning':revision.source==='initial_publication'?'First publication':'Editorial revision'}</Text>
            <Text style={s.profileCopy}>{revision.reason}</Text>
            {!!previous&&<Text style={s.sub}>{added.length} added · {removed.length} removed · {moved} retained items change position</Text>}
            {removed.map((id)=><Text key={id} style={s.questDangerText}>Removed: {activityLabel(id)}</Text>)}
            {revision.activity_ids.map((id,i)=><Text key={id} style={s.profileCopy}>{i+1}. {activityLabel(id)}{added.includes(id)?' · Added':''}</Text>)}
            {!revision.activity_ids.length&&<Text style={s.sub}>No experiences recorded at this baseline.</Text>}
          </View>;
        })}
        <Text style={s.sectionTitle}>Details and availability changes</Text>
      </>}
      {history.loading?<ActivityIndicator color="#C96E4F"/>:history.error?<><Text style={s.catalogueError} accessibilityRole="alert">{history.error}</Text><TouchableOpacity accessibilityRole="button" style={s.secondaryButton} onPress={()=>void openCollectionManagementHistory({id:history.collectionId,title:history.title})}><Text style={s.secondaryButtonText}>Try again</Text></TouchableOpacity></>:history.rows.length===0?<Text style={s.sub}>No published corrections or availability changes recorded yet.</Text>:history.rows.map((entry)=><View key={entry.id} style={s.adminRecord}>
        <Text style={s.activityTitle}>{collectionManagementLabels[entry.action]}</Text>
        <Text style={s.sub}>{entry.editorName} · {new Date(entry.edited_at).toLocaleString()}</Text>
        <Text style={s.profileCopy}>{entry.reason}</Text>
        {entry.before_content.publication_status!==entry.after_content.publication_status&&<View style={s.questComposer}><Text style={s.memoryFieldLabel}>Availability</Text><Text style={s.sub}>Before: {entry.before_content.publication_status}</Text><Text style={s.profileCopy}>After: {entry.after_content.publication_status}</Text></View>}
        {renderCollectionManagementChanges(entry.before_content,entry.after_content)}
        <Text style={s.sub}>{entry.checklist.length} checklist {entry.checklist.length===1?'experience':'experiences'} retained at this change.</Text>
      </View>)}
      <TouchableOpacity accessibilityRole="button" style={s.secondaryButton} onPress={closeCollectionManagementViews}><Text style={s.secondaryButtonText}>Back to catalogue</Text></TouchableOpacity>
    </View>;
  }


  function closeCollectionRevisionEditor(){
    setAdminCollectionRevision(null);setAdminCollectionRevisionError('');
  }

  function refreshAfterCollectionRevision(){
    closeCollectionRevisionEditor();
    setCollectionLoading(true);setCollectionRefresh((value)=>value+1);
    setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);
  }

  async function openCollectionRevisionEditor(row:AdminCollectionRow){
    const userId=currentUserId,client=supabase;
    if(!client||!userId||currentUserIdRef.current!==userId||!catalogueAdminAllowed||!adminScreenActiveRef.current||
      adminDashboard?.userId!==userId||adminDraftPendingRef.current||!isRevisableCollection(row))return;
    closeCollectionRevisionEditor();closeCollectionManagementViews();setAdminCollectionDraftError('');setAdminCollectionEditorialError('');setAdminDraftFeedback('');
    const operation={userId};adminDraftPendingRef.current=operation;setAdminDraftPending(operation);
    const stillCurrent=()=>currentUserIdRef.current===userId&&adminDraftPendingRef.current===operation&&adminScreenActiveRef.current;
    try{
      const original=await readCollectionRevisionReview(client,row.id,null,stillCurrent);
      if(stillCurrent())setAdminCollectionRevision({userId,original,activityIds:[...original.revision.activity_ids],reason:'',search:'',cityFilter:'',limit:12,review:null});
    }catch(error){
      if(stillCurrent())setAdminCollectionRevisionError(error&&typeof error==='object'&&'message'in error&&typeof error.message==='string'?error.message:'Could not load the current checklist.');
    }finally{
      if(adminDraftPendingRef.current===operation){adminDraftPendingRef.current=null;setAdminDraftPending(null);}
    }
  }

  function editCollectionRevision(changes:Partial<Pick<CollectionRevisionEditor,'activityIds'|'reason'|'search'|'cityFilter'|'limit'>>){
    if(adminDraftPendingRef.current||adminCollectionRevisionError)return;
    setAdminCollectionRevision((current)=>current?.userId===currentUserId&&!current.review?{...current,...changes}:current);
  }

  function addCollectionRevisionItem(id:string){
    if(adminDraftPendingRef.current||adminCollectionRevisionError||!adminDashboard?.activities.some((row)=>row.id===id&&row.publication_status==='published'))return;
    setAdminCollectionRevision((current)=>{
      if(!current||current.userId!==currentUserId||current.review||current.activityIds.includes(id)||current.activityIds.length>=500)return current;
      return {...current,activityIds:[...current.activityIds,id]};
    });
  }

  function backToCollectionRevisionProposal(){
    if(adminDraftPendingRef.current||adminCollectionRevisionError)return;
    setAdminCollectionRevision((current)=>current?.userId===currentUserId?{...current,review:null}:current);
  }

  async function reviewCollectionRevisionProposal(){
    const editor=adminCollectionRevision,data=adminDashboard,userId=currentUserId,client=supabase;
    if(!client||!userId||!catalogueAdminAllowed||!adminScreenActiveRef.current||currentUserIdRef.current!==userId||
      !editor||editor.userId!==userId||editor.review||data?.userId!==userId||adminDraftPendingRef.current||adminCollectionRevisionError)return;
    const operation={userId};adminDraftPendingRef.current=operation;setAdminDraftPending(operation);
    const stillCurrent=()=>currentUserIdRef.current===userId&&adminDraftPendingRef.current===operation&&adminScreenActiveRef.current;
    try{
      const review=await previewCollectionRevision(client,editor,data,stillCurrent);
      if(stillCurrent())setAdminCollectionRevision({...editor,review});
    }catch(error){
      if(stillCurrent())setAdminCollectionRevisionError(error&&typeof error==='object'&&'message'in error&&typeof error.message==='string'?error.message:'Could not review the proposed checklist. Refresh before retrying.');
    }finally{
      if(adminDraftPendingRef.current===operation){adminDraftPendingRef.current=null;setAdminDraftPending(null);}
    }
  }

  async function confirmCollectionRevisionProposal(){
    const editor=adminCollectionRevision,data=adminDashboard,userId=currentUserId,client=supabase;
    if(!client||!userId||!catalogueAdminAllowed||!adminScreenActiveRef.current||currentUserIdRef.current!==userId||
      !editor||!editor.review||editor.userId!==userId||data?.userId!==userId||adminDraftPendingRef.current||adminCollectionRevisionError)return;
    const operation={userId};adminDraftPendingRef.current=operation;setAdminDraftPending(operation);
    const ownerCurrent=()=>currentUserIdRef.current===userId&&adminDraftPendingRef.current===operation;
    try{
      const snapshot=await publishCollectionRevision(client,editor,data,()=>ownerCurrent()&&adminScreenActiveRef.current);
      if(!ownerCurrent())return;
      setCollectionLoading(true);setCollectionRefresh((value)=>value+1);
      if(!adminScreenActiveRef.current)return;
      closeCollectionRevisionEditor();
      setAdminDraftFeedback('Revision '+snapshot.revision.revision_number+' published! Members now see the updated checklist. All earlier achievements are retained.');
      setAdminView('collections');setAdminFilter('published');setAdminCityFilter('');setAdminSearch('');
      setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);
    }catch(error){
      if(ownerCurrent()){
        // The server may have committed even if the response was interrupted.
        // Block retry until the administrator reloads the authoritative checklist.
        setCollectionLoading(true);setCollectionRefresh((value)=>value+1);
        if(adminScreenActiveRef.current)setAdminCollectionRevisionError(error&&typeof error==='object'&&'message'in error&&typeof error.message==='string'?error.message:'Could not confirm the revision. Refresh before retrying.');
      }
    }finally{
      if(adminDraftPendingRef.current===operation){adminDraftPendingRef.current=null;setAdminDraftPending(null);}
    }
  }

  function renderCollectionRevisionEditor(editor:CollectionRevisionEditor,data:AdminDashboard){
    const {original,activityIds:ids,review}=editor;
    const currentIds=original.revision.activity_ids,next=original.revision.revision_number+1;
    const busy=adminDraftPending?.userId===currentUserId,disabled=!!adminDraftPending||!catalogueAdminAllowed||!!adminCollectionRevisionError;
    const blocked=collectionRevisionBlockReason(editor,data);
    const cityMap=new Map(data.cities.map((city)=>[city.id,city]));
    const location=(row:AdminActivityRow)=>{const city=cityMap.get(row.city_id);return city?city.name+' · '+city.country:'Unknown city';};
    const byId=new Map(data.activities.map((row)=>[row.id,row]));
    const selected=new Set(ids),query=editor.search.trim().toLowerCase();
    const candidates=data.activities.filter((row)=>row.publication_status==='published'&&!selected.has(row.id)&&
      (!editor.cityFilter||row.city_id===editor.cityFilter)&&[row.title,location(row),row.category??''].join(' ').toLowerCase().includes(query))
      .sort((a,b)=>location(a).localeCompare(location(b))||a.title.localeCompare(b.title));
    const added=ids.filter((id)=>!currentIds.includes(id)),removed=currentIds.filter((id)=>!selected.has(id));
    const positionChanges=ids.filter((id,index)=>currentIds.includes(id)&&currentIds.indexOf(id)!==index).length;
    return <View style={s.adminRecord}>
      <Text style={s.sectionTitle}>{review?'Review revision '+next:'Revise published checklist'}</Text>
      <Text style={s.activityTitle}>{original.collection.title}</Text>
      <View style={s.myListChipRow}><Text style={s.adminStatus}>REVISION {original.revision.revision_number} → {next}</Text><Text style={s.adminStatus}>{currentIds.length} → {ids.length} experiences</Text></View>
      <Text style={s.profileCopy}>Publishing changes the current checklist for everyone. Earlier achievements and individual memories remain intact. Members can choose to earn the new revision, with no additional collection reward points.</Text>
      {review?<View style={s.questComposer}>
        <Text style={s.sectionTitle}>Confirm proposed changes</Text>
        <Text style={s.sub}>{added.length} added · {removed.length} removed · {positionChanges} retained items change position</Text>
        {review.links.filter((link)=>removed.includes(link.activity_id)).map((link)=><View key={link.activity_id} style={s.adminRecord}><Text style={s.questDangerText}>Remove from checklist: {link.activity.title}</Text><Text style={s.sub}>{location(link.activity)} · Still a catalogue experience</Text></View>)}
        <Text style={s.memoryFieldLabel}>New ordered checklist</Text>
        {review.proposed_activities.map((activity,index)=><View key={activity.id} style={s.adminRecord}>
          <Text style={s.activityTitle}>{index+1}. {activity.title}</Text>
          <Text style={s.sub}>{location(activity)}{activity.category?' · '+activity.category:''}{added.includes(activity.id)?' · Added':currentIds.indexOf(activity.id)!==index?' · Previously #'+(currentIds.indexOf(activity.id)+1):''}</Text>
          {!!activity.description&&<Text style={s.profileCopy}>{activity.description}</Text>}
        </View>)}
        <Text style={s.memoryFieldLabel}>Change reason</Text><Text style={s.profileCopy}>{editor.reason.trim()}</Text>
        <Text style={s.sub}>This exact reviewed checklist and reason will be recorded in the revision history.</Text>
      </View>:<>
        <View style={s.questComposer}>
          <Text style={s.sectionTitle}>Proposed checklist · {ids.length}</Text>
          {ids.length===0&&<Text style={s.sub}>Add at least one published experience.</Text>}
          {ids.map((id,index)=>{
            const row=byId.get(id)??original.links.find((link)=>link.activity_id===id)?.activity,available=byId.get(id)?.publication_status==='published';
            return <View key={id} style={s.adminRecord}>
              <Text style={s.activityTitle}>{index+1}. {row?.title??'Unavailable experience'}</Text>
              {row&&<Text style={s.sub}>{location(row)}{currentIds.includes(id)?'':' · Added'}</Text>}
              {!available&&<Text style={s.catalogueError}>Unavailable in the current catalogue</Text>}
              <View style={s.questActions}>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Move '+(row?.title??'experience')+' up'} disabled={disabled||index===0} style={[s.questButton,(disabled||index===0)&&s.disabled]} onPress={()=>editCollectionRevision({activityIds:moveCollectionDraftItem(ids,id,-1)})}><Text style={s.questButtonText}>↑ Up</Text></TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Move '+(row?.title??'experience')+' down'} disabled={disabled||index===ids.length-1} style={[s.questButton,(disabled||index===ids.length-1)&&s.disabled]} onPress={()=>editCollectionRevision({activityIds:moveCollectionDraftItem(ids,id,1)})}><Text style={s.questButtonText}>↓ Down</Text></TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Remove '+(row?.title??'experience')+' from proposed checklist'} disabled={disabled} style={[s.questButton,s.questDangerButton,disabled&&s.disabled]} onPress={()=>editCollectionRevision({activityIds:ids.filter((item)=>item!==id)})}><Text style={[s.questButtonText,s.questDangerText]}>Remove</Text></TouchableOpacity>
              </View>
            </View>;
          })}
          {removed.length>0&&<Text style={s.sub}>{removed.length} removed from this checklist only; the experiences themselves remain available.</Text>}
        </View>
        <Text style={s.sectionTitle}>Add existing experiences</Text>
        <TextInput style={s.input} value={editor.search} editable={!disabled} accessibilityLabel="Search collection experiences" placeholder="Search by experience, city or country" onChangeText={(search)=>editCollectionRevision({search,limit:12})}/>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:7,paddingVertical:8}}>
          {[{id:'',name:'All cities',country:''},...data.cities].map((city)=><TouchableOpacity key={city.id||'all'} accessibilityRole="button" accessibilityState={{selected:editor.cityFilter===city.id,disabled}} disabled={disabled} style={[s.myListChip,editor.cityFilter===city.id&&s.myListChipActive]} onPress={()=>editCollectionRevision({cityFilter:city.id,limit:12})}><Text style={[s.myListChipText,editor.cityFilter===city.id&&s.myListChipTextActive]}>{city.name}{city.country?' · '+city.country:''}</Text></TouchableOpacity>)}
        </ScrollView>
        <Text style={s.sub}>{candidates.length} matching published experiences</Text>
        {candidates.slice(0,editor.limit).map((row)=><View key={row.id} style={[s.adminRecord,{flexDirection:'row',alignItems:'center',gap:10}]}>
          <View style={{flex:1}}><Text style={s.activityTitle}>{row.title}</Text><Text style={s.sub}>{location(row)}</Text></View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Add '+row.title} disabled={disabled||ids.length>=500} style={[s.questButton,(disabled||ids.length>=500)&&s.disabled]} onPress={()=>addCollectionRevisionItem(row.id)}><Text style={s.questButtonText}>＋ Add</Text></TouchableOpacity>
        </View>)}
        {editor.limit<candidates.length&&<TouchableOpacity accessibilityRole="button" disabled={disabled} style={s.secondaryButton} onPress={()=>editCollectionRevision({limit:editor.limit+12})}><Text style={s.secondaryButtonText}>Show more experiences</Text></TouchableOpacity>}
        <Text style={s.memoryFieldLabel}>Reason for this revision (required)</Text>
        <TextInput style={[s.input,{minHeight:80,textAlignVertical:'top'}]} value={editor.reason} maxLength={500} multiline editable={!disabled} accessibilityLabel="Collection revision reason" placeholder="Why is the checklist changing?" onChangeText={(reason)=>editCollectionRevision({reason})}/>
      </>}
      {!!blocked&&<Text style={s.sub}>{blocked}</Text>}
      {!!adminCollectionRevisionError&&<View><Text style={s.catalogueError} accessibilityRole="alert">{adminCollectionRevisionError}</Text><TouchableOpacity accessibilityRole="button" disabled={busy} style={s.secondaryButton} onPress={refreshAfterCollectionRevision}><Text style={s.secondaryButtonText}>Discard proposal and refresh catalogue</Text></TouchableOpacity></View>}
      <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled:disabled||!!blocked,busy}} disabled={disabled||!!blocked} style={[s.cta,(disabled||!!blocked)&&s.disabled]} onPress={()=>review?void confirmCollectionRevisionProposal():void reviewCollectionRevisionProposal()}><Text style={s.ctaText}>{busy?(review?'Publishing…':'Loading review…'):review?'Publish revision '+next:'Review proposed revision'}</Text></TouchableOpacity>
      {review&&!adminCollectionRevisionError&&<TouchableOpacity accessibilityRole="button" disabled={busy} style={s.secondaryButton} onPress={backToCollectionRevisionProposal}><Text style={s.secondaryButtonText}>Back to proposal</Text></TouchableOpacity>}
      <TouchableOpacity accessibilityRole="button" disabled={busy} style={[s.secondaryButton,busy&&s.disabled]} onPress={adminCollectionRevisionError?refreshAfterCollectionRevision:closeCollectionRevisionEditor}><Text style={s.secondaryButtonText}>Cancel</Text></TouchableOpacity>
    </View>;
  }

  function closeCollectionDraft(){
    setAdminCollectionDraft(null);setAdminCollectionDraftError('');
  }

  async function openCollectionDraft(row?:AdminCollectionRow){
    const userId=currentUserId,client=supabase;
    if(!client||!userId||currentUserIdRef.current!==userId||!catalogueAdminAllowed||!adminScreenActiveRef.current||
      adminDashboard?.userId!==userId||adminDraftPendingRef.current||(row&&!isEditableCollectionDraft(row)))return;
    closeCollectionDraft();setAdminCollectionEditorialError('');setAdminDraftFeedback('');
    if(!row){setAdminCollectionDraft(collectionDraftEditor(userId,null));return;}
    const operation={userId};adminDraftPendingRef.current=operation;setAdminDraftPending(operation);
    const stillCurrent=()=>currentUserIdRef.current===userId&&adminDraftPendingRef.current===operation&&adminScreenActiveRef.current;
    try{
      const snapshot=await readCollectionDraft(client,row.id,stillCurrent);
      if(stillCurrent())setAdminCollectionDraft(collectionDraftEditor(userId,snapshot));
    }catch(error){
      if(stillCurrent())setAdminCollectionDraftError(error&&typeof error==='object'&&'message'in error&&typeof error.message==='string'?error.message:'Could not open the collection draft.');
    }finally{
      if(adminDraftPendingRef.current===operation){adminDraftPendingRef.current=null;setAdminDraftPending(null);}
    }
  }

  function editCollectionDraftValues(changes:Partial<CollectionDraftValues>){
    if(adminDraftPendingRef.current)return;
    setAdminCollectionDraft((current)=>current?.userId===currentUserId?{...current,values:{...current.values,...changes}}:current);
    setAdminCollectionDraftError('');
  }

  function editCollectionDraftPicker(changes:Partial<Pick<CollectionDraftEditor,'search'|'cityFilter'|'limit'>>){
    if(adminDraftPendingRef.current)return;
    setAdminCollectionDraft((current)=>current?.userId===currentUserId?{...current,...changes}:current);
  }

  function addCollectionDraftItem(id:string){
    if(adminDraftPendingRef.current||!adminDashboard?.activities.some((row)=>row.id===id&&row.publication_status==='published'))return;
    setAdminCollectionDraft((current)=>{
      if(!current||current.userId!==currentUserId||current.values.activityIds.includes(id)||current.values.activityIds.length>=500)return current;
      return {...current,values:{...current.values,activityIds:[...current.values.activityIds,id]}};
    });setAdminCollectionDraftError('');
  }

  async function confirmCollectionDraft(){
    const editor=adminCollectionDraft,data=adminDashboard,userId=currentUserId,client=supabase;
    if(!client||!userId||!catalogueAdminAllowed||!adminScreenActiveRef.current||currentUserIdRef.current!==userId||
      !editor||editor.userId!==userId||data?.userId!==userId||adminDraftPendingRef.current)return;
    const operation={userId};adminDraftPendingRef.current=operation;setAdminDraftPending(operation);
    setAdminCollectionDraftError('');setAdminDraftFeedback('');
    const stillCurrent=()=>currentUserIdRef.current===userId&&adminDraftPendingRef.current===operation&&adminScreenActiveRef.current;
    try{
      await saveCollectionDraft(client,editor,data,stillCurrent);
      if(!stillCurrent())return;
      closeCollectionDraft();setAdminDraftFeedback(editor.original?'Collection draft updated. It remains private.':'New private collection draft saved.');
      setAdminView('collections');setAdminFilter('draft');setAdminCityFilter('');setAdminSearch('');
      setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);
    }catch(error){
      if(stillCurrent())setAdminCollectionDraftError(error&&typeof error==='object'&&'message'in error&&typeof error.message==='string'?error.message:'Could not save the collection draft. Refresh before retrying.');
    }finally{
      if(adminDraftPendingRef.current===operation){adminDraftPendingRef.current=null;setAdminDraftPending(null);}
    }
  }

  function renderCollectionDraftEditor(editor:CollectionDraftEditor,data:AdminDashboard){
    const values=editor.values,ids=values.activityIds;
    const busy=adminDraftPending?.userId===currentUserId,disabled=!!adminDraftPending||!catalogueAdminAllowed;
    const byId=new Map(data.activities.map((row)=>[row.id,row]));
    const cityMap=new Map(data.cities.map((row)=>[row.id,row]));
    const location=(row:AdminActivityRow)=>{const city=cityMap.get(row.city_id);return city?city.name+' · '+city.country:'Unknown city';};
    const selected=new Set(ids),query=editor.search.trim().toLowerCase();
    const candidates=data.activities.filter((row)=>row.publication_status==='published'&&!selected.has(row.id)&&
      (!editor.cityFilter||row.city_id===editor.cityFilter)&&[row.title,location(row),row.category??''].join(' ').toLowerCase().includes(query))
      .sort((a,b)=>location(a).localeCompare(location(b))||a.title.localeCompare(b.title));
    const unavailable=ids.filter((id)=>byId.get(id)?.publication_status!=='published').length;
    return <View style={s.adminRecord}>
      <Text style={s.sectionTitle}>{editor.original?'Edit collection draft':'Create collection draft'}</Text>
      <Text style={s.sub}>Private · Unverified. Only catalogue administrators can see this draft. Saving does not publish it.</Text>
      <Text style={s.memoryFieldLabel}>Collection title (required)</Text>
      <TextInput style={s.input} value={values.title} maxLength={160} editable={!disabled} accessibilityLabel="Collection title" placeholder="e.g. Five Incredible Coastal Walks" onChangeText={(title)=>editCollectionDraftValues({title})}/>
      <Text style={s.memoryFieldLabel}>Description (optional)</Text>
      <TextInput style={[s.input,s.storyInput]} value={values.description} maxLength={4000} multiline editable={!disabled} accessibilityLabel="Collection description" placeholder="What makes this collection worth exploring?" onChangeText={(description)=>editCollectionDraftValues({description})}/>
      <Text style={s.memoryFieldLabel}>Category (optional)</Text>
      <TextInput style={s.input} value={values.category} maxLength={80} editable={!disabled} accessibilityLabel="Collection category" placeholder="e.g. Outdoors, Sport, Landmarks" onChangeText={(category)=>editCollectionDraftValues({category})}/>
      <View style={s.questComposer}>
        <Text style={s.sectionTitle}>Collection checklist · {ids.length}</Text>
        <Text style={s.sub}>Use the arrows to arrange the experience order. Removing an item only removes its link to this private draft.</Text>
        {ids.length===0&&<Text style={s.sub}>No experiences yet. You can save an empty draft and add experiences later.</Text>}
        {!!unavailable&&<Text style={s.catalogueError} accessibilityRole="alert">Remove the {unavailable} unavailable {unavailable===1?'experience':'experiences'} before saving.</Text>}
        {ids.map((id,index)=>{
          const row=byId.get(id),available=row?.publication_status==='published';
          return <View key={id} style={s.adminRecord}>
            <Text style={s.activityTitle}>{index+1}. {row?.title??'Unavailable experience'}</Text>
            {row&&<Text style={s.sub}>{location(row)}</Text>}
            {!available&&<Text style={s.catalogueError}>Unavailable · remove from draft</Text>}
            <View style={s.questActions}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Move '+(row?.title??'experience')+' up'} disabled={disabled||index===0} style={[s.questButton,(disabled||index===0)&&s.disabled]} onPress={()=>editCollectionDraftValues({activityIds:moveCollectionDraftItem(ids,id,-1)})}><Text style={s.questButtonText}>↑ Up</Text></TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Move '+(row?.title??'experience')+' down'} disabled={disabled||index===ids.length-1} style={[s.questButton,(disabled||index===ids.length-1)&&s.disabled]} onPress={()=>editCollectionDraftValues({activityIds:moveCollectionDraftItem(ids,id,1)})}><Text style={s.questButtonText}>↓ Down</Text></TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Remove '+(row?.title??'experience')+' from draft'} disabled={disabled} style={[s.questButton,s.questDangerButton,disabled&&s.disabled]} onPress={()=>editCollectionDraftValues({activityIds:ids.filter((item)=>item!==id)})}><Text style={[s.questButtonText,s.questDangerText]}>Remove</Text></TouchableOpacity>
            </View>
          </View>;
        })}
      </View>
      <Text style={s.sectionTitle}>Add existing experiences</Text>
      <TextInput style={s.input} value={editor.search} editable={!disabled} accessibilityLabel="Search collection experiences" placeholder="Search by experience, city or country" onChangeText={(search)=>editCollectionDraftPicker({search,limit:12})}/>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:7,paddingVertical:8}}>
        {[{id:'',name:'All cities',country:''},...data.cities].map((city)=><TouchableOpacity key={city.id||'all'} accessibilityRole="button" accessibilityState={{selected:editor.cityFilter===city.id,disabled}} disabled={disabled} style={[s.myListChip,editor.cityFilter===city.id&&s.myListChipActive]} onPress={()=>editCollectionDraftPicker({cityFilter:city.id,limit:12})}><Text style={[s.myListChipText,editor.cityFilter===city.id&&s.myListChipTextActive]}>{city.name}{city.country?' · '+city.country:''}</Text></TouchableOpacity>)}
      </ScrollView>
      <Text style={s.sub}>{candidates.length} matching published experiences</Text>
      {candidates.length===0&&<Text style={s.sub}>No matching experiences available to add.</Text>}
      {candidates.slice(0,editor.limit).map((row)=><View key={row.id} style={[s.adminRecord,{flexDirection:'row',alignItems:'center',gap:10}]}>
        <View style={{flex:1}}><Text style={s.activityTitle}>{row.title}</Text><Text style={s.sub}>{location(row)}</Text></View>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Add '+row.title} disabled={disabled||ids.length>=500} style={[s.questButton,(disabled||ids.length>=500)&&s.disabled]} onPress={()=>addCollectionDraftItem(row.id)}><Text style={s.questButtonText}>＋ Add</Text></TouchableOpacity>
      </View>)}
      {editor.limit<candidates.length&&<TouchableOpacity accessibilityRole="button" disabled={disabled} style={s.secondaryButton} onPress={()=>editCollectionDraftPicker({limit:editor.limit+12})}><Text style={s.secondaryButtonText}>Show more experiences</Text></TouchableOpacity>}
      {!!adminCollectionDraftError&&<View><Text style={s.catalogueError} accessibilityRole="alert">{adminCollectionDraftError}</Text>
        <TouchableOpacity accessibilityRole="button" disabled={disabled} style={s.secondaryButton} onPress={()=>{closeCollectionDraft();setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);}}><Text style={s.secondaryButtonText}>Discard changes and refresh catalogue</Text></TouchableOpacity></View>}
      <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled:disabled||!values.title.trim()||!!unavailable,busy}} disabled={disabled||!values.title.trim()||!!unavailable} style={[s.cta,(disabled||!values.title.trim()||!!unavailable)&&s.disabled]} onPress={()=>void confirmCollectionDraft()}><Text style={s.ctaText}>{busy?'Saving…':'Save private draft'}</Text></TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" disabled={disabled} style={[s.secondaryButton,disabled&&s.disabled]} onPress={closeCollectionDraft}><Text style={s.secondaryButtonText}>Cancel</Text></TouchableOpacity>
    </View>;
  }

  function openCatalogueDraft(row?:AdminActivityRow,scoped=false) {
    const data=scoped?scopedSubmissionData:adminDashboard;
    const allowed=scoped?scopedExperiencesActive&&administrationAllowed&&(!row||!!ownGeographicAccess?.city_ids.includes(row.city_id)):catalogueAdminAllowed;
    if(!allowed||!currentUserId||currentUserIdRef.current!==currentUserId||data?.userId!==currentUserId||adminDraftPendingRef.current||(row&&(!isEditableCatalogueDraft(row)||!data.activities.some(a=>a.id===row.id))))return;
    setAdminDraftError('');setAdminDraftFeedback('');
    setAdminDraftEditor({userId:currentUserId,original:row??null,values:{
      cityId:row?.city_id??(adminCityFilter||(scoped&&data.cities.length===1?data.cities[0].id:'')),title:row?.title??'',description:row?.description??'',category:row?.category??'',
      estimatedMinutes:row?.estimated_minutes==null?'':String(row.estimated_minutes),address:row?.address??'',websiteUrl:row?.website_url??''
    }});
  }

  function editCatalogueDraftField<K extends keyof AdminDraftValues>(field:K,value:AdminDraftValues[K]) {
    if(adminDraftPendingRef.current)return;
    setAdminDraftEditor((current)=>current&&current.userId===currentUserId?{...current,values:{...current.values,[field]:value}}:current);
    setAdminDraftError('');
  }

  async function saveCatalogueDraft(scoped=false) {
    const editor=adminDraftEditor,data=scoped?scopedSubmissionData:adminDashboard,userId=currentUserId,client=supabase;
    const allowed=scoped?scopedExperiencesActive&&administrationAllowed&&!!editor&&!!ownGeographicAccess?.city_ids.includes(editor.values.cityId):catalogueAdminAllowed;
    if(!client||!userId||!allowed||currentUserIdRef.current!==userId||!editor||editor.userId!==userId||!data||data.userId!==userId||adminDraftPendingRef.current)return;
    const operation={userId};adminDraftPendingRef.current=operation;setAdminDraftPending(operation);setAdminDraftError('');setAdminDraftFeedback('');
    try{
      const visit=scopedSubmissionVisit.current;
      const stillCurrent=()=>currentUserIdRef.current===userId&&(!scoped||(scopedExperiencesActiveRef.current&&scopedSubmissionVisit.current===visit));
      const row=await writeCatalogueDraft(client,editor,data.cities,stillCurrent,scoped);
      if(!stillCurrent())return;
      setAdminDraftEditor(null);setAdminDraftFeedback(editor.original?'Draft updated. It is still private.':'New private draft saved.');
      if(scoped){setAdminFilter('draft');setAdminCityFilter(row.city_id);setAdminSearch('');refreshScopedExperiences();return;}
      setAdminView('experiences');setAdminFilter('draft');setAdminCityFilter(row.city_id);setAdminSearch('');
      setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);
    }catch(error){
      if(currentUserIdRef.current===userId)setAdminDraftError(error&&typeof error==='object'&&'message' in error&&typeof error.message==='string'?error.message:'Could not save the draft.');
    }finally{
      if(adminDraftPendingRef.current===operation){adminDraftPendingRef.current=null;setAdminDraftPending(null);}
    }
  }

  function renderCatalogueDraftEditor(editor:AdminDraftEditor,data:AdminDashboard,scoped=false) {
    const values=editor.values;
    const busy=adminDraftPending?.userId===currentUserId;
    const disabled=busy||!!adminDraftPending||!(scoped?scopedExperiencesActive&&administrationAllowed&&(!values.cityId||!!ownGeographicAccess?.city_ids.includes(values.cityId)):catalogueAdminAllowed);
    return <View style={s.adminRecord}>
      <Text style={s.sectionTitle}>{editor.original?'Edit private draft':'Create experience draft'}</Text>
      <Text style={s.sub}>Draft · Unverified · Outside official city list. Only catalogue administrators can see it.</Text>
      <DraftCityPicker key={editor.userId+':'+(editor.original?.id??'new')} cityId={values.cityId} disabled={disabled}
        locked={!!(scoped&&editor.original)}
        cities={data.cities.filter(city=>!scoped||(ownGeographicAccess?.city_ids.includes(city.id)&&(!editor.original||city.id===editor.original.city_id)))}
        onSelect={id=>editCatalogueDraftField('cityId',id)}/>
      <Text style={s.memoryFieldLabel}>Experience title (required)</Text>
      <TextInput style={s.input} value={values.title} maxLength={160} editable={!disabled} accessibilityLabel="Experience title" placeholder="What should explorers experience?" onChangeText={(value)=>editCatalogueDraftField('title',value)}/>
      <Text style={s.memoryFieldLabel}>Description</Text>
      <TextInput style={[s.input,s.storyInput]} value={values.description} maxLength={4000} multiline editable={!disabled} accessibilityLabel="Experience description" placeholder="What makes this experience special?" onChangeText={(value)=>editCatalogueDraftField('description',value)}/>
      <Text style={s.memoryFieldLabel}>Category</Text>
      <View style={s.myListChipRow}>
        {['',...catalogueDraftCategories].map((category)=><TouchableOpacity key={category||'none'} accessibilityRole="button" accessibilityState={{selected:values.category===category,disabled}}
          disabled={disabled} style={[s.myListChip,values.category===category&&s.myListChipActive]} onPress={()=>editCatalogueDraftField('category',category)}>
          <Text style={[s.myListChipText,values.category===category&&s.myListChipTextActive]}>{category||'Not selected'}</Text>
        </TouchableOpacity>)}
      </View>
      <Text style={s.memoryFieldLabel}>Estimated duration (minutes)</Text>
      <TextInput style={s.input} value={values.estimatedMinutes} keyboardType="number-pad" maxLength={5} editable={!disabled} accessibilityLabel="Estimated minutes" placeholder="Optional · e.g. 90" onChangeText={(value)=>editCatalogueDraftField('estimatedMinutes',value)}/>
      <Text style={s.memoryFieldLabel}>Address</Text>
      <TextInput style={s.input} value={values.address} maxLength={240} editable={!disabled} accessibilityLabel="Experience address" placeholder="Optional" onChangeText={(value)=>editCatalogueDraftField('address',value)}/>
      <Text style={s.memoryFieldLabel}>Official website URL</Text>
      <TextInput style={s.input} value={values.websiteUrl} maxLength={1000} autoCapitalize="none" autoCorrect={false} keyboardType="url" editable={!disabled} accessibilityLabel="Official website URL" placeholder="https:// (optional)" onChangeText={(value)=>editCatalogueDraftField('websiteUrl',value)}/>
      {!!adminDraftError&&<Text style={s.catalogueError} accessibilityRole="alert">{adminDraftError}</Text>}
      <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled:disabled||!values.cityId||!values.title.trim(),busy}}
        style={[s.cta,(disabled||!values.cityId||!values.title.trim())&&s.disabled]} disabled={disabled||!values.cityId||!values.title.trim()}
        onPress={()=>void saveCatalogueDraft(scoped)}><Text style={s.ctaText}>{busy?'Saving draft…':'Save private draft'}</Text></TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={()=>{setAdminDraftEditor(null);setAdminDraftError('');}} style={[s.secondaryButton,busy&&s.disabled]}><Text style={s.secondaryButtonText}>Cancel</Text></TouchableOpacity>
    </View>;
  }

  function closeCorrectionViews(){
    correctionHistoryVersion.current++;
    setAdminCorrection(null);setAdminCorrectionError('');setAdminCorrectionHistory(null);
  }

  function openPublishedCorrection(row:AdminActivityRow,scoped=false){
    const data=scoped?scopedSubmissionData:adminDashboard;
    const allowed=scoped?scopedExperiencesActive&&administrationAllowed&&!!ownGeographicAccess?.city_ids.includes(row.city_id):catalogueAdminAllowed&&adminScreenActiveRef.current;
    if(!allowed||!currentUserId||currentUserIdRef.current!==currentUserId||data?.userId!==currentUserId||!data.activities.some(a=>a.id===row.id)||adminDraftPendingRef.current||row.publication_status!=='published')return;
    closeCorrectionViews();setAdminDraftFeedback('');
    setAdminCorrection({userId:currentUserId,original:row,values:correctionFormValues(row),reason:'',review:null});
  }

  function editPublishedCorrectionField<K extends keyof AdminDraftValues>(field:K,value:AdminDraftValues[K]){
    if(field==='cityId'||adminDraftPendingRef.current)return;
    setAdminCorrection((current)=>current?.userId===currentUserId?{...current,values:{...current.values,[field]:value},review:null}:current);
    setAdminCorrectionError('');
  }

  function reviewPublishedCorrection(scoped=false){
    const data=scoped?scopedSubmissionData:adminDashboard;
    const allowed=scoped?scopedExperiencesActive&&administrationAllowed&&!!adminCorrection&&!!ownGeographicAccess?.city_ids.includes(adminCorrection.original.city_id):catalogueAdminAllowed;
    if(!adminCorrection||!data||adminCorrection.userId!==currentUserId||data.userId!==currentUserId||!allowed||adminDraftPendingRef.current)return;
    try{
      const review=preparePublishedCorrection(adminCorrection,data.cities,data.activities);
      setAdminCorrection({...adminCorrection,review});setAdminCorrectionError('');
    }catch(error){setAdminCorrectionError(error instanceof Error?error.message:'Could not review correction.');}
  }

  async function confirmPublishedCorrection(scoped=false){
    const editor=adminCorrection,userId=currentUserId,client=supabase;
    const allowed=scoped?scopedExperiencesActive&&administrationAllowed&&!!editor&&!!ownGeographicAccess?.city_ids.includes(editor.original.city_id):catalogueAdminAllowed&&adminScreenActiveRef.current;
    if(!client||!userId||!allowed||currentUserIdRef.current!==userId||
      !editor?.review||editor.userId!==userId||adminDraftPendingRef.current)return;
    const operation={userId};adminDraftPendingRef.current=operation;setAdminDraftPending(operation);setAdminCorrectionError('');setAdminDraftFeedback('');
    const ownerCurrent=()=>currentUserIdRef.current===userId&&adminDraftPendingRef.current===operation;
    const visit=scopedSubmissionVisit.current;
    const screenCurrent=()=>scoped?(scopedExperiencesActiveRef.current&&scopedSubmissionVisit.current===visit):adminScreenActiveRef.current;
    try{
      const row=await savePublishedCorrection(client,editor,()=>ownerCurrent()&&screenCurrent(),scoped);
      if(!ownerCurrent())return;
      // Refresh existing read models; update only canonical display fields, never journal data or list order.
      setAllActivities((current)=>current.map((item)=>correctedActivityDetails(item,row)));
      setFeaturedActivities((current)=>current.map((item)=>correctedActivityDetails(item,row)));
      setSelectedActivity((current)=>current?correctedActivityDetails(current,row):current);
      setSavedActivities((current)=>current.map((item)=>correctedActivityDetails(item,row)));
      setCompletedActivities((current)=>current.map((item)=>correctedActivityDetails(item,row)));
      setViewedProfileMemories((current)=>current.map((item)=>correctedActivityDetails(item,row)));
      setCatalogueLoading(true);setCatalogueRefresh((value)=>value+1);
      setSavedListRefresh((value)=>value+1);setCollectionRefresh((value)=>value+1);setCommunityFeedRefresh((value)=>value+1);
      if(!screenCurrent())return;
      closeCorrectionViews();setAdminDraftFeedback('Published experience updated. Its existing saves, Memories and history are unchanged.');
      if(scoped){setAdminFilter('published');setAdminCityFilter(row.city_id);setAdminSearch('');refreshScopedExperiences();return;}
      setAdminView('experiences');setAdminFilter('published');setAdminCityFilter(row.city_id);setAdminSearch('');
      setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);
    }catch(error){
      if(ownerCurrent()&&screenCurrent())setAdminCorrectionError(error&&typeof error==='object'&&'message'in error&&typeof error.message==='string'?error.message:'Could not save the correction.');
    }finally{
      if(adminDraftPendingRef.current===operation){adminDraftPendingRef.current=null;setAdminDraftPending(null);}
    }
  }

  function closeLifecycleReview(){
    setAdminLifecycle(null);setAdminLifecycleError('');
  }

  function openLifecycleReview(row:AdminActivityRow,action:LifecycleAction,scoped=false){
    const data=scoped?scopedSubmissionData:adminDashboard;
    const allowed=scoped?scopedExperiencesActiveRef.current&&administrationAllowed&&!!ownGeographicAccess?.city_ids.includes(row.city_id):catalogueAdminAllowed&&adminScreenActiveRef.current;
    if(!allowed||!currentUserId||currentUserIdRef.current!==currentUserId||data?.userId!==currentUserId||
      !data.activities.some(a=>a.id===row.id)||adminDraftPendingRef.current||lifecycleAction(row)!==action||lifecycleBlockReason(row,data,scoped))return;
    setAdminDraftFeedback('');setAdminLifecycleError('');
    setAdminLifecycle({userId:currentUserId,row,action,reason:'',scoped});
  }

  async function confirmLifecycleReview(){
    const review=adminLifecycle,userId=currentUserId,client=supabase,scoped=review?.scoped===true,data=scoped?scopedSubmissionData:adminDashboard;
    const allowed=scoped?scopedExperiencesActiveRef.current&&administrationAllowed&&!!review&&!!ownGeographicAccess?.city_ids.includes(review.row.city_id):catalogueAdminAllowed&&adminScreenActiveRef.current;
    if(!client||!userId||!allowed||currentUserIdRef.current!==userId||
      !review||review.userId!==userId||data?.userId!==userId||!data.activities.some(a=>a.id===review.row.id)||adminDraftPendingRef.current)return;
    const blocked=lifecycleBlockReason(review.row,data,scoped);
    if(blocked){setAdminLifecycleError(blocked);return;}
    const operation={userId};adminDraftPendingRef.current=operation;setAdminDraftPending(operation);
    setAdminLifecycleError('');setAdminDraftFeedback('');
    const ownerCurrent=()=>currentUserIdRef.current===userId&&adminDraftPendingRef.current===operation;
    const visit=scopedSubmissionVisit.current;
    const screenCurrent=()=>scoped?(scopedExperiencesActiveRef.current&&scopedSubmissionVisit.current===visit):adminScreenActiveRef.current;
    try{
      const row=await applyLifecycleReview(client,review,()=>ownerCurrent()&&screenCurrent());
      if(!ownerCurrent())return;
      // Preserve historical rows and per-member fields; only the canonical availability changes.
      setAllActivities((current)=>current.map((item)=>activityAvailability(item,row)));
      setFeaturedActivities((current)=>current.map((item)=>activityAvailability(item,row)).filter((item)=>item.publicationStatus==='published'));
      setSelectedActivity((current)=>current?activityAvailability(current,row):current);
      setSavedActivities((current)=>current.map((item)=>activityAvailability(item,row)));
      setCompletedActivities((current)=>current.map((item)=>activityAvailability(item,row)));
      setViewedProfileMemories((current)=>current.map((item)=>activityAvailability(item,row)));
      setCatalogueLoading(true);setCatalogueRefresh((value)=>value+1);
      savedListVersion.current++;setSavedListRefresh((value)=>value+1);setCollectionRefresh((value)=>value+1);setCommunityFeedRefresh((value)=>value+1);
      if(!screenCurrent())return;
      closeLifecycleReview();
      setAdminDraftFeedback(review.action==='archive'?'Experience archived. Existing saves, Memories and earned achievements are retained.':'Experience restored to discovery with its previous official-list selection and verification unchanged.');
      setAdminFilter(row.publication_status);setAdminCityFilter(row.city_id);setAdminSearch('');
      if(scoped){refreshScopedExperiences();return;}
      setAdminView('experiences');setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);
    }catch(error){
      if(ownerCurrent()&&screenCurrent())setAdminLifecycleError(error&&typeof error==='object'&&'message'in error&&typeof error.message==='string'?error.message:'Could not confirm the availability change. Refresh before retrying.');
    }finally{
      if(adminDraftPendingRef.current===operation){adminDraftPendingRef.current=null;setAdminDraftPending(null);}
    }
  }

  function renderLifecycleReview(review:LifecycleReview,data:AdminDashboard){
    const row=review.row,archive=review.action==='archive',city=data.cities.find((entry)=>entry.id===row.city_id);
    const scoped=review.scoped,busy=adminDraftPending?.userId===currentUserId,blocked=lifecycleBlockReason(row,data,scoped);
    const allowed=scoped?scopedExperiencesActive&&administrationAllowed&&!!ownGeographicAccess?.city_ids.includes(row.city_id):catalogueAdminAllowed;
    const disabled=!!adminDraftPending||!allowed||!!blocked||!review.reason.trim()||review.reason.trim().length>500||!!adminLifecycleError;
    return <View style={s.adminRecord}>
      <Text style={s.sectionTitle}>{archive?'Archive experience':'Restore experience'}</Text>
      <Text style={s.activityTitle}>{row.title}</Text><Text style={s.sub}>{city?city.name+' · '+city.country:'Unknown city'}</Text>
      <View style={s.myListChipRow}>
        <Text style={s.adminStatus}>{row.publication_status.toUpperCase()} → {archive?'ARCHIVED':'PUBLISHED'}</Text>
        <Text style={s.adminStatus}>{row.verification_status.toUpperCase()}</Text>
        <Text style={s.adminStatus}>{row.is_official_city_list?'OFFICIAL SELECTION RETAINED':'OUTSIDE OFFICIAL LIST'}</Text>
      </View>
      <View style={s.questComposer}>
        <Text style={s.activityTitle}>Before you confirm</Text>
        <Text style={s.profileCopy}>{archive?'This will hide the experience from discovery and new saves, completions, plan additions and catalogue-linked posts. Existing saved ideas, Memories, travel plans, posts, points and earned achievements remain. It will not count toward the current official city checklist while archived.':'This republishes the same experience, not a new copy. Its previous verification and official-list selection are retained. Existing Memories, saves and earned achievements remain unchanged.'}</Text>
      </View>
      <Text style={s.memoryFieldLabel}>Reason for {archive?'archiving':'restoring'} (required)</Text>
      <TextInput accessibilityLabel="Availability change reason" style={[s.input,{minHeight:80,textAlignVertical:'top'}]} multiline maxLength={500} editable={!busy&&!adminLifecycleError}
        value={review.reason} onChangeText={(reason)=>{if(!adminDraftPendingRef.current)setAdminLifecycle((current)=>current?.userId===currentUserId?{...current,reason}:current);}} placeholder={archive?'Why is this experience unavailable?':'Why is this experience available again?'}/>
      {!!blocked&&<Text style={s.catalogueError} accessibilityRole="alert">{blocked}</Text>}
      {!!adminLifecycleError&&<><Text style={s.catalogueError} accessibilityRole="alert">{adminLifecycleError}</Text><TouchableOpacity accessibilityRole="button" disabled={busy} style={s.secondaryButton} onPress={()=>{closeLifecycleReview();setCatalogueRefresh((value)=>value+1);setSavedListRefresh((value)=>value+1);setCollectionRefresh((value)=>value+1);setCommunityFeedRefresh((value)=>value+1);if(scoped){refreshScopedExperiences();setAdminRoleRefresh(v=>v+1);}else{setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);}}}><Text style={s.secondaryButtonText}>Refresh catalogue and review again</Text></TouchableOpacity></>}
      <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled,busy}} disabled={disabled} style={[s.cta,disabled&&s.disabled]} onPress={()=>void confirmLifecycleReview()}>
        <Text style={s.ctaText}>{busy?'Confirming…':archive?'Confirm archive':'Confirm restore'}</Text>
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" disabled={busy} style={[s.secondaryButton,busy&&s.disabled]} onPress={closeLifecycleReview}><Text style={s.secondaryButtonText}>Cancel</Text></TouchableOpacity>
    </View>;
  }

  async function openPublishedCorrectionHistory(row:Pick<AdminActivityRow,'id'|'title'>,scoped=false){
    const userId=currentUserId,client=supabase;
    const data=scoped?scopedSubmissionData:adminDashboard;
    const cityId=data?.activities.find(a=>a.id===row.id)?.city_id;
    const allowed=scoped?scopedExperiencesActive&&administrationAllowed&&!!cityId&&!!ownGeographicAccess?.city_ids.includes(cityId):catalogueAdminAllowed&&adminScreenActiveRef.current;
    if(!client||!userId||!allowed||data?.userId!==userId||adminDraftPendingRef.current)return;
    closeCorrectionViews();
    const version=++correctionHistoryVersion.current;
    const visit=scopedSubmissionVisit.current;
    const stillCurrent=()=>currentUserIdRef.current===userId&&(scoped?(scopedExperiencesActiveRef.current&&scopedSubmissionVisit.current===visit):adminScreenActiveRef.current)&&correctionHistoryVersion.current===version;
    setAdminCorrectionHistory({userId,activityId:row.id,title:row.title,rows:[],loading:true,error:''});
    try{
      const rows=await readPublishedCorrectionHistory(client,row.id,userId,stillCurrent,scoped?cityId:undefined);
      if(stillCurrent())setAdminCorrectionHistory({userId,activityId:row.id,title:row.title,rows:rows??[],loading:false,error:rows?'':'Administrator access is required to view edit history.'});
    }catch(error){
      if(stillCurrent())setAdminCorrectionHistory({userId,activityId:row.id,title:row.title,rows:[],loading:false,error:error&&typeof error==='object'&&'message'in error&&typeof error.message==='string'?error.message:'Could not load edit history.'});
    }
  }

  function renderCorrectionChanges(before:PublishedCorrectionValues,after:PublishedCorrectionValues){
    return correctionFields.filter((key)=>before[key]!==after[key]).map((key)=><View key={key} style={s.questComposer}>
      <Text style={s.memoryFieldLabel}>{correctionLabels[key]}</Text>
      <Text style={s.sub}>Before: {before[key]??'Not set'}</Text>
      <Text style={s.profileCopy}>After: {after[key]??'Not set'}</Text>
    </View>);
  }

  function renderPublishedCorrection(editor:PublishedCorrectionEditor,data:AdminDashboard,scoped=false){
    const row=editor.original,values=editor.values,review=editor.review;
    const city=data.cities.find((item)=>item.id===row.city_id);
    const busy=adminDraftPending?.userId===currentUserId,disabled=!!adminDraftPending||!(scoped?scopedExperiencesActive&&administrationAllowed&&!!ownGeographicAccess?.city_ids.includes(row.city_id):catalogueAdminAllowed);
    const categories=[...new Set(['',...catalogueDraftCategories,row.category??''])];
    return <View style={s.adminRecord}>
      <Text style={s.sectionTitle}>{review?'Review published correction':'Edit published experience'}</Text>
      <Text style={s.activityTitle}>{row.title}</Text>
      <Text style={s.sub}>{city?city.name+' · '+city.country:'Unknown city'} · Published</Text>
      <View style={s.myListChipRow}><Text style={s.adminStatus}>{row.verification_status.toUpperCase()}</Text><Text style={s.adminStatus}>{row.is_official_city_list?'OFFICIAL CITY LIST':'OUTSIDE OFFICIAL LIST'}</Text></View>
      <Text style={s.profileCopy}>Correct details for the same real-world experience. City, image, verification and official placement cannot change here. Members keep their existing Memories and saves.</Text>
      {review?<>
        {renderCorrectionChanges(row,review.values)}
        <View style={s.questComposer}><Text style={s.memoryFieldLabel}>Reason for correction</Text><Text style={s.profileCopy}>{review.reason}</Text></View>
        <Text style={s.sub}>Confirm that this is the same experience. The correction becomes public immediately and is recorded in private edit history.</Text>
      </>:<>
        <Text style={s.memoryFieldLabel}>Experience title</Text>
        <TextInput style={s.input} value={values.title} maxLength={160} editable={!disabled} accessibilityLabel="Experience title" onChangeText={(value)=>editPublishedCorrectionField('title',value)}/>
        <Text style={s.memoryFieldLabel}>Description</Text>
        <TextInput style={[s.input,s.storyInput]} value={values.description} maxLength={4000} multiline editable={!disabled} accessibilityLabel="Experience description" onChangeText={(value)=>editPublishedCorrectionField('description',value)}/>
        <Text style={s.memoryFieldLabel}>Category</Text>
        <View style={s.myListChipRow}>{categories.map((category)=><TouchableOpacity key={category||'none'} accessibilityRole="button" accessibilityState={{selected:values.category===category,disabled}} disabled={disabled} style={[s.myListChip,values.category===category&&s.myListChipActive]} onPress={()=>editPublishedCorrectionField('category',category)}><Text style={[s.myListChipText,values.category===category&&s.myListChipTextActive]}>{category||'Not selected'}</Text></TouchableOpacity>)}</View>
        <Text style={s.memoryFieldLabel}>Estimated duration (minutes)</Text>
        <TextInput style={s.input} value={values.estimatedMinutes} keyboardType="number-pad" maxLength={5} editable={!disabled} accessibilityLabel="Estimated minutes" placeholder="Optional" onChangeText={(value)=>editPublishedCorrectionField('estimatedMinutes',value)}/>
        <Text style={s.memoryFieldLabel}>Address</Text>
        <TextInput style={s.input} value={values.address} maxLength={240} editable={!disabled} accessibilityLabel="Experience address" placeholder="Optional" onChangeText={(value)=>editPublishedCorrectionField('address',value)}/>
        <Text style={s.memoryFieldLabel}>Official website URL</Text>
        <TextInput style={s.input} value={values.websiteUrl} maxLength={1000} autoCapitalize="none" autoCorrect={false} keyboardType="url" editable={!disabled} accessibilityLabel="Official website URL" placeholder="https:// (optional)" onChangeText={(value)=>editPublishedCorrectionField('websiteUrl',value)}/>
        <Text style={s.memoryFieldLabel}>Reason for correction (required)</Text>
        <TextInput style={[s.input,s.storyInput]} value={editor.reason} maxLength={500} multiline editable={!disabled} accessibilityLabel="Reason for correction" placeholder="What changed and why?" onChangeText={(reason)=>{if(!adminDraftPendingRef.current){setAdminCorrection((current)=>current?.userId===currentUserId?{...current,reason,review:null}:current);setAdminCorrectionError('');}}}/>
      </>}
      {!!adminCorrectionError&&<Text style={s.catalogueError} accessibilityRole="alert">{adminCorrectionError}</Text>}
      {review&&!!adminCorrectionError&&<TouchableOpacity accessibilityRole="button" disabled={disabled} style={s.secondaryButton} onPress={()=>{if(scoped){refreshScopedExperiences();setAdminRoleRefresh(v=>v+1);}else{closeCorrectionViews();setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);}}}><Text style={s.secondaryButtonText}>Refresh catalogue and start again</Text></TouchableOpacity>}
      <TouchableOpacity accessibilityRole="button" disabled={disabled||!editor.reason.trim()||!values.title.trim()} style={[s.cta,(disabled||!editor.reason.trim()||!values.title.trim())&&s.disabled]} onPress={()=>review?void confirmPublishedCorrection(scoped):reviewPublishedCorrection(scoped)}><Text style={s.ctaText}>{busy?'Saving…':review?'Confirm correction to published experience':'Review changes'}</Text></TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" disabled={disabled} style={s.secondaryButton} onPress={()=>{if(review){setAdminCorrection({...editor,review:null});setAdminCorrectionError('');}else closeCorrectionViews();}}><Text style={s.secondaryButtonText}>{review?'Back to editing':'Cancel'}</Text></TouchableOpacity>
    </View>;
  }

  function renderPublishedCorrectionHistory(history:CorrectionHistory,scoped=false){
    return <View style={s.adminRecord}>
      <Text style={s.sectionTitle}>Edit history</Text><Text style={s.activityTitle}>{history.title}</Text>
      <Text style={s.sub}>Private catalogue administrator record.</Text>
      {history.loading?<ActivityIndicator color="#C96E4F"/>:history.error?<><Text style={s.catalogueError} accessibilityRole="alert">{history.error}</Text><TouchableOpacity accessibilityRole="button" style={s.secondaryButton} onPress={()=>void openPublishedCorrectionHistory({id:history.activityId,title:history.title},scoped)}><Text style={s.secondaryButtonText}>Try again</Text></TouchableOpacity></>:history.rows.length===0?<Text style={s.sub}>No published edits or availability changes recorded yet.</Text>:history.rows.map((entry)=><View key={entry.id} style={s.adminRecord}>
        <Text style={s.activityTitle}>{entry.reason}</Text><Text style={s.sub}>{entry.editorName} · {new Date(entry.edited_at).toLocaleString()}</Text>
        {entry.before_content.publication_status!==entry.after_content.publication_status&&<View style={s.questComposer}><Text style={s.memoryFieldLabel}>Availability</Text><Text style={s.sub}>Before: {entry.before_content.publication_status}</Text><Text style={s.profileCopy}>After: {entry.after_content.publication_status}</Text></View>}
        {renderCorrectionChanges(entry.before_content,entry.after_content)}
      </View>)}
      <TouchableOpacity accessibilityRole="button" style={s.secondaryButton} onPress={closeCorrectionViews}><Text style={s.secondaryButtonText}>Back to catalogue</Text></TouchableOpacity>
    </View>;
  }

  function openEditorialReview(row:AdminActivityRow,action:AdminEditorialAction,scoped=false) {
    const data=scoped?scopedSubmissionData:adminDashboard;
    const allowed=scoped?scopedExperiencesActive&&administrationAllowed&&!!ownGeographicAccess?.city_ids.includes(row.city_id):catalogueAdminAllowed;
    if(!allowed||!currentUserId||currentUserIdRef.current!==currentUserId||data?.userId!==currentUserId||!data.activities.some(a=>a.id===row.id)||adminDraftPendingRef.current||
      !availableCatalogueActions(row).includes(action))return;
    setAdminEditorialError('');setAdminDraftFeedback('');setAdminDraftEditor(null);
    setAdminEditorialReview({userId:currentUserId,row,action});
  }

  async function confirmEditorialReview(scoped=false) {
    const review=adminEditorialReview,userId=currentUserId,client=supabase;
    const allowed=scoped?scopedExperiencesActive&&administrationAllowed&&!!review&&!!ownGeographicAccess?.city_ids.includes(review.row.city_id):catalogueAdminAllowed;
    if(!client||!userId||!allowed||currentUserIdRef.current!==userId||!review||review.userId!==userId||adminDraftPendingRef.current)return;
    const operation={userId};adminDraftPendingRef.current=operation;setAdminDraftPending(operation);
    setAdminEditorialError('');setAdminDraftFeedback('');
    const visit=scopedSubmissionVisit.current;
    const stillCurrent=()=>currentUserIdRef.current===userId&&(!scoped||(scopedExperiencesActiveRef.current&&scopedSubmissionVisit.current===visit));
    try{
      if(scoped){const access=await readGeographicAccess(client,userId);if(!stillCurrent()||!access.city_ids.includes(review.row.city_id))throw new Error('Administrator access is required for this city.');}
      const row=await applyEditorialReview(client,review,stillCurrent);
      if(currentUserIdRef.current!==userId)return;
      if(scoped&&!stillCurrent()){setCatalogueLoading(true);setCatalogueRefresh(v=>v+1);return;}
      setAdminEditorialReview(null);
      setAdminDraftFeedback(review.action==='verify'?(row.publication_status==='draft'?'Verified. This draft remains private.':'Verified. Publication and official status are unchanged.'):
        review.action==='return_to_review'?'Private draft returned to editing.':
        review.action==='publish'?'Published. This experience is discoverable outside the official city list.':
        review.action==='add_official'?'Added to the official city list.':'Removed from the official city list. The experience remains published.');
      setAdminView('experiences');setAdminFilter(row.publication_status);setAdminCityFilter(row.city_id);setAdminSearch('');
      if(scoped){refreshScopedExperiences();}else{setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);}
      // Refresh the member catalogue so city counts and official progress are
      // recalculated without altering saves, completions or earned snapshots.
      setCatalogueLoading(true);setCatalogueRefresh((value)=>value+1);
    }catch(error){
      if(stillCurrent())setAdminEditorialError(error&&typeof error==='object'&&'message'in error&&typeof error.message==='string'?error.message:'Could not confirm the editorial action.');
    }finally{
      if(adminDraftPendingRef.current===operation){adminDraftPendingRef.current=null;setAdminDraftPending(null);}
    }
  }

  function renderEditorialReview(review:AdminEditorialReview,data:AdminDashboard,scoped=false) {
    const row=review.row;const city=data.cities.find((entry)=>entry.id===row.city_id);
    const busy=adminDraftPending?.userId===currentUserId;
    const disabled=!!adminDraftPending||!(scoped?scopedExperiencesActive&&administrationAllowed&&!!ownGeographicAccess?.city_ids.includes(row.city_id):catalogueAdminAllowed);
    return <View style={s.adminRecord}>
      <Text style={s.sectionTitle}>{editorialActionLabels[review.action]}</Text>
      <Text style={s.activityTitle}>{row.title}</Text>
      <Text style={s.sub}>{city?city.name+' · '+city.country:'Unknown city'}</Text>
      <View style={s.myListChipRow}>
        <Text style={s.adminStatus}>{row.publication_status.toUpperCase()}</Text>
        <Text style={s.adminStatus}>{row.verification_status.toUpperCase()}</Text>
        <Text style={s.adminStatus}>{row.is_official_city_list?'OFFICIAL CITY LIST':'OUTSIDE OFFICIAL LIST'}</Text>
      </View>
      {!!row.description&&<Text style={s.profileCopy}>{row.description}</Text>}
      <Text style={s.sub}>{row.category||'No category'} · {row.estimated_minutes===null?'Flexible timing':row.estimated_minutes+' min'}</Text>
      {!!row.address&&<Text style={s.sub}>Address: {row.address}</Text>}
      {!!row.website_url&&<Text style={s.sub}>Website: {row.website_url}</Text>}
      {!!row.image_url&&<Text style={s.sub}>Image URL: {row.image_url}</Text>}
      <View style={[s.questComposer,{marginTop:8}]}>
        <Text style={s.activityTitle}>Before you confirm</Text>
        <Text style={s.profileCopy}>{editorialActionDescriptions[review.action]}</Text>
      </View>
      {!!adminEditorialError&&<View>
        <Text style={s.catalogueError} accessibilityRole="alert">{adminEditorialError}</Text>
        <TouchableOpacity accessibilityRole="button" disabled={busy} style={{alignSelf:'flex-start',paddingVertical:8}} onPress={()=>{
          if(scoped){refreshScopedExperiences();setAdminRoleRefresh(v=>v+1);}else{setAdminEditorialReview(null);setAdminEditorialError('');setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);}
        }}><Text style={s.seeAll}>Refresh and review again</Text></TouchableOpacity>
      </View>}
      <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled,busy}} disabled={disabled}
        style={[s.cta,disabled&&s.disabled]} onPress={()=>void confirmEditorialReview(scoped)}>
        <Text style={s.ctaText}>{busy?'Confirming…':review.action==='verify'?'Confirm verification':'Confirm '+editorialActionLabels[review.action].toLowerCase()}</Text>
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={()=>{setAdminEditorialReview(null);setAdminEditorialError('');}}
        style={[s.secondaryButton,busy&&s.disabled]}><Text style={s.secondaryButtonText}>Cancel</Text></TouchableOpacity>
    </View>;
  }

  function openSubmissionReview(row:AdminSubmissionRow,scoped=false) {
    const data=scoped?scopedSubmissionData:adminDashboard;
    const allowed=scoped?scopedSubmissionsActive&&administrationAllowed&&!!ownGeographicAccess?.city_ids.includes(row.city_id):catalogueAdminAllowed;
    if(!allowed||!currentUserId||currentUserIdRef.current!==currentUserId||data?.userId!==currentUserId||!data.submissions.some(entry=>entry.id===row.id&&entry.city_id===row.city_id)||
      adminDraftPendingRef.current||row.submitter_id===currentUserId||!isAwaitingSubmissionReview(row))return;
    setAdminDraftFeedback('');setAdminDraftEditor(null);setAdminEditorialReview(null);
    setAdminSubmissionError('');setAdminSubmissionLinkSearch('');
    setAdminSubmissionReview({userId:currentUserId,row,action:null,notes:'',existingId:''});
  }

  function editSubmissionReview(changes:Partial<Pick<SubmissionReview,'action'|'notes'|'existingId'>>) {
    if(adminDraftPendingRef.current)return;
    setAdminSubmissionReview((current)=>current&&current.userId===currentUserId?{...current,...changes}:current);
    setAdminSubmissionError('');
  }

  async function confirmSubmissionReview(scoped=false) {
    const userId=currentUserId,client=supabase,review=adminSubmissionReview,data=scoped?scopedSubmissionData:adminDashboard;
    const allowed=scoped?scopedSubmissionsActive&&administrationAllowed&&!!review&&!!ownGeographicAccess?.city_ids.includes(review.row.city_id):catalogueAdminAllowed;
    if(!userId||!client||!allowed||currentUserIdRef.current!==userId||data?.userId!==userId||
      !review||review.userId!==userId||adminDraftPendingRef.current)return;
    const operation={userId};adminDraftPendingRef.current=operation;setAdminDraftPending(operation);
    setAdminSubmissionError('');setAdminDraftFeedback('');
    try{
      const visit=scopedSubmissionVisit.current;
      const stillCurrent=()=>currentUserIdRef.current===userId&&(!scoped||(scopedSubmissionsActiveRef.current&&scopedSubmissionVisit.current===visit));
      if(scoped){
        const access=await readGeographicAccess(client,userId);
        if(!stillCurrent())return;
        if(!access.city_ids.includes(review.row.city_id))throw new Error('Administrator access is required for this city. Refresh your assignments.');
      }
      const row=await reviewMemberSubmission(client,review,data.activities,stillCurrent);
      if(!stillCurrent())return;
      setAdminSubmissionReview(null);setAdminSubmissionLinkSearch('');
      if(scoped){
        setAdminDraftFeedback(review.action==='approve_draft'?'Submission approved as a private, unverified draft. Publishing requires separate editorial review.':review.action==='approve_existing'?'Submission approved and linked to the existing experience.':review.action==='request_changes'?'Changes requested. The member can revise and resubmit.':'Submission declined. The member can see your reason.');
        setAdminSubmissionFilter('all');setAdminCityFilter('');setAdminSearch('');refreshScopedSubmissions();return;
      }
      if(review.action==='approve_draft'){
        setAdminDraftFeedback('Submission approved. The new experience is a private, unverified draft. Verify it before publishing.');
        setAdminView('experiences');setAdminFilter('draft');setAdminCityFilter(row.city_id);setAdminSearch('');
      }else{
        setAdminDraftFeedback(review.action==='approve_existing'?'Submission approved and linked to the existing experience. Its catalogue status is unchanged.':
          review.action==='request_changes'?'Changes requested. The member can revise and resubmit.':'Submission declined. The member can see your reason.');
        setAdminView('submissions');setAdminSubmissionFilter('all');setAdminCityFilter('');setAdminSearch('');
      }
      setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);
    }catch(error){
      if(currentUserIdRef.current===userId)setAdminSubmissionError(error&&typeof error==='object'&&'message' in error&&typeof error.message==='string'?error.message:'Could not confirm the submission review.');
    }finally{
      if(adminDraftPendingRef.current===operation){adminDraftPendingRef.current=null;setAdminDraftPending(null);}
    }
  }

  function renderAdminSubmissionReview(review:SubmissionReview,data:AdminDashboard,scoped=false) {
    const row=review.row,city=data.cities.find((entry)=>entry.id===row.city_id);
    const allowed=scoped?scopedSubmissionsActive&&administrationAllowed&&!!ownGeographicAccess?.city_ids.includes(row.city_id):catalogueAdminAllowed;
    const busy=adminDraftPending?.userId===currentUserId,disabled=!!adminDraftPending||!allowed;
    const duplicates=matchingSubmissionActivities(row,data.activities);
    const possibleMatches=findProposalMatches({cityId:row.city_id,title:row.proposed_title,address:row.proposed_address,websiteUrl:row.proposed_website_url},
      data.activities.map((activity)=>({...activity,cityId:activity.city_id,publicationStatus:activity.publication_status,websiteUrl:activity.website_url})),
      'editorial').filter(({candidate})=>!duplicates.some((duplicate)=>duplicate.id===candidate.id));
    const linkable=linkableSubmissionActivities(row,data.activities);
    const selected=linkable.find((a)=>a.id===review.existingId);
    const search=adminSubmissionLinkSearch.trim().toLowerCase();
    const candidates=linkable.filter((a)=>a.title.toLowerCase().includes(search));
    const needsNotes=review.action==='decline'||review.action==='request_changes';
    const cannotConfirm=disabled||!review.action||(needsNotes&&!review.notes.trim())||
      (review.action==='approve_existing'&&!selected)||(review.action==='approve_draft'&&duplicates.length>0);
    return <View style={s.adminRecord}>
      <Text style={s.sectionTitle}>Review submission</Text>
      <Text style={s.activityTitle}>{row.proposed_title}</Text>
      <Text style={s.sub}>{city?city.name+' · '+city.country:'Unknown city'} · {new Date(row.created_at).toLocaleDateString()}</Text>
      <View style={s.myListChipRow}><Text style={s.adminStatus}>{submissionStatusLabels[row.status]}</Text><Text style={s.adminStatus}>{row.submission_type==='suggestion'?'Member suggestion':'Full submission'}</Text></View>
      <Text style={s.profileCopy}>{row.proposed_description||'No description provided.'}</Text>
      {!!row.proposed_category&&<Text style={s.sub}>Category: {row.proposed_category}</Text>}
      {!!row.proposed_address&&<Text style={s.sub}>Address: {row.proposed_address}</Text>}
      {!!row.proposed_website_url&&<Text style={s.sub}>Website: {row.proposed_website_url}</Text>}
      {!!row.proposed_image_url&&<Text style={s.sub}>Image URL: {row.proposed_image_url}</Text>}
      {row.proposed_estimated_minutes!==null&&<Text style={s.sub}>Duration: {row.proposed_estimated_minutes} minutes</Text>}
      {duplicates.length>0&&<View style={s.questComposer}>
        <Text style={s.activityTitle}>Matching titles in this city</Text>
        {duplicates.map((a)=><Text key={a.id} style={s.profileCopy}>{a.title} · {a.publication_status}</Text>)}
        <Text style={s.sub}>Do not create a second draft. Link an existing draft or published experience, or request changes.</Text>
      </View>}
      {possibleMatches.length>0&&<View style={s.questComposer}>
        <Text style={s.activityTitle}>Other possible matches in this city</Text>
        {possibleMatches.slice(0,8).map(({candidate,reasons})=><View key={candidate.id}>
          <Text style={s.activityTitle}>{candidate.title} · {candidate.publication_status}</Text>
          <Text style={s.sub}>{reasons.join(' · ')}</Text>
          {candidate.publication_status!=='archived'&&<TouchableOpacity accessibilityRole="button" disabled={disabled}
            style={[s.questButton,disabled&&s.disabled]} onPress={()=>{editSubmissionReview({action:'approve_existing',existingId:candidate.id});setAdminSubmissionLinkSearch('');}}>
            <Text style={s.questButtonText}>Select existing experience</Text>
          </TouchableOpacity>}
        </View>)}
        {possibleMatches.length>8&&<Text style={s.sub}>{possibleMatches.length-8} more possible matches. Use the existing-experience search to review further.</Text>}
        <Text style={s.sub}>These are advisory matches, not confirmed duplicates. Different activities can share a name, address or website. Review the details before approving a new draft or linking an existing item.</Text>
      </View>}
      <Text style={s.memoryFieldLabel}>Decision</Text>
      <View style={s.myListChipRow}>
        {(['approve_draft','approve_existing','request_changes','decline'] as SubmissionReviewAction[]).map((action)=>{
          const unavailable=disabled||(action==='approve_draft'&&duplicates.length>0)||(action==='approve_existing'&&linkable.length===0);
          return <TouchableOpacity key={action} accessibilityRole="button" accessibilityState={{disabled:unavailable,selected:review.action===action}}
            disabled={unavailable} style={[s.myListChip,review.action===action&&s.myListChipActive,unavailable&&s.disabled]}
            onPress={()=>{editSubmissionReview({action,existingId:''});setAdminSubmissionLinkSearch('');}}>
            <Text style={[s.myListChipText,review.action===action&&s.myListChipTextActive]}>{submissionReviewLabels[action]}</Text>
          </TouchableOpacity>;
        })}
      </View>
      {review.action==='approve_existing'&&<View style={s.questComposer}>
        <Text style={s.activityTitle}>Choose an existing experience in {city?.name??'this city'}</Text>
        <Text style={s.sub}>{selected?'Selected: '+selected.title+' · '+selected.publication_status:'Select the canonical experience this suggestion refers to.'}</Text>
        <TextInput style={s.input} value={adminSubmissionLinkSearch} onChangeText={setAdminSubmissionLinkSearch} editable={!disabled} placeholder="Search experiences" accessibilityLabel="Search existing experiences"/>
        {candidates.slice(0,40).map((a)=><TouchableOpacity key={a.id} accessibilityRole="button" accessibilityState={{selected:review.existingId===a.id,disabled}}
          disabled={disabled} style={[s.questButton,review.existingId===a.id&&s.myListChipActive]} onPress={()=>editSubmissionReview({existingId:a.id})}>
          <Text style={[s.questButtonText,review.existingId===a.id&&s.myListChipTextActive]}>{a.title} · {a.publication_status}</Text>
        </TouchableOpacity>)}
        {candidates.length===0&&<Text style={s.sub}>No matching draft or published experience.</Text>}
        {candidates.length>40&&<Text style={s.sub}>Refine the search to see more results.</Text>}
      </View>}
      {review.action&&<>
        <Text style={s.memoryFieldLabel}>Feedback to member {needsNotes?'(required)':'(optional)'}</Text>
        <TextInput style={[s.input,s.storyInput]} value={review.notes} maxLength={4000} multiline editable={!disabled} accessibilityLabel="Review feedback"
          placeholder={needsNotes?'Explain your decision or what needs to change.':'Add a note for the member.'} onChangeText={(notes)=>editSubmissionReview({notes})}/>
        <View style={s.questComposer}><Text style={s.activityTitle}>Before you confirm</Text><Text style={s.profileCopy}>{submissionReviewDescriptions[review.action]}</Text></View>
      </>}
      {!!adminSubmissionError&&<View>
        <Text style={s.catalogueError} accessibilityRole="alert">{adminSubmissionError}</Text>
        <TouchableOpacity accessibilityRole="button" disabled={busy} style={{paddingVertical:8,alignSelf:'flex-start'}} onPress={()=>{
          if(scoped){refreshScopedSubmissions();setAdminRoleRefresh(v=>v+1);}else{setAdminSubmissionReview(null);setAdminSubmissionError('');setAdminSubmissionLinkSearch('');setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);}
        }}><Text style={s.seeAll}>Refresh queue and review again</Text></TouchableOpacity>
      </View>}
      <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled:cannotConfirm,busy}} disabled={cannotConfirm}
        style={[s.cta,cannotConfirm&&s.disabled]} onPress={()=>void confirmSubmissionReview(scoped)}>
        <Text style={s.ctaText}>{busy?'Confirming…':'Confirm decision'}</Text></TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" disabled={busy} style={[s.secondaryButton,busy&&s.disabled]}
        onPress={()=>{setAdminSubmissionReview(null);setAdminSubmissionError('');setAdminSubmissionLinkSearch('');}}>
        <Text style={s.secondaryButtonText}>Cancel</Text></TouchableOpacity>
    </View>;
  }

  function renderCatalogueAdmin() {
    const data=adminDashboard&&adminDashboard.userId===currentUserId?adminDashboard:null;
    const editor=adminDraftEditor?.userId===currentUserId?adminDraftEditor:null;
    const review=adminEditorialReview?.userId===currentUserId?adminEditorialReview:null;
    const submissionReview=adminSubmissionReview?.userId===currentUserId?adminSubmissionReview:null;
    const correction=adminCorrection?.userId===currentUserId?adminCorrection:null;
    const history=adminCorrectionHistory?.userId===currentUserId?adminCorrectionHistory:null;
    const lifecycle=adminLifecycle?.userId===currentUserId&&!adminLifecycle.scoped?adminLifecycle:null;
    const collectionEditor=adminCollectionDraft?.userId===currentUserId?adminCollectionDraft:null;
    const collectionReview=adminCollectionEditorial?.userId===currentUserId?adminCollectionEditorial:null;
    const collectionManagement=adminCollectionManagement?.userId===currentUserId?adminCollectionManagement:null;
    const collectionHistory=adminCollectionManagementHistory?.userId===currentUserId?adminCollectionManagementHistory:null;
    const collectionRevision=adminCollectionRevision?.userId===currentUserId?adminCollectionRevision:null;
    return <View style={s.listPage}>
      <TouchableOpacity accessibilityRole="button" disabled={adminDraftPending?.userId===currentUserId} onPress={()=>{if(correction?.review){setAdminCorrection({...correction,review:null});setAdminCorrectionError('');}else if(correction||history){closeCorrectionViews();}else if(lifecycle){closeLifecycleReview();}else if(collectionEditor){closeCollectionDraft();}else if(collectionReview){closeCollectionEditorialReview();}else if(collectionManagement||collectionHistory){closeCollectionManagementViews();}else if(collectionRevision){if(adminCollectionRevisionError){refreshAfterCollectionRevision();}else if(collectionRevision.review){backToCollectionRevisionProposal();}else{closeCollectionRevisionEditor();}}else if(submissionReview){setAdminSubmissionReview(null);setAdminSubmissionError('');setAdminSubmissionLinkSearch('');}else if(review){setAdminEditorialReview(null);setAdminEditorialError('');}else if(editor){setAdminDraftEditor(null);setAdminDraftError('');}else{setAdminScreenOwner(null);setAdminDashboard(null);}}} style={s.backLink}><Text style={s.backText}>← Back</Text></TouchableOpacity>
      <View style={s.adminHero}>
        <Text style={s.tag}>STC ADMINISTRATION</Text>
        <Text style={s.cityHeroTitle}>Catalogue management</Text>
        <Text style={s.sub}>Review the official city lists, published catalogue, collections and submission queue.</Text>
      </View>
      {!editor && !review && !submissionReview && !correction && !history && !lifecycle && !collectionEditor && !collectionReview && !collectionManagement && !collectionHistory && !collectionRevision && <TouchableOpacity accessibilityRole="button" style={{alignSelf:'flex-end',paddingVertical:10}} onPress={()=>setAdminDashboardRefresh((value)=>value+1)}
        disabled={adminDashboardLoading||!!adminDraftPending}><Text style={s.seeAll}>{adminDashboardLoading?'Refreshing…':'Refresh catalogue'}</Text></TouchableOpacity>}
      {adminDashboardLoading ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F"/><Text style={s.sub}>Checking administrator access and loading the catalogue…</Text></View> :
        !!adminDashboardError ? <Text style={s.catalogueError} accessibilityRole="alert">{adminDashboardError}</Text> :
        data&&catalogueAdminAllowed ? (correction?renderPublishedCorrection(correction,data):history?renderPublishedCorrectionHistory(history):lifecycle?renderLifecycleReview(lifecycle,data):collectionEditor?renderCollectionDraftEditor(collectionEditor,data):collectionReview?renderCollectionEditorialReview(collectionReview,data):collectionManagement?renderCollectionManagementReview(collectionManagement,data):collectionHistory?renderCollectionManagementHistory(collectionHistory,data):collectionRevision?renderCollectionRevisionEditor(collectionRevision,data):submissionReview?renderAdminSubmissionReview(submissionReview,data):review?renderEditorialReview(review,data):editor?renderCatalogueDraftEditor(editor,data):renderAdminDashboard(data)) : <Text style={s.sub}>Catalogue administrator access is required.</Text>}
    </View>;
  }

  function renderAdminDashboard(data:AdminDashboard) {
    const counts=adminCatalogueCounts(data);
    const cityMap=new Map(data.cities.map((city)=>[city.id,city]));
    const cityLabel=(id:string)=>{const city=cityMap.get(id);return city?`${city.name} · ${city.country}`:'Unknown city';};
    const matches=(value:string)=>value.toLowerCase().includes(adminSearch.trim().toLowerCase());
    const activities=data.activities.filter((row)=>(!adminCityFilter||row.city_id===adminCityFilter)&&(adminFilter==='all'||row.publication_status===adminFilter)&&matches(row.title+' '+cityLabel(row.city_id)))
      .sort((a,b)=>cityLabel(a.city_id).localeCompare(cityLabel(b.city_id))||a.title.localeCompare(b.title));
    const collections=data.collections.filter((row)=>(adminFilter==='all'||row.publication_status===adminFilter)&&matches(row.title));
    const focusId=submissionNotificationFocus?.userId===currentUserId&&submissionNotificationFocus.scope==='admin'?submissionNotificationFocus.submissionId:null;
    const submissions=prioritizeSubmission(data.submissions.filter((row)=>(!adminCityFilter||row.city_id===adminCityFilter)&&matches(row.proposed_title+' '+cityLabel(row.city_id))
      &&(adminSubmissionFilter==='all'||(adminSubmissionFilter==='awaiting'?isAwaitingSubmissionReview(row):row.status===adminSubmissionFilter)))
      .sort((a,b)=>Number(isAwaitingSubmissionReview(b))-Number(isAwaitingSubmissionReview(a))||b.created_at.localeCompare(a.created_at)),focusId);
    return <>
      <View style={s.adminStats}>
        {([['Published',counts.published],['Official city items',counts.official],['Verified',counts.verified],['Drafts',counts.draft],['Archived',counts.archived],['Awaiting review',counts.pending]] as [string,number][]).map(([label,count])=>
          <View key={label} style={s.adminStat}><Text style={s.adminStatNumber}>{count}</Text><Text style={s.sub}>{label}</Text></View>)}
      </View>
      <View style={s.myListChipRow}>
        {([['experiences',`Experiences (${data.activities.length})`],['collections',`Collections (${data.collections.length})`],['submissions',`Submissions (${data.submissions.length})`],['nominations','Official nominations'],['reviews','Review moderation']] as [AdminView,string][]).map(([view,label])=>
          <TouchableOpacity key={view} accessibilityRole="button" disabled={!!adminDraftPending} accessibilityState={{selected:adminView===view,disabled:!!adminDraftPending}} style={[s.myListChip,adminView===view&&s.myListChipActive,!!adminDraftPending&&s.disabled]}
            onPress={()=>{setNominationFocus(null);setAdminView(view);setAdminFilter('all');setAdminCityFilter('');setAdminSearch('');setAdminSubmissionFilter('all');setAdminDraftFeedback('');setAdminCollectionDraftError('');setAdminCollectionEditorialError('');setAdminCollectionManagementError('');setAdminCollectionRevisionError('');}}><Text style={[s.myListChipText,adminView===view&&s.myListChipTextActive]}>{label}</Text></TouchableOpacity>)}
      </View>
      {adminView==='reviews'?<ReviewModerationQueue key={data.userId} userId={data.userId} activities={data.activities.map(row=>({id:row.id,title:row.title}))}/>:
        adminView==='nominations'?<OfficialNominations key={'admin-nominations:'+data.userId+':'+(nominationFocus?.userId===data.userId&&nominationFocus.scope==='admin'?nominationFocus.id:'')} userId={data.userId} focusId={nominationFocus?.userId===data.userId&&nominationFocus.scope==='admin'?nominationFocus.id:null} mode="admin" cities={data.cities}
          onAccepted={(activityId)=>{
            if(currentUserIdRef.current!==data.userId)return;
            setAdminDashboard(current=>current?.userId===data.userId?{...current,activities:current.activities.map(a=>a.id===activityId?{...a,is_official_city_list:true}:a)}:current);
            setSelectedActivity(current=>current?.id===activityId?{...current,officialCityList:true}:current);
            setCatalogueLoading(true);setCatalogueRefresh(value=>value+1);
          }}/>:<>
      <TextInput style={[s.input,{marginTop:12}]} value={adminSearch} onChangeText={setAdminSearch} placeholder={adminView==='collections'?'Search collections':'Search by title or city'} accessibilityLabel="Search catalogue"/>
      {adminView!=='collections' && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:7,paddingVertical:10}}>
        {[{id:'',name:'All cities'},...data.cities].map((city)=><TouchableOpacity key={city.id||'all'} accessibilityRole="button" accessibilityState={{selected:adminCityFilter===city.id}} style={[s.myListChip,adminCityFilter===city.id&&s.myListChipActive]}
          onPress={()=>setAdminCityFilter(city.id)}><Text style={[s.myListChipText,adminCityFilter===city.id&&s.myListChipTextActive]}>{city.name}</Text></TouchableOpacity>)}
      </ScrollView>}
      {adminView!=='submissions' && <View style={[s.myListChipRow,{marginVertical:10}]}>
        {(['all','published','draft','archived'] as const).map((status)=><TouchableOpacity key={status} accessibilityRole="button" accessibilityState={{selected:adminFilter===status}}
          onPress={()=>setAdminFilter(status)} style={[s.myListChip,adminFilter===status&&s.myListChipActive]}><Text style={[s.myListChipText,adminFilter===status&&s.myListChipTextActive]}>{status==='all'?'All statuses':status[0].toUpperCase()+status.slice(1)}</Text></TouchableOpacity>)}
      </View>}
      {adminView==='submissions'&&<View style={[s.myListChipRow,{marginVertical:10}]}>
        {([['all','All submissions'],['awaiting','Awaiting review'],['changes_requested','Changes requested'],['approved','Approved'],['declined','Declined'],['withdrawn','Withdrawn']] as [SubmissionFilter,string][]).map(([filter,label])=>
          <TouchableOpacity key={filter} accessibilityRole="button" accessibilityState={{selected:adminSubmissionFilter===filter}} onPress={()=>setAdminSubmissionFilter(filter)}
            style={[s.myListChip,adminSubmissionFilter===filter&&s.myListChipActive]}><Text style={[s.myListChipText,adminSubmissionFilter===filter&&s.myListChipTextActive]}>{label}</Text></TouchableOpacity>)}
      </View>}
      {adminView==='submissions'&&focusId&&!data.submissions.some((row)=>row.id===focusId)&&<Text style={s.sub}>This submission is no longer available.</Text>}
      {!!adminDraftFeedback&&<Text style={s.cityStatusText} accessibilityRole="alert">{adminDraftFeedback}</Text>}
      {adminView==='experiences' ? <View style={{marginVertical:8,gap:8}}>
        <TouchableOpacity accessibilityRole="button" style={[s.cta,!!adminDraftPending&&s.disabled]} disabled={!!adminDraftPending} onPress={()=>openCatalogueDraft()}><Text style={s.ctaText}>＋ Create experience draft</Text></TouchableOpacity>
        <Text style={s.sub}>Verify a draft before publishing. Official city-list placement is a separate choice.</Text>
      </View> : adminView==='submissions'?<View style={s.questComposer}><Text style={s.sub}>Review member suggestions. Approval and publication are separate decisions. To add editorial content yourself, create a private experience draft instead.</Text><TouchableOpacity accessibilityRole="button" disabled={!!adminDraftPending} style={[s.secondaryButton,!!adminDraftPending&&s.disabled]} onPress={()=>{setAdminView('experiences');setAdminFilter('draft');openCatalogueDraft();}}><Text style={s.secondaryButtonText}>Create experience draft →</Text></TouchableOpacity></View>:<View style={{marginVertical:8,gap:8}}>
        <TouchableOpacity accessibilityRole="button" disabled={!!adminDraftPending} style={[s.cta,!!adminDraftPending&&s.disabled]} onPress={()=>void openCollectionDraft()}><Text style={s.ctaText}>＋ Create collection draft</Text></TouchableOpacity>
        <Text style={s.sub}>Build a private checklist from existing published experiences across cities. Verify separately before publishing. Correct published details or archive/restore with an audit reason. Revise a verified published checklist separately; each revision preserves earlier earned achievements.</Text>
        {!!adminCollectionDraftError&&<Text style={s.catalogueError} accessibilityRole="alert">{adminCollectionDraftError}</Text>}
        {!!adminCollectionEditorialError&&<Text style={s.catalogueError} accessibilityRole="alert">{adminCollectionEditorialError}</Text>}
        {!!adminCollectionRevisionError&&<View><Text style={s.catalogueError} accessibilityRole="alert">{adminCollectionRevisionError}</Text><TouchableOpacity accessibilityRole="button" disabled={!!adminDraftPending} style={s.secondaryButton} onPress={refreshAfterCollectionRevision}><Text style={s.secondaryButtonText}>Refresh catalogue and review again</Text></TouchableOpacity></View>}
        {!!adminCollectionManagementError&&<View><Text style={s.catalogueError} accessibilityRole="alert">{adminCollectionManagementError}</Text><TouchableOpacity accessibilityRole="button" disabled={!!adminDraftPending} style={s.secondaryButton} onPress={()=>{closeCollectionManagementViews();setAdminDashboardLoading(true);setAdminDashboardRefresh((value)=>value+1);}}><Text style={s.secondaryButtonText}>Refresh catalogue and review again</Text></TouchableOpacity></View>}
        {!!adminDraftPending&&<View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F"/><Text style={s.sub}>Loading collection…</Text></View>}
      </View>}
      {adminView==='experiences' ? (activities.length===0?<Text style={s.sub}>No matching experiences.</Text>:activities.map((row)=>{const action=lifecycleAction(row),blocked=lifecycleBlockReason(row,data);return <View key={row.id} style={s.adminRecord}>
        <Text style={s.activityTitle}>{row.title}</Text><Text style={s.sub}>{cityLabel(row.city_id)}</Text>
        <View style={s.myListChipRow}><Text style={s.adminStatus}>{row.publication_status.toUpperCase()}</Text><Text style={s.adminStatus}>{row.verification_status.toUpperCase()}</Text>
          <Text style={s.adminStatus}>{row.is_official_city_list?(row.publication_status==='archived'?'OFFICIAL SELECTION RETAINED':'OFFICIAL CITY LIST'):'OUTSIDE OFFICIAL LIST'}</Text></View>
        {!!row.description&&<Text style={s.sub}>{row.description}</Text>}
        {!!row.verified_at&&<Text style={s.sub}>Verified {new Date(row.verified_at).toLocaleDateString()}</Text>}
        <View style={s.questActions}>
          {isEditableCatalogueDraft(row)&&<TouchableOpacity accessibilityRole="button" style={[s.questButton,!!adminDraftPending&&s.disabled]} disabled={!!adminDraftPending}
            onPress={()=>openCatalogueDraft(row)}><Text style={s.questButtonText}>Edit draft</Text></TouchableOpacity>}
          {row.publication_status==='published'&&<TouchableOpacity accessibilityRole="button" style={[s.questButton,!!adminDraftPending&&s.disabled]} disabled={!!adminDraftPending} onPress={()=>openPublishedCorrection(row)}><Text style={s.questButtonText}>Edit published experience</Text></TouchableOpacity>}
          {row.publication_status!=='draft'&&<TouchableOpacity accessibilityRole="button" style={[s.questButton,!!adminDraftPending&&s.disabled]} disabled={!!adminDraftPending} onPress={()=>void openPublishedCorrectionHistory(row)}><Text style={s.questButtonText}>Edit history</Text></TouchableOpacity>}
          {availableCatalogueActions(row).map((action)=><TouchableOpacity key={action} accessibilityRole="button" style={[s.questButton,action==='remove_official'&&s.questDangerButton,!!adminDraftPending&&s.disabled]}
            disabled={!!adminDraftPending} onPress={()=>openEditorialReview(row,action)}><Text style={[s.questButtonText,action==='remove_official'&&s.questDangerText]}>{editorialActionLabels[action]}</Text></TouchableOpacity>)}
          {action&&<TouchableOpacity accessibilityRole="button" accessibilityState={{disabled:!!adminDraftPending||!!blocked}} disabled={!!adminDraftPending||!!blocked} style={[s.questButton,action==='archive'&&s.questDangerButton,(!!adminDraftPending||!!blocked)&&s.disabled]} onPress={()=>openLifecycleReview(row,action)}><Text style={[s.questButtonText,action==='archive'&&s.questDangerText]}>{action==='archive'?'Archive experience':'Restore experience'}</Text></TouchableOpacity>}
        </View>
        {!!blocked&&<Text style={s.sub}>{blocked}</Text>}
      </View>;})) : adminView==='collections' ? (collections.length===0?<Text style={s.sub}>No matching collections.</Text>:collections.map((row)=><View key={row.id} style={s.adminRecord}>
        <Text style={s.activityTitle}>{row.title}</Text><Text style={s.sub}>{row.publication_status.toUpperCase()} · {row.verification_status.toUpperCase()} · {data.collectionLinks.filter((link)=>link.collection_id===row.id).length} experiences</Text>
        {!!row.description&&<Text style={s.sub}>{row.description}</Text>}
        {!!row.verified_at&&<Text style={s.sub}>Verified {new Date(row.verified_at).toLocaleDateString()}</Text>}
        <View style={s.questActions}>
          {isEditableCollectionDraft(row)&&<TouchableOpacity accessibilityRole="button" disabled={!!adminDraftPending} style={[s.questButton,!!adminDraftPending&&s.disabled]} onPress={()=>void openCollectionDraft(row)}><Text style={s.questButtonText}>Edit collection draft</Text></TouchableOpacity>}
          {collectionEditorialActions(row).map((action)=><TouchableOpacity key={action} accessibilityRole="button" disabled={!!adminDraftPending} style={[s.questButton,!!adminDraftPending&&s.disabled]} onPress={()=>void openCollectionEditorialReview(row,action)}><Text style={s.questButtonText}>{collectionEditorialLabels[action]}</Text></TouchableOpacity>)}
          {isRevisableCollection(row)&&<TouchableOpacity accessibilityRole="button" disabled={!!adminDraftPending} style={[s.questButton,!!adminDraftPending&&s.disabled]} onPress={()=>void openCollectionRevisionEditor(row)}><Text style={s.questButtonText}>Revise checklist</Text></TouchableOpacity>}
          {collectionManagementActions(row).map((action)=><TouchableOpacity key={action} accessibilityRole="button" disabled={!!adminDraftPending} style={[s.questButton,action==='archive'&&s.questDangerButton,!!adminDraftPending&&s.disabled]} onPress={()=>void openCollectionManagementReview(row,action)}><Text style={[s.questButtonText,action==='archive'&&s.questDangerText]}>{collectionManagementLabels[action]}</Text></TouchableOpacity>)}
          {row.publication_status!=='draft'&&<TouchableOpacity accessibilityRole="button" disabled={!!adminDraftPending} style={[s.questButton,!!adminDraftPending&&s.disabled]} onPress={()=>void openCollectionManagementHistory(row)}><Text style={s.questButtonText}>Edit history</Text></TouchableOpacity>}
        </View>
      </View>)) : (submissions.length===0?<View style={s.adminRecord}><Text style={s.activityTitle}>No matching submissions</Text><Text style={s.sub}>Member suggestions will appear here when submitted.</Text></View>:
        submissions.map((row)=>{
          const linked=data.activities.find((a)=>a.id===row.resulting_activity_id);
          return <View key={row.id} style={[s.adminRecord,row.id===focusId&&s.notificationTargetCard]}>
            {row.id===focusId&&<Text style={s.adminStatus}>From notification</Text>}
            <Text style={s.activityTitle}>{row.proposed_title}</Text><Text style={s.sub}>{cityLabel(row.city_id)} · {new Date(row.created_at).toLocaleDateString()}</Text>
            <View style={s.myListChipRow}><Text style={s.adminStatus}>{approvalLabel(row)??submissionStatusLabels[row.status]}</Text><Text style={s.adminStatus}>{row.submission_type==='suggestion'?'Member suggestion':'Full submission'}</Text></View>
            {!!row.proposed_description&&<Text style={s.profileCopy}>{row.proposed_description}</Text>}
            {!!row.proposed_category&&<Text style={s.sub}>Category: {row.proposed_category}</Text>}
            {!!row.proposed_address&&<Text style={s.sub}>Address: {row.proposed_address}</Text>}
            {row.proposed_estimated_minutes!==null&&<Text style={s.sub}>Duration: {row.proposed_estimated_minutes} minutes</Text>}
            {!!row.proposed_website_url&&<Text style={s.sub}>Website: {row.proposed_website_url}</Text>}
            {!!row.review_notes&&<Text style={s.profileCopy}>Feedback: {row.review_notes}</Text>}
            {linked&&<Text style={s.sub}>Catalogue experience: {linked.title} · {linked.publication_status}</Text>}
            {row.dismissed_at!==null&&<Text style={s.sub}>Dismissed by member · retained in admin history</Text>}
            {isAwaitingSubmissionReview(row)&&(row.submitter_id===data.userId?<View style={s.questComposer}><Text style={s.sub}>Your own suggestion must be reviewed by another administrator. You can withdraw it in My submissions.</Text><TouchableOpacity accessibilityRole="button" disabled={!!adminDraftPending} style={[s.questButton,!!adminDraftPending&&s.disabled]} onPress={()=>openSubmissionScreen(undefined,row.id)}><Text style={s.questButtonText}>Manage my submission →</Text></TouchableOpacity></View>:
              <TouchableOpacity accessibilityRole="button" disabled={!!adminDraftPending} style={[s.questButton,!!adminDraftPending&&s.disabled]} onPress={()=>openSubmissionReview(row)}><Text style={s.questButtonText}>Review submission →</Text></TouchableOpacity>)}
          </View>;
        }))}
      </>}
    </>;
  }

  function renderMyIdeasSections() {
    return <>
      {renderIdeasSectionCustomization()}
      {!customizingIdeaSections && orderedIdeasSections.map((section)=><React.Fragment key={section}>
        {section==='cities'?renderMyCities():section==='collections'?renderCollectionSection('My Lists'):
          section==='quests'?renderPersonalQuests('ideas'):renderSavedIdeasExperiences()}
      </React.Fragment>)}
    </>;
  }

  function renderIdeasSectionHeader(section:IdeasSection,title:string,summary:string) {
    const expanded=!collapsedIdeasSections[section];
    return <TouchableOpacity style={[s.ideasSectionHeader,expanded && s.ideasSectionHeaderOpen]}
      accessibilityRole="button" accessibilityState={{expanded}} accessibilityLabel={summary ? title+', '+summary : title}
      accessibilityHint={expanded?'Collapse section':'Expand section'}
      onPress={()=>setCollapsedIdeasSections((current)=>({...current,[section]:!current[section]}))}>
      <View style={{flex:1,minWidth:0}}>
        <Text style={s.sectionTitle}>{title}</Text>
        {!!summary && <Text style={s.myListGroupCount}>{summary}</Text>}
      </View>
      <Text style={s.myListGroupChevron}>{expanded?'−':'+'}</Text>
    </TouchableOpacity>;
  }

  function renderMyCities() {
    const items = cityIdeasFilter === 'saved' ? savedCities : cityIdeasFilter==='visited' ? visitedCities : cityAchievements.map((entry)=>entry.city);
    return <View style={s.myListCitiesSection}>
      {renderIdeasSectionHeader('cities','Your cities',cityMembershipReady && !cityLoadError ? `${savedCities.length} saved · ${visitedCities.length} visited · ${cityAchievements.length} completed` : '')}
      {!collapsedIdeasSections.cities && <>
      <View style={s.myListChipRow}>
        {(['saved','visited','completed'] as const).map((value) => <TouchableOpacity key={value} accessibilityRole="button" accessibilityState={{selected:cityIdeasFilter===value}}
          style={[s.myListChip,cityIdeasFilter===value && s.myListChipActive]} onPress={() => setCityIdeasFilter(value)}>
          <Text style={[s.myListChipText,cityIdeasFilter===value && s.myListChipTextActive]}>{value==='saved' ? `Saved (${savedCities.length})` : value==='visited' ? `Visited (${visitedCities.length})` : `Completed (${cityAchievements.length})`}</Text>
        </TouchableOpacity>)}
      </View>
      {renderCityLoadError()}
      {!cityMembershipReady && !cityLoadError ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Loading your cities…</Text></View> : cityLoadError && !cityMembershipReady ? null : items.length === 0 ? <View style={s.myListCityEmpty}>
        <Text style={s.sub}>{cityIdeasFilter==='saved' ? 'Save an entire city to keep it on your list.' : cityIdeasFilter==='visited' ? 'Mark cities as visited on their city pages.' : 'Complete every official experience in a city, then confirm your achievement.'}</Text>
        <TouchableOpacity accessibilityRole="button" onPress={() => {setTab('Explore');setScreen('home');}}><Text style={s.seeAll}>Explore cities →</Text></TouchableOpacity>
      </View> : items.map((city) => {
        const visual = cityVisuals[city.slug] || {icon:'📍',color:'#EEEAE3'};
        const visited = visitedCityIds.has(city.id);
        const saved = savedCityIds.has(city.id);
        const achievement=cityAchievementMap.get(city.id);
        return <View key={city.id}>
          <View style={s.myListCityRow}>
            <TouchableOpacity style={s.activityDetailLink} onPress={() => openCity(city,'My Lists')} accessibilityRole="button" accessibilityLabel={`Open ${city.name}`}>
              <View style={[s.activityIcon,{backgroundColor:visual.color}]}><Text style={{fontSize:25}}>{visual.icon}</Text></View>
              <View style={{flex:1,paddingHorizontal:12}}><Text style={s.activityTitle}>{city.name}</Text><Text style={s.sub}>{city.country}</Text>
                {(visited || saved) && <Text style={s.cityStatusText}>{visited?'✓ Visited':''}{visited && saved?' · ':''}{saved?'Saved':''}</Text>}
                {!!achievement && <Text style={s.collectionEarned}>✓ Completed! · {achievement.completedItemCount} experiences</Text>}
              </View>
              <Text style={s.plus}>›</Text>
            </TouchableOpacity>
            {renderCityBucket(city)}
          </View>
          {renderCityError(city)}
        </View>;
      })}
      </>}
    </View>;
  }

  function renderCityExperience(activity:Activity,city:CityIdentity,position?:number) {
    return <View key={activity.id}>
      <View style={s.activity}>
        <TouchableOpacity style={s.activityDetailLink} accessibilityRole="button" onPress={()=>{
          setActivityCityReturnId(city.id);setActivityCollectionReturnId(null);setSelectedActivity(activity);
          setSaveMessage('');setCompletionMessage('');setShowMemoryComposer(false);setScreen('activity');
        }}>
          <View style={s.activityIcon}><Text style={{fontSize:27}}>{activity.category==='Food & Drink'?'🍜':activity.category==='Culture'?'🏛️':activity.category==='Outdoors'?'🌳':'🌇'}</Text></View>
          <View style={{flex:1,paddingHorizontal:12}}>
            <Text style={s.tag}>{(activity.category||'EXPERIENCE').toUpperCase()}</Text>
            <Text style={s.activityTitle}>{position!==undefined?'#'+position+' · ':''}{activity.title}</Text>
            <Text style={s.sub}>{activity.estimated_minutes?`${activity.estimated_minutes} min`:'Flexible timing'}</Text>
            {renderPublicRatingSummary(activity)}
            {savedListReady && !listsLoading && !listsError && collectionCompletedIds.has(activity.id) && <Text style={s.cityStatusText}>✓ Completed</Text>}
          </View>
          <Text style={s.plus}>›</Text>
        </TouchableOpacity>
        {renderBucketButton(activity)}
      </View>
      {renderBucketError(activity)}
    </View>;
  }

  function renderCityExperienceLists(city:CityIdentity) {
    const official=officialCityItems(allActivities,city.id);
    const orderRead=cityOrderRead?.userId===currentUserId&&cityOrderRead.cityId===city.id&&cityOrderRead.refresh===catalogueRefresh?cityOrderRead:null;
    const numbered=orderRead?.ids?orderedCityItems(official,orderRead.ids):null;
    const orderError=orderRead&&!numbered?(orderRead.error||'The official list changed while loading.'):null;
    const other=offGridCityItems(allActivities,city.id);
    const browse=cityDiscoveryFor(cityDiscovery,currentUserId,city.id);
    const isOffGrid=browse.section==='offGrid';
    const categories=isOffGrid?offGridCategories(other):[];
    // If a category disappears after a catalogue refresh, show all categories
    // rather than keeping a filter that can no longer be selected.
    const activeCategory=categories.some(category=>category.key===browse.category)?browse.category:null;
    const matches=isOffGrid?offGridMatches(other,browse.query,activeCategory):[];
    const visibleMatches=matches.slice(0,browse.limit);
    const updateBrowse=(changes:Partial<Pick<CityDiscoveryState,'section'|'query'|'category'|'limit'>>)=>{
      setCityDiscovery(current=>({...cityDiscoveryFor(current,currentUserId,city.id),...changes}));
    };
    const tab=(section:CityDiscoveryState['section'],label:string,count:number)=>{
      const active=browse.section===section;
      return <TouchableOpacity accessibilityRole="button" accessibilityLabel={label+', '+count+' '+(count===1?'experience':'experiences')}
        accessibilityState={{selected:active}} style={[s.cityDiscoveryTab,active&&s.cityDiscoveryTabActive]} onPress={()=>updateBrowse({section})}>
        <Text style={[s.cityDiscoveryTabText,active&&s.cityDiscoveryTabTextActive]}>{label}</Text>
        <Text style={[s.cityDiscoveryTabCount,active&&s.cityDiscoveryTabTextActive]}>{count} {count===1?'experience':'experiences'}</Text>
      </TouchableOpacity>;
    };
    const clearFilters=()=>updateBrowse({query:'',category:null,limit:OFF_GRID_PAGE_SIZE});
    const filtered=!!browse.query.trim()||activeCategory!==null;
    const chooseCategory=(key:string|null)=>updateBrowse({category:key,limit:OFF_GRID_PAGE_SIZE});
    const categoryChip=(key:string|null,label:string)=>{
      const active=activeCategory===key;
      return <TouchableOpacity key={key===null?'all':'category:'+key} accessibilityRole="button" accessibilityState={{selected:active}}
        style={[s.myListChip,active&&s.myListChipActive]} onPress={()=>chooseCategory(key)}>
        <Text style={[s.myListChipText,active&&s.myListChipTextActive]}>{label}</Text>
      </TouchableOpacity>;
    };
    return <>
      {renderSavedListError()}
      {catalogueLoading ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F"/><Text style={s.sub}>Loading experiences…</Text></View> :
        catalogueError ? <Text style={s.catalogueError}>{catalogueError}</Text> : <>
          <View style={s.cityDiscoveryTabs}>
            {tab('official','Official STC list',official.length)}
            {tab('offGrid','Off the Grid',other.length)}
          </View>
          {!isOffGrid?<>
            <Text style={s.cityDiscoveryDescription}>Complete these experiences to finish the official {city.name} list.</Text>
            {!orderRead?<View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F"/><Text style={s.sub}>Loading official list order…</Text></View>:
              orderError?<View style={s.adminRecord}>
                <Text style={s.catalogueError}>{orderError} Experiences are shown without verified numbering.</Text>
                <TouchableOpacity accessibilityRole="button" style={[s.secondaryButton,{marginTop:8}]} onPress={()=>{setCatalogueLoading(true);setCatalogueRefresh(v=>v+1);}}>
                  <Text style={s.secondaryButtonText}>Refresh official list</Text>
                </TouchableOpacity>
                {official.map(activity=>renderCityExperience(activity,city))}
              </View>:
              numbered?.length?numbered.map((activity,index)=>renderCityExperience(activity,city,index+1)):
              <Text style={s.profileCopy}>No official experiences in this city yet.</Text>}
          </>:<>
            <Text style={s.cityDiscoveryDescription}>Explore more of {city.name}. These experiences are separate from the official city checklist.</Text>
            {other.length===0?<View style={s.profileEmptyCard}>
              <Text style={s.activityTitle}>More adventures are on the way</Text>
              <Text style={s.profileCopy}>There are no published Off the Grid experiences in this city yet.</Text>
            </View>:<>
              <View style={s.cityDiscoveryFilters}>
                <TextInput style={[s.input,{marginTop:0}]} value={browse.query} onChangeText={query=>updateBrowse({query,limit:OFF_GRID_PAGE_SIZE})}
                  accessibilityLabel={'Search Off the Grid experiences in '+city.name} placeholder="Search experiences, places or keywords" placeholderTextColor="#777B74"
                  autoCorrect={false} autoCapitalize="none" returnKeyType="search" maxLength={120}/>
                <View style={s.myListChipRow}>
                  {categoryChip(null,'All categories')}
                  {categories.map(category=>categoryChip(category.key,category.label))}
                </View>
                <View style={s.cityDiscoveryResults}>
                  <Text style={s.cityDiscoveryResultText} accessibilityLiveRegion="polite">
                    {filtered?matches.length+' of '+other.length+' found':other.length+' '+(other.length===1?'experience':'experiences')}
                    {visibleMatches.length<matches.length?' · Showing '+visibleMatches.length:''}
                  </Text>
                  {(!!browse.query||activeCategory!==null)&&<TouchableOpacity accessibilityRole="button" onPress={clearFilters}>
                    <Text style={s.seeAll}>Clear filters</Text>
                  </TouchableOpacity>}
                </View>
              </View>
              {matches.length===0?<View style={s.profileEmptyCard}><Text style={s.activityTitle}>No matching experiences</Text>
                <Text style={s.profileCopy}>Try a different search or category.</Text></View>:
                visibleMatches.map(activity=>renderCityExperience(activity,city))}
              {visibleMatches.length<matches.length&&<TouchableOpacity accessibilityRole="button" style={[s.secondaryButton,{marginTop:8,marginBottom:8}]}
                onPress={()=>setCityDiscovery(current=>{
                  const latest=cityDiscoveryFor(current,currentUserId,city.id);
                  return {...latest,limit:latest.limit+OFF_GRID_PAGE_SIZE};
                })}><Text style={s.secondaryButtonText}>Show more experiences</Text></TouchableOpacity>}
            </>}
          </>}
        </>}
    </>;
  }

  function renderQuestButton(label:string,onPress:()=>void,disabled=false,danger=false){
    return <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled}} onPress={onPress} disabled={disabled}
      style={[s.questButton,danger && s.questDangerButton,disabled && s.disabled]}>
      <Text style={[s.questButtonText,danger && s.questDangerText]}>{label}</Text>
    </TouchableOpacity>;
  }

  function renderQuestEditor(draft:QuestEditor){
    return <View style={s.questComposer}>
      <Text style={s.activityTitle}>{draft.questId?'Edit side quest':'New private side quest'}</Text>
      <TextInput accessibilityLabel="Side quest title" style={s.input} value={draft.title} placeholder="What do you want to accomplish?"
        maxLength={120} editable={!questActionsDisabled} onChangeText={(title)=>setQuestEditor((current)=>current && current.userId===currentUserId?{...current,title}:current)}/>
      <TextInput accessibilityLabel="Private notes" style={[s.input,s.questNotes]} value={draft.description} placeholder="Private notes (optional)"
        multiline maxLength={2000} editable={!questActionsDisabled} onChangeText={(description)=>setQuestEditor((current)=>current && current.userId===currentUserId?{...current,description}:current)}/>
      <Text style={s.sub}>Only you can see your goal and its notes.</Text>
      <View style={s.questActions}>
        {renderQuestButton(questPending?.action==='save'?'Saving…':'Save side quest',()=>void saveQuest(),questActionsDisabled || !draft.title.trim())}
        {renderQuestButton('Cancel',()=>{setQuestEditor(null);setQuestFeedback(null);},!!questPending)}
      </View>
    </View>;
  }

  function renderQuestShareComposer(draft:QuestShareDraft){
    return <View style={s.questComposer}>
      <Text style={s.activityTitle}>Share your side quest</Text>
      <Text style={s.sub}>This is a separate story. Your private notes are not copied, and other members cannot add your goal to their catalogue list.</Text>
      <TextInput accessibilityLabel="Story title" style={s.input} value={draft.title} placeholder="Story title (optional)" maxLength={120}
        editable={!questActionsDisabled} onChangeText={(title)=>setQuestShareDraft((current)=>current && current.userId===currentUserId?{...current,title}:current)}/>
      <TextInput accessibilityLabel="Story text" style={[s.input,s.questNotes]} value={draft.body} placeholder="What would you like others to know?"
        multiline maxLength={3000} editable={!questActionsDisabled} onChangeText={(body)=>setQuestShareDraft((current)=>current && current.userId===currentUserId?{...current,body}:current)}/>
      {renderCommunityPhotoPicker(draft.photo,questActionsDisabled,()=>void chooseQuestPhoto(draft.questId),()=>setQuestShareDraft((current)=>current && current.userId===currentUserId?{...current,photo:null}:current))}
      <Text style={[s.tag,{marginTop:12}]}>WHO CAN SEE THIS STORY?</Text>
      <View style={s.questActions}>
        {(['private','followers','public'] as const).map((visibility)=><TouchableOpacity key={visibility} accessibilityRole="button"
          accessibilityState={{selected:draft.visibility===visibility,disabled:questActionsDisabled || (!profilePublic && visibility!=='private')}}
          onPress={()=>setQuestShareDraft((current)=>current && current.userId===currentUserId?{...current,visibility}:current)}
          disabled={questActionsDisabled || (!profilePublic && visibility!=='private')}
          style={[s.myListChip,draft.visibility===visibility && s.myListChipActive,(!profilePublic && visibility!=='private') && s.disabled]}>
          <Text style={[s.myListChipText,draft.visibility===visibility && s.myListChipTextActive]}>{visibility==='private'?'Only me':visibility==='followers'?'Followers':'Everyone'}</Text>
        </TouchableOpacity>)}
      </View>
      {!profilePublic && <Text style={s.sub}>Your profile is private. Make it public in Profile settings before sharing a story with other explorers.</Text>}
      <View style={s.questActions}>
        {renderQuestButton(questPending?.action==='share'?'Publishing…':draft.visibility==='private'?'Save private story':'Share story',()=>void publishQuestStory(),questActionsDisabled || !draft.body.trim() || (!profilePublic && draft.visibility!=='private'))}
        {renderQuestButton('Cancel',()=>{setQuestShareDraft(null);setQuestFeedback(null);},!!questPending || choosingCommunityPhoto)}
      </View>
    </View>;
  }

  function renderPersonalQuests(view:'ideas' | 'memories'){
    const inMemories=view==='memories';
    const visible=questsForView(personalQuests,view);
    const completedCount=questsForView(personalQuests,'memories').length;
    const feedback=questFeedback?.userId===currentUserId?questFeedback:null;
    return <View style={[s.myListCitiesSection,inMemories && {marginTop:12}]}>
      {inMemories ? <View style={s.collectionSectionHeading}>
        <Text style={s.sectionTitle}>Completed side quests</Text>
        <Text style={s.seeAll}>{questDataReady?visible.length+' completed':''}</Text>
      </View> : renderIdeasSectionHeader('quests','Personal side quests',questDataReady && !personalQuestError ? visible.length+' planned' : '')}
      {(inMemories || !collapsedIdeasSections.quests) && <>
      {!inMemories && <View style={{alignItems:'flex-end',marginBottom:8}}>{renderQuestButton('＋ New goal',()=>openQuestEditor(),questActionsDisabled)}</View>}
      <Text style={[s.sub,{marginBottom:10}]}>{inMemories?'Your personal achievements are private in Memories. Share a separate story only when you choose.':'Your future goals are private. Completed goals move to Memories on your profile.'}</Text>
      {!!personalQuestError && !questLoading && <View style={s.catalogueStatus}>
        <Text style={s.catalogueError} accessibilityRole="alert">{personalQuestError}</Text>
        <TouchableOpacity accessibilityRole="button" onPress={()=>setQuestRefresh((value)=>value+1)}><Text style={s.seeAll}>Try again</Text></TouchableOpacity>
      </View>}
      {!!feedback && <Text style={feedback.success?s.cityStatusText:s.catalogueError} accessibilityRole={feedback.success?undefined:'alert'}>{feedback.message}</Text>}
      {!inMemories && ownQuestEditor && !ownQuestEditor.questId && renderQuestEditor(ownQuestEditor)}
      {!inMemories && completedCount>0 && <TouchableOpacity accessibilityRole="button"
        onPress={()=>{setMessagesScreen(false);setNotificationScreen(false);setSettingsScreen(false);setViewedProfileId(null);setViewedProfile(null);setScreen('home');setTab('Profile');}}
        style={{paddingVertical:8}}><Text style={s.seeAll}>View completed side quests in Memories ({completedCount}) →</Text></TouchableOpacity>}
      {inMemories && <TouchableOpacity accessibilityRole="button"
        onPress={()=>{setCustomizingIdeaSections(false);setCollapsedIdeasSections((current)=>({...current,quests:false}));setMyListSection('ideas');setScreen('home');setTab('My Lists');}}
        style={{paddingVertical:8}}><Text style={s.seeAll}>View planned side quests in My Ideas →</Text></TouchableOpacity>}
      {!questDataReady && !personalQuestError ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Loading side quests…</Text></View> :
        visible.length===0 && !questLoading && !personalQuestError ? <View style={s.myListCityEmpty}><Text style={s.sub}>{inMemories?'No completed side quests yet. Your finished personal goals will appear here.':'No planned side quests yet. Create a goal of your own.'}</Text></View> :
        visible.map((quest)=>{
          const linked=questPosts.filter((post)=>post.personal_experience_id===quest.id);
          const publicCount=linked.filter((post)=>post.visibility!=='private').length;
          const edit=ownQuestEditor?.questId===quest.id?ownQuestEditor:null;
          const draft=ownQuestShareDraft?.questId===quest.id?ownQuestShareDraft:null;
          return <View key={quest.id} style={s.questCard}>
            <View style={s.questHeader}>
              <View style={{flex:1}}>
                <Text style={s.activityTitle}>{quest.title}</Text>
                <Text style={quest.status==='completed'?s.collectionEarned:s.sub}>{quest.status==='completed'?'✓ Completed':'Planned'} · Private goal</Text>
              </View>
              <View style={s.questIcon}><Text style={{fontSize:22}}>{quest.status==='completed'?'✓':'✦'}</Text></View>
            </View>
            {!!quest.description && <Text style={s.questDescription}>{quest.description}</Text>}
            {!!quest.completed_at && <Text style={s.sub}>Completed {new Date(quest.completed_at).toLocaleDateString()}</Text>}
            {!!linked.length && <Text style={s.sub}>{publicCount} shared {publicCount===1?'story':'stories'} · {linked.length-publicCount} private</Text>}
            {edit ? renderQuestEditor(edit) : draft ? renderQuestShareComposer(draft) : questDeleteId===quest.id ? <View style={s.questComposer}>
              <Text style={s.activityTitle}>Remove this personal goal?</Text>
              <Text style={s.sub}>This cannot be undone. Any existing Community stories remain separately. Make shared stories private before deleting if you want to hide them.</Text>
              <View style={s.questActions}>
                {renderQuestButton('Remove goal',()=>void deleteQuest(quest),questActionsDisabled,true)}
                {renderQuestButton('Cancel',()=>setQuestDeleteId(null),!!questPending)}
              </View>
            </View> : <View style={s.questActions}>
              {renderQuestButton(quest.status==='planned'?'✓ Mark completed':'Return to My Ideas',()=>void toggleQuestStatus(quest),questActionsDisabled)}
              {renderQuestButton('Edit',()=>openQuestEditor(quest),questActionsDisabled)}
              {renderQuestButton('Share story',()=>openQuestShare(quest),questActionsDisabled)}
              {publicCount>0 && renderQuestButton('Make shared stories private',()=>void makeQuestStoriesPrivate(quest),questActionsDisabled)}
              {renderQuestButton('Delete',()=>{setQuestFeedback(null);setQuestEditor(null);setQuestShareDraft(null);setQuestDeleteId(quest.id);},questActionsDisabled,true)}
            </View>}
          </View>;
        })}
      </>}
    </View>;
  }

  function renderCollectionLoadError() {
    return collectionLoadError && !collectionLoading ? <View style={s.catalogueStatus}>
      <Text style={s.catalogueError} accessibilityRole="alert">Could not load collections. {collectionLoadError}</Text>
      <TouchableOpacity accessibilityRole="button" onPress={() => setCollectionRefresh((value) => value + 1)}><Text style={s.seeAll}>Try again</Text></TouchableOpacity>
    </View> : null;
  }

  function renderCollectionActionError(collection:CatalogueCollection) {
    return collectionActionError?.userId === currentUserId && collectionActionError.collectionId === collection.id
      ? <Text style={s.catalogueError} accessibilityRole="alert">{collectionActionError.message}</Text> : null;
  }

  function renderCollectionBucket(collection:CatalogueCollection) {
    const record = savedCollectionMap.get(collection.id);
    const saved = !!record;
    const history=collectionAchievements[collection.id]??[];
    const earned = saved&&(!!record?.completedAt||history.length>0);
    const canSave = publishedCollections.some((item) => item.id === collection.id);
    const pending = collectionPending?.userId === currentUserId && collectionPending?.collectionId === collection.id;
    const disabled = collectionActionsDisabled || earned || (!saved && !canSave);
    return <TouchableOpacity accessibilityRole="button"
      accessibilityLabel={earned ? collection.title + ' has earned achievements; kept in My Ideas' : saved ? 'Remove ' + collection.title + ' from My Ideas' : 'Save ' + collection.title + ' to My Ideas'}
      accessibilityState={{selected:saved,disabled,busy:pending}}
      onPress={() => void mutateCollection(collection,'toggle')} disabled={disabled}
      style={[s.bucketButton,saved && s.bucketButtonSaved,disabled && !saved && s.bucketButtonDisabled]}>
      {pending ? <ActivityIndicator size="small" color="#A97919" /> : earned ? <Text style={s.bucketCompleted}>✓</Text> : renderBucketGlyph(saved)}
    </TouchableOpacity>;
  }

  function renderCollectionProgress(collection:CatalogueCollection) {
    const revision=collectionRevisions[collection.id],history=collectionAchievements[collection.id]??[];
    const current=currentCollectionAchievement(history,revision);
    const prior=history.filter((entry)=>entry.revisionNumber!==revision?.revisionNumber);
    const progress = collectionProgress(collectionItems[collection.id] || [],collectionCompletedIds);
    const canShowProgress = collection.publicationStatus === 'published'&&!!revision
      && collectionDataReady && !collectionLoading && !collectionLoadError
      && savedListReady && !listsLoading && !listsError;
    return <View style={s.collectionProgress}>
      {!!current&&<Text style={s.collectionEarned}>{current.evidenceStatus==='legacy_count_only'?'✓ Earlier completion retained':'✓ Revision '+current.revisionNumber+' completed!'} · {current.completedItemCount} experiences when earned</Text>}
      {prior.length>0&&<Text style={s.collectionEarned}>✓ {prior.length} earlier {prior.length===1?'achievement':'achievements'} retained</Text>}
      {collection.publicationStatus !== 'published' ?
        <Text style={s.sub}>{collection.publicationStatus === 'archived' ? 'Archived collection'+(revision?' · Revision '+revision.revisionNumber:'') : 'Collection currently unavailable'}</Text> :
        !canShowProgress ? <Text style={s.sub}>{collectionLoadError || listsError ? 'Progress unavailable. Try again.' : 'Updating your progress…'}</Text> :
        progress.total === 0 ? <Text style={s.sub}>No published experiences yet.</Text> :
        <>
          <Text style={s.collectionProgressText}>Current checklist · Revision {revision.revisionNumber}</Text>
          <Text style={s.collectionProgressText}>{progress.done} of {progress.total} experiences completed · {progress.percent}%</Text>
          <View style={s.collectionProgressTrack}>
            <View style={[s.collectionProgressFill,{width:(progress.percent + '%') as `${number}%`}]} />
          </View>
        </>}
    </View>;
  }

  function renderCollectionAchievementHistory(collection:CatalogueCollection){
    const history=collectionAchievements[collection.id]??[];
    if(!history.length)return null;
    return <View style={{marginTop:18,gap:9}}>
      <Text style={s.sectionTitle}>Your collection achievements</Text>
      {history.map((entry)=><View key={entry.revisionNumber} style={s.collectionCard}>
        <Text style={s.collectionEarned}>{entry.evidenceStatus==='legacy_count_only'?'✓ Completed before revision tracking':'✓ Revision '+entry.revisionNumber+' completed'}</Text>
        <Text style={s.sub}>{entry.completedItemCount} {entry.completedItemCount===1?'experience':'experiences'} when earned · {new Date(entry.completedAt).toLocaleDateString()}</Text>
      </View>)}
      <Text style={s.sub}>Earned achievements are kept even when the checklist changes.</Text>
    </View>;
  }

  function renderCollectionCard(collection:CatalogueCollection, from:'Explore' | 'My Lists') {
    return <View key={collection.id} style={s.collectionCard}>
      <View style={s.collectionCardRow}>
        <TouchableOpacity style={s.activityDetailLink} accessibilityRole="button" accessibilityLabel={'Open collection ' + collection.title}
          onPress={() => openCollection(collection,from)}>
          <View style={[s.activityIcon,{backgroundColor:'#F2E7D7'}]}><Text style={{fontSize:25}}>🧭</Text></View>
          <View style={{flex:1,paddingHorizontal:12}}>
            {!!collection.category && <Text style={s.tag}>{collection.category.toUpperCase()}</Text>}
            <Text style={s.activityTitle}>{collection.title}</Text>
            {!!collection.description && <Text style={s.sub} numberOfLines={2}>{collection.description}</Text>}
          </View>
          <Text style={s.plus}>›</Text>
        </TouchableOpacity>
        {renderCollectionBucket(collection)}
      </View>
      {renderCollectionProgress(collection)}
      {renderCollectionActionError(collection)}
    </View>;
  }

  function renderCollectionSection(from:'Explore' | 'My Lists') {
    const myIdeas = from === 'My Lists';
    const entries = myIdeas ? savedCollections.map((record) => record.collection) : publishedCollections;
    return <View style={myIdeas ? s.myListCitiesSection : s.collectionSection}>
      {myIdeas ? renderIdeasSectionHeader('collections','Your collections',collectionDataReady && !collectionLoadError ? entries.length+' saved' : '') :
      <View style={s.collectionSectionHeading}><Text style={s.sectionTitle}>Collections</Text>
        {collectionDataReady && !collectionLoadError && <Text style={s.seeAll}>{entries.length} collections</Text>}
      </View>}
      {(!myIdeas || !collapsedIdeasSections.collections) && <>
      {renderCollectionLoadError()}
      {!collectionDataReady && !collectionLoadError ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Loading collections…</Text></View> :
        entries.length > 0 ? entries.map((collection) => renderCollectionCard(collection,from)) :
        !collectionLoadError && !collectionLoading ? <View style={s.myListCityEmpty}>
          <Text style={s.sub}>{myIdeas ? 'Save an entire collection to track your progress.' : 'No published collections yet.'}</Text>
          {myIdeas && <TouchableOpacity accessibilityRole="button" onPress={() => {setTab('Explore');setScreen('home');}}><Text style={s.seeAll}>Explore collections →</Text></TouchableOpacity>}
        </View> : null}
      </>}
    </View>;
  }

  function renderCollectionDetail() {
    const collection = publishedCollections.find((item) => item.id === selectedCollectionId)
      || (selectedCollectionId ? savedCollectionMap.get(selectedCollectionId)?.collection : undefined);
    const back = <TouchableOpacity accessibilityRole="button" onPress={() => {if(selectedCollectionId&&isSharedDestination('collection',selectedCollectionId)){returnToSharedConversation();return;}setScreen('home');setSelectedCollectionId(null);setTab(collectionReturnTab);}} style={s.backLink}><Text style={s.backText}>← Back to {selectedCollectionId&&isSharedDestination('collection',selectedCollectionId)?'conversation':collectionReturnTab === 'My Lists' ? 'My Ideas' : 'Explore'}</Text></TouchableOpacity>;
    if (!collection) return <>{back}{renderCollectionLoadError()}
      {collectionLoading || !collectionDataReady && !collectionLoadError ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Loading collection…</Text></View> :
        !collectionLoadError && <Text style={s.sub}>This collection is no longer available.</Text>}</>;
    const record = savedCollectionMap.get(collection.id);
    const items = collectionItems[collection.id] || [];
    const revision=collectionRevisions[collection.id],history=collectionAchievements[collection.id]??[];
    const canConfirmChecklist=collectionRevisionCanConfirm(revision,items,history,collectionCompletedIds);
    const readyToConfirm = !!record && canConfirmChecklist && collection.publicationStatus==='published'
      && savedListReady && !listsLoading && !listsError && !completingActivity && !collectionActionsDisabled;
    return <>
      {back}
      <View style={s.cityHero}>
        <View style={s.collectionCardRow}><View style={{flex:1}}><Text style={s.cityHeroIcon}>🧭</Text><Text style={s.cityHeroTitle}>{collection.title}</Text></View>{renderCollectionBucket(collection)}</View>
        {!!collection.description && <Text style={s.cityDescription}>{collection.description}</Text>}
        {renderPrivateCatalogueShare('collection',collection.id)}
        <Text style={s.sub}>{record ? 'Saved to My Ideas' : 'Save this collection independently of its experiences.'}</Text>
        {renderCollectionProgress(collection)}
        {collection.publicationStatus==='published'&&canConfirmChecklist&&savedListReady&&!listsLoading&&!listsError&&!collectionLoading&&!collectionLoadError&&
          (record?<TouchableOpacity accessibilityRole="button" accessibilityState={{disabled:!readyToConfirm}} style={[s.cta,s.saveButton,!readyToConfirm&&s.disabled]} onPress={()=>void mutateCollection(collection,'confirm')} disabled={!readyToConfirm}>
            <Text style={s.ctaText}>{collectionPending?.action==='confirm'?'Confirming…':'✓ Confirm revision '+revision.revisionNumber+' completion'}</Text>
          </TouchableOpacity>:<Text style={s.sub}>Save this collection to confirm your achievement.</Text>)}
        <TouchableOpacity accessibilityRole="button" disabled={collectionLoading||!!collectionPending} style={{alignSelf:'flex-end',paddingVertical:8}} onPress={()=>{collectionVersion.current++;setCollectionActionError(null);setCollectionLoading(true);setCollectionRefresh((value)=>value+1);}}>
          <Text style={s.seeAll}>{collectionLoading?'Refreshing…':'Refresh checklist'}</Text>
        </TouchableOpacity>
        {renderCollectionActionError(collection)}
      </View>
      {renderCollectionLoadError()}
      {renderSavedListError()}
      {renderCollectionAchievementHistory(collection)}
      {collection.publicationStatus === 'published' && <>
        <View style={s.heading}><Text style={s.sectionTitle}>Experiences in this collection</Text></View>
        {collectionLoading ? <ActivityIndicator color="#C96E4F" /> : collectionLoadError ? <Text style={s.sub}>Refresh to review the current checklist.</Text> :
          items.map((activity,index) => <View key={activity.id}>
            <View style={s.activity}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Open ' + activity.title} style={s.activityDetailLink} onPress={() => openCollectionActivity(activity,collection.id)}>
                <View style={[s.activityIcon,{backgroundColor:'#F2E7D7'}]}><Text style={s.collectionItemNumber}>{index+1}</Text></View>
                <View style={{flex:1,paddingHorizontal:12}}>
                  <Text style={s.activityTitle}>{activity.title}</Text>
                  <Text style={s.sub}>{activity.cityName} · {activity.country}</Text>
                  {renderPublicRatingSummary(activity)}
                  {savedListReady && collectionCompletedIds.has(activity.id) && <Text style={s.collectionEarned}>✓ Completed</Text>}
                </View>
                <Text style={s.plus}>›</Text>
              </TouchableOpacity>
              {renderBucketButton(activity)}
            </View>
            {renderBucketError(activity)}
          </View>)}
      </>}
    </>;
  }

  function publicRatingSummary(activity:Activity){
    if(activity.publicationStatus!=='published'||allActivities.some(row=>row.id===activity.id&&row.publicationStatus!=='published'))return undefined;
    return visiblePublicRatingData?.summaries.get(activity.id);
  }

  function renderPublicRatingSummary(activity:Activity){
    const summary=publicRatingSummary(activity);
    if(!summary?.visible||!summary.count||summary.average===null)return null;
    return <Text style={s.publicRatingSummary} accessibilityLabel={summary.average.toFixed(1)+' out of 5, '+summary.count+' public ratings'}>★ {summary.average.toFixed(1)} · {summary.count} {summary.count===1?'rating':'ratings'}</Text>;
  }

  async function changePublicRating(activity:Activity,rating:number|null){
    if(!supabase||!currentUserId||!savedListReady||listsLoading||!!listsError||!savedCompletionIds.includes(activity.id)||
      !visiblePublicRatingData||publicRatingPendingRef.current||completionWriteRef.current||completingActivity)return;
    if(rating===null?!visiblePublicRatingData.mine.has(activity.id):!validExperienceRating(rating)||publicRatingSummary(activity)?.visible!==true)return;
    const scope={userId:currentUserId,activityId:activity.id};
    const stillCurrent=()=>currentUserIdRef.current===scope.userId;
    publicRatingPendingRef.current=scope;setPublicRatingPending(scope);setPublicRatingNotice(null);
    try{
      await writePublicExperienceRating(supabase,scope,rating,stillCurrent);
      if(stillCurrent()){
        setPublicRatingDraft(null);
        setPublicRatingNotice({...scope,error:false,message:rating===null?'Your public rating and any written review were withdrawn.':'Your public rating was saved.'});
      }
    }catch{
      if(stillCurrent())setPublicRatingNotice({...scope,error:true,message:'Your public rating could not be confirmed. Refresh to check it before trying again.'});
    }finally{
      if(publicRatingPendingRef.current===scope){publicRatingPendingRef.current=null;setPublicRatingPending(null);}
      if(stillCurrent())refreshPublicRatings();
    }
  }

  function renderPublicRatingPanel(activity:Activity){
    const summary=publicRatingSummary(activity);
    const mine=visiblePublicRatingData?.mine.get(activity.id);
    const ownMemory=savedListReady&&!listsLoading&&!listsError&&savedCompletionIds.includes(activity.id);
    const draft=publicRatingDraft&&publicRatingDraft.userId===currentUserId&&publicRatingDraft.activityId===activity.id?publicRatingDraft.value:mine??null;
    const notice=publicRatingNotice&&publicRatingNotice.userId===currentUserId&&publicRatingNotice.activityId===activity.id?publicRatingNotice:null;
    const busy=publicRatingBusy||completingActivity||publicRatingLoading;
    const canContribute=ownMemory&&summary?.visible===true;
    if(activity.publicationStatus!=='published'&&!ownMemory)return null;
    return <View style={s.publicRatingPanel}>
      <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8}}>
        <Text style={[s.activityTitle,{flex:1}]}>Community ratings</Text>
        <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={refreshPublicRatings}><Text style={s.seeAll}>{publicRatingLoading?'Refreshing…':'Refresh'}</Text></TouchableOpacity>
      </View>
      {activity.publicationStatus==='archived'?<Text style={s.sub}>This experience is archived. Public ratings are not displayed.</Text>:
        publicRatingLoading?<Text style={s.sub}>Loading public ratings…</Text>:
        visibleRatingError?<Text style={s.catalogueError}>{visibleRatingError}</Text>:
        summary?.visible===false?<Text style={s.sub}>Public ratings are not displayed for this experience.</Text>:
        summary?.visible===true?(summary.count===0?<Text style={s.sub}>No public ratings yet.</Text>:renderPublicRatingSummary(activity)):
        <Text style={s.sub}>Public ratings are currently unavailable.</Text>}
      {ownMemory&&visiblePublicRatingData&&<>
        <Text style={s.memoryFieldLabel}>YOUR PUBLIC CONTRIBUTION</Text>
        <Text style={s.sub}>{mine!==undefined?'Your contributed rating: '+mine+' / 5':'You have not contributed a public rating.'} Your private journal is separate.</Text>
        {canContribute&&<>
          <View style={s.ratingRow}>{[1,2,3,4,5].map(value=><TouchableOpacity key={value} accessibilityRole="button" accessibilityLabel={'Choose '+value+' out of 5 stars for your public rating'} accessibilityState={{selected:draft===value,disabled:busy}} disabled={busy} onPress={()=>{if(currentUserId){setPublicRatingDraft({userId:currentUserId,activityId:activity.id,value});setPublicRatingNotice(null);}}}>
            <Text style={[s.ratingStar,draft!==null&&value<=draft&&s.ratingStarSelected]}>★</Text>
          </TouchableOpacity>)}</View>
          <Text style={s.sub}>{draft===null?'Choose a star rating, then contribute it.':'Selected: '+draft+' / 5. Only your score contributes to the average.'}</Text>
          <TouchableOpacity accessibilityRole="button" style={[s.secondaryButton,(busy||draft===null||draft===mine)&&s.disabled]} disabled={busy||draft===null||draft===mine} onPress={()=>{if(draft!==null)void changePublicRating(activity,draft);}}>
            <Text style={s.secondaryButtonText}>{publicRatingBusy?'Saving…':mine===undefined?'Contribute public rating':'Update public rating'}</Text>
          </TouchableOpacity>
        </>}
        {mine!==undefined&&<TouchableOpacity accessibilityRole="button" disabled={busy} style={[s.secondaryButton,busy&&s.disabled]} onPress={()=>void changePublicRating(activity,null)}>
          <Text style={s.secondaryButtonText}>Withdraw public rating and any written review</Text>
        </TouchableOpacity>}
      </>}
      {!!notice&&<Text accessibilityRole="alert" style={notice.error?s.catalogueError:s.successMessage}>{notice.message}</Text>}
      {ownMemory&&<Text style={s.sub}>Public contributions are optional. Returning this experience to My Ideas also withdraws your public rating and written review, if any.</Text>}
    </View>;
  }

  function renderWrittenExperienceReviews(activity:Activity){
    if(!currentUserId)return null;
    const ownMemory=savedListReady&&!listsLoading&&!listsError&&savedCompletionIds.includes(activity.id);
    if(activity.publicationStatus!=='published'&&!ownMemory)return null;
    const summary=publicRatingSummary(activity);
    const hidden=activity.publicationStatus!=='published'||allActivities.some(row=>row.id===activity.id&&row.publicationStatus!=='published')||summary?.visible===false;
    return <ExperienceReviews key={currentUserId+':'+activity.id} userId={currentUserId} activityId={activity.id}
      visibility={hidden?'hidden':summary?.visible===true?'visible':'unavailable'}
      ratingReady={!!visiblePublicRatingData} ownRating={ownMemory?visiblePublicRatingData?.mine.get(activity.id)??null:null}
      externalBusy={publicRatingBusy||completingActivity||publicRatingLoading} onRefreshRatings={refreshPublicRatings}/>;
  }

  function renderMemoryPublicRatingConsent(activity:Activity){
    const checked=!!publicRatingConsent&&publicRatingConsent.userId===currentUserId&&publicRatingConsent.activityId===activity.id;
    const allowed=!!currentUserId&&validExperienceRating(memoryRating)&&publicRatingSummary(activity)?.visible===true;
    return <View style={{marginTop:12}}>
      <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{checked,disabled:completingActivity||(!allowed&&!checked)}}
        disabled={completingActivity||(!allowed&&!checked)} style={[s.publicRatingConsent,((!allowed&&!checked)||completingActivity)&&s.disabled]}
        onPress={()=>setPublicRatingConsent(checked||!currentUserId?null:{userId:currentUserId,activityId:activity.id})}>
        <View style={{width:22,height:22,borderRadius:6,borderWidth:1.5,borderColor:checked?'#397454':'#B9B7AD',backgroundColor:checked?'#397454':'#FFF',alignItems:'center',justifyContent:'center'}}><Text style={{color:'#FFF',fontWeight:'900'}}>{checked?'✓':''}</Text></View>
        <View style={{flex:1}}><Text style={s.activityTitle}>Contribute this rating publicly</Text><Text style={s.sub}>Optional. Only your star rating contributes to the experience's public average. Your story and photo stay private unless you separately choose to share them.</Text></View>
      </TouchableOpacity>
      {!allowed&&<Text style={s.sub}>{!validExperienceRating(memoryRating)?'Choose a private rating first.':publicRatingLoading?'Checking rating availability…':'Public rating contributions are not currently available here. You can still save your memory.'}</Text>}
    </View>;
  }

  function renderBucketError(activity: Activity) {
    return bucketError?.userId === currentUserId && bucketError?.activityId === activity.id ? <Text style={s.catalogueError} accessibilityRole="alert">{bucketError.message}</Text> : null;
  }

  function renderLinkedCatalogueExperience(post: CommunityPost) {
    const activity = post.linkedActivity;
    if (!activity || activity.publicationStatus !== 'published' || allActivities.some((row)=>row.id===activity.id&&row.publicationStatus!=='published')) return null;
    const saved = savedActivityIds.has(activity.id);
    const completed = savedListReady && !saved && savedCompletionIds.includes(activity.id);
    return <View style={s.linkedExperienceCard}>
      <View style={s.linkedExperienceRow}>
        <View style={{flex:1,minWidth:0}}>
          <Text style={s.tag}>CATALOGUE EXPERIENCE</Text>
          <Text style={s.activityTitle}>{activity.title}</Text>
          <Text style={s.activityLocation}>{activity.cityName} · {activity.country}</Text>
          {renderPublicRatingSummary(activity)}
          <Text style={s.linkedExperienceHint}>{completed ? 'In your Memories' : saved ? 'Saved to My Ideas' : 'Save to My Ideas'}</Text>
        </View>
        {renderBucketButton(activity)}
      </View>
      {renderBucketError(activity)}
      {renderPrivateCatalogueShare('experience',activity.id,true)}
    </View>;
  }

  function renderEarnedPostHeading(post:CommunityPost,large=false){
    const context=earnedPostDisplayContext(post);
    if(!context)return <Text style={[s.tag,large&&{fontSize:10,marginBottom:3}]}>{post.isPersonalQuest ?'PERSONAL SIDE QUEST':post.postType==='completed_experience'?"I'VE DONE THIS":post.postType==='upcoming_adventure'?'ON MY LIST':post.postType==='discovery'?'MY DISCOVERY':post.postType==='recommendation'?'RECOMMENDATION':post.postType==='inspired_by'?'INSPIRED BY':'MY ADVENTURE'}</Text>;
    return <View style={{gap:3,marginBottom:3}}>
      <Text style={[s.earnedCityHeading,large&&{fontSize:15,lineHeight:21}]}>{post.authorName} completed {earnedListLabel(context)}</Text>
      <Text style={[s.activityTitle,large&&{fontSize:19,lineHeight:25}]}>{context.activityTitle}</Text>
    </View>;
  }
  function renderMemoryContextError(){
    return memoryContextError?<View style={s.catalogueStatus}>
      <Text style={s.sub}>Some earned experience numbers could not be loaded. Your memories are still available.</Text>
      <TouchableOpacity accessibilityRole="button" onPress={()=>setCatalogueRefresh(v=>v+1)}><Text style={s.seeAll}>Try again</Text></TouchableOpacity>
    </View>:null;
  }
  function renderFeedLinkError() {
    return feedLinkedError||feedContextError ? <View style={s.catalogueStatus}>
      <Text style={s.sub}>{feedLinkedError?'Some linked experiences could not be loaded. ':''}{feedContextError?'Some earned experience numbers could not be loaded. ':''}Your Community posts are still available.</Text>
      <TouchableOpacity onPress={() => setCommunityFeedRefresh((value) => value + 1)}><Text style={s.seeAll}>Try again</Text></TouchableOpacity>
    </View> : null;
  }

  function renderSavedListError() {
    return listsError && !listsLoading ? <View style={s.catalogueStatus}>
      <Text style={s.catalogueError}>Could not load My Ideas. Saving is temporarily unavailable.</Text>
      <TouchableOpacity onPress={() => setSavedListRefresh((value) => value + 1)}><Text style={s.seeAll}>Try again</Text></TouchableOpacity>
    </View> : null;
  }

  useEffect(()=>{
    setTravelPlanSelection(null);setTravelPlanListOwner(null);setTravelPlans([]);setPendingPlanInvitations([]);
    setTravelPlanItems([]);setTravelPlanAreas([]);setTravelPlanLogistics([]);setTravelPlanDetailKey(null);setLogisticsEditor(null);setNewAreaName('');setNewPlanName('');setNewPlanDestination('');setTravelPlanInviteUsername('');
    setShowManageTravelGroup(false);setTravelPlanInviteMessage('');setTravelPlansError('');
  },[currentUserId]);

  useEffect(() => {
    if (tab !== 'My Lists' || myListSection !== 'plans' || !session?.user || !supabase) return;
    let active = true;
    const client = supabase;
    const userId=session.user.id;
    setTravelPlansLoading(true);
    setTravelPlansError('');
    const loadPlans = async () => {
      try {
        const [plans,memberships]=await Promise.all([
          client.from('travel_plans').select('id, owner_id, name, destination_name, destination_country, description, start_date, end_date, created_at').order('created_at',{ascending:false}),
          client.from('travel_plan_members').select('plan_id').eq('user_id',userId).eq('status','accepted'),
        ]);
        if(plans.error)throw plans.error;if(memberships.error)throw memberships.error;
        if(!active||currentUserIdRef.current!==userId)return;
        const accepted=new Set((memberships.data||[]).map(row=>row.plan_id));
        setTravelPlans((plans.data||[]).filter(row=>row.owner_id===userId||accepted.has(row.id)) as TravelPlan[]);
        setTravelPlanListOwner(userId);
      } catch (error) {
        if (!active) return;
        setTravelPlansError(error instanceof Error ? error.message : 'Could not load your travel plans.');
      } finally {
        if (active) setTravelPlansLoading(false);
      }
    };
    void loadPlans();
    return () => { active = false; };
  }, [tab, myListSection, session, travelPlanRefresh]);

  useEffect(() => {
    if (tab !== 'My Lists' || myListSection !== 'plans' || !session?.user || !supabase) return;
    let active = true;
    const client = supabase;
    const loadInvitations = async () => {
      try {
        const { data, error } = await client.from('travel_plan_members').select('id, plan_id, invited_by, created_at').eq('user_id', session.user.id).eq('status', 'pending').order('created_at', { ascending: false });
        if (error) throw error;
        const invitations = data || [];
        if (!active) return;
        if (!invitations.length) { setPendingPlanInvitations([]); return; }
        const { data: plans, error: plansError } = await client.from('travel_plans').select('id, name, destination_name').in('id', invitations.map((item) => item.plan_id));
        if (plansError) throw plansError;
        if (!active) return;
        const planById = new Map((plans || []).map((plan) => [plan.id, plan]));
        setPendingPlanInvitations(invitations.map((item) => ({ ...item, plan_name: planById.get(item.plan_id)?.name || 'Shared Travel Plan', destination_name: planById.get(item.plan_id)?.destination_name || 'Destination to be confirmed' })));
      } catch (error) { if (active) setTravelPlansError(error instanceof Error ? error.message : 'Could not load travel plan invitations.'); }
    };
    void loadInvitations();
    return () => { active = false; };
  }, [tab, myListSection, session, travelPlanRefresh]);

  async function readTravelItinerary(client:NonNullable<typeof supabase>,planId:string) {
    const [items,logistics]=await Promise.all([
      readCataloguePages<PlanExperience>((from,to)=>client.from('travel_plan_activities').select(PLAN_EXPERIENCE_FIELDS).eq('plan_id',planId).order('position').order('id').range(from,to)),
      readCataloguePages<PlanLogistics>((from,to)=>client.from('travel_plan_logistics').select(PLAN_LOGISTICS_FIELDS).eq('plan_id',planId).order('position').order('id').range(from,to)),
    ]);
    return {items,logistics};
  }
  const travelError=(error:unknown,fallback:string)=>error&&typeof error==='object'&&'message' in error&&typeof error.message==='string'?error.message:fallback;
  useEffect(()=>{
    setLogisticsEditor(null);setOpenDatePickerItemId(null);setTimePicker(null);setDayTimePickerItemId(null);
    setCollapsedTravelSections([]);setCollapsedTravelPlanAreas([]);setCollapsedTravelPlanDays([]);setEditingAreaId(null);setShowPlanIdeas(false);setAddingPlanActivity(null);
    draggedTravelPlanItemId.current=null;draggedTravelPlanAreaId.current=null;setDraggingTravelPlanItemId(null);setDraggingTravelPlanAreaId(null);
  },[travelPlanScopeKey]);
  useEffect(()=>{
    if(Platform.OS!=='web'||typeof window==='undefined'||!travelPlanScopeKey)return;
    const release=()=>{draggedTravelPlanItemId.current=null;draggedTravelPlanAreaId.current=null;setDraggingTravelPlanItemId(null);setDraggingTravelPlanAreaId(null);};
    window.addEventListener('mouseup',release);window.addEventListener('blur',release);
    return()=>{window.removeEventListener('mouseup',release);window.removeEventListener('blur',release);};
  },[travelPlanScopeKey]);
  useEffect(()=>{
    setTravelPlanDetailKey(null);setTravelPlanDetailError('');setTravelPlanDetailLoading(false);
    if(!activeTravelPlan||!supabase||!travelPlanScopeKey||!currentUserId)return;
    const client=supabase,scope=travelPlanScopeKey,plan=activeTravelPlan,userId=currentUserId;
    let active=true;
    const stillCurrent=()=>active&&travelPlanScopeRef.current===scope;
    setTravelPlanDetailLoading(true);setTravelPlanAreas([]);setTravelPlanItems([]);setTravelPlanLogistics([]);
    const load=async()=>{
      try{
        if(plan.owner_id!==userId){
          const {data,error}=await client.from('travel_plan_members').select('plan_id').eq('plan_id',plan.id).eq('user_id',userId).eq('status','accepted').maybeSingle();
          if(error)throw error;
          if(!data)throw new Error('Accept your invitation before opening this itinerary. Access may have changed.');
        }
        const [planAccess,areas,itinerary]=await Promise.all([
          client.from('travel_plans').select('id').eq('id',plan.id).maybeSingle(),
          readCataloguePages<{id:string;name:string;position:number}>((from,to)=>client.from('travel_plan_areas').select('id, name, position').eq('plan_id',plan.id).order('position').order('id').range(from,to)),
          readTravelItinerary(client,plan.id),
        ]);
        if(planAccess.error)throw planAccess.error;if(!planAccess.data)throw new Error('This plan is no longer available.');
        if(!stillCurrent())return;
        setTravelPlanAreas(areas);setTravelPlanItems(itinerary.items);setTravelPlanLogistics(itinerary.logistics);setTravelPlanDetailKey(scope);
      }catch(error){if(stillCurrent())setTravelPlanDetailError(travelError(error,'Could not load this plan.'));}
      finally{if(stillCurrent())setTravelPlanDetailLoading(false);}
    };
    void load();
    return()=>{active=false;};
  },[travelPlanScopeKey,travelPlanDetailRevision]);

  // Serialize itinerary writes locally; the RPC additionally rejects stale concurrent ordering.
  async function withItineraryWrite(task:(client:NonNullable<typeof supabase>,planId:string,scope:string)=>Promise<void>,form=false) {
    if(!supabase||!activeTravelPlan||!travelPlanScopeKey||travelPlanScopeRef.current!==travelPlanScopeKey||!travelPlanDetailReady||travelPlanDetailLoading||travelItineraryWriteRef.current?.scope===travelPlanScopeKey){
      if(form)throw new Error('Wait for this plan to finish updating.');return;
    }
    const client=supabase,planId=activeTravelPlan.id,scope=travelPlanScopeKey,token={scope};
    travelItineraryWriteRef.current=token;setTravelItineraryBusyKey(scope);setTravelPlansError('');
    try{await task(client,planId,scope);}
    catch(error){
      const message=travelError(error,'Could not update this itinerary.');
      if(travelPlanScopeRef.current===scope){
        setTravelPlansError(message+' Refresh the itinerary before retrying.');
        // Re-read before another ordering attempt, including partial successes.
        if(!form)setTravelPlanDetailRevision(value=>value+1);
      }
      if(form)throw new Error(message);
    }finally{
      if(travelItineraryWriteRef.current===token){travelItineraryWriteRef.current=null;setTravelItineraryBusyKey(null);}
    }
  }

  async function publishItineraryRows(client:NonNullable<typeof supabase>,planId:string,scope:string){
    if(travelPlanScopeRef.current!==scope)return;
    const latest=await readTravelItinerary(client,planId);
    if(travelPlanScopeRef.current===scope){setTravelPlanItems(latest.items);setTravelPlanLogistics(latest.logistics);}
  }

  async function persistTravelDay(client:NonNullable<typeof supabase>,planId:string,scope:string,rows:ItineraryRow[],day:string,order=orderedDayRows(rows,day)){
    if(travelPlanScopeRef.current!==scope)return;
    const {error}=await client.rpc('set_travel_plan_day_order',{p_plan_id:planId,p_planned_date:day,p_expected:daySnapshot(rows,day),p_order:dayReferences(order)});
    if(error)throw error;
  }

  function startLogisticsEditor(anchor:string,entry?:PlanLogistics,areaId:string|null=null,day:string|null=null){
    if(!travelPlanDetailReady||travelItineraryBusy)return;
    setTravelPlansError('');
    setLogisticsEditor({id:entry?.id??null,anchor,initial:entry?draftFromLogistics(entry):emptyLogisticsDraft(areaId,day),updatedAt:entry?.updated_at});
  }

  async function saveTravelLogistics(payload:LogisticsPayload){
    if(!logisticsEditor||!currentUserId)throw new Error('Open an itinerary entry first.');
    const editor=logisticsEditor,userId=currentUserId;
    await withItineraryWrite(async(client,planId,scope)=>{
      const existing=editor.id?travelPlanLogistics.find(item=>item.id===editor.id):null;
      if(editor.id&&!existing)throw new Error('This entry is no longer available.');
      const scheduleChanged=existing?.planned_date!==payload.planned_date||existing?.planned_time!==payload.planned_time;
      let saved:PlanLogistics;
      if(editor.id){
        const {data,error}=await client.from('travel_plan_logistics').update(payload).eq('plan_id',planId).eq('id',editor.id).eq('updated_at',editor.updatedAt??'').select(PLAN_LOGISTICS_FIELDS).maybeSingle();
        if(error)throw error;if(!data)throw new Error('This entry changed or access was removed. Reopen it to check the latest details.');
        saved=data as PlanLogistics;
      }else{
        const {data,error}=await client.from('travel_plan_logistics').insert({...payload,plan_id:planId,added_by:userId,position:nextItineraryPosition(mixedItinerary)}).select(PLAN_LOGISTICS_FIELDS).single();
        if(error)throw error;saved=data as PlanLogistics;
      }
      if(travelPlanScopeRef.current!==scope)return;
      // Save the entry first, then normalize a scheduled day using the exact snapshot.
      setLogisticsEditor(null);
      const logistics=existing?travelPlanLogistics.map(row=>row.id===saved.id?saved:row):[...travelPlanLogistics,saved];
      setTravelPlanLogistics(logistics);
      try{
        if(saved.planned_date&&(!existing||scheduleChanged))await persistTravelDay(client,planId,scope,itineraryRows(travelPlanItems,logistics),saved.planned_date);
        await publishItineraryRows(client,planId,scope);
      }catch(error){
        if(travelPlanScopeRef.current===scope){setTravelPlansError('Entry saved. The itinerary changed while arranging it, so we are refreshing the day. '+travelError(error,''));setTravelPlanDetailRevision(value=>value+1);}
      }
    },true);
  }
  function confirmRemoveLogistics(entry:PlanLogistics){
    if(activeTravelPlan?.owner_id!==currentUserId||!travelPlanDetailReady||travelItineraryBusy)return;
    const scope=travelPlanScopeKey;
    const remove=()=>{if(travelPlanScopeRef.current!==scope)return;void withItineraryWrite(async(client,planId,key)=>{
      const {data,error}=await client.from('travel_plan_logistics').delete().eq('id',entry.id).eq('plan_id',planId).select('id').maybeSingle();
      if(error)throw error;if(!data)throw new Error('This entry could not be removed.');
      if(travelPlanScopeRef.current===key){setTravelPlanLogistics(rows=>rows.filter(row=>row.id!==entry.id));setLogisticsEditor(current=>current?.id===entry.id?null:current);}
    });};
    const message='Remove “'+entry.title+'” from this shared itinerary?';
    if(Platform.OS==='web'){if(typeof window!=='undefined'&&window.confirm(message))remove();}
    else Alert.alert('Remove itinerary entry?',message,[{text:'Cancel',style:'cancel'},{text:'Remove',style:'destructive',onPress:remove}]);
  }

  function renderTravelSectionHeader(id:'essentials'|'neighbourhoods'|'days'|'add-neighbourhood',title:string,summary?:string){
    const collapsed=collapsedTravelSections.includes(id);
    return <TouchableOpacity accessibilityRole="button" accessibilityState={{expanded:!collapsed}} accessibilityLabel={title+(summary?', '+summary:'')} onPress={()=>setCollapsedTravelSections(current=>current.includes(id)?current.filter(section=>section!==id):[...current,id])} style={s.travelSectionHeader}>
      <View style={{flex:1,minWidth:0}}>
        <Text style={s.travelSectionHeading}>{title}</Text>
        {!!summary&&<Text style={s.travelSectionSummary}>{summary}</Text>}
      </View>
      <View style={s.travelSectionChevron}><Text style={s.travelSectionChevronText}>{collapsed?'＋':'−'}</Text></View>
    </TouchableOpacity>;
  }

  function renderLogisticsEditor(anchor:string,id:string|null){
    const editor=logisticsEditor;
    if(!editor||editor.anchor!==anchor||editor.id!==id)return null;
    const content=<TravelLogisticsEditor key={anchor+':'+(id??'new')} initial={editor.initial} editing={!!id} areas={travelPlanAreas} days={itineraryDays} busy={travelItineraryBusy} onCancel={()=>setLogisticsEditor(null)} onSave={saveTravelLogistics}/>;
    return Platform.OS==='web'?React.createElement('div' as any,{'data-no-day-drag':true,'data-no-area-drag':true},content):content;
  }

  function renderLogisticsBody(entry:PlanLogistics,anchor:string,dayRow=false){
    const category=logisticsLabel(entry.entry_kind),area=travelPlanAreas.find(row=>row.id===entry.area_id);
    const date=entry.planned_date?new Date(entry.planned_date+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):null;
    const dateTime=[dayRow?null:date||'Unscheduled',entry.planned_time?formatItineraryTime(entry.planned_time):null].filter(Boolean).join(' · ');
    return <View style={[s.travelLogisticsBody,dayRow&&{marginVertical:1}]}>
      <View style={{flexDirection:'row',alignItems:'flex-start',gap:10}}>
        <View style={s.travelLogisticsIcon}><Text style={{fontSize:21}}>{category.icon}</Text></View>
        <View style={{flex:1,minWidth:0,gap:3}}>
          <Text style={s.travelLogisticsKind}>{category.label.toUpperCase()}</Text>
          <Text style={s.travelLogisticsTitle}>{entry.title}</Text>
          {!!entry.location&&<Text style={s.travelLogisticsMeta}>{entry.location}</Text>}
          <Text style={s.travelLogisticsMeta}>{[area?.name||'No neighbourhood',dateTime||(!dayRow?'Unscheduled':null)].filter(Boolean).join(' · ')}</Text>
        </View>
      </View>
      {!!entry.booking_reference&&<View style={s.travelLogisticsReference}><Text style={s.travelLogisticsMeta}>Booking reference</Text><Text selectable style={s.travelLogisticsTitle}>{entry.booking_reference}</Text></View>}
      {!!entry.notes&&<Text selectable style={s.travelLogisticsNote}>{entry.notes}</Text>}
      <View style={s.travelLogisticsActions}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Edit '+entry.title} disabled={travelItineraryBusy} onPress={()=>startLogisticsEditor(anchor,entry)} style={s.travelLogisticsAction}><Text style={s.travelPlanBackText}>Edit</Text></TouchableOpacity>
        {activeTravelPlan?.owner_id===currentUserId&&<TouchableOpacity accessibilityRole="button" accessibilityLabel={'Remove '+entry.title} disabled={travelItineraryBusy} onPress={()=>confirmRemoveLogistics(entry)} style={s.travelLogisticsAction}><Text style={{fontSize:12,color:'#A45F48',fontWeight:'800'}}>Remove</Text></TouchableOpacity>}
      </View>
    </View>;
  }
  function renderLogisticsEntry(entry:PlanLogistics,anchor:string){
    const content=<>{renderLogisticsBody(entry,anchor)}{renderLogisticsEditor(anchor,entry.id)}</>;
    return Platform.OS==='web'?React.createElement('div' as any,{key:entry.id,'data-no-area-drag':true},content):<View key={entry.id}>{content}</View>;
  }
  function renderAddLogistics(anchor:string,areaId:string|null=null,day:string|null=null){
    return <>
      <TouchableOpacity accessibilityRole="button" disabled={travelItineraryBusy} style={[s.travelLogisticsAdd,travelItineraryBusy&&s.disabled]} onPress={()=>startLogisticsEditor(anchor,undefined,areaId,day)}><Text style={s.travelPlanBackText}>＋ Add itinerary entry</Text></TouchableOpacity>
      {renderLogisticsEditor(anchor,null)}
    </>;
  }

  function renderDayMoveButtons(row:ItineraryRow,ordered:ItineraryRow[]){
    const key=itineraryKey(row);
    return <View style={{flexDirection:'row',alignItems:'center',justifyContent:'flex-end',gap:6}}>
      {([-1,1] as const).map(direction=>{
        const disabled=travelItineraryBusy||!movedDayRows(ordered,key,direction);
        return <TouchableOpacity key={direction} accessibilityRole="button" accessibilityLabel={direction===-1?'Move itinerary entry up':'Move itinerary entry down'} disabled={disabled} style={[s.travelDayMove,disabled&&{opacity:0.35}]} onPress={()=>void moveTravelPlanItem(key,direction)}>
          <Text style={{fontSize:16,fontWeight:'800',color:'#39758A'}}>{direction===-1?'↑':'↓'}</Text>
        </TouchableOpacity>;
      })}
    </View>;
  }
  function renderDayDragRow(row:ItineraryRow,ordered:ItineraryRow[],rowContent:React.ReactNode,editor:React.ReactNode){
    const key=itineraryKey(row),dragging=draggingTravelPlanItemId===key;
    const content=<View style={{opacity:dragging?0.6:1}}>{rowContent}{renderDayMoveButtons(row,ordered)}</View>;
    if(Platform.OS==='web')return React.createElement('div' as any,{
      key,title:'Drag or use the arrows to reorder',
      onMouseDown:(event:any)=>{
        if(travelItineraryBusy||event.button!==0||event.target?.closest?.('button,input,textarea,[role="button"],[data-no-day-drag]'))return;
        event.preventDefault();draggedTravelPlanItemId.current=key;setDraggingTravelPlanItemId(key);
      },
      onMouseUp:(event:any)=>{
        const source=draggedTravelPlanItemId.current;if(!source)return;
        draggedTravelPlanItemId.current=null;setDraggingTravelPlanItemId(null);if(source===key)return;
        event.preventDefault();const from=ordered.findIndex(item=>itineraryKey(item)===source),to=ordered.findIndex(item=>itineraryKey(item)===key);
        if(from>=0&&to>=0)void moveTravelPlanItem(source,to-from);
      },style:{cursor:dragging?'grabbing':travelItineraryBusy?'default':'grab'}
    },<>{content}{React.createElement('div' as any,{'data-no-day-drag':true},editor)}</>);
    const responder=PanResponder.create({
      onStartShouldSetPanResponder:()=>false,
      onMoveShouldSetPanResponderCapture:(_event,gesture)=>!travelItineraryBusy&&Math.abs(gesture.dy)>8&&Math.abs(gesture.dy)>Math.abs(gesture.dx),
      onPanResponderGrant:()=>setDraggingTravelPlanItemId(key),
      onPanResponderTerminate:()=>setDraggingTravelPlanItemId(null),
      onPanResponderRelease:(_event,gesture)=>{setDraggingTravelPlanItemId(null);const offset=Math.round(gesture.dy/76);if(offset)void moveTravelPlanItem(key,offset);},
    });
    return <View key={key}><View {...responder.panHandlers}>{content}</View>{editor}</View>;
  }

  async function moveTravelPlanArea(areaId: string, targetAreaId: string) {
    if (!supabase || !activeTravelPlan || areaId === targetAreaId) return;
    const reordered = [...travelPlanAreas].sort((a, b) => a.position - b.position);
    const fromIndex = reordered.findIndex((area) => area.id === areaId);
    const toIndex = reordered.findIndex((area) => area.id === targetAreaId);
    if (fromIndex < 0 || toIndex < 0) return;
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);
    setTravelPlansError('');
    for (let index = 0; index < reordered.length; index++) {
      const { error } = await supabase.from('travel_plan_areas').update({ position: 100000 + index }).eq('id', reordered[index].id).eq('plan_id', activeTravelPlan.id);
      if (error) { setTravelPlansError(error.message); return; }
    }
    for (let index = 0; index < reordered.length; index++) {
      const { error } = await supabase.from('travel_plan_areas').update({ position: index }).eq('id', reordered[index].id).eq('plan_id', activeTravelPlan.id);
      if (error) { setTravelPlansError(error.message); return; }
    }
    setTravelPlanAreas(reordered.map((area, index) => ({ ...area, position: index })));
  }

  async function saveTravelPlanAreaName(areaId: string) {
    if (!supabase || !activeTravelPlan || !editingAreaName.trim()) return;
    setSavingAreaName(true);
    try {
      const name = editingAreaName.trim();
      const { error } = await supabase.from('travel_plan_areas').update({ name }).eq('id', areaId).eq('plan_id', activeTravelPlan.id);
      if (error) throw error;
      setTravelPlanAreas((current) => current.map((area) => area.id === areaId ? { ...area, name } : area));
      setEditingAreaId(null);
      setEditingAreaName('');
    } catch (error) {
      setTravelPlansError(error instanceof Error ? error.message : 'Could not rename this neighbourhood.');
    } finally {
      setSavingAreaName(false);
    }
  }

  async function removeTravelPlanArea(areaId: string) {
    if (!supabase || !activeTravelPlan) return;
    const experiences = travelPlanItems.filter((item) => item.area_id === areaId).length;
    const practicalEntries=travelPlanLogistics.filter(item=>item.area_id===areaId).length;
    if (experiences > 0 || practicalEntries > 0) {
      const message = 'Move or remove all experiences and practical entries from this neighbourhood before deleting it.';
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') window.alert(message);
      } else {
        Alert.alert('Neighbourhood not empty', message);
      }
      return;
    }
    const area = travelPlanAreas.find((entry) => entry.id === areaId);
    if (!area) return;
    const message = `“${area.name}” will be permanently removed from this Travel Plan.`;
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`Remove neighbourhood?\\n\\n${message}`)) await deleteEmptyTravelPlanArea(areaId);
      return;
    }
    Alert.alert('Remove neighbourhood?', message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => { void deleteEmptyTravelPlanArea(areaId); } }
    ]);
  }

  async function deleteEmptyTravelPlanArea(areaId: string) {
    if (!supabase || !activeTravelPlan || !travelPlanDetailReady || travelItineraryBusy || travelPlanScopeRef.current!==travelPlanScopeKey) return;
    const { error } = await supabase.from('travel_plan_areas').delete().eq('id', areaId).eq('plan_id', activeTravelPlan.id);
    if (error) { setTravelPlansError(error.message); return; }
    setTravelPlanAreas((areas) => areas.filter((area) => area.id !== areaId));
    setCollapsedTravelPlanAreas((areas) => areas.filter((id) => id !== areaId));
    if (editingAreaId === areaId) { setEditingAreaId(null); setEditingAreaName(''); }
    setTravelPlansError('');
  }

  async function addTravelPlanArea() {
    if (!supabase || !session?.user || !activeTravelPlan || !newAreaName.trim()) return;
    setAddingArea(true);
    try {
      const { data, error } = await supabase.from('travel_plan_areas').insert({
        plan_id: activeTravelPlan.id, name: newAreaName.trim(), created_by: session.user.id, position: travelPlanAreas.length
      }).select('id, name, position').single();
      if (error) throw error;
      setTravelPlanAreas((current) => [...current, data as {id:string;name:string;position:number}]);
      setNewAreaName('');
    } catch (error) {
      setTravelPlansError(error instanceof Error ? error.message : 'Could not add this neighbourhood.');
    } finally { setAddingArea(false); }
  }

  async function addActivityToPlan(activity:Activity,areaId:string){
    if(!currentUserId||activity.publicationStatus!=='published'||travelItineraryBusy)return;
    const userId=currentUserId;
    await withItineraryWrite(async(client,planId,scope)=>{
      setAddingPlanActivity(activity.id);
      try{
        const {data,error}=await client.from('travel_plan_activities').insert({plan_id:planId,area_id:areaId,activity_id:activity.id,added_by:userId,position:nextItineraryPosition(mixedItinerary)}).select(PLAN_EXPERIENCE_FIELDS).single();
        if(error)throw error;
        if(travelPlanScopeRef.current===scope)setTravelPlanItems(rows=>[...rows,data as PlanExperience]);
      }finally{if(travelPlanScopeRef.current===scope)setAddingPlanActivity(null);}
    });
  }

  async function updateTravelPlanExperienceSchedule(itemId:string,patch:{planned_date?:string|null;planned_time?:string|null}){
    await withItineraryWrite(async(client,planId,scope)=>{
      const {data,error}=await client.from('travel_plan_activities').update(patch).eq('id',itemId).eq('plan_id',planId).select(PLAN_EXPERIENCE_FIELDS).maybeSingle();
      if(error)throw error;if(!data)throw new Error('This experience is no longer editable.');
      if(travelPlanScopeRef.current!==scope)return;
      const saved=data as PlanExperience,items=travelPlanItems.map(row=>row.id===saved.id?saved:row);
      setTravelPlanItems(items);setOpenDatePickerItemId(null);setTimePicker(null);setDayTimePickerItemId(null);
      if(saved.planned_date)await persistTravelDay(client,planId,scope,itineraryRows(items,travelPlanLogistics),saved.planned_date);
      await publishItineraryRows(client,planId,scope);
    });
  }

  async function updateTravelPlanActivityDate(itemId:string,plannedDate:string|null){
    await updateTravelPlanExperienceSchedule(itemId,{planned_date:plannedDate});
  }

  async function moveTravelPlanItem(key:string,offset:number){
    const current=mixedItinerary.find(row=>itineraryKey(row)===key);
    if(!current?.planned_date)return;
    const day=current.planned_date,ordered=orderedDayRows(mixedItinerary,day),moved=movedDayRows(ordered,key,offset);
    if(!moved)return;
    await withItineraryWrite(async(client,planId,scope)=>{
      await persistTravelDay(client,planId,scope,mixedItinerary,day,moved);
      await publishItineraryRows(client,planId,scope);
    });
  }

  async function saveTravelPlanActivityTime(itemId:string){
    if(!timePicker||timePicker.itemId!==itemId)return;
    const hour24=(timePicker.hour%12)+(timePicker.period==='PM'?12:0);
    const normalized=`${String(hour24).padStart(2,'0')}:${String(timePicker.minute).padStart(2,'0')}:00`;
    await updateTravelPlanExperienceSchedule(itemId,{planned_time:normalized});
  }

  function getTravelPlanDeletionBlockMessage(items:Pick<PlanExperience,'area_id'>[]=travelPlanItems,logistics:Pick<PlanLogistics,'area_id'>[]=travelPlanLogistics) {
    if (items.length === 0 && logistics.length===0) return null;
    const counts = new Map<string, number>();
    [...items,...logistics].forEach((item) => {
      const key = item.area_id || 'unassigned';
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    const details = Array.from(counts.entries()).map(([areaId, count]) => {
      const area = travelPlanAreas.find((entry) => entry.id === areaId);
      return `• ${area?.name || (areaId === 'unassigned' ? 'No neighbourhood' : 'Neighbourhood')}: ${count} ${count === 1 ? 'entry' : 'entries'}`;
    });
    return `This Travel Plan still contains itinerary entries. Remove all experiences and practical entries before deleting the trip.\\n\\n${details.join('\\n')}`;
  }

  async function deleteTravelPlan() {
    if (!supabase || !activeTravelPlan || !session?.user || activeTravelPlan.owner_id !== session.user.id || deletingTravelPlan || travelPlanDetailLoading || !travelPlanDetailReady || travelItineraryBusy) return;
    setDeletingTravelPlan(true);
    setTravelPlansError('');
    try {
      const [remainingItems,remainingLogistics]=await Promise.all([
        supabase.from('travel_plan_activities').select('id, area_id').eq('plan_id',activeTravelPlan.id),
        supabase.from('travel_plan_logistics').select('id, area_id').eq('plan_id',activeTravelPlan.id),
      ]);
      if(remainingItems.error)throw remainingItems.error;if(remainingLogistics.error)throw remainingLogistics.error;
      const blockMessage=getTravelPlanDeletionBlockMessage(remainingItems.data||[],remainingLogistics.data||[]);
      if (blockMessage) {
        if (Platform.OS === 'web') {
          if (typeof window !== 'undefined') window.alert(blockMessage);
        } else {
          Alert.alert('Travel Plan not empty', blockMessage);
        }
        return;
      }
      const { data:deletedPlan,error } = await supabase.from('travel_plans').delete().eq('id', activeTravelPlan.id).eq('owner_id', session.user.id).select('id').maybeSingle();
      if (error) throw error;if(!deletedPlan)throw new Error('This Travel Plan was not removed. Refresh the itinerary and check your access.');
      if(travelPlanScopeRef.current!==travelPlanScopeKey)return;
      setTravelPlans((plans) => plans.filter((plan) => plan.id !== activeTravelPlan.id));
      setActiveTravelPlan(null);
      setTravelPlanAreas([]);
      setTravelPlanItems([]);setTravelPlanLogistics([]);setLogisticsEditor(null);
      setCollapsedTravelPlanAreas([]);
      setCollapsedTravelPlanDays([]);
      setEditingAreaId(null);
      setEditingAreaName('');
      setShowPlanIdeas(false);
      setTimePicker(null);
      setOpenDatePickerItemId(null);
    } catch (error) {
      setTravelPlansError(error instanceof Error ? error.message : 'Could not delete this Travel Plan.');
    } finally {
      setDeletingTravelPlan(false);
    }
  }

  function confirmDeleteTravelPlan() {
    if (!activeTravelPlan || !session?.user || activeTravelPlan.owner_id !== session.user.id || deletingTravelPlan || travelPlanDetailLoading || !travelPlanDetailReady || travelItineraryBusy) return;
    const blockMessage = getTravelPlanDeletionBlockMessage();
    if (blockMessage) {
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') window.alert(blockMessage);
      } else {
        Alert.alert('Travel Plan not empty', blockMessage);
      }
      return;
    }
    const message = `“${activeTravelPlan.name}” will be permanently deleted. Saved ideas will remain in My Ideas.`;
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`Delete this Travel Plan?\\n\\nThis cannot be undone.\\n\\n${message}`)) void deleteTravelPlan();
      return;
    }
    Alert.alert('Delete this Travel Plan?', `This cannot be undone. ${message}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete Travel Plan', style: 'destructive', onPress: () => { void deleteTravelPlan(); } }
    ]);
  }

  async function removeTravelPlanItem(itemId:string){
    if(activeTravelPlan?.owner_id!==currentUserId)return;
    await withItineraryWrite(async(client,planId,scope)=>{
      const {data,error}=await client.from('travel_plan_activities').delete().eq('id',itemId).eq('plan_id',planId).select('id').maybeSingle();
      if(error)throw error;if(!data)throw new Error('This experience could not be removed.');
      if(travelPlanScopeRef.current===scope){setTravelPlanItems(items=>items.filter(item=>item.id!==itemId));if(openDatePickerItemId===itemId)setOpenDatePickerItemId(null);}
    });
  }

  function confirmRemoveTravelPlanItem(itemId: string, title: string) {
    if (!activeTravelPlan || activeTravelPlan.owner_id !== session?.user?.id) return;
    const message = `“${title}” will be removed from this Travel Plan, but it will remain in My Ideas.`;
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`Remove from this trip?\\n\\n${message}`)) {
        void removeTravelPlanItem(itemId);
      }
      return;
    }
    Alert.alert('Remove from this trip?', message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => { void removeTravelPlanItem(itemId); } }
    ]);
  }

  async function sendTravelPlanInvitation() {
    if (!supabase || !session?.user || !activeTravelPlan || activeTravelPlan.owner_id !== session.user.id) return;
    const username = travelPlanInviteUsername.trim().replace(/^@/, '').toLowerCase();
    if (!username) { setTravelPlanInviteMessage('Enter the explorer’s username first.'); return; }
    setSendingPlanInvitation(true); setTravelPlanInviteMessage('');
    try {
      const { data: profile, error: profileError } = await supabase.from('profiles').select('id, username, display_name').eq('is_public', true).eq('username', username).maybeSingle();
      if (profileError) throw profileError;
      if (!profile) throw new Error('We couldn’t find a public profile with that username. Check the spelling and try again.');
      if (profile.id === session.user.id) throw new Error('You can’t invite yourself to your own Travel Plan.');
      const { error: inviteError } = await supabase.from('travel_plan_members').insert({ plan_id: activeTravelPlan.id, user_id: profile.id, invited_by: session.user.id, status: 'pending' });
      if (inviteError) { if (inviteError.code === '23505') throw new Error('This explorer has already been invited to this plan.'); throw inviteError; }
      setTravelPlanInviteUsername('');
      setTravelPlanInviteMessage('Invitation sent to @' + (profile.username || username) + '. They can accept it from Travel Plans.');
    } catch (error) { setTravelPlanInviteMessage(error instanceof Error ? error.message : 'Could not send this invitation. Please try again.'); }
    finally { setSendingPlanInvitation(false); }
  }

  async function declineTravelPlanInvitation(invitationId: string) {
    if (!supabase) return;
    const invitation = pendingPlanInvitations.find((item) => item.id === invitationId);
    setAcceptingPlanInvitation(invitationId); setTravelPlansError(''); setTravelPlanInvitationMessage('');
    try {
      const { error } = await supabase.from('travel_plan_members').delete().eq('id', invitationId).eq('status', 'pending');
      if (error) throw error;
      setPendingPlanInvitations((current) => current.filter((invitation) => invitation.id !== invitationId));
      setFocusedPlanInvitationId(null);
      setTravelPlanInvitationMessage('Invitation to ' + (invitation?.plan_name || 'this Travel Plan') + ' declined.');
      setTravelPlanRefresh((value) => value + 1);
    } catch (error) { setTravelPlansError(error instanceof Error ? error.message : 'Could not decline this invitation. Please try again.'); }
    finally { setAcceptingPlanInvitation(null); }
  }

  async function acceptTravelPlanInvitation(invitationId: string) {
    if (!supabase) return;
    const invitation = pendingPlanInvitations.find((item) => item.id === invitationId);
    setAcceptingPlanInvitation(invitationId); setTravelPlansError(''); setTravelPlanInvitationMessage('');
    try {
      const { error } = await supabase.from('travel_plan_members').update({ status: 'accepted', accepted_at: new Date().toISOString() }).eq('id', invitationId).eq('status', 'pending');
      if (error) throw error;
      setPendingPlanInvitations((current) => current.filter((invitation) => invitation.id !== invitationId));
      setFocusedPlanInvitationId(null);
      setTravelPlanInvitationMessage('You’re in! ' + (invitation?.plan_name || 'The Travel Plan') + ' has been added to your plans.');
      setTravelPlanRefresh((value) => value + 1);
    } catch (error) { setTravelPlansError(error instanceof Error ? error.message : 'Could not accept this invitation. Please try again.'); }
    finally { setAcceptingPlanInvitation(null); }
  }

  async function createTravelPlan() {
    if (!supabase || !session?.user || !newPlanName.trim() || !newPlanDestination.trim()) return;
    setCreatingPlan(true);
    setTravelPlansError('');
    try {
      const normalizedDestination = newPlanDestination.trim().toLowerCase();
      const matchedCity = cities.find((city) => city.name.trim().toLowerCase() === normalizedDestination);
      const knownCountries: Record<string, string> = { 'los angeles':'United States', 'san francisco':'United States', 'chicago':'United States', 'miami':'United States', 'las vegas':'United States', 'seattle':'United States', 'boston':'United States', 'washington dc':'United States', 'washington, dc':'United States', 'toronto':'Canada', 'vancouver':'Canada', 'montreal':'Canada', 'ottawa':'Canada', 'london':'United Kingdom', 'edinburgh':'United Kingdom', 'manchester':'United Kingdom', 'rome':'Italy', 'milan':'Italy', 'florence':'Italy', 'barcelona':'Spain', 'madrid':'Spain', 'amsterdam':'Netherlands', 'berlin':'Germany', 'lisbon':'Portugal', 'tokyo':'Japan', 'kyoto':'Japan', 'osaka':'Japan', 'sydney':'Australia', 'melbourne':'Australia' };
      const { error: insertError } = await supabase.from('travel_plans').insert({ owner_id: session.user.id, name: newPlanName.trim(), destination_name: matchedCity?.name || newPlanDestination.trim(), destination_country: matchedCity?.country || knownCountries[normalizedDestination] || null, destination_city_id: matchedCity?.id || null });
      if (insertError) throw insertError;
      const { data, error: readBackError } = await supabase.from('travel_plans')
        .select('id, owner_id, name, destination_name, destination_country, description, start_date, end_date, created_at')
        .eq('owner_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .single();
      if (readBackError) throw readBackError;
      setTravelPlans((current) => [data as TravelPlan, ...current]);setTravelPlanListOwner(session.user.id);
      setActiveTravelPlan(data as TravelPlan);
      setShowManageTravelGroup(true);
      setTravelPlanAreas([]); setTravelPlanItems([]);
      setNewPlanName(''); setNewPlanDestination(''); setShowCreatePlan(false);
    } catch (error) {
      const databaseError = error as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown };
      const errorParts = [databaseError?.message, databaseError?.details, databaseError?.hint]
        .filter((part): part is string => typeof part === 'string' && part.length > 0);
      setTravelPlansError(errorParts.join(' ') || (error instanceof Error ? error.message : 'Could not create this travel plan.'));
      console.error('Could not create travel plan:', error);
    } finally { setCreatingPlan(false); }
  }

  useEffect(() => {
    // Fetch the default list even when Explore is the first screen, and scope its state to this account.
    if (!currentUserId || !supabase) {
      setSavedActivities([]); setSavedCompletionIds([]); setSavedListOwner(null); setListsLoading(false); setListsError(''); setBucketError(null);
      return;
    }
    const userId = currentUserId;
    const client = supabase;
    const version = savedListVersion.current;
    let active = true;
    async function loadSavedActivities() {
      setListsLoading(true);
      setListsError('');
      const [listsResult, completionRows] = await Promise.all([
        client.from('user_lists').select('id').eq('user_id', userId).eq('is_default', true).maybeSingle(),
        readCataloguePages<{activity_id:string}>((from,to) => client.from('completions').select('activity_id').eq('user_id', userId).order('activity_id').range(from,to)),
      ]);
      if (listsResult.error) throw listsResult.error;
      const completedIds = completionRows.map((row) => row.activity_id);
      if (!active || currentUserIdRef.current !== userId || savedListVersion.current !== version) return;
      if (!listsResult.data) {
        setSavedActivities([]); setSavedCompletionIds(completedIds); setSavedListOwner(userId); setListsLoading(false);
        return;
      }
      const savedResult = await client
        .from('list_activities')
        .select('activity_id, activities(id, city_id, title, description, category, estimated_minutes, address, website_url, publication_status, cities(name, country))')
        .eq('list_id', listsResult.data.id)
        .order('saved_at', { ascending: false });
      if (savedResult.error) throw savedResult.error;
      if (!active || currentUserIdRef.current !== userId || savedListVersion.current !== version) return;
      const rows = (savedResult.data || []).flatMap((row: any) => {
        const activity = Array.isArray(row.activities) ? row.activities[0] : row.activities;
        if (!activity) return [];
        const city = Array.isArray(activity.cities) ? activity.cities[0] : activity.cities;
        return [{ id: activity.id, cityId: activity.city_id, title: activity.title, description: activity.description, category: activity.category, estimated_minutes: activity.estimated_minutes,address:activity.address??null,websiteUrl:activity.website_url??null, cityName: city?.name || 'Unknown city', country: city?.country || '', publicationStatus: activity.publication_status as Activity['publicationStatus'] }];
      });
      setSavedActivities(rows);
      setSavedCompletionIds(completedIds);
      setSavedListOwner(userId);
      setListsLoading(false);
    }
    loadSavedActivities().catch((error) => {
      if (active && currentUserIdRef.current === userId && savedListVersion.current === version) {
        setListsError(error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' ? error.message : 'Could not load your saved experiences.');
        setListsLoading(false);
      }
    });
    return () => { active = false; };
  }, [tab, currentUserId, savedListRefresh]);

  useEffect(() => {
    if (!currentUserId || !supabase) return;
    const userId=currentUserId,client=supabase;
    let active=true,loading=false;
    async function refreshSocialSummary(){
      if(loading)return;
      loading=true;
      try{
        const [followers,following]=await Promise.all([
          client.from('profile_follows').select('follower_id',{count:'exact',head:true}).eq('followed_id',userId),
          client.from('profile_follows').select('followed_id',{count:'exact',head:true}).eq('follower_id',userId)
        ]);
        if(active&&currentUserIdRef.current===userId){
          if(!followers.error)setFollowerCount(followers.count??0);
          if(!following.error)setFollowingCount(following.count??0);
        }
      }catch{/* Keep the last successful social counts. */}
      finally{loading=false;}
    }
    void refreshSocialSummary();
    const timer=setInterval(refreshSocialSummary,15000);
    return()=>{active=false;clearInterval(timer);};
  },[tab,currentUserId,communityFeedRefresh]);

  useEffect(()=>{
    if(!currentUserId||!supabase)return;
    const userId=currentUserId,client=supabase;
    let active=true,loading=false;
    async function refreshNotifications(){
      if(loading||notificationPendingRef.current?.userId===userId)return;
      loading=true;
      const version=++notificationRequestVersion.current;
      const stillCurrent=()=>active&&currentUserIdRef.current===userId&&notificationRequestVersion.current===version;
      setNotificationLoading(true);
      try{
        const snapshot=await loadNotificationSnapshot(client,userId,notificationLimit,stillCurrent);
        if(snapshot&&stillCurrent())setNotificationData(snapshot);
      }catch(error){
        if(stillCurrent())setNotificationError(error instanceof Error?error.message:'Could not load notifications. Please refresh.');
      }finally{
        loading=false;
        if(stillCurrent())setNotificationLoading(false);
      }
    }
    void refreshNotifications();
    const timer=setInterval(refreshNotifications,15000);
    return()=>{active=false;clearInterval(timer);};
  },[currentUserId,notificationRefresh,notificationLimit]);

  async function loadConversations(showLoading=true) {
    if(!supabase||!currentUserId)return;
    const client=supabase,userId=currentUserId,version=++conversationListVersion.current;
    const stillCurrent=()=>currentUserIdRef.current===userId&&conversationListVersion.current===version;
    if(showLoading){setMessagesLoading(true);setMessagesError('');}
    try{
      const result=await client.from('conversations').select('id, participant_one, participant_two, updated_at').order('updated_at',{ascending:false});
      if(result.error)throw result.error;
      const rows=(result.data??[]).filter((row:any)=>row.participant_one===userId||row.participant_two===userId) as {id:string;participant_one:string;participant_two:string;updated_at:string}[];
      const peerIds=rows.map(row=>row.participant_one===userId?row.participant_two:row.participant_one);
      const [profilesResult,messagesResult]=await Promise.all([
        peerIds.length?client.from('profiles').select('id, display_name, username').in('id',peerIds):Promise.resolve({data:[],error:null} as any),
        rows.length?client.from('messages').select('id, conversation_id, sender_id, body, created_at, read_at').in('conversation_id',rows.map(row=>row.id)).order('created_at',{ascending:false}):Promise.resolve({data:[],error:null} as any)
      ]);
      if(profilesResult.error)throw profilesResult.error;
      if(messagesResult.error)throw messagesResult.error;
      const profiles=new Map((profilesResult.data??[]).map((p:any)=>[p.id,p]));
      const latest=new Map<string,any>(),unread=new Map<string,number>();
      for(const m of messagesResult.data??[]){
        if(!latest.has(m.conversation_id))latest.set(m.conversation_id,m);
        if(m.sender_id!==userId&&!m.read_at)unread.set(m.conversation_id,(unread.get(m.conversation_id)||0)+1);
      }
      if(stillCurrent()){
        setConversationData({userId,rows:rows.map(row=>{
          const peerId=row.participant_one===userId?row.participant_two:row.participant_one;
          const p:any=profiles.get(peerId),last:any=latest.get(row.id);
          return {id:row.id,peerId,peerName:p?.display_name||p?.username||'Explorer',peerUsername:p?.username||null,lastMessage:last?.body||'Start your conversation',updatedAt:row.updated_at,unread:unread.get(row.id)||0};
        })});
        setMessagesError('');
      }
    }catch(error){if(stillCurrent())setMessagesError(error instanceof Error?error.message:'Could not load messages.');}
    finally{if(stillCurrent())setMessagesLoading(false);}
  }

  useEffect(()=>{
    conversationListVersion.current++;conversationOpenVersion.current++;
    setConversationData(null);setActiveConversation(null);setThreadSnapshot(null);setMessagesScreen(false);setMessageDraft('');
    setMessagesError('');setThreadError('');setCatalogueShareDraft(null);setSharedCatalogueReturn(null);
    setOpeningSharedCatalogue(null);sharedOpenRef.current=null;sendMessageRef.current=null;setSendingMessage(false);
    if(!currentUserId){setMessagesLoading(false);return;}
    void loadConversations();
    const timer=setInterval(()=>void loadConversations(false),15000);
    return()=>{clearInterval(timer);conversationListVersion.current++;conversationOpenVersion.current++;};
  },[currentUserId]);

  // Load the committed message and attachment in the same read, including
  // following Realtime events. Polling also covers reconnects and catalogue
  // publication changes. Never treat a message arriving in a hidden chat as read.
  useEffect(()=>{
    if(!supabase||!currentUserId||!messagesScreen||!activeConversation)return;
    const client=supabase,userId=currentUserId,conversationId=activeConversation.id;
    let active=true,running=false,queued=false,initial=true;
    const stillCurrent=()=>active&&currentUserIdRef.current===userId&&messagesScreenRef.current&&activeConversationRef.current?.id===conversationId;
    async function refresh(){
      if(!stillCurrent())return;
      if(running){queued=true;return;}
      running=true;
      if(initial)setThreadLoading(true);
      try{
        const rows=await readCataloguePages<any>((from,to)=>client.from('messages').select(DIRECT_MESSAGE_FIELDS).eq('conversation_id',conversationId).order('created_at').order('id').range(from,to));
        if(!stillCurrent())return;
        const messages=rows.map(directMessageFromRow);
        let targets=new Map<string,SharedCatalogueTarget>(),targetError='';
        try{targets=await readSharedCatalogueTargets(client,messages.map(message=>message.share));}
        catch{targetError='Could not verify shared catalogue entries. Refresh to try again.';}
        if(!stillCurrent())return;
        setThreadSnapshot({userId,conversationId,messages,targets,targetError});
        setThreadError('');
        const unread=messages.filter(message=>message.sender_id!==userId&&!message.read_at).map(message=>message.id);
        if(unread.length){
          const readAt=new Date().toISOString();
          for(let offset=0;offset<unread.length;offset+=80){
            if(!stillCurrent())return;
            const result=await client.from('messages').update({read_at:readAt}).eq('conversation_id',conversationId).in('id',unread.slice(offset,offset+80)).is('read_at',null);
            if(result.error)throw result.error;
          }
          if(stillCurrent())void loadConversations(false);
        }
      }catch(error){
        if(stillCurrent()){
          setThreadError(error instanceof Error?error.message:'Could not refresh this conversation.');
          setThreadSnapshot(current=>current&&current.userId===userId&&current.conversationId===conversationId?{...current,targets:new Map(),targetError:'Could not verify shared catalogue entries.'}:null);
        }
      }finally{
        running=false;initial=false;
        if(stillCurrent()){
          setThreadLoading(false);
          if(queued){queued=false;void refresh();}
        }
      }
    }
    const channel=client.channel('direct-messages-'+conversationId+'-'+userId)
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'messages',filter:'conversation_id=eq.'+conversationId},()=>{void refresh();})
      .subscribe(status=>{if(status==='SUBSCRIBED')void refresh();});
    void refresh();
    const timer=setInterval(()=>void refresh(),15000);
    return()=>{active=false;clearInterval(timer);void client.removeChannel(channel);};
  },[currentUserId,messagesScreen,activeConversation?.id,threadRefresh]);

  function showDirectConversation(conversationId:string,peerId:string,peerName:string) {
    if(!currentUserId||currentUserIdRef.current!==currentUserId||!isCatalogueUuid(conversationId))return;
    conversationOpenVersion.current++;
    setSharedCatalogueReturn(null);setCatalogueShareDraft(null);setThreadSnapshot(null);setThreadError('');setThreadLoading(true);
    setMessageDraft('');setActiveConversation({id:conversationId,peerId,peerName,userId:currentUserId});
    setNotificationScreen(false);setSettingsScreen(false);setShowAccountMenu(false);
    closeSubmissionScreen();setAdminScreenOwner(null);setMessagesScreen(true);setMessagesError('');
    setCollectionRefresh(value=>value+1);setCityMembershipRefresh(value=>value+1);setSavedListRefresh(value=>value+1);
    setThreadRefresh(value=>value+1);
  }

  async function openConversation(peerId:string,peerName:string) {
    if(!supabase||!currentUserId)return;
    const existing=conversations.find(conversation=>conversation.peerId===peerId);
    if(existing){showDirectConversation(existing.id,peerId,peerName);return;}
    const userId=currentUserId,client=supabase,version=++conversationOpenVersion.current;
    const stillCurrent=()=>currentUserIdRef.current===userId&&conversationOpenVersion.current===version;
    setMessagesError('');setMessagesLoading(true);
    try{
      const started=await client.rpc('start_direct_conversation',{p_other_user_id:peerId});
      if(started.error)throw started.error;
      if(!isCatalogueUuid(started.data))throw new Error('Could not open this conversation.');
      if(stillCurrent())showDirectConversation(started.data,peerId,peerName);
    }catch(error){
      if(stillCurrent()){
        const message=error&&typeof error==='object'&&'message' in error&&typeof error.message==='string'?error.message:'Could not open this conversation.';
        setMessagesError(message);Alert.alert('Messages',message);
      }
    }finally{if(currentUserIdRef.current===userId)setMessagesLoading(false);}
  }

  async function sendDirectMessage() {
    const body=messageDraft.trim();
    if(!supabase||!currentUserId||!activeConversation||!visibleThread||!body||sendMessageRef.current)return;
    const client=supabase,userId=currentUserId,conversationId=activeConversation.id;
    const operation={userId,conversationId};sendMessageRef.current=operation;setSendingMessage(true);setThreadError('');
    const stillCurrent=()=>sendMessageRef.current===operation&&currentUserIdRef.current===userId&&activeConversationRef.current?.id===conversationId&&messagesScreenRef.current;
    try{
      const result=await client.from('messages').insert({conversation_id:conversationId,sender_id:userId,body}).select('id,sender_id,body,created_at,read_at').single();
      if(result.error)throw result.error;
      if(stillCurrent()){
        const message=directMessageFromRow(result.data);
        setThreadSnapshot(current=>current&&current.userId===userId&&current.conversationId===conversationId&&!current.messages.some(row=>row.id===message.id)?{...current,messages:[...current.messages,message]}:current);
        setMessageDraft(current=>current.trim()===body?'':current);
        setThreadRefresh(value=>value+1);void loadConversations(false);
      }
    }catch(error){if(stillCurrent())setThreadError(error&&typeof error==='object'&&'message' in error&&typeof error.message==='string'?error.message:'Could not send this message.');}
    finally{if(sendMessageRef.current===operation){sendMessageRef.current=null;setSendingMessage(false);}}
  }

  function renderPrivateCatalogueShare(kind:CatalogueShareKind,id:string,compact=false){
    if(!currentUserId)return null;
    let preview:CatalogueSharePreview|null=null;
    if(kind==='experience'&&!catalogueLoading&&!catalogueError){
      const activity=publishedActivities.find(item=>item.id===id);
      if(activity)preview={kind,id,title:activity.title,subtitle:[activity.cityName,activity.country].filter(Boolean).join(' · '),icon:activityShareIcon(activity)};
    }else if(kind==='city'&&!catalogueLoading&&!catalogueError){
      const city=cities.find(item=>item.id===id);
      if(city)preview=messageTargetPreview({kind,city});
    }else if(kind==='collection'&&!collectionLoading&&!collectionLoadError){
      const collection=publishedCollections.find(item=>item.id===id);
      if(collection)preview=messageTargetPreview({kind,collection});
    }
    if(!preview)return null;
    const share=preview,userId=currentUserId;
    return <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Send '+share.title+' privately to an explorer'}
      style={compact?s.privateShareCompact:s.privateShareButton} onPress={()=>setCatalogueShareDraft({userId,preview:share})}>
      <Text style={s.privateShareButtonText}>↗  Send to explorer</Text>
    </TouchableOpacity>;
  }

  function isSharedDestination(kind:CatalogueShareKind,id:string):boolean{
    return !!sharedCatalogueReturn&&sharedCatalogueReturn.userId===currentUserId&&sharedCatalogueReturn.conversationId===activeConversation?.id&&sharedCatalogueReturn.kind===kind&&sharedCatalogueReturn.id===id;
  }
  function returnToSharedConversation(){
    setSharedCatalogueReturn(null);setScreen('home');setTab('Explore');setMessagesScreen(true);setThreadRefresh(value=>value+1);
  }

  async function openSharedCatalogue(ref:CatalogueShareReference){
    if(!supabase||!currentUserId||!activeConversation||sharedOpenRef.current)return;
    const client=supabase,userId=currentUserId,conversationId=activeConversation.id,key=catalogueShareKey(ref);
    const operation={userId,conversationId,key};sharedOpenRef.current=operation;setOpeningSharedCatalogue(key);setThreadError('');
    const stillCurrent=()=>sharedOpenRef.current===operation&&currentUserIdRef.current===userId&&activeConversationRef.current?.id===conversationId&&messagesScreenRef.current;
    try{
      const targets=await readSharedCatalogueTargets(client,[ref]);
      if(!stillCurrent())return;
      const target=targets.get(key);
      if(!target){
        setThreadSnapshot(current=>{
          if(!current||current.userId!==userId||current.conversationId!==conversationId)return current;
          const next=new Map(current.targets);next.delete(key);return {...current,targets:next};
        });
        setThreadError('This catalogue entry is no longer available.');return;
      }
      setSharedCatalogueReturn({...ref,userId,conversationId});
      setMessagesScreen(false);setViewedProfileId(null);setViewedProfile(null);
      if(target.kind==='city')openCity(target.city,'Explore');
      else if(target.kind==='collection')openCollection(target.collection,'Explore');
      else{
        setActivityCityReturnId(null);setActivityCollectionReturnId(null);setSelectedActivity(target.activity);
        setSaveMessage('');setCompletionMessage('');setShowMemoryComposer(false);
        setCatalogueRefresh(value=>value+1);setTab('Explore');setScreen('activity');
      }
    }catch{
      if(stillCurrent())setThreadError('Could not open this catalogue entry. Refresh and try again.');
    }finally{
      if(sharedOpenRef.current===operation){sharedOpenRef.current=null;setOpeningSharedCatalogue(null);}
    }
  }

  function renderDirectMessage(message:DirectMessage){
    const mine=message.sender_id===currentUserId,ref=message.share;
    const key=ref?catalogueShareKey(ref):'';
    const target=ref&&visibleThread?visibleThread.targets.get(key):undefined;
    const preview=target?messageTargetPreview(target):null;
    return <View key={message.id} style={[s.messageBubble,mine?s.messageMine:s.messageTheirs,!!ref&&s.messageWithShare]}>
      <Text style={[s.messageBody,mine?s.messageMineText:s.messageTheirsText]}>{message.body}</Text>
      {ref&&<View style={s.directShareCard}>
        {preview&&target?<><View style={s.directShareRow}>
          <View style={s.directShareIcon}><Text style={{fontSize:26}}>{preview.icon}</Text></View>
          <View style={{flex:1,minWidth:0}}><Text style={s.tag}>Shared {catalogueShareLabel(ref.kind)}</Text><Text style={s.activityTitle}>{preview.title}</Text>{!!preview.subtitle&&<Text style={s.sub}>{preview.subtitle}</Text>}</View>
        </View>
        <View style={s.directShareActions}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={'View '+preview.title} disabled={!!openingSharedCatalogue} onPress={()=>void openSharedCatalogue(ref)} style={s.directShareOpen}>
            <Text style={s.privateShareButtonText}>{openingSharedCatalogue===key?'Opening…':'View '+catalogueShareLabel(ref.kind)+' →'}</Text>
          </TouchableOpacity>
          {target.kind==='experience'?renderBucketButton(target.activity):target.kind==='city'?renderCityBucket(target.city):renderCollectionBucket(target.collection)}
        </View>
        {target.kind==='experience'?renderBucketError(target.activity):target.kind==='city'?renderCityError(target.city):renderCollectionActionError(target.collection)}
        </>:<><Text style={s.activityTitle}>Shared {catalogueShareLabel(ref.kind)}</Text><Text style={s.sub}>{visibleThread?.targetError?'Could not verify availability. Refresh the conversation.':'This catalogue entry is no longer available.'}</Text></>}
      </View>}
      <Text style={[s.messageTime,mine?s.messageMineText:s.messageTheirsText]}>{new Date(message.created_at).toLocaleString()}</Text>
    </View>;
  }

  function beginNotificationOperation(kind:NotificationOperation['kind'],noticeId?:string):NotificationOperation|null{
    if(!currentUserId||currentUserIdRef.current!==currentUserId||notificationPendingRef.current)return null;
    const operation={userId:currentUserId,kind,noticeId};
    notificationPendingRef.current=operation;setNotificationPending(operation);notificationRequestVersion.current++;
    setNotificationError('');setNotificationLoading(false);
    return operation;
  }

  function notificationOperationCurrent(operation:NotificationOperation):boolean{
    return currentUserIdRef.current===operation.userId&&notificationPendingRef.current===operation;
  }

  function finishNotificationOperation(operation:NotificationOperation){
    if(notificationPendingRef.current!==operation)return;
    notificationPendingRef.current=null;setNotificationPending(null);
    if(currentUserIdRef.current===operation.userId)setNotificationRefresh((value)=>value+1);
  }

  async function markNotificationsRead(){
    if(!supabase||!hasUnreadNotifications)return;
    const operation=beginNotificationOperation('all');
    if(!operation)return;
    const client=supabase;
    try{
      await markNotificationRowsRead(client,operation.userId);
      if(notificationOperationCurrent(operation))setNotificationData((current)=>current?.userId===operation.userId?{...current,rows:current.rows.map((row)=>({...row,read:true})),unreadCount:0}:current);
    }catch(error){
      if(notificationOperationCurrent(operation))setNotificationError(error instanceof Error?error.message:'Could not mark notifications as read.');
    }finally{finishNotificationOperation(operation);}
  }

  async function openNotification(notice:AppNotification){
    if(!supabase||notice.recipientId!==currentUserId||visibleNotificationData?.userId!==currentUserId||!notificationScreenRef.current)return;
    const operation=beginNotificationOperation('open',notice.id);
    if(!operation)return;
    const client=supabase,userId=operation.userId,destination=notificationDestination(notice);
    const stillOpen=()=>notificationOperationCurrent(operation)&&notificationScreenRef.current;
    try{
      let scopedNotice=false;
      if(destination==='admin_submission'||destination==='admin_nomination'){
        const access=await readGeographicAccess(client,userId);
        if(!stillOpen())return;
        setAdminRole({userId,allowed:access.is_global});setGeographicAccess(access);
        if(!access.is_global){
          const requestId=destination==='admin_submission'?notice.catalogueSubmissionId:notice.officialNominationId;
          if(!requestId||!access.scopes.length)throw new Error('Administrator access is required to view this request.');
          const table=destination==='admin_submission'?'catalogue_submissions':'catalogue_official_nominations';
          const {data,error}=await client.from(table).select('city_id').eq('id',requestId).maybeSingle();
          if(!stillOpen())return;
          if(error||!data||!access.city_ids.includes(data.city_id))throw new Error('Administrator access is required for this city.');
          scopedNotice=true;
        }
      }
      if(!stillOpen())return;
      if(!notice.read){
        await markNotificationRowsRead(client,userId,notice.id);
        if(!notificationOperationCurrent(operation))return;
        setNotificationData((current)=>{
          if(current?.userId!==userId)return current;
          const wasUnread=current.rows.some((row)=>row.id===notice.id&&!row.read);
          return {...current,rows:current.rows.map((row)=>row.id===notice.id?{...row,read:true}:row),unreadCount:Math.max(0,current.unreadCount-(wasUnread?1:0))};
        });
      }
      if(!stillOpen())return;
      if(destination==='admin_submission'&&notice.catalogueSubmissionId){
        if(scopedNotice)openScopedSubmissions(userId,notice.catalogueSubmissionId);else openCatalogueAdmin(notice.catalogueSubmissionId,userId);
      }else if(destination==='member_submission'&&notice.catalogueSubmissionId){
        openSubmissionScreen(undefined,notice.catalogueSubmissionId);
      }else if(destination==='admin_nomination'&&notice.officialNominationId){
        if(scopedNotice)openScopedNominations(userId,notice.officialNominationId);else openCatalogueAdmin(undefined,userId,notice.officialNominationId);
      }else if(destination==='member_nomination'&&notice.officialNominationId){
        openSubmissionScreen(undefined,undefined,notice.officialNominationId);
      }else if(destination==='plan'){
        setNotificationScreen(false);setMessagesScreen(false);setViewedProfileId(null);setViewedProfile(null);
        setActiveTravelPlan(null);setMyListSection('plans');setFocusedPlanInvitationId(notice.travelPlanMemberId);setTravelPlanRefresh((value)=>value+1);setTab('My Lists');
      }else if(destination==='post'){
        setNotificationScreen(false);setMessagesScreen(false);setViewedProfileId(null);setViewedProfile(null);setSettingsScreen(false);setScreen('home');setTab('Profile');
        if(notice.postId){
          setCommunityTargetPostId(notice.postId);
          if(notice.notificationType==='community_comment'){setExpandedCommentsPostId(notice.postId);void loadCommunityComments(notice.postId);}
        }
      }else if(destination==='profile'){
        setNotificationScreen(false);setViewedProfileId(notice.actorId);setViewedProfile(null);setTab('Community');
      }else{
        setNotificationError('This update no longer has a destination.');
      }
    }catch(error){
      if(notificationOperationCurrent(operation))setNotificationError(error instanceof Error?error.message:'Could not open this notification.');
    }finally{finishNotificationOperation(operation);}
  }

  useEffect(() => {
    if (tab !== 'Community' || communitySection!=='explorers' || !session?.user || !supabase) return;
    let active = true;
    const userId=session.user.id;
    const scope=explorerDirectoryKey(userId,communitySearch);
    const isCurrent=()=>active&&currentUserIdRef.current===userId;
    async function loadExplorers() {
      setCommunityLoading(true);
      setCommunityError('');
      const term = communitySearch.trim().replace(/[,%()]/g, '');
      let query = supabase!.from('profiles').select('id, username, display_name, bio, avatar_path').eq('is_public', true).neq('id', session!.user.id).order('display_name').limit(40);
      if (term) query = query.or('display_name.ilike.%' + term + '%,username.ilike.%' + term + '%');
      const [profilesResult, followsResult] = await Promise.all([
        query,
        supabase!.from('profile_follows').select('followed_id').eq('follower_id', session!.user.id),
      ]);
      if (profilesResult.error) throw profilesResult.error;
      if (followsResult.error) throw followsResult.error;
      const followedIds = new Set((followsResult.data || []).map((row) => row.followed_id));
      const rows = await Promise.all((profilesResult.data || []).map(async (profile: any) => {
        const avatarResult = profile.avatar_path ? await supabase!.storage.from('memory-photos').createSignedUrl(profile.avatar_path, 3600) : null;
        return { ...profile, followers: 0, following: followedIds.has(profile.id), avatarUrl: avatarResult?.data?.signedUrl || null } as Explorer;
      }));
      if (isCurrent()) { setExplorers(rows); setDirectoryScope(scope); setCommunityLoading(false); }
    }
    loadExplorers().catch((error) => { if (isCurrent()) { setExplorers([]);setDirectoryScope(scope);setCommunityError(error instanceof Error ? error.message : 'Could not load the community.'); setCommunityLoading(false); } });
    return () => { active = false; };
  }, [tab, session, communitySearch, communitySection, communityFeedRefresh]);

  async function loadCommunityComments(postId: string) {
    const userId=currentUserId;
    if (!supabase||!userId) return;
    setCommunityCommentsLoading(postId);
    try {
      const { data, error } = await supabase.from('community_post_comments')
        .select('id, post_id, author_id, body, created_at, updated_at, deleted_at')
        .eq('post_id', postId)
        .order('created_at', { ascending: true });
      if (error) throw error;
      const rows = data || [];
      const ids = [...new Set(rows.map((row: any) => row.author_id))];
      const profilesResult = ids.length
        ? await supabase.from('profiles').select('id, display_name, username').in('id', ids)
        : { data: [], error: null };
      if (profilesResult.error) throw profilesResult.error;
      const profiles = new Map((profilesResult.data || []).map((profile: any) => [profile.id, profile]));
      if(currentUserIdRef.current!==userId)return;
      setCommunityComments((current) => ({
        ...current,
        [postId]: rows.map((row: any) => {
          const profile: any = profiles.get(row.author_id);
          return {
            id: row.id,
            authorId: row.author_id,
            authorName: profile?.display_name || profile?.username || 'Explorer',
            username: profile?.username || null,
            body: row.body,
            createdAt: row.created_at,
            updatedAt: row.updated_at || row.created_at,
            deletedAt: row.deleted_at || null,
          };
        }),
      }));
    } catch (error) {
      if(currentUserIdRef.current===userId)Alert.alert('Could not load comments', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      if(currentUserIdRef.current===userId)setCommunityCommentsLoading(null);
    }
  }

  useEffect(() => {
    setExpandedCommentsPostId(null);
    setCommunityCommentDraft('');
  }, [session?.user?.id]);

  async function toggleCommunityComments(postId: string) {
    if (expandedCommentsPostId === postId) {
      setExpandedCommentsPostId(null);
      return;
    }
    setExpandedCommentsPostId(postId);
    setCommunityCommentDraft('');
    await loadCommunityComments(postId);
  }

  async function confirmCommunityDeletion() {
    const pending = communityDeleteConfirmation;
    if (!pending) return;
    setCommunityDeleteConfirmation(null);
    if (pending.type === 'post') await deleteCommunityPost(pending.post);
    else await deleteCommunityComment(pending.postId, pending.commentId);
  }

  function startEditingCommunityPost(post: CommunityPost) {
    setCommunityEditError('');
    setEditingCommunityPostId(post.id);
    setCommunityPostEditTitle(post.title || '');
    setCommunityPostEditBody(post.body);
  }

  async function saveCommunityPost(post: CommunityPost) {
    if (!supabase || !session?.user || post.authorId !== session.user.id || !communityPostEditBody.trim() || communityPostEditBusy) return;
    setCommunityPostEditBusy(true);
    setCommunityEditError('');
    try {
      const { data, error } = await supabase.from('community_posts')
        .update({ title: communityPostEditTitle.trim() || null, body: communityPostEditBody.trim(), updated_at: new Date().toISOString() })
        .eq('id', post.id)
        .eq('author_id', session.user.id)
        .select('id,title,body,updated_at')
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('The post could not be updated. Please refresh and try again.');
      setCommunityFeed((current) => current.map((item) => item.id === post.id
        ? { ...item, title: data.title, body: data.body }
        : item));
      setEditingCommunityPostId(null);
    } catch (error) {
      setCommunityEditError(error instanceof Error ? error.message : 'Could not update this post.');
    } finally {
      setCommunityPostEditBusy(false);
    }
  }

  function startEditingCommunityComment(comment: CommunityComment) {
    setCommunityEditError('');
    setEditingCommunityCommentId(comment.id);
    setCommunityCommentEditDraft(comment.body);
  }

  async function saveCommunityComment(postId: string, comment: CommunityComment) {
    if (!supabase || !session?.user || comment.authorId !== session.user.id || !communityCommentEditDraft.trim() || communityCommentEditBusy) return;
    setCommunityCommentEditBusy(true);
    setCommunityEditError('');
    try {
      const { data, error } = await supabase.from('community_post_comments')
        .update({ body: communityCommentEditDraft.trim(), updated_at: new Date().toISOString() })
        .eq('id', comment.id)
        .eq('author_id', session.user.id)
        .is('deleted_at', null)
        .select('id,body,updated_at')
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('The comment could not be updated. It may have been deleted.');
      setCommunityComments((current) => ({
        ...current,
        [postId]: (current[postId] || []).map((item) => item.id === comment.id ? { ...item, body: data.body, updatedAt: data.updated_at || new Date().toISOString() } : item),
      }));
      setEditingCommunityCommentId(null);
      setCommunityCommentEditDraft('');
    } catch (error) {
      setCommunityEditError(error instanceof Error ? error.message : 'Could not update this comment.');
    } finally {
      setCommunityCommentEditBusy(false);
    }
  }

  async function deleteCommunityComment(postId: string, commentId: string) {
    if (!supabase || !session?.user) return;
    const result = await supabase.rpc('soft_delete_community_comment', { p_comment_id: commentId });
    if (result.error) { Alert.alert('Could not delete comment', result.error.message); return; }
    await loadCommunityComments(postId);
    setCommunityFeedRefresh((value) => value + 1);
  }

  async function submitCommunityComment(postId: string) {
    if (!supabase || !session?.user || !communityCommentDraft.trim() || communityCommentBusy) return;
    setCommunityCommentBusy(true);
    try {
      const { error } = await supabase.from('community_post_comments').insert({
        post_id: postId,
        author_id: session.user.id,
        body: communityCommentDraft.trim(),
      });
      if (error) throw error;
      setCommunityCommentDraft('');
      await loadCommunityComments(postId);
    } catch (error) {
      Alert.alert('Could not add comment', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setCommunityCommentBusy(false);
    }
  }

  async function deleteCommunityPost(post: CommunityPost) {
    if (!supabase || !session?.user || post.authorId !== session.user.id) return;
    const result = await supabase.from('community_posts').delete().eq('id', post.id).eq('author_id', session.user.id).select('id').maybeSingle();
    if (result.error) { Alert.alert('Could not delete post', result.error.message); return; }
    if (!result.data) { Alert.alert('Post not deleted', 'The database did not confirm that this post could be deleted.'); return; }
    setCommunityFeed((current) => current.filter((item) => item.id !== post.id));
    setCommunityComments((current) => { const next = { ...current }; delete next[post.id]; return next; });
    if (expandedCommentsPostId === post.id) setExpandedCommentsPostId(null);
  }

  async function toggleCommunityPostLike(post: CommunityPost) {
    if (!supabase || !session?.user || communityLikeBusyId === post.id) return;
    setCommunityLikeBusyId(post.id);
    try {
      if (post.likedByMe) {
        const { error } = await supabase.from('community_post_likes')
          .delete()
          .eq('post_id', post.id)
          .eq('user_id', session.user.id);
        if (error) throw error;
        setCommunityFeed((current) => current.map((item) => item.id === post.id
          ? { ...item, likedByMe: false, likesCount: Math.max(0, item.likesCount - 1) }
          : item));
      } else {
        const { error } = await supabase.from('community_post_likes').insert({
          post_id: post.id,
          user_id: session.user.id,
        });
        if (error) throw error;
        setCommunityFeed((current) => current.map((item) => item.id === post.id
          ? { ...item, likedByMe: true, likesCount: item.likesCount + 1 }
          : item));
      }
    } catch (error) {
      Alert.alert('Could not update like', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setCommunityLikeBusyId(null);
    }
  }

  async function chooseCommunityPhoto(activityId?: string) {
    const userId = currentUserId;
    if (!userId || communityPhotoPickerRef.current || creatingCommunityPostRef.current || linkedSharePendingRef.current) return;
    if (activityId && (!linkedExperienceDraft || linkedExperienceDraft.authorId !== userId || linkedExperienceDraft.activity.id !== activityId)) return;
    const showError = (message: string) => {
      if (currentUserIdRef.current !== userId) return;
      if (activityId) setLinkedShareMessage(message ? { authorId: userId, activityId, message, success: false } : null);
      else setCommunityComposerError(message);
    };
    communityPhotoPickerRef.current = true;
    setChoosingCommunityPhoto(true);
    showError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: false, quality: 0.8 });
      if (result.canceled || !result.assets.length || currentUserIdRef.current !== userId) return;
      const photo = result.assets[0];
      if (photo.fileSize && photo.fileSize > COMMUNITY_PHOTO_LIMIT) throw new Error('Choose a photo smaller than 10 MB.');
      if (photo.mimeType && !['image/jpeg','image/png','image/webp'].includes(photo.mimeType.toLowerCase())) throw new Error('Please choose a JPG, PNG or WebP photo.');
      if (activityId) {
        setLinkedExperienceDraft((current) => current && current.authorId === userId && current.activity.id === activityId ? {...current,photo} : current);
      } else {
        setNewCommunityPostPhoto({ ownerId: userId, asset: photo });
      }
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Could not open your photo library. Please try again.');
    } finally {
      communityPhotoPickerRef.current = false;
      setChoosingCommunityPhoto(false);
    }
  }

  function renderCommunityPhotoPicker(photo: ImagePicker.ImagePickerAsset | null, busy: boolean, choose: () => void, remove: () => void) {
    const disabled = busy || choosingCommunityPhoto;
    return <View style={{marginTop:12}}>
      {photo ? <>
        <Image source={{uri:photo.uri}} style={s.communityPhotoPreview} resizeMode="contain" accessibilityLabel="Selected post photo" />
        <View style={{flexDirection:'row',gap:12,marginTop:7}}>
          <TouchableOpacity accessibilityRole="button" disabled={disabled} onPress={choose} style={{paddingVertical:8,opacity:disabled?0.5:1}}><Text style={s.seeAll}>Replace photo</Text></TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" disabled={disabled} onPress={remove} style={{paddingVertical:8,opacity:disabled?0.5:1}}><Text style={{fontSize:11,fontWeight:'800',color:'#A45F48'}}>Remove photo</Text></TouchableOpacity>
        </View>
      </> : <TouchableOpacity accessibilityRole="button" disabled={disabled} onPress={choose} style={[s.photoPicker,{height:80,marginTop:0,opacity:disabled?0.5:1}]}>
        <Text style={s.photoPickerText}>{choosingCommunityPhoto?'Opening photos…':'＋  Add a photo (optional)'}</Text>
      </TouchableOpacity>}
    </View>;
  }

  async function createCommunityPost() {
    const userId = currentUserId;
    if (!supabase || !userId || !newCommunityPostBody.trim() || creatingCommunityPostRef.current || communityPhotoPickerRef.current) return;
    const client = supabase;
    const isCurrentUser = () => currentUserIdRef.current === userId;
    const photo = generalCommunityPhoto;
    creatingCommunityPostRef.current = true;
    setCreatingCommunityPost(true);
    setCommunityComposerError('');
    let imagePath: string | null = null;
    try {
      if (photo) imagePath = await uploadCommunityPhoto(client,userId,photo,isCurrentUser);
      if (!isCurrentUser()) return;
      const { error } = await client.from('community_posts').insert({
        author_id: userId,
        post_type: newCommunityPostType,
        title: newCommunityPostTitle.trim() || null,
        body: newCommunityPostBody.trim(),
        visibility: newCommunityPostVisibility,
        image_path: imagePath,
        activity_id: null,
        city_id: null,
        personal_experience_id: null,
      });
      if (error) throw error;
      if (!isCurrentUser()) return;
      setCommunityComposerNotice(newCommunityPostVisibility==='private'?'Your private story has been saved.':'Your adventure has been shared.');
      setCommunityComposerOpen(false);
      setNewCommunityPostTitle('');
      setNewCommunityPostBody('');
      setNewCommunityPostPhoto(null);
      setNewCommunityPostType('travel_story');
      setNewCommunityPostVisibility('public');
      setCommunityFeedRefresh((value) => value + 1);
    } catch (error) {
      await cleanupRejectedCommunityPhoto(client,imagePath,error,isCurrentUser);
      if (isCurrentUser()) {
        const message = error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' ? error.message : 'Could not publish your post. Please try again.';
        setCommunityComposerError(message);
      }
    } finally {
      creatingCommunityPostRef.current = false;
      setCreatingCommunityPost(false);
    }
  }

  // Keep contextual sharing separate from the general Community draft.
  function startLinkedExperienceShare(activity: Activity, completed: boolean) {
    if (!currentUserId || linkedSharePendingRef.current || activity.publicationStatus !== 'published') return;
    setLinkedShareMessage(null);
    setLinkedExperienceDraft({
      authorId: currentUserId, activity, body: '', photo: null, listChoice:{kind:'default'},
      postType: completed ? 'completed_experience' : savedActivityIds.has(activity.id) ? 'upcoming_adventure' : 'discovery',
      visibility: profilePublic ? 'public' : 'private',
    });
  }

  async function publishLinkedExperience() {
    const draft = linkedExperienceDraft;
    const userId = currentUserId;
    if (!supabase || !userId || !draft || draft.authorId !== userId || !draft.body.trim() || linkedSharePendingRef.current || communityPhotoPickerRef.current) return;
    if (draft.visibility !== 'private' && !profilePublic) {
      setLinkedShareMessage({ authorId: userId, activityId: draft.activity.id, message: 'Make your profile public in Profile settings before sharing with other explorers.', success: false });
      return;
    }
    const client = supabase;
    linkedSharePendingRef.current = true;
    setSharingLinkedExperience(true);
    setLinkedShareMessage(null);
    const isCurrentUser = () => currentUserIdRef.current === userId;
    let imagePath: string | null = null;
    try {
      // Read the current canonical city and title; the database also guards new references.
      const { data: canonical, error: canonicalError } = await client.from('activities')
        .select('id,title,city_id').eq('id', draft.activity.id).eq('publication_status', 'published').maybeSingle();
      if (canonicalError) throw canonicalError;
      if (!canonical) throw new Error('This experience is no longer available to share from the catalogue.');
      if(draft.postType==='completed_experience'&&draft.listChoice.kind!=='default'){
        const memory=completedActivities.find(item=>item.id===draft.activity.id);
        if(!memory?.completionId||!selectedMemoryListContext(memory,draft.listChoice))
          throw new Error('That earned list choice is no longer available. Reopen your memory and try again.');
        const check=await client.from('completions').select('id').eq('id',memory.completionId).eq('user_id',userId).eq('activity_id',draft.activity.id).maybeSingle();
        if(check.error)throw check.error;
        if(!check.data)throw new Error('Your completion has changed. Reopen your memory and choose its current earned list.');
      }
      if (!isCurrentUser()) return;
      if (draft.photo) imagePath = await uploadCommunityPhoto(client,userId,draft.photo,isCurrentUser);
      if (!isCurrentUser()) return;
      const { error } = draft.postType==='completed_experience'
        ? await client.rpc('publish_earned_completion_post',{p_activity_id:canonical.id,p_body:draft.body.trim(),
            p_visibility:draft.visibility,p_image_path:imagePath,...listChoiceRpcArgs(draft.listChoice)})
        : await client.from('community_posts').insert({
          author_id:userId,post_type:draft.postType,title:canonical.title,body:draft.body.trim(),visibility:draft.visibility,
          image_path:imagePath,activity_id:canonical.id,city_id:canonical.city_id,personal_experience_id:null,
        });
      if (error) throw error;
      if (currentUserIdRef.current !== userId) return;
      setLinkedExperienceDraft(null);
      setLinkedShareMessage({ authorId: userId, activityId: draft.activity.id, message: draft.visibility === 'private' ? 'Your private post has been saved.' : 'Your post has been shared with its catalogue experience.', success: true });
      setCommunityFeedRefresh((value) => value + 1);
    } catch (error) {
      await cleanupRejectedCommunityPhoto(client,imagePath,error,isCurrentUser);
      if (currentUserIdRef.current === userId) {
        const message = error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' ? error.message : 'Could not share this experience. Please try again.';
        setLinkedShareMessage({ authorId: userId, activityId: draft.activity.id, message, success: false });
      }
    } finally {
      linkedSharePendingRef.current = false;
      setSharingLinkedExperience(false);
    }
  }

  function renderExperienceShare(activity: Activity, completed: boolean) {
    const known = allActivities.find((item)=>item.id===activity.id);
    const canonical = known? (known.publicationStatus==='published'?known:null) : (activity.publicationStatus === 'published' ? activity : null);
    const draft = linkedExperienceDraft?.authorId === currentUserId && linkedExperienceDraft?.activity.id === activity.id ? linkedExperienceDraft : null;
    const status = linkedShareMessage?.authorId === currentUserId && linkedShareMessage?.activityId === activity.id ? linkedShareMessage : null;
    if (!canonical) return null;
    const memory=completed?completedActivities.find(item=>item.id===activity.id):undefined;
    const sharedContext=memory&&draft?selectedMemoryListContext(memory,draft.listChoice):null;
    const choiceAvailable=!draft||draft.postType!=='completed_experience'||draft.listChoice.kind==='default'||!!sharedContext;
    const postTypes: [CommunityPost['postType'], string][] = [['discovery', 'My discovery'], ['upcoming_adventure', 'On my list'], ['recommendation', 'A recommendation']];
    return <View style={{marginTop:12}}>
      {draft ? <View style={s.profileCard}>
        <Text style={s.sectionTitle}>Share this experience</Text>
        <View style={s.linkedExperienceCard}>
          <Text style={s.tag}>AUTOMATICALLY LINKED</Text>
          <Text style={s.activityTitle}>{canonical.title}</Text>
          <Text style={s.activityLocation}>{canonical.cityName} · {canonical.country}</Text>
          <Text style={s.sub}>Other explorers can save this catalogue experience from your shared post.</Text>
        </View>
        {draft.postType === 'completed_experience' ? <View style={{marginTop:8}}>
          {sharedContext?<><Text style={s.earnedCityHeading}>Completed {earnedListLabel(sharedContext)}</Text><Text style={s.activityTitle}>{sharedContext.activityTitle}</Text></>:<Text style={s.tag}>I'VE DONE THIS</Text>}
          {memory&&memory.earnedContextReady===true&&memoryListContexts(memory).length>1&&<View style={{gap:8,marginTop:10}}>
            <Text style={s.memoryFieldLabel}>Share this accomplishment as</Text>
            <View style={s.myListChipRow}>
              {memoryListContexts(memory).map(context=>{
                const choice=listChoiceForContext(context),active=sharedContext===context;
                return <TouchableOpacity key={listChoiceKey(choice)} accessibilityRole="button" accessibilityState={{selected:active,disabled:sharingLinkedExperience}}
                  disabled={sharingLinkedExperience} onPress={()=>setLinkedExperienceDraft(current=>current?{...current,listChoice:choice}:current)}
                  style={[s.myListChip,active&&s.myListChipActive]}>
                  <Text style={[s.myListChipText,active&&s.myListChipTextActive]}>{earnedListLabel(context)}</Text>
                </TouchableOpacity>;
              })}
            </View>
            <Text style={s.sub}>These are the numbers earned when you completed the experience. Your memory's original list stays unchanged.</Text>
          </View>}
          {memory?.earnedContextReady!==true&&<Text style={s.sub}>Earned list choices are unavailable for now. The database will use the original earned list automatically.</Text>}
          {!choiceAvailable&&<TouchableOpacity accessibilityRole="button" disabled={sharingLinkedExperience}
            onPress={()=>setLinkedExperienceDraft(current=>current?{...current,listChoice:{kind:'default'}}:current)}><Text style={s.seeAll}>Use original earned list</Text></TouchableOpacity>}
        </View> : <View style={{flexDirection:'row',flexWrap:'wrap',gap:7,marginTop:8}}>
          {postTypes.map(([value,label]) => <TouchableOpacity key={value} disabled={sharingLinkedExperience} onPress={() => setLinkedExperienceDraft((current) => current ? {...current,postType:value} : current)} style={{paddingHorizontal:10,paddingVertical:8,borderRadius:18,backgroundColor:draft.postType===value?'#263B35':'#F4F1EB'}}>
            <Text style={{fontSize:10,fontWeight:'700',color:draft.postType===value?'#FFF9F1':'#656A62'}}>{label}</Text>
          </TouchableOpacity>)}
        </View>}
        <TextInput style={[s.input,{minHeight:104,textAlignVertical:'top',marginTop:12}]} value={draft.body} editable={!sharingLinkedExperience} onChangeText={(body) => setLinkedExperienceDraft((current) => current ? {...current,body} : current)} placeholder="What would you like to share about this experience?" placeholderTextColor="#969991" multiline maxLength={3000} />
        {renderCommunityPhotoPicker(draft.photo, sharingLinkedExperience, () => void chooseCommunityPhoto(activity.id), () => {setLinkedExperienceDraft((current) => current ? {...current,photo:null} : current);setLinkedShareMessage(null);})}
        <Text style={[s.tag,{marginTop:12}]}>WHO CAN SEE THIS?</Text>
        <View style={{flexDirection:'row',gap:7,marginTop:8}}>
          {(['public','followers','private'] as const).map((value) => <TouchableOpacity key={value} disabled={sharingLinkedExperience || (!profilePublic && value !== 'private')} onPress={() => setLinkedExperienceDraft((current) => current ? {...current,visibility:value} : current)} style={{flex:1,alignItems:'center',paddingVertical:9,borderRadius:10,backgroundColor:draft.visibility===value?'#E8F0EC':'#F7F5F0',borderWidth:1,borderColor:draft.visibility===value?'#9BB7A8':'#EAE6DE',opacity:!profilePublic && value!=='private'?0.4:1}}>
            <Text style={{fontSize:10,fontWeight:'800',color:'#42584D'}}>{value==='public'?'Everyone':value==='followers'?'Followers':'Only me'}</Text>
          </TouchableOpacity>)}
        </View>
        {!profilePublic && <Text style={s.sub}>Your profile is private. You can save a private post or make your profile public in Profile settings before sharing with others.</Text>}
        {status && !status.success && <Text style={s.catalogueError} accessibilityRole="alert">{status.message}</Text>}
        <TouchableOpacity style={[s.cta,s.saveButton,(!draft.body.trim()||!choiceAvailable||sharingLinkedExperience||choosingCommunityPhoto||(draft.visibility!=='private'&&!profilePublic))&&s.disabled]} disabled={!draft.body.trim()||!choiceAvailable||sharingLinkedExperience||choosingCommunityPhoto||(draft.visibility!=='private'&&!profilePublic)} onPress={() => void publishLinkedExperience()}>
          <Text style={s.ctaText}>{sharingLinkedExperience?'Publishing…':draft.visibility==='private'?'Save private post':'Share with the Community'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.cancelComposer} disabled={sharingLinkedExperience || choosingCommunityPhoto} onPress={() => {setLinkedExperienceDraft(null);setLinkedShareMessage(null);}}><Text style={s.secondaryButtonText}>Cancel</Text></TouchableOpacity>
      </View> : <>
        <TouchableOpacity style={[s.secondaryButton,sharingLinkedExperience&&s.disabled]} disabled={sharingLinkedExperience} onPress={() => startLinkedExperienceShare(canonical,completed)}><Text style={s.secondaryButtonText}>↗  Share experience to Community</Text></TouchableOpacity>
        {status?.success && <>
          <Text style={s.successMessage}>{status.message}</Text>
          <TouchableOpacity style={s.backLink} onPress={() => {setViewedProfileId(null);setViewedProfile(null);setCommunitySection('stories');setTab('Community');}}><Text style={s.backText}>View Community →</Text></TouchableOpacity>
        </>}
      </>}
    </View>;
  }

  useEffect(() => {
    if ((tab !== 'Community' && tab !== 'Profile') || !session?.user || !supabase) return;
    let active = true;
    const userId=session.user.id;
    const scope=communityFeedKey(userId,tab);
    const isCurrent=()=>active&&currentUserIdRef.current===userId;
    async function loadCommunityFeed() {
      setFeedLoading(true);
      setFeedError('');
      setFeedLinkedError(false);setFeedContextError(false);
      let query = supabase!
        .from('community_posts')
        .select('id, author_id, post_type, title, body, image_path, visibility, created_at, activity_id, personal_experience_id')
        .order('created_at', { ascending: false });
      if (tab === 'Profile') query = query.eq('author_id', session!.user.id);
      else query = query.limit(50);
      const result = await query;
      if (result.error) throw result.error;
      const rows = result.data || [];
      const authorIds = [...new Set(rows.map((row: any) => row.author_id))];
      const likesResult = rows.length
        ? await supabase!.from('community_post_likes').select('post_id, user_id').in('post_id', rows.map((row: any) => row.id))
        : { data: [], error: null };
      if (likesResult.error) throw likesResult.error;
      const commentsResult = rows.length
        ? await supabase!.from('community_post_comments').select('post_id').is('deleted_at', null).in('post_id', rows.map((row: any) => row.id))
        : { data: [], error: null };
      if (commentsResult.error) throw commentsResult.error;
      const commentsByPost = new Map<string, number>();
      (commentsResult.data || []).forEach((comment: any) => {
        commentsByPost.set(comment.post_id, (commentsByPost.get(comment.post_id) || 0) + 1);
      });
      const likesByPost = new Map<string, { count: number; likedByMe: boolean }>();
      (likesResult.data || []).forEach((like: any) => {
        const current = likesByPost.get(like.post_id) || { count: 0, likedByMe: false };
        current.count += 1;
        if (like.user_id === session!.user.id) current.likedByMe = true;
        likesByPost.set(like.post_id, current);
      });
      if (!authorIds.length) {
        if (isCurrent()) { setCommunityFeed([]);setCommunityFeedScope(scope); setFeedLoading(false); }
        return;
      }
      const profilesResult = await supabase!
        .from('profiles')
        .select('id, display_name, username, avatar_path')
        .in('id', authorIds);
      if (profilesResult.error) throw profilesResult.error;
      const profiles = new Map((profilesResult.data || []).map((profile: any) => [profile.id, profile]));
      let earnedContexts=new Map<string,EarnedCityContext>(),earnedCollectionContexts=new Map<string,EarnedCollectionContext[]>(),contextLoadFailed=false;
      const eligiblePostIds=rows.filter((row:any)=>row.post_type==='completed_experience'&&row.activity_id&&!row.personal_experience_id).map((row:any)=>row.id);
      try {earnedContexts=await readEarnedCityContexts(supabase!,'post',eligiblePostIds);} catch {contextLoadFailed=true;}
      try {earnedCollectionContexts=await readEarnedCollectionContexts(supabase!,'post',eligiblePostIds);} catch {contextLoadFailed=true;}
      if(!active)return;
      const linkedIds = [...new Set<string>(rows.map((row: any) => linkedCatalogueActivityId(row)).filter((id: string | null): id is string => id !== null))];
      const linkedActivities = new Map<string, Activity>();
      let linkLoadFailed = false;
      // Resolve exact foreign keys only and keep the existing feed available if enrichment fails.
      for (let offset = 0; offset < linkedIds.length; offset += 50) {
        try {
          const linkedResult = await supabase!.from('activities')
            .select('id,city_id,title,description,category,estimated_minutes,address,website_url,publication_status,cities(name,country)')
            .in('id', linkedIds.slice(offset, offset + 50)).eq('publication_status', 'published');
          if (linkedResult.error) throw linkedResult.error;
          (linkedResult.data || []).forEach((activity: any) => {
            if (activity.publication_status !== 'published') return;
            const city = Array.isArray(activity.cities) ? activity.cities[0] : activity.cities;
            linkedActivities.set(activity.id, {
              id: activity.id, cityId: activity.city_id, title: activity.title, description: activity.description,
              category: activity.category, estimated_minutes: activity.estimated_minutes,address:activity.address??null,websiteUrl:activity.website_url??null,
              cityName: city?.name || 'Unknown city', country: city?.country || '', publicationStatus: 'published',
            });
          });
        } catch (error) {
          linkLoadFailed = true;
          console.warn('Could not resolve Community catalogue links:', error);
        }
        if (!active) return;
      }
      const posts = await Promise.all(rows.map(async (row: any) => {
        const profile: any = profiles.get(row.author_id);
        let imageUrl: string | null = null;
        let avatarUrl: string | null = null;
        if (row.image_path) {
          const signed = await supabase!.storage.from('memory-photos').createSignedUrl(row.image_path, 3600);
          imageUrl = signed.data?.signedUrl || null;
        }
        if (profile?.avatar_path) {
          const signedAvatar = await supabase!.storage.from('memory-photos').createSignedUrl(profile.avatar_path, 3600);
          avatarUrl = signedAvatar.data?.signedUrl || null;
        }
        return {
          id: row.id,
          authorId: row.author_id,
          authorName: profile?.display_name || profile?.username || 'Explorer',
          username: profile?.username || null,
          avatarUrl,
          postType: row.post_type,
          title: row.title,
          body: row.body,
          imageUrl,
          visibility: row.visibility,
          createdAt: row.created_at,
          likesCount: likesByPost.get(row.id)?.count || 0,
          likedByMe: likesByPost.get(row.id)?.likedByMe || false,
          commentsCount: commentsByPost.get(row.id) || 0,
          linkedActivity: linkedActivities.get(linkedCatalogueActivityId(row) || '') || null,
          isPersonalQuest: !!row.personal_experience_id,
          earnedCityContext:earnedPostContext(earnedContexts,row),
          earnedCollectionContext:earnedCollectionPostContext(earnedCollectionContexts,row),
        } as CommunityPost;
      }));
      if (isCurrent()) { setCommunityFeed(posts);setCommunityFeedScope(scope); setFeedLinkedError(linkLoadFailed);setFeedContextError(contextLoadFailed); setFeedLoading(false); }
    }
    loadCommunityFeed().catch((error) => {
      if (isCurrent()) { setCommunityFeed([]);setCommunityFeedScope(scope);setFeedError(error instanceof Error ? error.message : 'Could not load the community feed.'); setFeedLoading(false); }
    });
    return () => { active = false; };
  }, [tab, session, communityFeedRefresh]);
  useEffect(() => {
    if ((tab !== 'Profile' && screen !== 'activity') || !session?.user || !supabase) return;
    let active = true;
    async function loadCompletedActivities() {
      setMemoryContextError(false);
      const result = await supabase!
        .from('completions')
        .select('id, activity_id, revealed_at, reward_points, reward_revealed_at, story, photo_path, rating, visited_on, shared_with_followers, activities(id, city_id, title, description, category, estimated_minutes, address, website_url, publication_status, cities(name, country))')
        .eq('user_id', session!.user.id)
        .order('completed_at', { ascending: false });
      if (result.error) throw result.error;
      if (!active) return;
      let contexts=new Map<string,EarnedCityContext>(),collectionContexts=new Map<string,EarnedCollectionContext[]>(),earnedContextReady=true;
      const completionIds=(result.data||[]).map(row=>row.id);
      try{contexts=await readEarnedCityContexts(supabase!,'completion',completionIds);}
      catch{earnedContextReady=false;}
      try{collectionContexts=await readEarnedCollectionContexts(supabase!,'completion',completionIds);}
      catch{earnedContextReady=false;}
      if(active&&!earnedContextReady)setMemoryContextError(true);
      if(!active)return;
      const rows = await Promise.all((result.data || []).map(async (row: any) => {
        const activity = Array.isArray(row.activities) ? row.activities[0] : row.activities;
        if (!activity) return null;
        const city = Array.isArray(activity.cities) ? activity.cities[0] : activity.cities;
        let photoUrl: string | null = null;
        if (row.photo_path) { const signed = await supabase!.storage.from('memory-photos').createSignedUrl(row.photo_path, 3600); photoUrl = signed.data?.signedUrl || null; }
        return { id: activity.id, cityId: activity.city_id, title: activity.title, description: activity.description, category: activity.category, estimated_minutes: activity.estimated_minutes,address:activity.address??null,websiteUrl:activity.website_url??null, cityName: city?.name || 'Unknown city', country: city?.country || '', publicationStatus: activity.publication_status as Activity['publicationStatus'], revealedAt: row.revealed_at, rewardPoints: row.reward_points, rewardRevealedAt: row.reward_revealed_at, story: row.story, photoPath: row.photo_path, photoUrl, rating: row.rating, visitedOn: row.visited_on, sharedWithFollowers: row.shared_with_followers === true,earnedCityContext:earnedCityContextFor(contexts,row.id,activity.id),earnedCollectionContexts:earnedCollectionContextsFor(collectionContexts,row.id,activity.id),earnedContextReady,completionId:row.id };
      }));
      if(active)setCompletedActivities(rows.filter(Boolean) as Activity[]);
    }
    loadCompletedActivities().catch((error) => {
      if (active) console.warn('Could not load completed experiences:', error);
    });
    return () => { active = false; };
  }, [tab, screen, session, catalogueRefresh]);

  useEffect(() => {
    if (!requestedPublicExplorerScope || !currentUserId || !viewedProfileId || !supabase) return;
    const client=supabase,userId=currentUserId,explorerId=viewedProfileId,scope=requestedPublicExplorerScope;
    let active=true;
    const stillCurrent=()=>active&&currentUserIdRef.current===userId&&requestedPublicExplorerScopeRef.current===scope;
    setViewedProfileScope(null);setViewedProfileLoading(true);setViewedProfileError('');setViewedProfile(null);
    setViewedProfileMemories([]);setViewedProfileMemoriesLoading(false);setViewedProfileMemoriesError('');
    setConnectionListType(null);setConnectionProfiles([]);setConnectionError('');setConnectionLoading(false);
    async function loadViewedProfile() {
      const profileResult=await client.from('profiles')
        .select('id,display_name,username,bio,avatar_path,is_public').eq('id',explorerId).eq('is_public',true).maybeSingle();
      if(profileResult.error)throw profileResult.error;
      if(!profileResult.data)throw new Error('This profile is private or no longer available.');
      if(!stillCurrent())return;
      const profile=profileResult.data;
      const [followers,followingCount,relationship,avatar]=await Promise.all([
        client.from('profile_follows').select('follower_id',{count:'exact',head:true}).eq('followed_id',explorerId),
        client.from('profile_follows').select('followed_id',{count:'exact',head:true}).eq('follower_id',explorerId),
        client.from('profile_follows').select('followed_id').eq('follower_id',userId).eq('followed_id',explorerId).maybeSingle(),
        profile.avatar_path?client.storage.from('memory-photos').createSignedUrl(profile.avatar_path,3600):Promise.resolve(null),
      ]);
      if(followers.error)throw followers.error;
      if(followingCount.error)throw followingCount.error;
      if(relationship.error)throw relationship.error;
      if(!stillCurrent())return;
      const following=!!relationship.data;
      setViewedProfile({id:profile.id,display_name:profile.display_name,username:profile.username,bio:profile.bio,
        avatar_path:profile.avatar_path,avatarUrl:avatar?.data?.signedUrl||null,followers:followers.count??0,followingCount:followingCount.count??0,following});
      setViewedProfileScope(scope);setViewedProfileLoading(false);
      // Only request memories deliberately shared with followers, and only after
      // verifying the viewer follows this public explorer. Database RLS still applies.
      if(!following)return;
      setViewedProfileMemoriesLoading(true);
      try {
        const result=await client.from('completions')
          .select('id,activity_id,completed_at,story,photo_path,rating,visited_on,shared_with_followers,activities(id,city_id,title,description,category,estimated_minutes,address,website_url,publication_status,cities(name,country))')
          .eq('user_id',explorerId).eq('shared_with_followers',true).order('completed_at',{ascending:false}).limit(30);
        if(result.error)throw result.error;
        if(!stillCurrent())return;
        const sharedRows=(result.data||[]).filter((row:any)=>row.shared_with_followers===true);
        let contexts=new Map<string,EarnedCityContext>(),collectionContexts=new Map<string,EarnedCollectionContext[]>(),earnedContextReady=true;
        const completionIds=sharedRows.map((row:any)=>row.id);
        try{contexts=await readEarnedCityContexts(client,'completion',completionIds);}catch{earnedContextReady=false;}
        try{collectionContexts=await readEarnedCollectionContexts(client,'completion',completionIds);}catch{earnedContextReady=false;}
        if(!stillCurrent())return;
        const memories=await Promise.all(sharedRows.map(async(row:any)=>{
          const activity=Array.isArray(row.activities)?row.activities[0]:row.activities;
          if(!activity)return null;
          const city=Array.isArray(activity.cities)?activity.cities[0]:activity.cities;
          const photo=row.photo_path?await client.storage.from('memory-photos').createSignedUrl(row.photo_path,3600):null;
          return {id:activity.id,cityId:activity.city_id,title:activity.title,description:activity.description,
            category:activity.category,estimated_minutes:activity.estimated_minutes,address:activity.address??null,websiteUrl:activity.website_url??null,
            cityName:city?.name||'Unknown city',country:city?.country||'',publicationStatus:activity.publication_status,
            story:row.story,photoPath:row.photo_path,photoUrl:photo?.data?.signedUrl||null,rating:row.rating,visitedOn:row.visited_on,
            sharedWithFollowers:true,completionId:row.id,earnedCityContext:earnedCityContextFor(contexts,row.id,activity.id),
            earnedCollectionContexts:earnedCollectionContextsFor(collectionContexts,row.id,activity.id),earnedContextReady} as Activity;
        }));
        if(stillCurrent())setViewedProfileMemories(memories.filter(Boolean) as Activity[]);
      }catch(error){
        if(stillCurrent())setViewedProfileMemoriesError(error instanceof Error?error.message:'Could not load shared memories. Please try again.');
      }finally{
        if(stillCurrent())setViewedProfileMemoriesLoading(false);
      }
    }
    void loadViewedProfile().catch(error=>{
      if(!stillCurrent())return;
      setViewedProfile(null);setViewedProfileMemories([]);setViewedProfileScope(scope);setViewedProfileLoading(false);
      setViewedProfileError(error instanceof Error?error.message:'Could not load this explorer. Please try again.');
    });
    return()=>{active=false;};
  },[requestedPublicExplorerScope,currentUserId,viewedProfileId,viewedProfileRefresh]);

  async function loadViewedConnections(type: 'followers' | 'following') {
    if (!supabase || !viewedProfile || publicExplorerState!=='available') return;
    const scope=requestedPublicExplorerScope;
    const stillCurrent=()=>requestedPublicExplorerScopeRef.current===scope;
    setConnectionListType(type); setConnectionLoading(true); setConnectionError(''); setConnectionProfiles([]);
    try {
      const relationship = type === 'followers'
        ? await supabase.from('profile_follows').select('follower_id').eq('followed_id', viewedProfile.id).order('created_at', { ascending: false })
        : await supabase.from('profile_follows').select('followed_id').eq('follower_id', viewedProfile.id).order('created_at', { ascending: false });
      if (relationship.error) throw relationship.error;
      if(!stillCurrent())return;
      const ids = (relationship.data || []).map((row: any) => type === 'followers' ? row.follower_id : row.followed_id);
      if (!ids.length) { setConnectionProfiles([]); return; }
      const profiles = await supabase.from('profiles').select('id, display_name, username, bio').in('id', ids).eq('is_public', true);
      if (profiles.error) throw profiles.error;
      if(!stillCurrent())return;
      const byId = new Map((profiles.data || []).map((profile) => [profile.id, profile]));
      setConnectionProfiles(ids.map((id: string) => byId.get(id)).filter(Boolean) as ProfileConnection[]);
    } catch (error) { if(stillCurrent())setConnectionError(error instanceof Error ? error.message : 'Could not load this list.'); }
    finally { if(stillCurrent())setConnectionLoading(false); }
  }

  async function toggleViewedProfileFollow() {
    if (!supabase || !session?.user || !viewedProfile || publicExplorerState!=='available'||communityBusyId) return;
    const wasFollowing = viewedProfile.following; setCommunityBusyId(viewedProfile.id);
    const userId=session.user.id,scope=requestedPublicExplorerScope;
    setViewedProfileError('');
    try {
      const result = wasFollowing ? await supabase.from('profile_follows').delete().eq('follower_id', session.user.id).eq('followed_id', viewedProfile.id) : await supabase.from('profile_follows').insert({ follower_id: session.user.id, followed_id: viewedProfile.id });
      if (result.error) throw result.error;
      if(currentUserIdRef.current!==userId)return;
      setCommunityFeedScope(null);setCommunityFeedRefresh(value=>value+1);
      if(requestedPublicExplorerScopeRef.current===scope){
        setViewedProfileMemories([]);setViewedProfileScope(null);setViewedProfileRefresh(v=>v+1);
      }
      setExplorers((current) => current.map((item) => item.id === viewedProfile.id ? { ...item, following: !wasFollowing, followers: Math.max(0, item.followers + (wasFollowing ? -1 : 1)) } : item));
    } catch (error) { if(currentUserIdRef.current===userId&&requestedPublicExplorerScopeRef.current===scope)setViewedProfileError(error instanceof Error ? error.message : 'Could not update this follow.'); }
    finally { if(currentUserIdRef.current===userId)setCommunityBusyId(null); }
  }

  async function toggleMemorySharing(memory: Activity) {
    if (!supabase || !session?.user) return;
    const next = !memory.sharedWithFollowers;
    setSharingMemoryId(memory.id);
    setCompletionMessage('');
    try {
      const { error } = await supabase.from('completions')
        .update({ shared_with_followers: next })
        .eq('user_id', session.user.id)
        .eq('activity_id', memory.id);
      if (error) throw error;
      setCompletedActivities((current) => current.map((item) => item.id === memory.id ? { ...item, sharedWithFollowers: next } : item));
      setCompletionMessage(next ? 'Shared with your followers. You can make it private again anytime.' : 'This memory is private again.');
    } catch (error) {
      setCompletionMessage(error instanceof Error ? error.message : 'Could not update memory sharing.');
    } finally {
      setSharingMemoryId(null);
    }
  }

  async function toggleFollow(explorer: Explorer) {
    if (!supabase || !session?.user) return;
    setCommunityBusyId(explorer.id);
    setCommunityError('');
    const userId=session.user.id;
    try {
      const result = explorer.following
        ? await supabase.from('profile_follows').delete().eq('follower_id', session.user.id).eq('followed_id', explorer.id)
        : await supabase.from('profile_follows').insert({ follower_id: session.user.id, followed_id: explorer.id });
      if (result.error) throw result.error;
      if(currentUserIdRef.current!==userId)return;
      setCommunityFeedScope(null);setCommunityFeedRefresh(value=>value+1);
      setExplorers((current) => current.map((item) => item.id === explorer.id ? { ...item, following: !explorer.following, followers: Math.max(0, item.followers + (explorer.following ? -1 : 1)) } : item));
    } catch (error) { setCommunityError(error instanceof Error ? error.message : 'Could not update this follow.'); }
    finally { setCommunityBusyId(null); }
  }

  async function toggleProfileVisibility() {
    if (!supabase || !session?.user) return;
    const next = !profilePublic;
    setProfileMessage('');
    const { error } = await supabase.from('profiles').update({ is_public: next, updated_at: new Date().toISOString() }).eq('id', session.user.id);
    if (error) setProfileMessage(error.message);
    else { setProfilePublic(next); setProfileMessage(next ? 'Your profile is now visible in Community.' : 'Your profile is now private and hidden from Community.'); }
  }

  async function chooseMemoryPhoto() {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, quality: 0.8 });
    if (!result.canceled && result.assets.length > 0) setMemoryPhoto(result.assets[0]);
  }

  // Before saving, catalogue membership is just a preview. The database
  // records the actual numbers at completion and rejects unearned choices.
  function renderNewMemoryShareChoice(activity:Activity){
    const official=publishedActivities.find(item=>item.id===activity.id)?.officialCityList===true;
    const eligibleCollections=collectionDataReady&&!collectionLoading&&!collectionLoadError
      ?publishedCollections.filter(collection=>collection.publicationStatus==='published'
        &&collectionRevisions[collection.id]?.publicationStatus==='published'
        &&collectionRevisions[collection.id]?.activityIds?.includes(activity.id)
        &&(collectionItems[collection.id]??[]).some(item=>item.id===activity.id))
      :[];
    const origin=activityCollectionReturnId?eligibleCollections.find(collection=>collection.id===activityCollectionReturnId):null;
    const cityDefault=!activityCollectionReturnId&&official;
    const autoCollection=!activityCollectionReturnId&&!official&&eligibleCollections.length===1?eligibleCollections[0]:null;
    const defaultLabel=origin?.title??(cityDefault?activity.cityName:autoCollection?.title??'Original earned list (automatic)');
    const options:{choice:ListShareChoice;label:string}[]=[{choice:{kind:'default'},label:defaultLabel}];
    if(official&&!cityDefault)options.push({choice:{kind:'city'},label:activity.cityName});
    for(const collection of eligibleCollections){
      if(collection.id===origin?.id||collection.id===autoCollection?.id)continue;
      options.push({choice:{kind:'collection',collectionId:collection.id},label:collection.title});
    }
    const choiceAvailable=options.some(option=>listChoiceKey(option.choice)===listChoiceKey(memoryShareChoice));
    if(!activityCollectionReturnId&&!official&&eligibleCollections.length===0&&collectionDataReady&&!collectionLoading&&!collectionLoadError&&!catalogueLoading&&!catalogueError&&memoryShareChoice.kind==='default')return <Text style={[s.sub,{marginTop:10}]}>This experience has no numbered list. Your post will remain unnumbered.</Text>;
    return <View style={{gap:8,marginTop:12}}>
      <Text style={s.memoryFieldLabel}>Share this accomplishment as</Text>
      <View style={s.myListChipRow}>
        {options.map(option=>{
          const chosen=listChoiceKey(option.choice)===listChoiceKey(memoryShareChoice);
          return <TouchableOpacity key={listChoiceKey(option.choice)} accessibilityRole="button"
            accessibilityState={{selected:chosen,disabled:completingActivity}} disabled={completingActivity}
            onPress={()=>setMemoryShareChoice(option.choice)} style={[s.myListChip,chosen&&s.myListChipActive]}>
            <Text style={[s.myListChipText,chosen&&s.myListChipTextActive]}>{option.label}</Text>
          </TouchableOpacity>;
        })}
      </View>
      {!choiceAvailable&&<Text style={s.catalogueError}>That list may have changed. Choose an available list above or save your memory without sharing.</Text>}
      {(!collectionDataReady||collectionLoading||!!collectionLoadError)&&<Text style={s.sub}>Collection choices may still be loading. You can choose from all earned lists when sharing from Memories.</Text>}
      <Text style={s.sub}>Your earned number is recorded when you save. Sharing from another eligible list won't change your original memory or award extra points.</Text>
    </View>;
  }

  async function completeSelectedActivity() {
    if (!supabase || !session?.user || !selectedActivity || selectedActivity.publicationStatus!=='published' || bucketPendingRef.current || completingActivity || completionWriteRef.current || publicRatingPendingRef.current) return;
    const scope={userId:session.user.id,activityId:selectedActivity.id};
    const stillCurrent=()=>currentUserIdRef.current===scope.userId;
    const optedIn=!!publicRatingConsent&&publicRatingConsent.userId===scope.userId&&publicRatingConsent.activityId===scope.activityId&&validExperienceRating(memoryRating);
    const canPublishNow=publicRatingSummary(selectedActivity)?.visible===true;
    completionWriteRef.current=scope;
    setCompletingActivity(true);
    setCompletionMessage('');
    let communityShareMessage = '';
    let ratingShareMessage = '';
    let contextMessage='';
    let earnedContext:EarnedCityContext|null=null;
    let earnedCollectionContexts:EarnedCollectionContext[]=[],earnedContextReady=true;
    const preferredCollectionId=activityCollectionReturnId;
    try {
      let photoPath: string | null = null;
      if (memoryPhoto) {
        const extension = (memoryPhoto.fileName?.split('.').pop() || 'jpg').toLowerCase();
        photoPath = `${session.user.id}/${selectedActivity.id}/${Date.now()}.${extension}`;
        const photoBytes = await fetch(memoryPhoto.uri).then((response) => response.arrayBuffer());
        const upload = await supabase.storage.from('memory-photos').upload(photoPath, photoBytes, { contentType: memoryPhoto.mimeType || 'image/jpeg', upsert: true });
        if (upload.error) throw upload.error;
      }
      if(!stillCurrent())return;
      const completed = await supabase.rpc('complete_experience_with_list_context', { p_activity_id:selectedActivity.id,p_preferred_collection_id:preferredCollectionId });
      if (completed.error) throw completed.error;
      if(!stillCurrent())return;
      const result = completed.data as { already_completed?: boolean; points_earned?: number; reward_points?: number; completion_id?:string };
      if (result.already_completed) { setCompletionMessage('This experience is already in your Memories.'); refreshPublicRatings();setSavedListRefresh(value=>value+1);setCatalogueRefresh(value=>value+1);return; }
      const journalUpdate = await supabase.from('completions').update({ story: memoryStory.trim() || null, photo_path: photoPath, rating: memoryRating, visited_on: memoryVisitedOn, shared_with_followers: false }).eq('user_id', session.user.id).eq('activity_id', selectedActivity.id);
      if (journalUpdate.error) throw journalUpdate.error;
      if(!stillCurrent())return;
      // Use evidence captured at completion, never positions from live lists.
      try{
        if(!result.completion_id)throw new Error('Completion identity unavailable.');
        const contexts=await readEarnedCityContexts(supabase,'completion',[result.completion_id]);
        earnedContext=earnedCityContextFor(contexts,result.completion_id,scope.activityId);
      }catch{earnedContextReady=false;}
      try{
        if(!result.completion_id)throw new Error('Completion identity unavailable.');
        const contexts=await readEarnedCollectionContexts(supabase,'completion',[result.completion_id]);
        earnedCollectionContexts=earnedCollectionContextsFor(contexts,result.completion_id,scope.activityId);
      }catch{earnedContextReady=false;}
      if(!earnedContextReady){contextMessage=' Your memory was saved, but its earned list numbers could not be read. Reopen the memory to refresh it.';if(stillCurrent())setMemoryContextError(true);}
      if(!stillCurrent())return;
      if(optedIn){
        try{
          if(!canPublishNow)throw new Error('Public ratings are not currently available.');
          await writePublicExperienceRating(supabase,scope,memoryRating,stillCurrent);
          ratingShareMessage=' Your public rating was contributed.';
        }catch{
          ratingShareMessage=' Your public rating could not be confirmed. Check Community ratings on this memory before trying again.';
        }
        if(stillCurrent())refreshPublicRatings();
      }
      if(!stillCurrent())return;
      if (shareCompletionToCommunity) {
        if (!profilePublic) {
          communityShareMessage = ' Your memory is saved privately. To share it with the Community, first make your profile public in Profile settings.';
        } else {
          const { error: postError } = await supabase.rpc('publish_earned_completion_post',{
            p_activity_id:selectedActivity.id,
            p_body:`${memoryStory.trim() || `I completed ${selectedActivity.title} in ${selectedActivity.cityName}, ${selectedActivity.country}.`}${memoryRating ? `\n\nMy rating: ${'★'.repeat(memoryRating)}${'☆'.repeat(5 - memoryRating)}` : ''}`,
            p_image_path:photoPath,p_visibility:'public',...listChoiceRpcArgs(memoryShareChoice),
          });
          if(postError)communityShareMessage=` Your memory is saved, but the Community post could not be published: ${postError.message} You can share it again from Memories.`;
          else if(stillCurrent())setCommunityFeedRefresh(value=>value+1);
        }
      }
      let photoUrl: string | null = null;
      if (photoPath) { const signed = await supabase.storage.from('memory-photos').createSignedUrl(photoPath, 3600); photoUrl = signed.data?.signedUrl || null; }
      if(!stillCurrent())return;
      setSavedActivities((current) => current.filter((item) => item.id !== selectedActivity.id));
      setSavedCompletionIds((current) => current.includes(selectedActivity.id) ? current : [...current, selectedActivity.id]);
      savedListVersion.current += 1;
      setSavedListRefresh((value) => value + 1);
      setCompletedActivities((current) => current.some((item) => item.id === selectedActivity.id) ? current : [{ ...selectedActivity, earnedCityContext:earnedContext, earnedCollectionContexts, earnedContextReady,completionId:result.completion_id, rewardPoints: result.reward_points || 10, story: memoryStory.trim(), photoPath, photoUrl, rating: memoryRating, visitedOn: memoryVisitedOn, sharedWithFollowers: false }, ...current]);
      setShowMemoryComposer(false);
      setShareCompletionToCommunity(false);setMemoryShareChoice({kind:'default'});
      setPublicRatingConsent(null);
      setCompletionMessage((shareCompletionToCommunity && !communityShareMessage ? 'Memory saved and shared with the Community! +50 points earned. Your scratch reward is waiting in Memories.' : 'Memory saved! +50 points earned. Your scratch reward is waiting in Memories.' + communityShareMessage)+ratingShareMessage+contextMessage);
    } catch (error) { if(stillCurrent())setCompletionMessage(error&&typeof error==='object'&&'message' in error&&typeof error.message==='string'?error.message:'Could not save your memory. Please try again.'); }
    finally { if(completionWriteRef.current===scope){completionWriteRef.current=null;setCompletingActivity(false);} }
  }

  async function returnSelectedMemoryToList() {
    if (!supabase || !currentUserId || !selectedActivity || selectedActivity.publicationStatus!=='published'||publicRatingPendingRef.current||completionWriteRef.current||completingActivity) return;
    const scope={userId:currentUserId,activityId:selectedActivity.id};
    const stillCurrent=()=>currentUserIdRef.current===scope.userId;
    completionWriteRef.current=scope;
    setCompletingActivity(true);
    setCompletionMessage('');
    try {
      const { error } = await supabase.rpc('return_experience_to_list', { p_activity_id: selectedActivity.id });
      if (error) throw error;
      if(!stillCurrent())return;
      setCompletedActivities((current) => current.filter((item) => item.id !== selectedActivity.id));
      setSavedCompletionIds((current) => current.filter((id) => id !== selectedActivity.id));
      savedListVersion.current += 1;
      setSavedListRefresh((value) => value + 1);
      setSavedActivities((current) => current.some((item) => item.id === selectedActivity.id) ? current : [selectedActivity, ...current]);
      setActivityCollectionReturnId(null);setActivityCityReturnId(null);
      setCompletionMessage('Returned to My Lists. Any public rating and written review were withdrawn. You can complete this experience again whenever you are ready.');
      setTab('My Lists');
      setScreen('home');
    } catch (error) {
      const details = error && typeof error === 'object' ? error as { message?: string; details?: string; hint?: string; code?: string } : null;
      const message = details?.message || (error instanceof Error ? error.message : 'Unknown error');
      const extra = [details?.details, details?.hint, details?.code].filter(Boolean).join(' · ');
      if(stillCurrent())setCompletionMessage(`Could not return this experience: ${message}${extra ? ` (${extra})` : ''}`);
      console.warn('Could not return experience to My Lists:', error);
    } finally {
      if(completionWriteRef.current===scope){completionWriteRef.current=null;setCompletingActivity(false);}
      if(stillCurrent())refreshPublicRatings();
    }
  }

  async function revealSelectedMemory() {
    if (!supabase || !session?.user || !selectedActivity) return;
    setCompletingActivity(true);
    setCompletionMessage('');
    try {
      const { data, error } = await supabase.rpc('reveal_memory_reward', { p_activity_id: selectedActivity.id });
      if (error) throw error;
      const revealedAt = new Date().toISOString();
      const rewardPoints = Number((data as { reward_points?: number })?.reward_points || 0);
      setCompletedActivities((current) => current.map((item) => item.id === selectedActivity.id ? { ...item, revealedAt, rewardPoints: item.rewardPoints || rewardPoints, rewardRevealedAt: revealedAt } : item));
      Animated.sequence([
        Animated.timing(rewardRevealAnim, { toValue: 0, duration: 0, useNativeDriver: true }),
        Animated.spring(rewardRevealAnim, { toValue: 1, useNativeDriver: true, tension: 65, friction: 7 }),
      ]).start();
      setCompletionMessage(rewardPoints > 0 ? 'Memory revealed! You won +' + rewardPoints + ' bonus points!' : 'Memory revealed! Your reward was already collected.');
    } catch (error) {
      setCompletionMessage(error instanceof Error ? error.message : 'Could not reveal this memory.');
    } finally {
      setCompletingActivity(false);
    }
  }

  const revealMemoryRef = useRef(revealSelectedMemory);
  revealMemoryRef.current = revealSelectedMemory;

  const scratchResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => {
      scratchDistanceRef.current = 0;
    },
    onPanResponderMove: (_event, gesture) => {
      const distance = Math.sqrt(gesture.dx * gesture.dx + gesture.dy * gesture.dy);
      if (distance >= scratchDistanceRef.current + 24 && scratchProgressRef.current < 100) {
        scratchDistanceRef.current = distance;
        const next = Math.min(100, scratchProgressRef.current + 10);
        scratchProgressRef.current = next;
        setScratchProgress(next);
      }
    },
    onPanResponderRelease: () => {
      if (scratchProgressRef.current >= 70) {
        revealMemoryRef.current();
      }
    },
    onPanResponderTerminate: () => {
      if (scratchProgressRef.current >= 70) {
        revealMemoryRef.current();
      }
    },
  }), []);

  useEffect(() => {
    scratchProgressRef.current = 0;
    setScratchProgress(0);
    const alreadyRevealed = completedActivities.some((item) => item.id === selectedActivity?.id && !!item.revealedAt);
    rewardRevealAnim.setValue(alreadyRevealed ? 1 : 0);
  }, [selectedActivity?.id]);

  useEffect(() => {
    if (tab !== 'Profile' || !session?.user || !supabase) return;
    let active = true;
    async function loadProgress() {
      setProgressLoading(true);
      setProgressError('');
      setProgressOwnerId(null);
      const userId=session!.user.id;
      const [pointRows, completionResult, badgeResult, historyResult] = await Promise.all([
        readCataloguePages<{points:number}>((from,to)=>supabase!.from('point_transactions').select('points').eq('user_id',userId).order('id').range(from,to)),
        supabase!.from('completions').select('id', { count: 'exact', head: true }).eq('user_id', session!.user.id),
        supabase!.from('user_badges').select('badge_key, earned_at, badge_catalog(name, description, icon)').eq('user_id', session!.user.id).order('earned_at', { ascending: true }),
        supabase!.from('point_transactions').select('id, points, reason, created_at').eq('user_id', session!.user.id).order('created_at', { ascending: false }).limit(10),
      ]);
      if (completionResult.error) throw completionResult.error;
      if (badgeResult.error) throw badgeResult.error;
      if (historyResult.error) throw historyResult.error;
      if (!active||currentUserIdRef.current!==userId) return;
      setTotalPoints(pointRows.reduce((sum,row)=>sum+row.points,0));
      setProgressOwnerId(userId);
      setPointHistory((historyResult.data || []) as PointTransaction[]);
      setCompletedCount(completionResult.count || 0);
      setEarnedBadges((badgeResult.data || []).map((row: any) => {
        const badge = Array.isArray(row.badge_catalog) ? row.badge_catalog[0] : row.badge_catalog;
        return { badge_key: row.badge_key, earned_at: row.earned_at, name: badge?.name || 'Explorer', description: badge?.description || '', icon: badge?.icon || '🏅' };
      }));
      setProgressLoading(false);
    }
    loadProgress().catch((error) => {
      if (active) {
        setProgressError(error instanceof Error ? error.message : 'Could not load your progress.');
        setProgressLoading(false);
      }
    });
    return () => { active = false; };
  }, [tab, session]);

  async function shareSelectedMemory() {
    if (!selectedActivity) return;
    const memory = completedActivities.find((item) => item.id === selectedActivity.id);
    if (!memory?.revealedAt) {
      setCompletionMessage('Reveal this memory before sharing it.');
      return;
    }
    const context=defaultMemoryListContext(memory);
    const accomplishment=context?earnedListLabel(context)+' — '+context.activityTitle:memory.title+' in '+memory.cityName+', '+memory.country;
    const message = '✦ I just completed ' + accomplishment + ' with Scratch the City!\n\nI earned +' + (memory.rewardPoints || 0) + ' bonus points for this adventure.\n\nLife’s better off the list. ✈️';
    try {
      if (Platform.OS === 'web') {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(message);
          setCompletionMessage('Share message copied! Paste it into your favourite social app.');
        } else {
          setCompletionMessage('Your browser does not allow clipboard access here. Try opening Scratch the City in a secure browser tab.');
        }
      } else {
        await Share.share({ message, title: 'A Scratch the City memory' });
      }
    } catch (error) {
      setCompletionMessage(error instanceof Error ? error.message : 'Could not share this memory. Please try again.');
    }
  }
  async function chooseProfilePhoto() {
    if (!supabase || !session?.user) return;
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setProfileMessage('Please allow photo library access to choose a profile picture.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (result.canceled || !result.assets.length) return;
    const photo = result.assets[0];
    setUploadingAvatar(true);
    setProfileMessage('');
    try {
      const allowedExtensions = ['jpg', 'jpeg', 'png', 'webp'];
      const suppliedExtension = photo.fileName?.split('.').pop()?.toLowerCase() || '';
      const extension = allowedExtensions.includes(suppliedExtension) ? suppliedExtension : 'jpg';
      const contentType = extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : 'image/jpeg';
      const avatarPath = `${session.user.id}/profile/avatar.${extension}`;
      const photoBytes = await fetch(photo.uri).then((response) => response.arrayBuffer());
      const upload = await supabase.storage.from('memory-photos').upload(avatarPath, photoBytes, {
        contentType,
        upsert: true,
      });
      if (upload.error) throw upload.error;
      const update = await supabase.from('profiles').update({
        avatar_path: avatarPath,
        updated_at: new Date().toISOString(),
      }).eq('id', session.user.id);
      if (update.error) throw update.error;
      const signed = await supabase.storage.from('memory-photos').createSignedUrl(avatarPath, 3600);
      if (signed.error) throw signed.error;
      setProfileAvatarUrl(signed.data.signedUrl);
      setProfileMessage('Profile photo updated!');
    } catch (error) {
      setProfileMessage(error instanceof Error ? error.message : 'Could not upload your profile photo. Please try again.');
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function saveProfile() {
    if (!supabase || !session?.user) return;
    const cleanName = editProfileName.trim();
    const cleanUsername = editProfileUsername.trim().replace(/^@/, '').toLowerCase();
    if (!cleanName) {
      setProfileMessage('Please add a display name before saving.');
      return;
    }
    if (!/^[a-z0-9][a-z0-9_.]{2,19}$/.test(cleanUsername)) {
      setProfileMessage('Your username must be 3–20 characters and use only letters, numbers, dots or underscores. It must start with a letter or number.');
      return;
    }
    setSavingProfile(true);
    setProfileMessage('');
    try {
      const { data: matchingProfiles, error: usernameCheckError } = await supabase.from('profiles').select('id').eq('username', cleanUsername).neq('id', session.user.id).limit(1);
      if (usernameCheckError) throw usernameCheckError;
      if (matchingProfiles && matchingProfiles.length > 0) {
        setProfileMessage('That username is already taken. Please choose another.');
        return;
      }
      const { error } = await supabase.from('profiles').update({ display_name: cleanName, username: cleanUsername, bio: editProfileBio.trim() || null, updated_at: new Date().toISOString() }).eq('id', session.user.id);
      if (error) {
        if (error.code === '23505') throw new Error('That username is already taken. Please choose another.');
        throw error;
      }
      setProfileName(cleanName);
      setProfileUsername(cleanUsername);
      setEditProfileUsername(cleanUsername);
      setProfileBio(editProfileBio.trim());
      setEditingProfile(false);
      setProfileMessage('Your profile has been updated.');
    } catch (error) {
      setProfileMessage(typeof error === 'object' && error !== null && 'message' in error ? String((error as { message: unknown }).message) : error instanceof Error ? error.message : JSON.stringify(error));
    } finally {
      setSavingProfile(false);
    }
  }

  async function saveHighlights() {
    if (!supabase || !session?.user) return;
    setSavingHighlights(true);
    setProfileMessage('');
    try {
      const { error } = await supabase.from('profiles').update({
        highlight_activity_ids: highlightActivityIds.slice(0, 3),
        updated_at: new Date().toISOString(),
      }).eq('id', session.user.id);
      if (error) throw error;
      setEditingHighlights(false);
      setProfileMessage('Your highlights have been updated!');
    } catch (error) {
      setProfileMessage(error instanceof Error ? error.message : 'Could not save your highlights. Please try again.');
    } finally {
      setSavingHighlights(false);
    }
  }

  function toggleHighlight(activityId: string) {
    setHighlightActivityIds((current) => current.includes(activityId)
      ? current.filter((id) => id !== activityId)
      : current.length < 3 ? [...current, activityId] : current);
  }

  async function saveWishlist() {
    if (!supabase || !session?.user) return;
    setSavingWishlist(true);
    setProfileMessage('');
    try {
      const { error } = await supabase.from('profiles').update({
        wishlist_activity_ids: wishlistActivityIds.slice(0, 3),
        updated_at: new Date().toISOString(),
      }).eq('id', session.user.id);
      if (error) throw error;
      setEditingWishlist(false);
      setProfileMessage('Your Top 3 Wishlist has been updated!');
    } catch (error) {
      setProfileMessage(error instanceof Error ? error.message : 'Could not save your wishlist. Please try again.');
    } finally {
      setSavingWishlist(false);
    }
  }

  function toggleWishlist(activityId: string) {
    setWishlistActivityIds((current) => current.includes(activityId)
      ? current.filter((id) => id !== activityId)
      : current.length < 3 ? [...current, activityId] : current);
  }

  async function signOut() {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) Alert.alert('Could not sign out', error.message);
    else { setTab('Explore'); setScreen('home'); setSelectedCollectionId(null); setActivityCityReturnId(null); setActivityCollectionReturnId(null); setSelectedActivity(null); setSelectedCity(null); setCityDiscovery(null); setCityReturnTab('Explore'); setCityActionError(null); setSaveMessage(''); setBucketError(null); setLinkedExperienceDraft(null); setLinkedShareMessage(null); }
  }

  if (!authReady) {
    return <SafeAreaView style={s.safe}><View style={s.loading}><ActivityIndicator size="large" color="#C96E4F" /><Text style={s.sub}>Getting your journey ready…</Text></View></SafeAreaView>;
  }

  if (!session) {
    return (
      <SafeAreaView style={s.safe}>
        <StatusBar barStyle="dark-content" />
        <KeyboardAvoidingView style={s.authPage} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.authContent} keyboardShouldPersistTaps="handled">
            <Text style={s.logo}>scratch<Text style={s.accent}> the city.</Text></Text>
            <Text style={s.kicker}>YOUR NEXT STORY STARTS HERE</Text>
            <View style={s.authHero}>
              <Text style={s.eyebrow}>SCRATCH THE CITY</Text>
              <Text style={s.authTitle}>Life’s better off the list.</Text>
              <Text style={s.heroBody}>Save the places you dream of, collect the moments you make, and share your stories.</Text>
            </View>
            <Text style={s.sectionTitle}>{passwordRecovery ? 'Reset your password' : authMode === 'signUp' ? 'Create your account' : 'Welcome back'}</Text>
            <Text style={s.sub}>{passwordRecovery ? 'Choose a new password to get back to your account.' : authMode === 'signUp' ? 'Start collecting experiences worth remembering.' : 'Sign in to pick up where you left off.'}</Text>
            {!passwordRecovery && authMode === 'signUp' && <TextInput style={s.input} placeholder="Your name" placeholderTextColor="#969991" value={displayName} onChangeText={setDisplayName} autoCapitalize="words" />}
            {!passwordRecovery && <TextInput style={s.input} placeholder="Email address" placeholderTextColor="#969991" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />}
            <TextInput style={s.input} placeholder={passwordRecovery ? 'New password (at least 6 characters)' : 'Password (at least 6 characters)'} placeholderTextColor="#969991" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" />
            {!!authMessage && <Text style={s.authMessage}>{authMessage}</Text>}
            <TouchableOpacity style={[s.cta, s.authButton, busy && s.disabled]} onPress={passwordRecovery ? saveNewPassword : submitAuth} disabled={busy}>
              {busy ? <ActivityIndicator color="#241F1B" /> : <Text style={s.ctaText}>{passwordRecovery ? 'Save new password  →' : authMode === 'signUp' ? 'Create account  →' : 'Sign in  →'}</Text>}
            </TouchableOpacity>
            {!passwordRecovery && authMode === 'signIn' && <TouchableOpacity onPress={requestPasswordReset} disabled={busy}><Text style={s.switchAuth}>Forgot password?</Text></TouchableOpacity>}
            {!passwordRecovery && <TouchableOpacity onPress={() => { setAuthMode(authMode === 'signUp' ? 'signIn' : 'signUp'); setAuthMessage(''); }}>
              <Text style={s.switchAuth}>{authMode === 'signUp' ? 'Already have an account? Sign in' : 'New to Scratch the City? Create an account'}</Text>
            </TouchableOpacity>}
            {!supabase && <Text style={s.configWarning}>Supabase connection details are missing. Check your local .env file and restart Expo.</Text>}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.safe}>
      <StatusBar barStyle="dark-content" />
      <View style={s.app}>
        <View style={s.header}>
          <View>
            <Text style={s.logo}>scratch<Text style={s.accent}> the city.</Text></Text>
            <Text style={s.kicker}>YOUR NEXT STORY STARTS HERE</Text>
          </View>
          <View style={{flexDirection:'row',alignItems:'center',gap:12}}>
            <TouchableOpacity style={s.notificationBell} onPress={() => { closeSubmissionScreen();setAdminScreenOwner(null); setNotificationScreen(false);setSettingsScreen(false);setShowAccountMenu(false);setMessagesScreen(true); conversationOpenVersion.current++;setSharedCatalogueReturn(null);setActiveConversation(null);setThreadSnapshot(null);setMessageDraft('');loadConversations(); }}>
              <Text style={s.notificationBellText}>✉</Text>
              {conversations.some((item)=>item.unread>0) && <View style={s.notificationDot} />}
            </TouchableOpacity>
            <TouchableOpacity style={s.notificationBell} onPress={() => {closeSubmissionScreen();setAdminScreenOwner(null);setMessagesScreen(false);setSettingsScreen(false);setShowAccountMenu(false);setNotificationError('');setNotificationScreen(true);setNotificationRefresh((value)=>value+1);}}>
              <Text style={s.notificationBellText}>🔔</Text>
              {hasUnreadNotifications && <View style={s.notificationDot} />}
            </TouchableOpacity>
            <TouchableOpacity
              style={s.headerProfileButton}
              onPress={() => {if(!showAccountMenu)setAdminRoleRefresh((value)=>value+1);setShowAccountMenu((current)=>!current);}}
              accessibilityRole="button"
              accessibilityLabel={`Open account menu for ${profileUsername ? '@' + profileUsername : profileName}`}
            >
              <View style={s.avatar}>
                {profileAvatarUrl
                  ? <Image source={{ uri: profileAvatarUrl }} style={s.headerAvatarImage} />
                  : <Text style={s.avatarText}>✦</Text>}
              </View>
              <Text style={s.headerAccountLabel} numberOfLines={1}>{profileUsername ? '@' + profileUsername : profileName}</Text>
            </TouchableOpacity>
          </View>
        </View>
        {showAccountMenu && <>
          <TouchableOpacity activeOpacity={1} onPress={() => setShowAccountMenu(false)} style={{position:'absolute',top:0,left:0,right:0,bottom:0,zIndex:10}} />
          <View style={{position:'absolute',top:76,right:20,width:190,backgroundColor:'#FFF',borderRadius:15,padding:8,zIndex:11,borderWidth:1,borderColor:'#EAE6DE',shadowColor:'#000',shadowOpacity:0.12,shadowRadius:12,elevation:8}}>
            <Text style={{fontSize:9,fontWeight:'900',letterSpacing:1,color:'#898C85',paddingHorizontal:10,paddingTop:8,paddingBottom:7}}>YOUR ACCOUNT</Text>
            <TouchableOpacity onPress={() => { closeSubmissionScreen();setShowAccountMenu(false); setAdminScreenOwner(null); setMessagesScreen(false); setNotificationScreen(false); setSettingsScreen(false); setViewedProfileId(null); setViewedProfile(null); setScreen('home'); setTab('Profile'); }} style={{padding:11,borderRadius:9}}><Text style={{fontSize:12,fontWeight:'800',color:'#263B35'}}>Profile</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => { closeSubmissionScreen();setShowAccountMenu(false); setAdminScreenOwner(null); setMessagesScreen(false); setNotificationScreen(false); setSettingsScreen(true); }} style={{padding:11,borderRadius:9}}><Text style={{fontSize:12,fontWeight:'800',color:'#263B35'}}>Settings</Text></TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" onPress={()=>openSubmissionScreen()} style={{padding:11,borderRadius:9}}><Text style={{fontSize:12,fontWeight:'800',color:'#263B35'}}>My submissions</Text></TouchableOpacity>
            {administrationAllowed && <TouchableOpacity accessibilityRole="button" onPress={()=>openAdministration()} style={{padding:11,borderRadius:9,backgroundColor:'#EDF3EE'}}><Text style={{fontSize:12,fontWeight:'800',color:'#263B35'}}>Administration</Text></TouchableOpacity>}
            {catalogueAdminAllowed && <TouchableOpacity accessibilityRole="button" onPress={()=>openCatalogueAdmin()} style={{padding:11,borderRadius:9,backgroundColor:'#EDF3EE'}}><Text style={{fontSize:12,fontWeight:'800',color:'#263B35'}}>Catalogue admin</Text></TouchableOpacity>}
            <View style={{height:1,backgroundColor:'#F0EDE7',marginVertical:4}} />
            <TouchableOpacity onPress={() => { closeSubmissionScreen();setShowAccountMenu(false); setAdminScreenOwner(null); void signOut(); }} style={{padding:11,borderRadius:9}}><Text style={{fontSize:12,fontWeight:'800',color:'#A45F48'}}>Sign out</Text></TouchableOpacity>
          </View>
        </>}
        <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps={administrationActive||adminScreenActive||(tab==='Explore'&&screen==='city')?'handled':undefined}>
          {administrationActive ? renderAdministration() : adminScreenActive ? renderCatalogueAdmin() : submissionScreenActive ? renderMemberSubmissions() : settingsScreen ? <View style={s.listPage}>
            <TouchableOpacity onPress={() => setSettingsScreen(false)} style={s.backLink}><Text style={s.backText}>← Back</Text></TouchableOpacity>
            <Text style={s.sectionTitle}>Settings</Text>
            <Text style={s.sub}>Manage your Scratch the City account.</Text>
            <View style={s.profileCard}>
              <Text style={s.tag}>ACCOUNT</Text>
              <Text style={s.activityTitle}>{profileName || 'Traveller'}</Text>
              <Text style={s.profileEmail}>{session.user.email}</Text>
            </View>
            <View style={s.profileCard}>
              <Text style={s.tag}>COMMUNITY VISIBILITY</Text>
              <Text style={s.profileCopy}>Choose whether other explorers can discover and follow your profile. Your memories and wishlist remain private.</Text>
              <TouchableOpacity style={[s.profileSaveButton,{alignSelf:'flex-start',marginTop:12}]} onPress={toggleProfileVisibility}><Text style={s.profileSaveText}>{profilePublic?'✓ Public profile · Tap to make private':'Make my profile public'}</Text></TouchableOpacity>
            </View>
            <TouchableOpacity style={[s.secondaryButton,{alignSelf:'flex-start'}]} onPress={() => void signOut()}><Text style={s.secondaryButtonText}>Sign out</Text></TouchableOpacity>
          </View> : messagesScreen ? <View style={s.listPage}>
            <TouchableOpacity onPress={() => {conversationOpenVersion.current++;setSharedCatalogueReturn(null);if(activeConversation){setActiveConversation(null);setThreadSnapshot(null);setMessageDraft('');void loadConversations();}else setMessagesScreen(false);}} style={s.backLink}><Text style={s.backText}>← {activeConversation ? 'All messages' : 'Back'}</Text></TouchableOpacity>
            {activeConversation ? <>
              <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:12}}>
                <View style={{flex:1}}><Text style={s.sectionTitle}>{activeConversation.peerName}</Text><Text style={s.sub}>Private conversation</Text></View>
                <TouchableOpacity accessibilityRole="button" disabled={threadLoading} style={{padding:8}} onPress={()=>setThreadRefresh(value=>value+1)}><Text style={s.seeAll}>{threadLoading?'Refreshing…':'Refresh'}</Text></TouchableOpacity>
              </View>
              {!!threadError&&<Text style={s.catalogueError} accessibilityRole="alert">{threadError}</Text>}
              {!!visibleThread?.targetError&&<Text style={s.catalogueError}>{visibleThread.targetError}</Text>}
              {threadLoading&&!visibleThread ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Loading conversation…</Text></View> : <View style={{gap:10,marginTop:14}}>
                {!!visibleThread&&directMessages.length===0&&<View style={s.profileEmptyCard}><Text style={s.profileCopy}>Say hello and start the conversation.</Text></View>}
                {directMessages.map(renderDirectMessage)}
              </View>}
              <View style={s.messageComposer}><TextInput style={s.messageInput} value={messageDraft} onChangeText={setMessageDraft} placeholder="Write a message…" multiline={false} returnKeyType="send" blurOnSubmit={false} onSubmitEditing={sendDirectMessage} maxLength={4000}/><TouchableOpacity accessibilityRole="button" style={[s.messageSend,(!visibleThread||!messageDraft.trim()||sendingMessage)&&s.disabled]} onPress={sendDirectMessage} disabled={!visibleThread||!messageDraft.trim()||sendingMessage}><Text style={s.messageSendText}>{sendingMessage?'…':'Send'}</Text></TouchableOpacity></View>
            </> : <>
              <Text style={s.sectionTitle}>Messages</Text><Text style={s.sub}>Your private conversations with other explorers.</Text>
              {!!messagesError && <Text style={s.catalogueError}>{messagesError}</Text>}
              {messagesLoading ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Loading conversations…</Text></View> : conversations.length===0 ? <View style={s.profileEmptyCard}><Text style={s.profileEmptyIcon}>✉</Text><Text style={s.profileEmptyTitle}>No conversations yet</Text><Text style={s.profileCopy}>Visit an explorer's public profile and tap Message to start chatting.</Text></View> : conversations.map((item)=><TouchableOpacity key={item.id} style={s.activity} onPress={()=>openConversation(item.peerId,item.peerName)}><View style={s.activityIcon}><Text style={{fontSize:24}}>✉</Text></View><View style={{flex:1,paddingHorizontal:12}}><Text style={s.activityTitle}>{item.peerName}</Text><Text style={s.sub} numberOfLines={1}>{item.lastMessage}</Text></View>{item.unread>0&&<View style={s.messageUnread}><Text style={s.messageUnreadText}>{item.unread}</Text></View>}<Text style={s.plus}>›</Text></TouchableOpacity>)}
            </>}
          </View> : notificationScreen ? <View style={s.listPage}>
            <TouchableOpacity onPress={()=>setNotificationScreen(false)} style={s.backLink}><Text style={s.backText}>← Back</Text></TouchableOpacity>
            <Text style={s.sectionTitle}>Notifications</Text>
            <Text style={s.sub}>Updates from your Scratch the City community.</Text>
            <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,marginVertical:10}}>
              <TouchableOpacity accessibilityRole="button" disabled={!!notificationPending||notificationLoading} onPress={()=>{setNotificationError('');setNotificationRefresh((value)=>value+1);}}><Text style={s.seeAll}>{notificationLoading?'Refreshing…':'Refresh'}</Text></TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled:!hasUnreadNotifications||!!notificationPending}} disabled={!hasUnreadNotifications||!!notificationPending} onPress={()=>void markNotificationsRead()}><Text style={[s.seeAll,(!hasUnreadNotifications||!!notificationPending)&&{opacity:0.5}]}>{notificationPending?.kind==='all'?'Marking…':'Mark all as read'}</Text></TouchableOpacity>
            </View>
            {!!notificationError&&<Text style={s.catalogueError} accessibilityRole="alert">{notificationError}</Text>}
            {notificationLoading&&!visibleNotificationData?<View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F"/><Text style={s.sub}>Loading notifications…</Text></View>:
              !visibleNotificationData?null:notifications.length===0?<View style={s.profileEmptyCard}><Text style={s.profileEmptyIcon}>✦</Text><Text style={s.profileEmptyTitle}>You're all caught up</Text><Text style={s.profileCopy}>Community updates, catalogue submissions and nomination decisions will appear here.</Text></View>:
              notifications.map((notice)=>{
                const presentation=notificationPresentation(notice);
                return <TouchableOpacity key={notice.id} accessibilityRole="button" style={[s.notificationRow,!notice.read&&s.notificationUnread]} disabled={!!notificationPending} onPress={()=>void openNotification(notice)}>
                  <View style={s.notificationIcon}><Text style={{fontSize:20}}>{presentation.icon}</Text></View>
                  <View style={{flex:1}}><Text style={s.activityTitle}>{presentation.title}</Text><Text style={s.profileEmail}>{presentation.hint?presentation.hint+' · ':''}{new Date(notice.createdAt).toLocaleString()}</Text></View>
                  {!notice.read&&<View style={s.notificationUnreadDot}/>}
                  <Text style={s.plus}>›</Text>
                </TouchableOpacity>;
              })}
            {visibleNotificationData&&notifications.length<visibleNotificationData.totalCount&&<TouchableOpacity accessibilityRole="button" disabled={!!notificationPending||notificationLoading} style={s.secondaryButton} onPress={()=>setNotificationLimit((value)=>value+20)}><Text style={s.secondaryButtonText}>Load older notifications</Text></TouchableOpacity>}
          </View> : tab === 'Community' && viewedProfileId ? <View style={s.profilePage}>
            <TouchableOpacity onPress={() => { setViewedProfileId(null); setViewedProfile(null); setViewedProfileMemories([]); setViewedProfileError(''); }} style={s.backLink}><Text style={s.backText}>← Back to Community</Text></TouchableOpacity>
            {publicExplorerState==='loading' ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Loading explorer profile…</Text></View> : publicExplorerState==='available'&&viewedProfile ? <>
              <View style={s.profileIdentityCard}>
                <View style={s.profileAvatar}>{viewedProfile.avatarUrl?<Image source={{uri:viewedProfile.avatarUrl}} style={s.profileAvatarImage}/>:<Text style={s.profileAvatarText}>✦</Text>}</View>
                <View style={s.profileIdentityDetails}><Text style={s.profileDisplayName}>{viewedProfile.display_name || viewedProfile.username || 'Explorer'}</Text>
                  {!!viewedProfile.username && <Text style={s.profileEmail}>@{viewedProfile.username}</Text>}
                  <Text style={s.profileBio}>{viewedProfile.bio || 'A fellow explorer collecting stories around the world.'}</Text>
                </View>
                <View style={{width:'100%',flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginTop:8}}>
                  <TouchableOpacity style={s.profileStatTile} onPress={() => loadViewedConnections('followers')}><Text style={s.profileStatNumber}>{viewedProfile.followers}</Text><Text style={s.profileStatLabel}>FOLLOWERS</Text></TouchableOpacity>
                  <TouchableOpacity style={s.profileStatTile} onPress={() => loadViewedConnections('following')}><Text style={s.profileStatNumber}>{viewedProfile.followingCount}</Text><Text style={s.profileStatLabel}>FOLLOWING</Text></TouchableOpacity>
                  <TouchableOpacity style={s.profileSaveButton} onPress={()=>openConversation(viewedProfile.id,viewedProfile.display_name || viewedProfile.username || 'Explorer')}><Text style={s.profileSaveText}>Message</Text></TouchableOpacity>
                  <TouchableOpacity style={viewedProfile.following ? s.profileCancelButton : s.profileSaveButton} onPress={toggleViewedProfileFollow} disabled={communityBusyId === viewedProfile.id}><Text style={viewedProfile.following ? s.profileCancelText : s.profileSaveText}>{communityBusyId === viewedProfile.id ? '…' : viewedProfile.following ? 'Following' : '＋ Follow'}</Text></TouchableOpacity>
                </View>
              </View>
              {!!viewedProfileError&&<Text style={s.catalogueError} accessibilityRole="alert">{viewedProfileError}</Text>}
              {connectionListType && <View style={s.profileSection}>
                <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:10}}>
                  <Text style={s.sectionTitle}>{connectionListType === 'followers' ? 'Followers' : 'Following'}</Text>
                  <TouchableOpacity onPress={() => setConnectionListType(null)}><Text style={s.seeAll}>Close</Text></TouchableOpacity>
                </View>
                {connectionLoading ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Loading explorers…</Text></View> : connectionError ? <Text style={s.catalogueError}>{connectionError}</Text> : connectionProfiles.length === 0 ? <View style={s.profileEmptyCard}><Text style={s.profileCopy}>No public explorers to show here yet.</Text></View> : connectionProfiles.map((person) => <TouchableOpacity key={person.id} style={s.activity} onPress={() => {setConnectionListType(null);if(person.id===currentUserId){setViewedProfileId(null);setViewedProfile(null);setTab('Profile');setScreen('home');}else{setViewedProfileId(person.id);setViewedProfile(null);setViewedProfileMemories([]);}}}>
                  <View style={s.activityIcon}><Text style={{fontSize:24}}>✦</Text></View>
                  <View style={{flex:1,paddingHorizontal:12}}><Text style={s.activityTitle}>{person.display_name || person.username || 'Explorer'}</Text>{!!person.username && <Text style={s.sub}>@{person.username}</Text>}{!!person.bio && <Text style={s.memoryListStory} numberOfLines={1}>{person.bio}</Text>}</View>
                  <Text style={s.plus}>›</Text>
                </TouchableOpacity>)}
              </View>}
              <View style={s.profileSection}><Text style={s.sectionTitle}>Shared memories</Text><Text style={s.sub}>Experiences this explorer has chosen to share.</Text>
                {viewedProfileMemoriesLoading?<View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F"/><Text style={s.sub}>Loading shared memories…</Text></View>:viewedProfileMemoriesError?<View style={s.catalogueStatus}><Text style={s.catalogueError}>{viewedProfileMemoriesError}</Text><TouchableOpacity accessibilityRole="button" onPress={()=>setViewedProfileRefresh(v=>v+1)}><Text style={s.seeAll}>Try again</Text></TouchableOpacity></View>:viewedProfileMemories.length === 0 ? <View style={s.profileEmptyCard}><Text style={s.profileEmptyIcon}>✈</Text><Text style={s.profileEmptyTitle}>{viewedProfile.following?'No shared memories yet':'Follow this explorer'}</Text><Text style={s.profileCopy}>{viewedProfile.following?'When this explorer shares an experience with followers, it will appear here.':'Follow to see experiences this explorer has chosen to share with followers.'}</Text></View> : viewedProfileMemories.map((memory) => <View key={memory.id} style={s.profileCard}>
                  {!!memory.photoUrl && <Image source={{uri:memory.photoUrl}} style={s.memoryPhoto} />}
                  <Text style={s.tag}>COMPLETED EXPERIENCE</Text><Text style={s.activityTitle}>{memoryTitle(memory)}</Text><Text style={s.sub}>⌖ {memoryLocation(memory)}</Text>
                  {!!memory.rating && <Text style={s.memoryMeta}>{'★'.repeat(memory.rating)}{'☆'.repeat(5-memory.rating)}</Text>}
                  {!!memory.story?.trim() && <Text style={s.memoryStory}>{memory.story.trim()}</Text>}
                </View>)}
              </View>
            </> : <View style={s.profileEmptyCard}>
              <Text style={s.profileEmptyTitle}>Explorer profile unavailable</Text>
              <Text style={s.profileCopy}>{viewedProfileError||'This profile is private or no longer available.'}</Text>
              <TouchableOpacity accessibilityRole="button" style={[s.secondaryButton,{alignSelf:'center',marginTop:12}]} onPress={()=>setViewedProfileRefresh(v=>v+1)}><Text style={s.secondaryButtonText}>Try again</Text></TouchableOpacity>
            </View>}
          </View> : tab === 'Explore' ? screen === 'collection' ? renderCollectionDetail() : screen === 'city' && selectedCity ? <>
            <TouchableOpacity onPress={() => {if(isSharedDestination('city',selectedCity.id)){returnToSharedConversation();return;}setScreen('home');if(cityReturnTab==='My Lists')setTab('My Lists');}} style={s.backLink}><Text style={s.backText}>← Back to {isSharedDestination('city',selectedCity.id)?'conversation':cityReturnTab==='My Lists'?'My Ideas':'Explore'}</Text></TouchableOpacity>
            <View style={s.cityHero}>
              <Text style={s.cityHeroIcon}>{cityVisuals[selectedCity.slug]?.icon || '📍'}</Text>
              <Text style={s.cityHeroTitle}>{selectedCity.name}</Text>
              <Text style={s.sub}>{[(cities.find(city=>city.id===selectedCity.id)??selectedCity).regionName,selectedCity.country].filter(Boolean).join(' · ')}{catalogueLoading || catalogueError ? '' : ` · ${cities.find((city) => city.id===selectedCity.id)?.activityCount ?? officialCityItems(allActivities,selectedCity.id).length} official experiences`}</Text>
              <Text style={s.cityDescription}>Find experiences worth adding to your story.</Text>
              {renderCityActions(selectedCity)}
              {renderPrivateCatalogueShare('city',selectedCity.id)}
            </View>
            {renderCityExperienceLists(selectedCity)}
            <View style={s.adminRecord}>
              <Text style={s.activityTitle}>Know an experience we're missing?</Text>
              <TouchableOpacity accessibilityRole="button" style={[s.secondaryButton,!!suggestionPending&&s.disabled]} disabled={!!suggestionPending}
                onPress={()=>openSubmissionScreen(selectedCity.id)}><Text style={s.secondaryButtonText}>Suggest an experience in {selectedCity.name}</Text></TouchableOpacity>
            </View>
          </> : screen === 'activity' && selectedActivity ? <>
            {completedActivities.some((item) => item.id === selectedActivity.id) ? <>
              <TouchableOpacity onPress={() => backFromCollectionActivity('profile')} style={s.backLink}><Text style={s.backText}>← Back to {isSharedDestination('experience',selectedActivity.id)?'conversation':activityCollectionReturnId ? 'collection' : activityCityReturnId ? selectedActivity.cityName : 'Profile'}</Text></TouchableOpacity>
              {(() => {
                const memory = completedActivities.find((item) => item.id === selectedActivity.id)!;
                return <View style={s.memoryDetail}>
                  {memory.photoUrl ? <Image source={{ uri: memory.photoUrl }} style={s.memoryCover} /> : <View style={[s.memoryCover, s.memoryCoverEmpty]}><Text style={{fontSize:58}}>{selectedActivity.category === 'Food & Drink' ? '🍜' : selectedActivity.category === 'Culture' ? '🏛️' : selectedActivity.category === 'Outdoors' ? '🌳' : '🌇'}</Text></View>}
                  <View style={s.memoryDetailBody}>
                    <Text style={s.tag}>YOUR TRAVEL JOURNAL</Text>
                    <Text style={s.memoryDetailTitle}>{memoryTitle(memory)}</Text>
                    <Text style={s.memoryDetailLocation}>⌖  {memoryLocation(memory)}</Text>
                    {renderMemoryContextError()}
                    {memory.earnedContextReady===true&&memoryListContexts(memory).length>1&&<View style={{gap:6,marginTop:12}}>
                      <Text style={s.memoryFieldLabel}>Also earned on</Text>
                      {memoryListContexts(memory).slice(1).map(context=><Text key={listChoiceKey(listChoiceForContext(context))} style={s.collectionEarned}>{earnedListLabel(context)}</Text>)}
                    </View>}
                    <View style={s.memoryDetailMeta}>
                      {!!memory.visitedOn && <View style={s.memoryMetaPill}><Text style={s.memoryMetaPillText}>◷  {new Date(memory.visitedOn + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</Text></View>}
                      {!!memory.rating && <View style={s.memoryMetaPill}><Text style={s.memoryMetaPillText}>{'★'.repeat(memory.rating)}{'☆'.repeat(5 - memory.rating)}</Text></View>}
                    </View>
                    <Text style={s.memoryDetailStory}>{memory.story?.trim() || 'A new chapter in your travel story. Add a few words next time you revisit this memory.'}</Text>
                    <TouchableOpacity style={[s.profileSaveButton, {alignSelf:'flex-start', marginTop:18}, memory.sharedWithFollowers && {backgroundColor:'#E8F0E8'}]} onPress={() => toggleMemorySharing(memory)} disabled={sharingMemoryId === memory.id}>
                      <Text style={[s.profileSaveText, memory.sharedWithFollowers && {color:'#397454'}]}>{sharingMemoryId === memory.id ? 'Updating…' : memory.sharedWithFollowers ? '✓ Shared with followers · Make private' : 'Share this memory with followers'}</Text>
                    </TouchableOpacity>
                    <Text style={s.profileCopy}>{memory.sharedWithFollowers ? 'Your followers can see this experience, story and photo in Community.' : 'Only you can see this memory. Sharing is optional and can be turned off anytime.'}</Text>
                    <View style={s.memoryPointsRow}>
                      <View><Text style={s.memoryPointsLabel}>EXPERIENCE POINTS</Text><Text style={s.memoryPointsValue}>+50 pts</Text></View>
                      {memory.revealedAt ? <View style={{alignItems:'flex-end'}}><Text style={s.memoryPointsLabel}>SCRATCH BONUS</Text><Text style={s.memoryPointsValue}>+{memory.rewardPoints || 0} pts</Text></View> : <Text style={s.memoryBonusHint}>Scratch below to reveal your bonus</Text>}
                    </View>
                  </View>
                </View>;
              })()}
            </> : <>
              <TouchableOpacity onPress={() => backFromCollectionActivity('city')} style={s.backLink}><Text style={s.backText}>← Back to {isSharedDestination('experience',selectedActivity.id)?'conversation':activityCollectionReturnId ? 'collection' : selectedActivity.cityName}</Text></TouchableOpacity>
              <View style={s.detailHero}>
                <Text style={s.detailEmoji}>{selectedActivity.category === 'Food & Drink' ? '🍜' : selectedActivity.category === 'Culture' ? '🏛️' : selectedActivity.category === 'Outdoors' ? '🌳' : '🌇'}</Text>
                <Text style={s.tag}>{(selectedActivity.category || 'EXPERIENCE').toUpperCase()}</Text>
                <Text style={s.detailTitle}>{selectedActivity.title}</Text>
                <Text style={s.sub}>{selectedActivity.cityName} · {selectedActivity.country}</Text>
              </View>
            </>}
            {completedActivities.some((item) => item.id === selectedActivity.id) ? <View style={s.scratchCard}>
              <Text style={s.scratchEyebrow}>A MOMENT FROM YOUR JOURNEY</Text>
              {completedActivities.find((item) => item.id === selectedActivity.id)?.revealedAt ? <Animated.View style={{ opacity: rewardRevealAnim, transform: [{ scale: rewardRevealAnim.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] }) }] }}>
                <Text style={s.scratchTitle}>✦ {selectedActivity.title} ✦</Text>
                <Text style={s.rewardValue}>+{completedActivities.find((item) => item.id === selectedActivity.id)?.rewardPoints || 0} BONUS POINTS</Text>
                <Text style={s.scratchCopy}>Your surprise reward is yours. Keep exploring to collect more.</Text>
              </Animated.View> : <>
                <Text style={s.scratchTitle}>Your memory is hidden</Text>
                <Text style={s.scratchCopy}>Scratch the surface to uncover the experience you completed.</Text>
                <View style={s.scratchSurface} {...scratchResponder.panHandlers}>
                  <Text style={s.scratchSurfaceTitle}>✦  SCRATCH TO REVEAL  ✦</Text>
                  <Text style={s.scratchSurfaceCopy}>{completingActivity ? 'Revealing your reward…' : scratchProgress >= 70 ? 'Almost there — let go to reveal!' : 'Drag your finger back and forth across this card.'}</Text>
                  <View style={s.scratchTrack}>
                    <View style={[s.scratchFill, { width: scratchProgress + '%' }]} />
                  </View>
                  <Text style={s.scratchHint}>{scratchProgress}% uncovered</Text>
                </View>
              </>}
            </View> : <Text style={s.detailDescription}>{selectedActivity.description || 'Discover something memorable and make it part of your journey.'}</Text>}
            {selectedActivity.publicationStatus==='archived'&&<Text style={s.sub}>Archived experience · Existing history retained</Text>}
            {!!selectedActivity.estimated_minutes && <Text style={s.duration}>◷  Approximately {selectedActivity.estimated_minutes} minutes</Text>}
            {!!selectedActivity.address&&<Text selectable style={s.sub}>Address: {selectedActivity.address}</Text>}
            {!!selectedActivity.websiteUrl&&<Text selectable style={s.sub}>Official website: {selectedActivity.websiteUrl}</Text>}
            {renderPublicRatingPanel(selectedActivity)}
            {renderWrittenExperienceReviews(selectedActivity)}
            {!showMemoryComposer&&renderPrivateCatalogueShare('experience',selectedActivity.id)}

            {!!saveMessage && <Text style={(saveMessage === 'Saved to My Lists!' || saveMessage === 'Removed from My Lists.') ? s.successMessage : s.catalogueError}>{saveMessage}</Text>}
            {!!completionMessage && <Text style={completionMessage.startsWith('Experience completed!') || completionMessage.startsWith('Memory saved') || completionMessage.startsWith('Memory revealed!') || completionMessage.startsWith('This experience is already') ? s.successMessage : s.catalogueError}>{completionMessage}</Text>}
            {!completedActivities.some((item) => item.id === selectedActivity.id) ? <>
              {renderSavedListError()}
              {selectedActivity.publicationStatus === 'published' || savedActivityIds.has(selectedActivity.id) ? <TouchableOpacity
                style={[s.cta, s.saveButton, savedActivityIds.has(selectedActivity.id) && s.savedDetailButton]}
                onPress={() => void toggleSavedActivity(selectedActivity, true)}
                disabled={!savedListReady || listsLoading || !!listsError || !!bucketPending || completingActivity || (!savedActivityIds.has(selectedActivity.id) && savedCompletionIds.includes(selectedActivity.id))}>
                {bucketPending?.activityId === selectedActivity.id ? <ActivityIndicator color="#241F1B" /> : <Text style={s.ctaText}>{savedActivityIds.has(selectedActivity.id) ? '✓ Saved to My Ideas · Remove' : '＋ Save to My Ideas'}</Text>}
              </TouchableOpacity> : null}
              {selectedActivity.publicationStatus !== 'published' ? <Text style={s.sub}>This experience is no longer available for new completions.</Text> : !showMemoryComposer ? <TouchableOpacity style={[s.cta, s.saveButton]} onPress={() => { setMemoryStory(''); setMemoryRating(null); setPublicRatingConsent(null); setMemoryVisitedOn(new Date().toISOString().slice(0, 10)); setMemoryPhoto(null); setShareCompletionToCommunity(false); setMemoryShareChoice({kind:'default'}); setShowMemoryComposer(true); }}><Text style={s.ctaText}>✓  I've completed this · Create memory</Text></TouchableOpacity> : <View style={s.memoryComposer}>
                <Text style={s.sectionTitle}>Capture the moment</Text><Text style={s.sub}>Add a photo and a few words to remember this experience.</Text>
                {!!activityCollectionReturnId&&<Text style={s.earnedCityHeading}>Completing from {publishedCollections.find(collection=>collection.id===activityCollectionReturnId)?.title??'this collection'}</Text>}
                <TouchableOpacity style={s.photoPicker} onPress={chooseMemoryPhoto}>{memoryPhoto ? <Image source={{ uri: memoryPhoto.uri }} style={s.photoPreview} /> : <Text style={s.photoPickerText}>＋  Add a photo</Text>}</TouchableOpacity>
                <TextInput style={[s.input, s.storyInput]} multiline value={memoryStory} onChangeText={setMemoryStory} placeholder="What made this experience special?" placeholderTextColor="#999" />
                <Text style={s.memoryFieldLabel}>Your private memory rating</Text><View style={s.ratingRow}>{[1,2,3,4,5].map((rating) => <TouchableOpacity key={rating} accessibilityRole="button" accessibilityLabel={'Private memory rating '+rating+' out of 5'} accessibilityState={{selected:memoryRating===rating,disabled:completingActivity}} disabled={completingActivity} onPress={() => setMemoryRating(rating)}><Text style={[s.ratingStar, memoryRating!==null&&rating<=memoryRating&&s.ratingStarSelected]}>★</Text></TouchableOpacity>)}</View>
                {renderMemoryPublicRatingConsent(selectedActivity)}
                <Text style={s.memoryFieldLabel}>Date visited (YYYY-MM-DD)</Text><TextInput style={s.input} value={memoryVisitedOn} onChangeText={setMemoryVisitedOn} placeholder="2026-12-28" />
                <TouchableOpacity style={{flexDirection:'row',alignItems:'center',gap:10,marginTop:18,padding:12,backgroundColor:'#F3F7F2',borderRadius:12,borderWidth:1,borderColor:'#DCE8DC'}} onPress={() => setShareCompletionToCommunity((value) => !value)}>
                  <View style={{width:22,height:22,borderRadius:6,borderWidth:1.5,borderColor:shareCompletionToCommunity ? '#397454' : '#B9B7AD',backgroundColor:shareCompletionToCommunity ? '#397454' : '#FFF',alignItems:'center',justifyContent:'center'}}><Text style={{color:'#FFF',fontWeight:'900'}}>{shareCompletionToCommunity ? '✓' : ''}</Text></View>
                  <View style={{flex:1}}><Text style={s.activityTitle}>Share with the Community</Text><Text style={s.sub}>Use this photo and story to create an “I've done this” post. Optional — your memory stays private unless you choose to share.</Text></View>
                </TouchableOpacity>
                {shareCompletionToCommunity&&renderNewMemoryShareChoice(selectedActivity)}
                <TouchableOpacity style={[s.cta, s.saveButton, completingActivity && s.disabled]} onPress={completeSelectedActivity} disabled={completingActivity || !!bucketPending}>{completingActivity ? <ActivityIndicator color="#241F1B" /> : <Text style={s.ctaText}>Save memory · Earn 50 points</Text>}</TouchableOpacity>
                <TouchableOpacity style={s.cancelComposer} disabled={completingActivity} onPress={() => {setPublicRatingConsent(null);setShowMemoryComposer(false);}}><Text style={s.secondaryButtonText}>Cancel</Text></TouchableOpacity>
              </View>}
            </> : <>
              <TouchableOpacity onPress={() => backFromCollectionActivity('profile')} style={s.viewListsLink}><Text style={s.backText}>← Back to {isSharedDestination('experience',selectedActivity.id)?'conversation':activityCollectionReturnId ? 'collection' : activityCityReturnId ? selectedActivity.cityName : 'Profile'}</Text></TouchableOpacity>
              {!!completedActivities.find((item) => item.id === selectedActivity.id)?.revealedAt && <TouchableOpacity style={[s.cta, s.saveButton]} onPress={shareSelectedMemory}>
                <Text style={s.ctaText}>↗  Share this memory</Text>
              </TouchableOpacity>}
              {selectedActivity.publicationStatus==='published'?<TouchableOpacity style={[s.secondaryButton, (completingActivity||publicRatingBusy) && s.disabled]} onPress={returnSelectedMemoryToList} disabled={completingActivity||publicRatingBusy}>
                <Text style={s.secondaryButtonText}>{completingActivity ? 'Moving experience…' : '↶  Return to My Lists'}</Text>
              </TouchableOpacity>:<Text style={s.sub}>This experience is unavailable for returning to My Ideas. Your Memory and earned rewards are retained.</Text>}
            </>}
            {(!showMemoryComposer || completedActivities.some((item) => item.id === selectedActivity.id)) && renderExperienceShare(selectedActivity, completedActivities.some((item) => item.id === selectedActivity.id))}
            {currentUserId&&!catalogueLoading&&!catalogueError&&!showMemoryComposer&&
              (()=>{const canonical=publishedActivities.find(a=>a.id===selectedActivity.id);
                return canonical&&canNominateActivity(canonical)?<OfficialNominations key={'detail-nomination:'+currentUserId+':'+canonical.id}
                  userId={currentUserId} mode="detail" activity={canonical} cities={cities} isAdmin={catalogueAdminAllowed}/>:null;})()}
          </> : <>
            <View style={[s.hero,isWideExplore&&s.heroWide]}>
              <View style={isWideExplore?s.heroMediaWide:s.heroMedia}>
                <Image source={require('./assets/explore-hero.jpg')} resizeMode="cover" style={s.heroImage} accessible={false}/>
                <Image source={{uri:isWideExplore?'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAABCAYAAAAxWXB3AAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAGYktHRAD/AP8A/6C9p5MAAAAHdElNRQfrAQIDEikfPvY8AAAAG0lEQVQ4y2NU8fP5z8DAMIpH8SgeYfjOpi3/ASUKAhHFCZgqAAAAJXRFWHRkYXRlOmNyZWF0ZQAyMDI3LTAxLTAyVDAzOjE4OjQxKzAwOjAwdKkLPQAAACV0RVh0ZGF0ZTptb2RpZnkAMjAyNy0wMS0wMlQwMzoxODo0MSswMDowMAX0s4EAAAAodEVYdGRhdGU6dGltZXN0YW1wADIwMjctMDEtMDJUMDM6MTg6NDErMDA6MDBS4ZJeAAAAAElFTkSuQmCC':'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAEACAYAAAByPhyYAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAGYktHRAD/AP8A/6C9p5MAAAAfSURBVDjLY2BgYGBgUPHzYWRiYGAYJUaJUWKUGDkEACDZA7pF3JOlAAAAJXRFWHRkYXRlOmNyZWF0ZQAyMDI3LTAxLTAyVDAzOjE4OjQxKzAwOjAwdKkLPQAAACV0RVh0ZGF0ZTptb2RpZnkAMjAyNy0wMS0wMlQwMzoxODo0MSswMDowMAX0s4EAAAAodEVYdGRhdGU6dGltZXN0YW1wADIwMjctMDEtMDJUMDM6MTg6NDErMDA6MDBS4ZJeAAAAAElFTkSuQmCC'}} resizeMode="stretch" style={isWideExplore?s.heroFadeWide:s.heroFadeMobile} accessible={false}/>
              </View>
              <View style={[s.heroCopy,isWideExplore&&s.heroCopyWide]}>
                <Text style={s.eyebrow}>YOUR WORLD. YOUR BUCKET LIST.</Text>
                <Text style={s.heroTitle}>Do more.{'\n'}See more.{'\n'}Live more.</Text>
                <Text style={s.heroBody}>Discover experiences, explore new cities and make memories worth sharing.</Text>
                <TouchableOpacity accessibilityRole="button" style={s.cta} onPress={() => setTab('My Lists')}>
                  <Text style={s.ctaText}>Explore your list  →</Text>
                </TouchableOpacity>
              </View>
            </View>
            {renderSavedListError()}
            <View style={s.heading}><View style={{flex:1}}><Text style={s.sectionTitle}>Where to next?</Text><Text style={s.sub}>Browse destinations and discover their official city checklists</Text></View>
              {!catalogueLoading&&!catalogueError&&<Text style={s.seeAll}>{matchingExploreCities.length===cities.length?cities.length:matchingExploreCities.length+' of '+cities.length} destinations</Text>}
            </View>
            {renderCityLoadError()}
            <View style={s.exploreDestinationFilters}>
              <View style={s.exploreDestinationFilterRow}>
                <TextInput style={[s.input,s.exploreDestinationInput]} value={exploreCityQuery} onChangeText={setExploreCityQuery}
                  placeholder="Search city, region or country" placeholderTextColor="#969991" autoCorrect={false} maxLength={160} accessibilityLabel="Search Explore destinations"/>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Filter destinations by country" accessibilityState={{expanded:exploreCountryPickerOpen}}
                  onPress={()=>{setExploreCountryPickerOpen(value=>!value);setExploreCountryQuery('');setExploreCountryLimit(12);}}
                  style={[s.exploreCountryButton,!!effectiveExploreCountry&&s.categoryChipActive]}>
                  <Text numberOfLines={1} style={[s.categoryChipText,!!effectiveExploreCountry&&s.categoryChipTextActive]}>{selectedExploreCountry?.label??'All countries'} {exploreCountryPickerOpen?'▴':'▾'}</Text>
                </TouchableOpacity>
              </View>
              {(!!exploreCityQuery||!!effectiveExploreCountry)&&<TouchableOpacity accessibilityRole="button" onPress={resetExploreDestinations} style={{alignSelf:'flex-end',paddingVertical:6}}><Text style={s.seeAll}>Clear destination filters</Text></TouchableOpacity>}
              {exploreCountryPickerOpen&&<View style={s.exploreCountryPanel}>
                <TextInput style={[s.input,{marginTop:0}]} value={exploreCountryQuery} onChangeText={value=>{setExploreCountryQuery(value);setExploreCountryLimit(12);}}
                  placeholder="Find a country" placeholderTextColor="#969991" accessibilityLabel="Search countries" autoCorrect={false} maxLength={100}/>
                <View style={s.myListChipRow}>
                  <TouchableOpacity accessibilityRole="button" accessibilityState={{selected:effectiveExploreCountry===null}}
                    style={[s.myListChip,effectiveExploreCountry===null&&s.myListChipActive]} onPress={()=>selectExploreCountry(null)}>
                    <Text style={[s.myListChipText,effectiveExploreCountry===null&&s.myListChipTextActive]}>All countries</Text>
                  </TouchableOpacity>
                  {matchingExploreCountries.slice(0,exploreCountryLimit).map(country=><TouchableOpacity key={country.key} accessibilityRole="button"
                    accessibilityState={{selected:effectiveExploreCountry===country.key}} onPress={()=>selectExploreCountry(country.key)}
                    style={[s.myListChip,effectiveExploreCountry===country.key&&s.myListChipActive]}>
                    <Text style={[s.myListChipText,effectiveExploreCountry===country.key&&s.myListChipTextActive]}>{country.label}</Text>
                  </TouchableOpacity>)}
                </View>
                {matchingExploreCountries.length===0&&<Text style={s.sub}>{catalogueLoading?'Loading countries…':'No matching countries.'}</Text>}
                {matchingExploreCountries.length>exploreCountryLimit&&<TouchableOpacity accessibilityRole="button" onPress={()=>setExploreCountryLimit(limit=>limit+12)} style={{alignSelf:'flex-start',paddingVertical:8}}>
                  <Text style={s.seeAll}>Show more countries ({matchingExploreCountries.length-exploreCountryLimit} remaining)</Text>
                </TouchableOpacity>}
              </View>}
            </View>
            {!catalogueLoading&&!catalogueError&&!!regionLoadError&&<View style={s.exploreRegionStatus}>
              <Text style={[s.sub,{flex:1}]}>{regionLoadError}</Text>
              <TouchableOpacity accessibilityRole="button" onPress={()=>setCatalogueRefresh(value=>value+1)} style={{paddingVertical:8,paddingHorizontal:4}}><Text style={s.seeAll}>Retry</Text></TouchableOpacity>
            </View>}
            {!catalogueLoading&&!catalogueError&&!regionLoadError&&!effectiveExploreCountry&&catalogueRegions.some(region=>cities.some(city=>city.country===region.country))&&<Text style={[s.sub,{marginBottom:12}]}>Choose a country to browse its regions.</Text>}
            {!catalogueLoading&&!catalogueError&&!regionLoadError&&exploreRegions.length>0&&<View style={s.exploreRegionPanel}>
              <View style={s.exploreRegionHeader}>
                <View style={{flex:1}}>
                  <Text style={s.exploreRegionHeading}>Explore {selectedExploreCountry?.label}</Text>
                  <Text style={s.sub}>Browse by region</Text>
                </View>
                <TouchableOpacity accessibilityRole="button" accessibilityState={{selected:effectiveExploreRegion===null}}
                  onPress={()=>setExploreRegion(null)} style={[s.categoryChip,effectiveExploreRegion===null&&s.categoryChipActive]}>
                  <Text style={[s.categoryChipText,effectiveExploreRegion===null&&s.categoryChipTextActive]}>All cities</Text>
                </TouchableOpacity>
              </View>
              <View style={s.exploreRegionGrid}>
                {exploreRegions.slice(0,exploreRegionLimit).map(region=>{
                  const selected=effectiveExploreRegion===region.key;
                  return <TouchableOpacity key={region.key} accessibilityRole="button" accessibilityState={{selected}}
                    onPress={()=>setExploreRegion(region.key)} activeOpacity={0.82} style={[s.exploreRegionCard,selected&&s.exploreRegionCardActive]}>
                    {!!region.kind&&<Text style={[s.exploreRegionKind,selected&&s.exploreRegionKindActive]}>{region.kind}</Text>}
                    <Text style={[s.exploreRegionName,selected&&s.exploreRegionNameActive]}>{region.label}</Text>
                    <Text style={[s.exploreRegionMeta,selected&&s.exploreRegionMetaActive]}>{region.cityCount} {region.cityCount===1?'city':'cities'} · {region.officialCount} official {region.officialCount===1?'experience':'experiences'}</Text>
                  </TouchableOpacity>;
                })}
              </View>
              {exploreRegions.length>exploreRegionLimit&&<TouchableOpacity accessibilityRole="button" onPress={()=>setExploreRegionLimit(limit=>limit+EXPLORE_REGION_PAGE_SIZE)} style={{alignSelf:'flex-start',paddingVertical:8}}>
                <Text style={s.seeAll}>Show more regions ({exploreRegions.length-exploreRegionLimit} remaining)</Text>
              </TouchableOpacity>}
            </View>}
            {catalogueError?<Text style={s.catalogueError}>Could not load destinations: {catalogueError}</Text>:
            !catalogueLoading&&matchingExploreCities.length===0?<View style={s.profileEmptyCard}>
              <Text style={s.profileCopy}>{cities.length===0?'No cities have been added yet.':selectedExploreRegion?.cityCount===0?'No cities have been added to '+selectedExploreRegion.label+' yet.':'No cities match these filters.'}</Text>
              {cities.length>0&&<TouchableOpacity accessibilityRole="button" onPress={resetExploreDestinations} style={{paddingVertical:10}}><Text style={s.seeAll}>Show all destinations</Text></TouchableOpacity>}
            </View>:<ScrollView key={'destinations:'+exploreCityQuery+':'+(effectiveExploreCountry??'')+':'+(effectiveExploreRegion??'')} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.cityRow}>
              {catalogueLoading && cities.length === 0 ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Loading cities…</Text></View> : matchingExploreCities.map((city) => {
                const visual = cityVisuals[city.slug] || { icon: '📍', color: '#EEEAE3' };
                const visited = visitedCityIds.has(city.id);
                const earned=cityAchievementMap.has(city.id);
                const catalogueReady=!catalogueLoading&&!catalogueError;
                const extraCount=catalogueReady?offGridCounts.get(city.id)??0:0;
                const official=officialCityItems(allActivities,city.id);
                const preview=catalogueReady?official[0]:undefined;
                const progress=catalogueReady&&savedListReady&&!listsLoading&&!listsError?officialCityProgress(allActivities,city.id,collectionCompletedIds):null;
                return <View key={city.id} style={[s.city,{backgroundColor:visual.color}]}>
                  <TouchableOpacity activeOpacity={0.88} onPress={() => openCity(city,'Explore')} accessibilityRole="button" accessibilityLabel={`Explore ${city.name}`}>
                    <View style={s.cityArtwork}>
                      <View style={s.cityArtworkOrb} />
                      <Text style={s.cityIcon}>{visual.icon}</Text>
                      {(earned||visited)&&<View style={[s.cityExplorePill,s.cityVisitedPill]}><Text style={[s.cityExplorePillText,s.cityVisitedPillText]}>{earned?'✓ ACHIEVEMENT EARNED':'✓ VISITED'}</Text></View>}
                    </View>
                    <View style={s.cityInfo}>
                      <Text style={s.cityName} numberOfLines={1}>{city.name}</Text>
                      <Text style={s.cityCountry} numberOfLines={2}>{city.regionName?city.regionName+' · ':''}{city.country}</Text>
                      <Text style={s.exploreCityCount}>{catalogueReady?city.activityCount+' official '+(city.activityCount===1?'experience':'experiences'):'Loading checklist…'}{extraCount>0?' · '+extraCount+' off-grid':''}</Text>
                      <View style={s.exploreCityPreview}>
                        {preview?<><Text style={s.exploreCityPreviewLabel}>ON THE LIST</Text><Text numberOfLines={2} style={s.exploreCityPreviewTitle}>{preview.title}</Text></>:
                          <Text style={s.exploreCityPreviewTitle}>{catalogueReady?'New experiences are on the way.':'Loading experiences…'}</Text>}
                      </View>
                      {progress&&progress.total>0&&<View style={s.exploreCityProgress}>
                        <Text style={s.exploreCityProgressText}>{progress.done} of {progress.total} completed</Text>
                        <View style={s.exploreCityTrack}><View style={[s.exploreCityFill,{width:`${progress.percent}%`}]}/></View>
                      </View>}
                      <View style={s.cityMeta}><Text style={s.cityCount}>Explore the city</Text><Text style={s.cityArrow}>↗</Text></View>
                    </View>
                  </TouchableOpacity>
                  <View style={s.cityBucketOverlay}>{renderCityBucket(city)}</View>
                  {renderCityError(city)}
                </View>;
              })}
            </ScrollView>}
            {(() => {
              const alleyPicks: Activity[] = [];
              const remainingPicks = [...publishedActivities];
              while (alleyPicks.length < 8 && remainingPicks.length > 0) {
                let nextPick = remainingPicks.findIndex((activity) =>
                  !alleyPicks.some((picked) => picked.cityId === activity.cityId) &&
                  !alleyPicks.some((picked) => picked.category === activity.category)
                );
                if (nextPick < 0) {
                  nextPick = remainingPicks.findIndex((activity) =>
                    !alleyPicks.some((picked) => picked.cityId === activity.cityId)
                  );
                }
                if (nextPick < 0) nextPick = 0;
                alleyPicks.push(remainingPicks.splice(nextPick, 1)[0]);
              }
              const visibleActivities=matchingExploreInterests.slice(0,exploreInterestLimit);
              const activityEmoji = (category: string | null) => category === 'Food & Drink' ? '🍜' : category === 'Culture' ? '🏛️' : category === 'Outdoors' ? '🌿' : category === 'Adventure' ? '🧗' : '🌇';
              const alleyCardWidth = exploreCardWidth;
              return <>
                <View style={isWideExplore ? s.exploreSectionsRow : undefined}>
                <View style={[s.alleyHeader, isWideExplore && { width: explorePanelWidth }]}>
                  <View style={s.featuredTopline}><Text style={s.featuredEyebrow}>PERSONALISED DISCOVERY</Text></View>
                  <Text style={s.alleyTitle}>Up Your Alley</Text>
                  <Text style={s.alleySubtitle}>A fresh idea for wherever your next story takes you.</Text>
                  {catalogueLoading ? <View style={s.catalogueStatus}><ActivityIndicator color="#F5D8C7" /><Text style={[s.sub,{color:'#D8DED8'}]}>Finding ideas…</Text></View> : alleyPicks.length === 0 ? <Text style={[s.alleySubtitle,{marginTop:18}]}>Fresh ideas are on their way. Check back soon.</Text> : <>
                    <View {...alleyPanResponder.panHandlers}>
                    <ScrollView ref={alleyScrollRef} horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false} contentContainerStyle={s.alleyPager} pointerEvents="auto">
                      {alleyPicks.map((activity) => <View key={activity.id} style={[s.alleyPage,{width:alleyCardWidth}]}>
                        <View style={s.alleyCard}>
                          <View style={s.alleyCardTop}><Text style={s.alleyCardNumber}>{activity.cityName.toUpperCase()}</Text><Text style={s.alleyCardEmoji}>{activityEmoji(activity.category)}</Text></View>
                          <Text style={s.alleyCardCategory}>{(activity.category || 'EXPERIENCE').toUpperCase()}</Text>
                          <Text style={s.alleyCardTitle} numberOfLines={3}>{activity.title}</Text>
                          <Text style={s.alleyCardLocation}>{activity.cityName} · {activity.country}</Text>
                          {renderPublicRatingSummary(activity)}
                          <View style={s.alleyCardBottom}>
                            <Text style={s.alleyCardHint}>{activity.estimated_minutes?activity.estimated_minutes+' min':'Flexible timing'}</Text>
                            <TouchableOpacity activeOpacity={0.75} onPress={() => { setActivityCityReturnId(null); setActivityCollectionReturnId(null); setSelectedActivity(activity); setSaveMessage(''); setScreen('activity'); }}>
                              <Text style={s.alleyCardLink}>See more  →</Text>
                            </TouchableOpacity>
                            {renderBucketButton(activity)}
                          </View>
                          {renderBucketError(activity)}
                        </View>
                      </View>)}
                    </ScrollView>
                    </View>
                    <View style={s.alleyPagerFooter}>
                      <View style={s.alleyDots}>{alleyPicks.map((activity,index)=><View key={activity.id} style={[s.alleyDot,index===alleyIndex&&s.alleyDotActive]}/>)}</View>
                      <Text style={s.alleyCounter}>{Math.min(alleyIndex + 1, alleyPicks.length)} / {alleyPicks.length}</Text>
                    </View>
                  </>}
                </View>
                <View style={[s.alleyHeader, isWideExplore && { width: explorePanelWidth }]}>
                  <View style={s.featuredTopline}><Text style={s.featuredEyebrow}>LOCAL EVENTS</Text></View>
                  <Text style={s.alleyTitle}>In Your Area</Text>
                  <Text style={s.alleySubtitle}>Find something exciting happening around you.</Text>
                  <View style={s.areaPreviewNotice}><Text style={s.areaPreviewNoticeText}>PREVIEW · EXAMPLE EVENTS</Text><Text style={s.areaPreviewBody}>These sample listings show how local events could appear. They are not live events.</Text></View>
                  <View {...areaPanResponder.panHandlers}>
                  <ScrollView ref={areaScrollRef} horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false} contentContainerStyle={s.alleyPager} pointerEvents="auto">
                    <View style={[s.alleyPage,{width:exploreCardWidth}]}>
                      <View style={s.alleyCard}>
                        <View style={s.alleyCardTop}><Text style={s.alleyCardNumber}>LOCAL EVENT 01</Text><Text style={s.alleyCardEmoji}>🎵</Text></View>
                        <Text style={s.alleyCardCategory}>MUSIC & CONCERTS</Text>
                        <Text style={s.alleyCardTitle}>Summer Sounds Live</Text>
                        <Text style={s.alleyCardLocation}>Example date · Sample venue</Text>
                        <View style={s.alleyCardBottom}><Text style={s.alleyCardHint}>Discover live music nearby</Text><Text style={s.alleyCardLink}>Coming soon</Text></View>
                      </View>
                    </View>
                    <View style={[s.alleyPage,{width:exploreCardWidth}]}>
                      <View style={s.alleyCard}>
                        <View style={s.alleyCardTop}><Text style={s.alleyCardNumber}>LOCAL EVENT 02</Text><Text style={s.alleyCardEmoji}>🎪</Text></View>
                        <Text style={s.alleyCardCategory}>COMMUNITY</Text>
                        <Text style={s.alleyCardTitle}>Riverside Community Market</Text>
                        <Text style={s.alleyCardLocation}>Example date · Sample venue</Text>
                        <View style={s.alleyCardBottom}><Text style={s.alleyCardHint}>Find local gatherings and markets</Text><Text style={s.alleyCardLink}>Coming soon</Text></View>
                      </View>
                    </View>
                    <View style={[s.alleyPage,{width:exploreCardWidth}]}>
                      <View style={s.alleyCard}>
                        <View style={s.alleyCardTop}><Text style={s.alleyCardNumber}>LOCAL EVENT 03</Text><Text style={s.alleyCardEmoji}>🏟️</Text></View>
                        <Text style={s.alleyCardCategory}>SPORTS & GAMES</Text>
                        <Text style={s.alleyCardTitle}>City FC Matchday</Text>
                        <Text style={s.alleyCardLocation}>Example date · Sample stadium</Text>
                        <View style={s.alleyCardBottom}><Text style={s.alleyCardHint}>Catch the excitement live</Text><Text style={s.alleyCardLink}>Coming soon</Text></View>
                      </View>
                    </View>
                  </ScrollView>
                  </View>
                  <View style={s.alleyPagerFooter}>
                    <View style={s.alleyDots}>{[0,1,2].map((index)=><View key={index} style={[s.alleyDot,index===areaIndex&&s.alleyDotActive]}/>)}</View>
                    <Text style={s.alleyCounter}>{areaIndex+1} / 3</Text>
                  </View>
                </View>
                </View>
                {renderCollectionSection('Explore')}
                <View style={s.heading}><View><Text style={s.sectionTitle}>Explore by interest</Text><Text style={s.sub}>Discover published experiences across all destinations</Text></View></View>
                <View style={s.exploreInterestRow}>
                  {exploreInterestChoices.map(choice=><TouchableOpacity key={choice.key===null?'all':'interest:'+choice.key} accessibilityRole="button"
                    accessibilityState={{selected:activeExploreInterest.key===choice.key}} onPress={()=>{setExploreCategory(choice.key);setExploreInterestLimit(EXPLORE_INTEREST_PAGE_SIZE);}}
                    style={[s.categoryChip,activeExploreInterest.key===choice.key&&s.categoryChipActive]}>
                    <Text style={[s.categoryChipText,activeExploreInterest.key===choice.key&&s.categoryChipTextActive]}>{choice.icon} {choice.label}</Text>
                  </TouchableOpacity>)}
                </View>
                <View style={[s.heading,{marginTop:16}]}><View style={{flex:1}}>
                  <Text style={s.sectionTitle}>{activeExploreInterest.key===null?'Worth the detour':activeExploreInterest.label}</Text>
                  {!catalogueLoading&&!catalogueError&&<Text style={s.sub} accessibilityLiveRegion="polite">{visibleActivities.length===matchingExploreInterests.length?matchingExploreInterests.length:'Showing '+visibleActivities.length+' of '+matchingExploreInterests.length} {matchingExploreInterests.length===1?'experience':'experiences'}</Text>}
                </View></View>
                {catalogueLoading ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Loading experiences…</Text></View> : catalogueError ? <Text style={s.catalogueError}>We couldn’t load the catalogue: {catalogueError}</Text> : visibleActivities.length === 0 ? <View style={s.profileEmptyCard}><Text style={s.profileCopy}>No experiences in this category just yet. Try another interest.</Text></View> : visibleActivities.map((activity) =>
                  <View key={activity.id}>
                    <View style={s.activity}>
                      <TouchableOpacity activeOpacity={0.86} style={s.activityDetailLink} onPress={() => { setActivityCityReturnId(null); setActivityCollectionReturnId(null); setSelectedActivity(activity); setSaveMessage(''); setScreen('activity'); }}>
                        <View style={s.activityIcon}><Text style={{fontSize:26}}>{activity.category === 'Food & Drink' ? '🍜' : activity.category === 'Culture' ? '🏛️' : activity.category === 'Outdoors' ? '🌳' : activity.category === 'Adventure' ? '🧗' : '🌇'}</Text></View>
                        <View style={s.activityInfo}><Text style={s.tag}>{(activity.category || 'EXPERIENCE').toUpperCase()}</Text><Text style={s.activityTitle}>{activity.title}</Text><Text style={s.activityLocation}>{activity.cityName} · {activity.country}</Text>{renderPublicRatingSummary(activity)}</View>
                        <View style={s.activityArrow}><Text style={s.activityArrowText}>↗</Text></View>
                      </TouchableOpacity>
                      {renderBucketButton(activity)}
                    </View>
                    {renderBucketError(activity)}
                  </View>
                )}
                {!catalogueLoading&&!catalogueError&&matchingExploreInterests.length>visibleActivities.length&&
                  <TouchableOpacity accessibilityRole="button" style={[s.secondaryButton,{alignSelf:'center',marginTop:12}]} onPress={()=>setExploreInterestLimit(limit=>limit+EXPLORE_INTEREST_PAGE_SIZE)}>
                    <Text style={s.secondaryButtonText}>Show more experiences ({matchingExploreInterests.length-visibleActivities.length} remaining)</Text>
                  </TouchableOpacity>}
              </>;
            })()}
            <Text style={s.footer}>Your journey. Your list. Your stories.</Text>
          </> : tab === 'Community' ? <View style={{paddingTop:8,width:'100%',maxWidth:1010,alignSelf:'center'}}>
            <CommunityMasthead section={communitySection} onSection={setCommunitySection} followers={followerCount} following={followingCount}/>
            <View style={{width:'100%',maxWidth:790,alignSelf:'center'}}>
              {communitySection==='stories'?<>
                <View style={{backgroundColor:'#FFF',borderRadius:18,borderWidth:1,borderColor:'#E6E1D8',padding:15,marginBottom:23}}>
                  <TouchableOpacity accessibilityRole="button" accessibilityState={{expanded:communityComposerOpen}} disabled={creatingCommunityPost||choosingCommunityPhoto} onPress={()=>{setCommunityComposerOpen(open=>!open);setCommunityComposerNotice('');}}
                    style={{flexDirection:'row',alignItems:'center',gap:12}}>
                    <View style={{width:44,height:44,borderRadius:22,backgroundColor:'#F5E4D8',alignItems:'center',justifyContent:'center'}}><Text style={{fontSize:25,color:'#A45F48',fontWeight:'700'}}>{communityComposerOpen?'−':'+'}</Text></View>
                    <View style={{flex:1,minWidth:0}}>
                      <Text style={{fontSize:17,fontWeight:'800',color:'#263B35'}}>{communityComposerOpen?'Share an adventure':newCommunityPostBody.trim()||newCommunityPostTitle.trim()||generalCommunityPhoto?'Continue your draft':'Share an adventure'}</Text>
                      <Text style={{fontSize:13,lineHeight:18,color:'#68736F',marginTop:3}}>{communityComposerOpen?'Close to keep your draft for later.':'A story, photo or discovery worth passing along.'}</Text>
                    </View>
                    <Text style={{color:'#397454',fontSize:13,fontWeight:'800'}}>{communityComposerOpen?'Close':'Write'}</Text>
                  </TouchableOpacity>
                  {!!communityComposerNotice&&<Text style={[s.successMessage,{marginTop:10}]} accessibilityRole="alert">{communityComposerNotice}</Text>}
                  {communityComposerOpen&&<View style={{backgroundColor:'#FFF',borderRadius:18,padding:15,marginTop:10,borderWidth:1,borderColor:'#EAE6DE'}}>
                <Text style={{color:'#898C85',fontSize:11,fontWeight:'900',letterSpacing:1.2}}>WHAT ARE YOU SHARING?</Text>
                <View style={{flexDirection:'row',flexWrap:'wrap',gap:7,marginTop:10}}>
                  {([
                    ['travel_story','My adventure'],
                    ['completed_experience',"I've done this"],
                    ['upcoming_adventure','On my list'],
                    ['discovery','My discovery'],
                    ['recommendation','A recommendation'],
                    ['inspired_by','Inspired by'],
                  ] as [CommunityPost['postType'],string][]).map(([value,label]) => <TouchableOpacity key={value} disabled={creatingCommunityPost} onPress={() => setNewCommunityPostType(value)} style={{paddingHorizontal:10,paddingVertical:8,borderRadius:18,backgroundColor:newCommunityPostType===value?'#263B35':'#F4F1EB',borderWidth:1,borderColor:newCommunityPostType===value?'#263B35':'#EAE6DE'}}>
                    <Text style={{fontSize:12,fontWeight:'700',color:newCommunityPostType===value?'#FFF9F1':'#656A62'}}>{label}</Text>
                  </TouchableOpacity>)}
                </View>
                <TextInput style={[s.input,{marginTop:13}]} value={newCommunityPostTitle} editable={!creatingCommunityPost} onChangeText={setNewCommunityPostTitle} placeholder="Give your post a title (optional)" placeholderTextColor="#969991" maxLength={100} />
                <TextInput style={[s.input,{minHeight:104,textAlignVertical:'top',marginTop:9}]} value={newCommunityPostBody} editable={!creatingCommunityPost} onChangeText={setNewCommunityPostBody} placeholder="What's the story? Share the experience, the feeling or the tip…" placeholderTextColor="#969991" multiline maxLength={3000} />
                {renderCommunityPhotoPicker(generalCommunityPhoto, creatingCommunityPost, () => void chooseCommunityPhoto(), () => {setNewCommunityPostPhoto(null);setCommunityComposerError('');})}
                <Text style={{color:'#898C85',fontSize:11,marginTop:12}}>WHO CAN SEE THIS?</Text>
                <View style={{flexDirection:'row',gap:7,marginTop:8}}>
                  {(['public','followers','private'] as const).map((value) => <TouchableOpacity key={value} disabled={creatingCommunityPost} onPress={() => setNewCommunityPostVisibility(value)} style={{flex:1,alignItems:'center',paddingVertical:9,borderRadius:10,backgroundColor:newCommunityPostVisibility===value?'#E8F0EC':'#F7F5F0',borderWidth:1,borderColor:newCommunityPostVisibility===value?'#9BB7A8':'#EAE6DE'}}>
                    <Text style={{fontSize:12,fontWeight:'800',color:'#42584D'}}>{value==='public'?'Everyone':value==='followers'?'Followers':'Only me'}</Text>
                  </TouchableOpacity>)}
                </View>
                {!!communityComposerError && <Text style={s.catalogueError} accessibilityRole="alert">{communityComposerError}</Text>}
                <TouchableOpacity onPress={() => void createCommunityPost()} disabled={!newCommunityPostBody.trim() || creatingCommunityPost || choosingCommunityPhoto} style={{backgroundColor:'#C96E4F',borderRadius:12,paddingVertical:13,alignItems:'center',marginTop:13,opacity:!newCommunityPostBody.trim()||creatingCommunityPost||choosingCommunityPhoto?0.55:1}}>
                  <Text style={{color:'#FFF9F1',fontSize:14,fontWeight:'900'}}>{creatingCommunityPost?'Publishing…':newCommunityPostVisibility==='private'?'Save privately':'Share adventure'}</Text>
                </TouchableOpacity>
              </View>}
                </View>
                <Text style={{color:'#263B35',fontSize:23,fontWeight:'900',marginBottom:4}}>From your community</Text>
                <Text style={[s.sub,{fontSize:13,marginBottom:14}]}>Latest stories from explorers.</Text>
                {renderSavedListError()}
                {communityFeedReady&&renderFeedLinkError()}
                {feedLoading||!communityFeedReady ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Loading community posts…</Text></View> : feedError ? <View style={s.catalogueStatus}><Text style={s.catalogueError}>{feedError}</Text><TouchableOpacity onPress={()=>setCommunityFeedRefresh(v=>v+1)}><Text style={s.seeAll}>Try again</Text></TouchableOpacity></View> : visibleCommunityFeed.length===0 ? <View style={s.profileEmptyCard}>
                  <Text style={s.profileEmptyTitle}>Your feed is ready for its first story</Text><Text style={s.profileCopy}>Share an adventure or follow explorers to discover their stories.</Text>
                  <TouchableOpacity style={[s.secondaryButton,{alignSelf:'center',marginTop:12}]} onPress={()=>setCommunitySection('explorers')}><Text style={s.secondaryButtonText}>Find explorers</Text></TouchableOpacity>
                </View> : visibleCommunityFeed.map(post=><CommunityStoryCard key={currentUserId+':'+post.id}
                  authorName={post.authorName} avatarUrl={post.avatarUrl} createdAt={post.createdAt} visibility={post.visibility}
                  imageUrl={post.imageUrl} title={post.title!==earnedPostDisplayContext(post)?.activityTitle?post.title:null} body={post.body}
                  heading={renderEarnedPostHeading(post,true)}
                  onAuthor={()=>{if(post.authorId===currentUserId){setViewedProfileId(null);setViewedProfile(null);setTab('Profile');setScreen('home');}else{setViewedProfileId(post.authorId);setViewedProfile(null);setViewedProfileMemories([]);setTab('Community');}}}
                  onEdit={post.authorId===currentUserId?()=>startEditingCommunityPost(post):undefined}
                  onDelete={post.authorId===currentUserId?()=>setCommunityDeleteConfirmation({type:'post',post}):undefined}
                  editingContent={editingCommunityPostId===post.id?<View>
                      <TextInput value={communityPostEditTitle} onChangeText={setCommunityPostEditTitle} placeholder="Post title (optional)" placeholderTextColor="#969991" maxLength={100} style={[s.input,{marginTop:7,fontSize:14}]} />
                      <TextInput value={communityPostEditBody} onChangeText={setCommunityPostEditBody} placeholder="Share your story…" placeholderTextColor="#969991" multiline maxLength={3000} style={[s.input,{minHeight:105,textAlignVertical:'top',marginTop:7,fontSize:14}]} />
                      {!!communityEditError && <Text style={s.catalogueError}>{communityEditError}</Text>}
                      <View style={{flexDirection:'row',gap:8,marginTop:8}}>
                        <TouchableOpacity onPress={() => void saveCommunityPost(post)} disabled={!communityPostEditBody.trim()||communityPostEditBusy} style={{backgroundColor:'#263B35',borderRadius:9,paddingVertical:9,paddingHorizontal:13,opacity:!communityPostEditBody.trim()||communityPostEditBusy?0.5:1}}><Text style={{fontSize:12,fontWeight:'900',color:'#FFF9F1'}}>{communityPostEditBusy?'Saving…':'Save'}</Text></TouchableOpacity>
                        <TouchableOpacity onPress={() => {setEditingCommunityPostId(null);setCommunityEditError('');}} style={{paddingVertical:9,paddingHorizontal:10}}><Text style={{fontSize:12,fontWeight:'800',color:'#8A7568'}}>Cancel</Text></TouchableOpacity>
                      </View>
                  </View>:null}>
                {renderLinkedCatalogueExperience(post)}
                <View style={{flexDirection:'row',alignItems:'center',gap:22,borderTopWidth:1,borderTopColor:'#F0EDE7',marginTop:13,paddingTop:10}}>
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel={post.likedByMe?'Unlike post':'Like post'} onPress={() => void toggleCommunityPostLike(post)} disabled={communityLikeBusyId === post.id} style={{flexDirection:'row',alignItems:'center',gap:6,paddingVertical:10}}>
                    <Text style={{fontSize:16,color:post.likedByMe?'#C96E4F':'#7A8179'}}>{post.likedByMe?'♥':'♡'}</Text>
                    <Text style={{fontSize:12,fontWeight:'800',color:post.likedByMe?'#C96E4F':'#68736F'}}>{communityLikeBusyId===post.id?'…':post.likesCount===1?'1 like':`${post.likesCount} likes`}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button" accessibilityState={{expanded:expandedCommentsPostId===post.id}} onPress={() => void toggleCommunityComments(post.id)} style={{flexDirection:'row',alignItems:'center',gap:6,paddingVertical:10}}>
                    <Text style={{fontSize:14,color:expandedCommentsPostId===post.id?'#C96E4F':'#7A8179'}}>▢</Text>
                    <Text style={{fontSize:12,fontWeight:'800',color:expandedCommentsPostId===post.id?'#C96E4F':'#68736F'}}>{expandedCommentsPostId===post.id?'Hide comments':post.commentsCount===1?'1 comment':`${post.commentsCount} comments`}</Text>
                  </TouchableOpacity>
                </View>
                {expandedCommentsPostId===post.id && <View style={{backgroundColor:'#F8F7F3',borderRadius:12,padding:11,marginTop:8}}>
                  {communityCommentsLoading===post.id ? <ActivityIndicator color="#C96E4F" /> : (communityComments[post.id] || []).length===0 ? <Text style={{fontSize:12,color:'#7A8179',marginBottom:9}}>Be the first to leave a comment.</Text> : (communityComments[post.id] || []).map((comment) => <View key={comment.id} style={{marginBottom:10}}>
                    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8}}><Text style={{fontSize:12,fontWeight:'900',color:'#263B35',flex:1}}>{comment.authorName}</Text><Text style={{fontSize:10,color:'#898C85'}}>{new Date(comment.createdAt).toLocaleString()}</Text></View>
                    {editingCommunityCommentId===comment.id ? <>
                      <TextInput value={communityCommentEditDraft} onChangeText={setCommunityCommentEditDraft} multiline maxLength={1000} style={[s.input,{minHeight:65,textAlignVertical:'top',marginTop:5,marginBottom:5,fontSize:13}]} />
                      {!!communityEditError && <Text style={s.catalogueError}>{communityEditError}</Text>}
                      <View style={{flexDirection:'row',gap:8}}>
                        <TouchableOpacity onPress={() => void saveCommunityComment(post.id,comment)} disabled={!communityCommentEditDraft.trim()||communityCommentEditBusy} style={{backgroundColor:'#263B35',borderRadius:8,paddingVertical:7,paddingHorizontal:11,opacity:!communityCommentEditDraft.trim()||communityCommentEditBusy?0.5:1}}><Text style={{fontSize:11,fontWeight:'900',color:'#FFF9F1'}}>{communityCommentEditBusy?'Saving…':'Save'}</Text></TouchableOpacity>
                        <TouchableOpacity onPress={() => {setEditingCommunityCommentId(null);setCommunityCommentEditDraft('');setCommunityEditError('');}} style={{paddingVertical:7,paddingHorizontal:8}}><Text style={{fontSize:11,fontWeight:'800',color:'#8A7568'}}>Cancel</Text></TouchableOpacity>
                      </View>
                    </> : <>
                      <Text style={{fontSize:13,lineHeight:20,color:comment.deletedAt?'#898C85':'#555A53',marginTop:3,fontStyle:comment.deletedAt?'italic':'normal'}}>{comment.deletedAt?'Comment deleted':comment.body}</Text>
                      {!comment.deletedAt && new Date(comment.updatedAt).getTime() > new Date(comment.createdAt).getTime() + 1000 && <Text style={{fontSize:10,color:'#969991',marginTop:3}}>Edited · {new Date(comment.updatedAt).toLocaleString()}</Text>}
                      {!comment.deletedAt && comment.authorId===session?.user?.id && <TouchableOpacity onPress={() => startEditingCommunityComment(comment)} style={{alignSelf:'flex-start',paddingVertical:5}}><Text style={{fontSize:11,fontWeight:'800',color:'#39758A'}}>Edit</Text></TouchableOpacity>}
                      {!comment.deletedAt && (comment.authorId===session?.user?.id || post.authorId===session?.user?.id) && <TouchableOpacity onPress={() => setCommunityDeleteConfirmation({type:'comment',postId:post.id,commentId:comment.id})} style={{alignSelf:'flex-start',paddingVertical:5}}><Text style={{fontSize:11,fontWeight:'800',color:'#A45F48'}}>Delete</Text></TouchableOpacity>}
                    </>}
                  </View>)}
                  <View style={{flexDirection:'row',alignItems:'center',gap:7,marginTop:4}}>
                    <TextInput value={communityCommentDraft} onChangeText={setCommunityCommentDraft} placeholder="Write a comment…" placeholderTextColor="#969991" maxLength={1000} style={[s.input,{flex:1,minHeight:39,paddingVertical:9,marginBottom:0,fontSize:13}]} />
                    <TouchableOpacity onPress={() => void submitCommunityComment(post.id)} disabled={!communityCommentDraft.trim() || communityCommentBusy} style={{backgroundColor:'#263B35',borderRadius:10,paddingHorizontal:12,paddingVertical:11,opacity:!communityCommentDraft.trim()||communityCommentBusy?0.5:1}}>
                      <Text style={{fontSize:12,fontWeight:'900',color:'#FFF9F1'}}>{communityCommentBusy?'…':'Send'}</Text>
                    </TouchableOpacity>
                  </View>
                </View>}
                </CommunityStoryCard>)}
              </>:<>
                <Text style={{fontSize:23,fontWeight:'900',color:'#263B35'}}>Meet the explorers</Text>
                <Text style={[s.sub,{fontSize:13,marginBottom:14}]}>Find public profiles and follow people who share your curiosity.</Text>
                <TextInput style={[s.input,{marginBottom:14,fontSize:14}]} value={communitySearch} onChangeText={setCommunitySearch} placeholder="Search by name or username" placeholderTextColor="#969991" autoCapitalize="none" autoCorrect={false} accessibilityLabel="Search public explorers" />
                {communityLoading||!communityDirectoryReady?<View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F"/><Text style={s.sub}>Finding explorers…</Text></View>:<>
                  {!!communityError&&<View style={s.catalogueStatus}><Text style={s.catalogueError}>{communityError}</Text><TouchableOpacity onPress={()=>setCommunityFeedRefresh(v=>v+1)}><Text style={s.seeAll}>Try again</Text></TouchableOpacity></View>}
                  {!communityError&&visibleExplorers.length===0?<View style={s.profileEmptyCard}><Text style={s.profileEmptyTitle}>{communitySearch.trim()?'No matching explorers':'No public explorers yet'}</Text><Text style={s.profileCopy}>{communitySearch.trim()?'Try another name or username.':'Invite a friend to make their profile public and find them here.'}</Text></View>:visibleExplorers.map(explorer=><View key={explorer.id} style={{flexDirection:'row',alignItems:'center',gap:12,borderWidth:1,borderColor:'#E6E1D8',backgroundColor:'#FFF',borderRadius:16,padding:14,marginBottom:10}}>
                    <TouchableOpacity accessibilityRole="button" style={{flexDirection:'row',flex:1,minWidth:0,gap:12,alignItems:'center'}} onPress={()=>{setViewedProfileId(explorer.id);setViewedProfile(null);setViewedProfileMemories([]);setTab('Community');}}>
                      {explorer.avatarUrl?<Image source={{uri:explorer.avatarUrl}} style={{width:49,height:49,borderRadius:25,backgroundColor:'#E4ECE6'}}/>:<View style={{width:49,height:49,borderRadius:25,backgroundColor:'#E4ECE6',alignItems:'center',justifyContent:'center'}}><Text style={{fontSize:20,fontWeight:'800',color:'#426858'}}>{(explorer.display_name||explorer.username||'E').slice(0,1).toUpperCase()}</Text></View>}
                      <View style={{flex:1,minWidth:0}}><Text style={{fontSize:16,fontWeight:'800',color:'#263B35'}}>{explorer.display_name||explorer.username||'Explorer'}</Text>
                        {!!explorer.username&&<Text style={{fontSize:12,color:'#68736F',marginTop:2}}>@{explorer.username}</Text>}
                        {!!explorer.bio&&<Text style={{fontSize:13,lineHeight:18,color:'#555A53',marginTop:4}} numberOfLines={3}>{explorer.bio}</Text>}
                      </View>
                    </TouchableOpacity>
                    <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled:communityBusyId!==null}} disabled={communityBusyId!==null} onPress={()=>void toggleFollow(explorer)} style={{backgroundColor:explorer.following?'#E8F0EC':'#263B35',borderRadius:12,paddingHorizontal:12,paddingVertical:12,opacity:communityBusyId===explorer.id?0.6:1}}>
                      <Text style={{fontSize:12,fontWeight:'800',color:explorer.following?'#426858':'#FFF9F1'}}>{communityBusyId===explorer.id?'…':explorer.following?'Following':'+ Follow'}</Text>
                    </TouchableOpacity>
                  </View>)}
                </>}
              </>}
            </View>
          </View> : tab === 'Profile' ? <View style={s.profilePage}>
            <View style={s.profileIdentityCard}>
              <TouchableOpacity style={s.profileAvatarButton} onPress={chooseProfilePhoto} disabled={uploadingAvatar}>
                <View style={s.profileAvatar}>
                  {profileAvatarUrl ? <Image source={{ uri: profileAvatarUrl }} style={s.profileAvatarImage} /> : <Text style={s.profileAvatarText}>✦</Text>}
                  {uploadingAvatar && <View style={s.avatarUploading}><ActivityIndicator color="#FFF9F1" /></View>}
                </View>
                <Text style={s.changePhotoText}>{uploadingAvatar ? 'Uploading…' : 'Change photo'}</Text>
              </TouchableOpacity>
              <View style={s.profileIdentityDetails}>
                {editingProfile ? <>
                  <Text style={s.profileEditLabel}>YOUR DISPLAY NAME</Text>
                  <TextInput style={s.profileInput} value={editProfileName} onChangeText={setEditProfileName} placeholder="Your display name" maxLength={40} />
                  <Text style={s.profileEditLabel}>YOUR UNIQUE USERNAME</Text>
                  <TextInput style={s.profileInput} value={editProfileUsername} onChangeText={(value) => setEditProfileUsername(value.toLowerCase().replace(/[^a-z0-9_.@]/g, ''))} placeholder="e.g. cityexplorer" autoCapitalize="none" autoCorrect={false} maxLength={21} />
                  <Text style={{color:'#898C85',fontSize:9,lineHeight:14,marginTop:-5,marginBottom:8}}>Your @username helps friends find you for shared travel plans. Use 3–20 letters, numbers, dots or underscores.</Text>
                  <Text style={s.profileEditLabel}>A LITTLE ABOUT YOU</Text>
                  <TextInput style={[s.profileInput, s.profileBioInput]} value={editProfileBio} onChangeText={setEditProfileBio} placeholder="A little about your adventures…" multiline maxLength={180} />
                  <View style={s.profileActions}>
                    <TouchableOpacity style={s.profileSaveButton} onPress={saveProfile} disabled={savingProfile}><Text style={s.profileSaveText}>{savingProfile ? 'Saving…' : 'Save changes'}</Text></TouchableOpacity>
                    <TouchableOpacity style={s.profileCancelButton} onPress={() => { setEditProfileName(profileName); setEditProfileUsername(profileUsername); setEditProfileBio(profileBio); setEditingProfile(false); setProfileMessage(''); }}><Text style={s.profileCancelText}>Cancel</Text></TouchableOpacity>
                  </View>
                </> : <>
                  <Text style={s.profileDisplayName}>{profileName || session.user.email || 'Traveller'}</Text>
                  {!!profileUsername && <Text style={s.profileEmail}>@{profileUsername}</Text>}
                  <Text style={s.profileEmail}>{session.user.email}</Text>
                  <Text style={s.profileBio}>{profileBio || 'Your next great story is waiting to be written.'}</Text>
                  <TouchableOpacity style={s.editProfileButton} onPress={() => { setEditProfileName(profileName); setEditProfileUsername(profileUsername); setEditProfileBio(profileBio); setEditingProfile(true); setProfileMessage(''); }}><Text style={s.editProfileText}>Edit profile  ↗</Text></TouchableOpacity>
                </>}
              </View>
              <View style={{flexDirection:'row', gap:10, marginBottom:12}}>
                <View style={[s.profileStatTile, {flex:1}]}><Text style={s.profileStatNumber}>{followerCount}</Text><Text style={s.profileStatLabel}>FOLLOWERS</Text></View>
                <View style={[s.profileStatTile, {flex:1}]}><Text style={s.profileStatNumber}>{followingCount}</Text><Text style={s.profileStatLabel}>FOLLOWING</Text></View>
              </View>
              <View style={s.profileStatsGrid}>
                <View style={s.profileStatTile}><Text style={s.profileStatNumber}>{profileProgressReady?completedCount:'—'}</Text><Text style={s.profileStatLabel}>EXPERIENCES</Text></View>
                <View style={s.profileStatTile}><Text style={s.profileStatNumber}>{new Set(completedActivities.map((item) => item.cityName)).size}</Text><Text style={s.profileStatLabel}>CITIES</Text></View>
                <View style={s.profileStatTile}><Text style={s.profileStatNumber}>{new Set(completedActivities.map((item) => item.country)).size}</Text><Text style={s.profileStatLabel}>COUNTRIES</Text></View>
                <View style={s.profileStatTile}><Text style={s.profileStatNumber}>{profileProgressReady?earnedBadges.length:'—'}</Text><Text style={s.profileStatLabel}>BADGES</Text></View>
              </View>
            </View>
            {!!profileMessage && <Text style={s.profileMessage}>{profileMessage}</Text>}
            <LittleTravellerCard points={profileProgressReady?totalPoints:null} loading={progressLoading||(!progressOwnerId&&!progressError)} onExplore={()=>{setTab('Explore');setScreen('home');}}/>

            <View style={s.profileCard}>
              <Text style={s.tag}>COMMUNITY VISIBILITY</Text>
              <Text style={s.profileCopy}>Your profile is private by default. Turn this on to let other explorers find and follow you. Your memories and wishlist remain private.</Text>
              <TouchableOpacity style={[s.profileSaveButton, {alignSelf:'flex-start', marginTop:12}]} onPress={toggleProfileVisibility}><Text style={s.profileSaveText}>{profilePublic ? '✓ Public profile · Tap to make private' : 'Make my profile public'}</Text></TouchableOpacity>
            </View>
            <View style={s.profileSection}>
              <View style={s.profileSectionHeading}><View><Text style={s.sectionTitle}>My Community Posts</Text><Text style={s.sub}>Your stories and conversations, in chronological order.</Text></View><Text style={s.profileSectionCount}>{visibleCommunityFeed.length} POSTS</Text></View>
              {renderSavedListError()}
              {renderFeedLinkError()}
              {feedLoading||!communityFeedReady ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Loading your posts…</Text></View> : feedError ? <Text style={s.catalogueError}>{feedError}</Text> : visibleCommunityFeed.length === 0 ? <View style={s.profileEmptyCard}><Text style={s.profileEmptyIcon}>✦</Text><Text style={s.profileEmptyTitle}>Your posts will live here</Text><Text style={s.profileCopy}>When you share something with the Community, you'll be able to manage it and follow the conversation here.</Text></View> : visibleCommunityFeed.map((post) => <View key={post.id} style={[s.profileCard,{padding:13,borderWidth:communityTargetPostId===post.id?2:1,borderColor:communityTargetPostId===post.id?'#C96E4F':'#EAE6DE'}]}>
                <View style={{flexDirection:'row',justifyContent:'flex-end',gap:14,marginBottom:4}}><TouchableOpacity onPress={() => startEditingCommunityPost(post)} style={{paddingVertical:3,paddingHorizontal:5}}><Text style={{fontSize:9,fontWeight:'800',color:'#39758A'}}>Edit post</Text></TouchableOpacity><TouchableOpacity onPress={() => setCommunityDeleteConfirmation({type:'post',post})} style={{paddingVertical:3,paddingHorizontal:5}}><Text style={{fontSize:9,fontWeight:'800',color:'#A45F48'}}>Delete post</Text></TouchableOpacity></View>
                <View style={{flexDirection:'row',alignItems:'center',gap:9,marginBottom:10}}>{post.avatarUrl ? <Image source={{uri:post.avatarUrl}} style={s.activityIcon} /> : <View style={s.activityIcon}><Text style={{fontSize:22}}>✦</Text></View>}<View style={{flex:1}}><Text style={s.activityTitle}>{post.authorName}</Text><Text style={s.profileEmail}>{new Date(post.createdAt).toLocaleString()} · {post.visibility==='private'?'Only me':post.visibility==='followers'?'Followers':'Public'}</Text></View></View>
                <View style={{flexDirection:'row',gap:12,alignItems:'flex-start'}}>{post.imageUrl ? <Image source={{uri:post.imageUrl}} style={{width:76,height:76,borderRadius:11,backgroundColor:'#EEEAE3'}} /> : <View style={{width:76,height:76,borderRadius:11,backgroundColor:'#EAF0EB',alignItems:'center',justifyContent:'center'}}><Text style={{fontSize:28}}>{post.postType==='upcoming_adventure'?'🧭':post.postType==='completed_experience'?'✦':post.postType==='recommendation'?'📍':post.postType==='discovery'?'🔎':post.postType==='inspired_by'?'✨':'🌍'}</Text></View>}<View style={{flex:1}}>{renderEarnedPostHeading(post)}
                  {editingCommunityPostId===post.id ? <><TextInput value={communityPostEditTitle} onChangeText={setCommunityPostEditTitle} placeholder="Post title (optional)" maxLength={100} style={[s.input,{marginTop:7,fontSize:11}]} /><TextInput value={communityPostEditBody} onChangeText={setCommunityPostEditBody} placeholder="Share your story…" multiline maxLength={3000} style={[s.input,{minHeight:90,textAlignVertical:'top',marginTop:7,fontSize:11}]} />{!!communityEditError && <Text style={s.catalogueError}>{communityEditError}</Text>}<View style={{flexDirection:'row',gap:8,marginTop:8}}><TouchableOpacity onPress={() => void saveCommunityPost(post)} disabled={!communityPostEditBody.trim()||communityPostEditBusy} style={{backgroundColor:'#263B35',borderRadius:9,paddingVertical:8,paddingHorizontal:12}}><Text style={{fontSize:9,fontWeight:'900',color:'#FFF9F1'}}>{communityPostEditBusy?'Saving…':'Save'}</Text></TouchableOpacity><TouchableOpacity onPress={() => {setEditingCommunityPostId(null);setCommunityEditError('');}}><Text style={{fontSize:9,fontWeight:'800',color:'#8A7568',padding:8}}>Cancel</Text></TouchableOpacity></View></> : <>{!!post.title && post.title!==earnedPostDisplayContext(post)?.activityTitle && <Text style={s.activityTitle}>{post.title}</Text>}<Text style={{color:'#555A53',fontSize:11,lineHeight:17,marginTop:5}}>{post.body}</Text></>}
                </View></View>
                {renderLinkedCatalogueExperience(post)}
                <View style={{flexDirection:'row',alignItems:'center',gap:18,borderTopWidth:1,borderTopColor:'#F0EDE7',marginTop:13,paddingTop:10}}>
                  <TouchableOpacity onPress={() => void toggleCommunityPostLike(post)} disabled={communityLikeBusyId===post.id} style={{flexDirection:'row',alignItems:'center',gap:6,paddingVertical:4}}><Text style={{fontSize:16,color:post.likedByMe?'#C96E4F':'#7A8179'}}>{post.likedByMe?'♥':'♡'}</Text><Text style={{fontSize:10,fontWeight:'800',color:post.likedByMe?'#C96E4F':'#68736F'}}>{communityLikeBusyId===post.id?'…':post.likesCount===1?'1 like':post.likesCount+' likes'}</Text></TouchableOpacity>
                  <TouchableOpacity onPress={() => void toggleCommunityComments(post.id)} style={{flexDirection:'row',alignItems:'center',gap:6,paddingVertical:4}}><Text style={{fontSize:14,color:expandedCommentsPostId===post.id?'#C96E4F':'#7A8179'}}>▢</Text><Text style={{fontSize:10,fontWeight:'800',color:expandedCommentsPostId===post.id?'#C96E4F':'#68736F'}}>{expandedCommentsPostId===post.id?'Hide comments':post.commentsCount===1?'1 comment':post.commentsCount+' comments'}</Text></TouchableOpacity>
                </View>
                {expandedCommentsPostId===post.id && <View style={{backgroundColor:'#F8F7F3',borderRadius:12,padding:11,marginTop:8}}>{communityCommentsLoading===post.id ? <ActivityIndicator color="#C96E4F" /> : (communityComments[post.id]||[]).length===0 ? <Text style={{fontSize:10,color:'#7A8179',marginBottom:9}}>Be the first to leave a comment.</Text> : (communityComments[post.id]||[]).map((comment)=><View key={comment.id} style={{marginBottom:10}}><View style={{flexDirection:'row',justifyContent:'space-between',gap:8}}><Text style={{fontSize:10,fontWeight:'900',color:'#263B35',flex:1}}>{comment.authorName}</Text><Text style={{fontSize:8,color:'#898C85'}}>{new Date(comment.createdAt).toLocaleString()}</Text></View>{editingCommunityCommentId===comment.id ? <><TextInput value={communityCommentEditDraft} onChangeText={setCommunityCommentEditDraft} multiline maxLength={1000} style={[s.input,{minHeight:65,textAlignVertical:'top',marginTop:5,marginBottom:5,fontSize:11}]} />{!!communityEditError && <Text style={s.catalogueError}>{communityEditError}</Text>}<View style={{flexDirection:'row',gap:8}}><TouchableOpacity onPress={() => void saveCommunityComment(post.id,comment)} disabled={!communityCommentEditDraft.trim()||communityCommentEditBusy} style={{backgroundColor:'#263B35',borderRadius:8,paddingVertical:7,paddingHorizontal:11,opacity:!communityCommentEditDraft.trim()||communityCommentEditBusy?0.5:1}}><Text style={{fontSize:9,fontWeight:'900',color:'#FFF9F1'}}>{communityCommentEditBusy?'Saving…':'Save'}</Text></TouchableOpacity><TouchableOpacity onPress={() => {setEditingCommunityCommentId(null);setCommunityCommentEditDraft('');setCommunityEditError('');}} style={{paddingVertical:7,paddingHorizontal:8}}><Text style={{fontSize:9,fontWeight:'800',color:'#8A7568'}}>Cancel</Text></TouchableOpacity></View></> : <><Text style={{fontSize:11,lineHeight:16,color:comment.deletedAt?'#898C85':'#555A53',marginTop:3,fontStyle:comment.deletedAt?'italic':'normal'}}>{comment.deletedAt?'Comment deleted':comment.body}</Text>{!comment.deletedAt && new Date(comment.updatedAt).getTime()>new Date(comment.createdAt).getTime()+1000 && <Text style={{fontSize:8,color:'#969991',marginTop:3}}>Edited · {new Date(comment.updatedAt).toLocaleString()}</Text>}</>}{!comment.deletedAt && <View style={{flexDirection:'row',gap:12}}>{comment.authorId===session?.user?.id && <TouchableOpacity onPress={() => startEditingCommunityComment(comment)}><Text style={{fontSize:9,fontWeight:'800',color:'#39758A',paddingVertical:5}}>Edit</Text></TouchableOpacity>}{(comment.authorId===session?.user?.id || post.authorId===session?.user?.id) && <TouchableOpacity onPress={() => setCommunityDeleteConfirmation({type:'comment',postId:post.id,commentId:comment.id})}><Text style={{fontSize:9,fontWeight:'800',color:'#A45F48',paddingVertical:5}}>Delete</Text></TouchableOpacity>}</View>}</View>)}
                  <View style={{flexDirection:'row',alignItems:'center',gap:7,marginTop:4}}><TextInput value={communityCommentDraft} onChangeText={setCommunityCommentDraft} placeholder="Write a comment…" maxLength={1000} style={[s.input,{flex:1,minHeight:39,paddingVertical:9,marginBottom:0,fontSize:11}]} /><TouchableOpacity onPress={() => void submitCommunityComment(post.id)} disabled={!communityCommentDraft.trim()||communityCommentBusy} style={{backgroundColor:'#263B35',borderRadius:10,paddingHorizontal:12,paddingVertical:11}}><Text style={{fontSize:10,fontWeight:'900',color:'#FFF9F1'}}>{communityCommentBusy?'…':'Send'}</Text></TouchableOpacity></View>
                </View>}
              </View>)}
            </View>
            <View style={s.profileSection}>
              <View style={s.profileSectionHeading}>
                <View><Text style={s.sectionTitle}>Top 3 Wishlist</Text><Text style={s.sub}>The adventures you're dreaming about.</Text></View>
                {!editingWishlist && <TouchableOpacity onPress={() => { setEditingWishlist(true); setProfileMessage(''); }}><Text style={s.seeAll}>{wishlistActivityIds.length ? 'Edit wishlist' : '＋ Add wishes'}</Text></TouchableOpacity>}
              </View>
              {editingWishlist ? <>
                <Text style={s.profileCopy}>Choose up to three experiences from My Lists. {wishlistActivityIds.length}/3 selected.</Text>
                {savedActivities.length === 0 ? <View style={s.profileEmptyCard}><Text style={s.profileEmptyIcon}>✈</Text><Text style={s.profileEmptyTitle}>Your wishlist starts with My Lists</Text><Text style={s.profileCopy}>Save a few experiences to My Lists first, then come back to choose your top three.</Text></View> : savedActivities.map((item) => {
                  const selected = wishlistActivityIds.includes(item.id);
                  const full = wishlistActivityIds.length >= 3 && !selected;
                  return <TouchableOpacity key={item.id} style={[s.highlightChoice, selected && s.highlightChoiceSelected, full && s.disabled]} onPress={() => toggleWishlist(item.id)} disabled={full}>
                    <View style={[s.highlightChoicePhoto, s.profileMemoryPhotoEmpty]}><Text style={s.profileMemoryEmoji}>✈</Text></View>
                    <View style={{flex:1}}><Text style={s.profileMemoryTitle}>{item.title}</Text><Text style={s.profileMemoryLocation}>{item.cityName}, {item.country}</Text></View>
                    <Text style={s.highlightChoiceMark}>{selected ? '✓' : '+'}</Text>
                  </TouchableOpacity>;
                })}
                <View style={s.profileActions}>
                  <TouchableOpacity style={s.profileSaveButton} onPress={saveWishlist} disabled={savingWishlist}><Text style={s.profileSaveText}>{savingWishlist ? 'Saving…' : 'Save wishlist'}</Text></TouchableOpacity>
                  <TouchableOpacity style={s.profileCancelButton} onPress={() => { setEditingWishlist(false); setProfileMessage(''); }}><Text style={s.profileCancelText}>Cancel</Text></TouchableOpacity>
                </View>
              </> : wishlistActivityIds.length === 0 ? <View style={s.profileEmptyCard}><Text style={s.profileEmptyIcon}>✈</Text><Text style={s.profileEmptyTitle}>Dream a little bigger</Text><Text style={s.profileCopy}>Pin three experiences you'd most love to do next. They'll be featured right here.</Text></View> : <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.profileMemoryRow}>
                {wishlistActivityIds.map((id) => savedActivities.find((item) => item.id === id)).filter(Boolean).map((item) => <TouchableOpacity key={item!.id} style={s.profileMemoryCard} onPress={() => { setActivityCityReturnId(null); setActivityCollectionReturnId(null); setSelectedActivity(item!); setSaveMessage(''); setTab('Explore'); setScreen('activity'); }}>
                  <View style={[s.profileMemoryPhoto, s.profileMemoryPhotoEmpty]}><Text style={s.profileMemoryEmoji}>✈</Text></View>
                  <Text style={s.profileMemoryTitle} numberOfLines={2}>{item!.title}</Text>
                  <Text style={s.profileMemoryLocation} numberOfLines={1}>{item!.cityName}, {item!.country}</Text>
                  <Text style={s.highlightPinnedLabel}>✦ ON MY WISHLIST</Text>
                </TouchableOpacity>)}
              </ScrollView>}
            </View>

            <View style={s.profileSection}>
              <View style={s.profileSectionHeading}>
                <View><Text style={s.sectionTitle}>My Highlights</Text><Text style={s.sub}>Three adventures worth showing off.</Text></View>
                {!editingHighlights && <TouchableOpacity onPress={() => { setEditingHighlights(true); setProfileMessage(''); }}><Text style={s.seeAll}>{highlightActivityIds.length ? 'Edit highlights' : '＋ Add highlights'}</Text></TouchableOpacity>}
              </View>
              {editingHighlights ? <>
                <Text style={s.profileCopy}>Choose up to three completed experiences to feature on your profile. {highlightActivityIds.length}/3 selected.</Text>
                {completedActivities.length === 0 ? <View style={s.profileEmptyCard}><Text style={s.profileEmptyIcon}>✦</Text><Text style={s.profileEmptyTitle}>Your highlights are waiting</Text><Text style={s.profileCopy}>Complete an experience first, and you can pin it here.</Text></View> : completedActivities.map((memory) => {
                  const selected = highlightActivityIds.includes(memory.id);
                  const full = highlightActivityIds.length >= 3 && !selected;
                  return <TouchableOpacity key={memory.id} style={[s.highlightChoice, selected && s.highlightChoiceSelected, full && s.disabled]} onPress={() => toggleHighlight(memory.id)} disabled={full}>
                    {memory.photoUrl ? <Image source={{ uri: memory.photoUrl }} style={s.highlightChoicePhoto} /> : <View style={[s.highlightChoicePhoto, s.profileMemoryPhotoEmpty]}><Text style={s.profileMemoryEmoji}>✦</Text></View>}
                    <View style={{flex:1}}><Text style={s.profileMemoryTitle}>{memoryTitle(memory)}</Text><Text style={s.profileMemoryLocation}>{memoryLocation(memory)}</Text></View>
                    <Text style={s.highlightChoiceMark}>{selected ? '✓' : '+'}</Text>
                  </TouchableOpacity>;
                })}
                <View style={s.profileActions}>
                  <TouchableOpacity style={s.profileSaveButton} onPress={saveHighlights} disabled={savingHighlights}><Text style={s.profileSaveText}>{savingHighlights ? 'Saving…' : 'Save highlights'}</Text></TouchableOpacity>
                  <TouchableOpacity style={s.profileCancelButton} onPress={() => { setEditingHighlights(false); setProfileMessage(''); }}><Text style={s.profileCancelText}>Cancel</Text></TouchableOpacity>
                </View>
              </> : highlightActivityIds.length === 0 ? <View style={s.profileEmptyCard}><Text style={s.profileEmptyIcon}>✦</Text><Text style={s.profileEmptyTitle}>Make it yours</Text><Text style={s.profileCopy}>Pin up to three favourite experiences here so people can see the adventures that mean the most to you.</Text></View> : <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.profileMemoryRow}>
                {highlightActivityIds.map((id) => completedActivities.find((memory) => memory.id === id)).filter(Boolean).map((memory) => <TouchableOpacity key={memory!.id} style={s.profileMemoryCard} onPress={() => { setActivityCityReturnId(null); setActivityCollectionReturnId(null); setSelectedActivity(memory!); setSaveMessage(''); setCompletionMessage('Experience completed! It is now in Memories.'); setTab('Explore'); setScreen('activity'); }}>
                  {memory!.photoUrl ? <Image source={{ uri: memory!.photoUrl }} style={s.profileMemoryPhoto} /> : <View style={[s.profileMemoryPhoto, s.profileMemoryPhotoEmpty]}><Text style={s.profileMemoryEmoji}>✦</Text></View>}
                  <Text style={s.profileMemoryTitle} numberOfLines={2}>{memoryTitle(memory!)}</Text>
                  <Text style={s.profileMemoryLocation} numberOfLines={1}>{memoryLocation(memory!)}</Text>
                  <Text style={s.highlightPinnedLabel}>✦ PINNED HIGHLIGHT</Text>
                </TouchableOpacity>)}
              </ScrollView>}
            </View>

            <View style={s.profileSection}>
              <View style={s.profileSectionHeading}><View><Text style={s.sectionTitle}>Your achievements</Text><Text style={s.sub}>Little milestones. Big adventures.</Text></View><Text style={s.profileSectionCount}>{profileProgressReady?earnedBadges.length:'—'} EARNED</Text></View>
              {progressError ? <Text style={s.catalogueError}>{progressError}</Text> : !profileProgressReady ? <Text style={s.profileCopy}>Loading your achievements…</Text> : earnedBadges.length === 0 ? <View style={s.profileEmptyCard}><Text style={s.profileEmptyIcon}>🏅</Text><Text style={s.profileEmptyTitle}>Your first badge awaits</Text><Text style={s.profileCopy}>Complete an experience to earn First Steps and start your collection.</Text></View> : <View style={s.badgeGrid}>
                {earnedBadges.map((badge) => <View key={badge.badge_key} style={s.badgeTile}><Text style={s.badgeGridIcon}>{badge.icon}</Text><Text style={s.badgeGridName}>{badge.name}</Text><Text style={s.badgeGridDescription}>{badge.description}</Text></View>)}
              </View>}
            </View>

            <View style={s.profileSection}>
              <View style={s.profileSectionHeading}><View><Text style={s.sectionTitle}>Recent memories</Text><Text style={s.sub}>Your experiences and personal achievements.</Text></View></View>
              {renderMemoryContextError()}
              {progressLoading ? <Text style={s.profileCopy}>Loading your experience memories…</Text> : completedActivities.length === 0 ? <View style={s.profileEmptyCard}><Text style={s.profileEmptyIcon}>📸</Text><Text style={s.profileEmptyTitle}>No completed catalogue experiences yet</Text><Text style={s.profileCopy}>Your completed catalogue experiences will appear here with photos and stories.</Text></View> : <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.profileMemoryRow}>
                {completedActivities.slice(0, 5).map((memory) => <TouchableOpacity key={memory.id} style={s.profileMemoryCard} onPress={() => { setActivityCityReturnId(null); setActivityCollectionReturnId(null); setSelectedActivity(memory); setSaveMessage(''); setCompletionMessage('Experience completed! It is now in Memories.'); setTab('Explore'); setScreen('activity'); }}>
                  {memory.photoUrl ? <Image source={{ uri: memory.photoUrl }} style={s.profileMemoryPhoto} /> : <View style={[s.profileMemoryPhoto, s.profileMemoryPhotoEmpty]}><Text style={s.profileMemoryEmoji}>✦</Text></View>}
                  <Text style={s.profileMemoryTitle} numberOfLines={2}>{memoryTitle(memory)}</Text>
                  <Text style={s.profileMemoryLocation} numberOfLines={1}>{memoryLocation(memory)}</Text>
                </TouchableOpacity>)}
              </ScrollView>}
              {renderPersonalQuests('memories')}
            </View>

            <View style={s.profileCard}>
              <Text style={s.tag}>RECENT POINTS</Text>
              {progressError ? <Text style={s.catalogueError}>{progressError}</Text> : !profileProgressReady ? <Text style={s.profileCopy}>Loading your points history…</Text> : pointHistory.length === 0 ? <Text style={s.profileCopy}>Your points activity will appear here as you complete experiences and reveal rewards.</Text> : pointHistory.map((entry) => <View key={entry.id} style={s.pointRow}>
                <View style={{flex:1}}>
                  <Text style={s.pointReason}>{entry.reason === 'activity_completed' ? 'Experience completed' : entry.reason === 'memory_scratch_reward' ? 'Scratch reward revealed' : 'Points earned'}</Text>
                  <Text style={s.pointDate}>{new Date(entry.created_at).toLocaleDateString()}</Text>
                </View>
                <Text style={s.pointAmount}>+{entry.points} pts</Text>
              </View>)}
            </View>
            <TouchableOpacity style={s.secondaryButton} onPress={signOut}><Text style={s.secondaryButtonText}>Sign out</Text></TouchableOpacity>
          </View> : tab === 'My Lists' ? <View style={s.listPage}>
            <View style={s.myListSectionSwitch}>
              <TouchableOpacity style={[s.myListSectionTab, myListSection === 'ideas' && s.myListSectionTabActive]} onPress={() => setMyListSection('ideas')}><Text style={[s.myListSectionTabText, myListSection === 'ideas' && s.myListSectionTabTextActive]}>My Ideas</Text><Text style={[s.myListSectionTabHint, myListSection === 'ideas' && s.myListSectionTabHintActive]}>Saved inspiration</Text></TouchableOpacity>
              <TouchableOpacity style={[s.myListSectionTab, myListSection === 'plans' && s.myListSectionTabActive]} onPress={() => setMyListSection('plans')}><Text style={[s.myListSectionTabText, myListSection === 'plans' && s.myListSectionTabTextActive]}>Travel Plans</Text><Text style={[s.myListSectionTabHint, myListSection === 'plans' && s.myListSectionTabHintActive]}>Turn ideas into trips</Text></TouchableOpacity>
            </View>
            {myListSection === 'plans' ? <View>
              <View style={s.travelPlansHero}>
                <Text style={s.myListEyebrow}>MAKE THE MOST OF EVERY JOURNEY</Text><Text style={s.myListTitle}>Travel Plans</Text>
                <Text style={s.myListIntro}>Bring your saved ideas together into a trip, one neighbourhood at a time.</Text>
                <TouchableOpacity style={s.travelPlanCreateButton} onPress={() => setShowCreatePlan((value) => !value)}><Text style={s.travelPlanCreateButtonText}>{showCreatePlan ? 'Close' : '＋ Create a travel plan'}</Text></TouchableOpacity>
              </View>
              {showCreatePlan && <View style={s.travelPlanForm}>
                <Text style={s.sectionTitle}>Start planning somewhere</Text><Text style={s.sub}>Give your trip a name and choose its destination. You can add dates and neighbourhoods later.</Text>
                <TextInput style={s.input} placeholder="Plan name (e.g. London with friends)" value={newPlanName} onChangeText={setNewPlanName} />
                <TextInput style={s.input} placeholder="Destination (e.g. Los Angeles)" value={newPlanDestination} onChangeText={setNewPlanDestination} />
                <Text style={s.sub}>We'll fill in the country automatically when the destination matches a city in our catalogue.</Text>
                <TouchableOpacity style={[s.profileSaveButton, (!newPlanName.trim() || !newPlanDestination.trim() || creatingPlan) && s.disabled]} disabled={!newPlanName.trim() || !newPlanDestination.trim() || creatingPlan} onPress={createTravelPlan}><Text style={s.profileSaveText}>{creatingPlan ? 'Creating…' : 'Create plan'}</Text></TouchableOpacity>
              </View>}
              {!!travelPlanInvitationMessage && <Text style={[s.profileMessage,{marginBottom:14,textAlign:'left'}]}>{travelPlanInvitationMessage}</Text>}
              {pendingPlanInvitations.length > 0 && <View style={[s.travelPlanForm,{marginBottom:16}]}>
                <Text style={s.sectionTitle}>Travel Plan invitations</Text><Text style={s.sub}>You’ve been invited to collaborate on these trips.</Text>
                {pendingPlanInvitations.map((invitation) => <View key={invitation.id} style={{padding:12,marginTop:8,borderRadius:12,borderWidth:focusedPlanInvitationId===invitation.id?2:1,borderColor:focusedPlanInvitationId===invitation.id?'#39758A':'#EEEAE2',backgroundColor:focusedPlanInvitationId===invitation.id?'#F0F6F5':'transparent'}}><Text style={s.travelPlanCardTitle}>{invitation.plan_name}</Text><Text style={s.travelPlanCardDestination}>⌖ {invitation.destination_name}</Text><View style={{flexDirection:'row',alignItems:'center',gap:10,marginTop:10,flexWrap:'wrap'}}><TouchableOpacity style={[s.profileSaveButton,{alignSelf:'flex-start',marginTop:0}]} onPress={() => acceptTravelPlanInvitation(invitation.id)} disabled={acceptingPlanInvitation===invitation.id}><Text style={s.profileSaveText}>{acceptingPlanInvitation===invitation.id?'Working…':'Accept invitation'}</Text></TouchableOpacity><TouchableOpacity onPress={() => declineTravelPlanInvitation(invitation.id)} disabled={acceptingPlanInvitation===invitation.id} style={{paddingVertical:9,paddingHorizontal:12}}><Text style={{fontSize:11,color:'#A45F48',fontWeight:'800'}}>Decline</Text></TouchableOpacity></View></View>)}
              </View>}
              {activeTravelPlan ? <View>
                <TouchableOpacity style={s.travelPlanBack} onPress={() => { setActiveTravelPlan(null); setShowPlanIdeas(false); setTravelPlansError(''); }}><Text style={s.travelPlanBackText}>‹  All travel plans</Text></TouchableOpacity>
                <View style={s.travelPlanDetailHero}>
                  <Text style={s.travelPlanCardEyebrow}>YOUR TRIP, YOUR WAY</Text>
                  <Text style={s.travelPlanDetailTitle}>{activeTravelPlan.name}</Text>
                  <Text style={s.travelPlanCardDestination}>⌖  {activeTravelPlan.destination_name}{activeTravelPlan.destination_country ? ', ' + activeTravelPlan.destination_country : ''}</Text>
                  {travelPlanDetailReady&&<Text style={s.travelPlanDetailSub}>{travelPlanAreas.length} neighbourhoods · {travelPlanItems.length} experiences · {travelPlanLogistics.length} practical entries</Text>}
                  <TouchableOpacity accessibilityRole="button" disabled={travelPlanDetailLoading||travelItineraryBusy} onPress={()=>{setTravelPlansError('');setLogisticsEditor(null);setTravelPlanDetailRevision(value=>value+1);}} style={{alignSelf:'flex-start',marginTop:12,paddingVertical:9,paddingHorizontal:12,borderRadius:9,backgroundColor:'#E8F0EF'}}><Text style={s.travelPlanBackText}>↻ Refresh itinerary</Text></TouchableOpacity>
                  {activeTravelPlan.owner_id === session?.user?.id && <TouchableOpacity onPress={() => { setShowManageTravelGroup((value) => !value); setTravelPlanInviteMessage(''); }} style={{alignSelf:'flex-start',marginTop:14,paddingVertical:9,paddingHorizontal:12,backgroundColor:'#E8F0EF',borderRadius:9}}><Text style={{fontSize:11,color:'#174B65',fontWeight:'900'}}>{showManageTravelGroup ? 'Close travel group' : '＋ Manage Travel Group'}</Text></TouchableOpacity>}
                  {showManageTravelGroup && activeTravelPlan.owner_id === session?.user?.id && <View style={{marginTop:12,padding:13,backgroundColor:'#FFFFFF',borderRadius:13,borderWidth:1,borderColor:'#E8E1D6'}}>
                    <Text style={{fontSize:13,fontWeight:'900',color:'#263238'}}>Invite an explorer</Text><Text style={s.sub}>Enter their Scratch the City username. They’ll receive an invitation in their Travel Plans. For now, invitations are available to explorers with a public profile.</Text>
                    <TextInput style={[s.input,{marginTop:10}]} value={travelPlanInviteUsername} onChangeText={setTravelPlanInviteUsername} placeholder="Username (without @)" autoCapitalize="none" autoCorrect={false} />
                    <TouchableOpacity style={[s.profileSaveButton,{alignSelf:'flex-start'},sendingPlanInvitation&&s.disabled]} onPress={sendTravelPlanInvitation} disabled={sendingPlanInvitation||!travelPlanInviteUsername.trim()}><Text style={s.profileSaveText}>{sendingPlanInvitation?'Sending…':'Send invitation'}</Text></TouchableOpacity>
                    {!!travelPlanInviteMessage && <Text style={travelPlanInviteMessage.startsWith('Invitation sent')?s.profileMessage:s.catalogueError}>{travelPlanInviteMessage}</Text>}
                  </View>}
                  {activeTravelPlan.owner_id === session?.user?.id && <TouchableOpacity disabled={deletingTravelPlan||!travelPlanDetailReady||travelItineraryBusy} onPress={confirmDeleteTravelPlan} style={{alignSelf:'flex-start',marginTop:16,paddingVertical:9,paddingHorizontal:12,borderWidth:1,borderColor:'#D9B8AA',borderRadius:9,opacity:deletingTravelPlan?0.55:1}}>
                    <Text style={{fontSize:11,color:'#A45F48',fontWeight:'900'}}>{deletingTravelPlan ? 'Deleting…' : 'Delete Travel Plan'}</Text>
                  </TouchableOpacity>}
                </View>
                {!!travelPlansError&&<View style={s.catalogueStatus}><Text accessibilityRole="alert" style={s.catalogueError}>{travelPlansError}</Text></View>}
                {travelPlanDetailError?<View style={s.catalogueStatus}><Text accessibilityRole="alert" style={s.catalogueError}>{travelPlanDetailError}</Text><TouchableOpacity onPress={()=>setTravelPlanDetailRevision(value=>value+1)}><Text style={s.seeAll}>Try again</Text></TouchableOpacity></View>:travelPlanDetailLoading||!travelPlanDetailReady ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Opening your plan…</Text></View> : <>
                  <View style={s.travelPlanForm}>
                    {renderTravelSectionHeader('essentials','Trip essentials',travelPlanLogistics.length+' '+(travelPlanLogistics.length===1?'practical entry':'practical entries'))}
                    <View style={[s.travelSectionContent,collapsedTravelSections.includes('essentials')&&s.travelSectionHidden]} accessibilityElementsHidden={collapsedTravelSections.includes('essentials')} importantForAccessibility={collapsedTravelSections.includes('essentials')?'no-hide-descendants':'auto'}>
                      <Text style={s.sub}>Keep stays, transport, reservations and notes together. Only accepted travel group members can see these practical entries.</Text>
                      {renderAddLogistics('essentials')}
                      {travelPlanLogistics.length===0?<Text style={s.sub}>No practical entries yet.</Text>:[...travelPlanLogistics].sort((a,b)=>(a.planned_date||'9999-12-31').localeCompare(b.planned_date||'9999-12-31')||(a.planned_time||'24:00:00').localeCompare(b.planned_time||'24:00:00')||a.position-b.position).map(entry=>renderLogisticsEntry(entry,'essentials'))}
                    </View>
                  </View>
                  <View style={s.travelPlanForm}>
                    {renderTravelSectionHeader('neighbourhoods','Your neighbourhoods',travelPlanAreas.length+' '+(travelPlanAreas.length===1?'neighbourhood':'neighbourhoods'))}
                    <View style={[s.travelSectionContent,collapsedTravelSections.includes('neighbourhoods')&&s.travelSectionHidden]} accessibilityElementsHidden={collapsedTravelSections.includes('neighbourhoods')} importantForAccessibility={collapsedTravelSections.includes('neighbourhoods')?'no-hide-descendants':'auto'}>
                  <Text style={s.sub}>Group experiences and practical details by the areas you want to explore. Add experiences from My Ideas or create a practical entry.</Text>
                  {travelPlanAreas.map((area) => {
                    const areaCardContent = <>
                    <View style={s.travelPlanAreaHeader}>
                      <View style={{flex:1}}>
                        {editingAreaId === area.id ? <TextInput autoFocus style={[s.input,{marginBottom:7}]} value={editingAreaName} onChangeText={setEditingAreaName} placeholder="Neighbourhood name" /> : <TouchableOpacity onPress={() => setCollapsedTravelPlanAreas((current) => current.includes(area.id) ? current.filter((id) => id !== area.id) : [...current, area.id])} style={{alignSelf:'flex-start'}}>
                          <Text style={s.travelPlanAreaName}>{area.name}  {collapsedTravelPlanAreas.includes(area.id) ? '＋' : '−'}</Text>
                        </TouchableOpacity>}
                        <Text style={s.travelPlanAreaCount}>{travelPlanItems.filter((item) => item.area_id === area.id).length} experiences · {travelPlanLogistics.filter(item=>item.area_id===area.id).length} practical · {collapsedTravelPlanAreas.includes(area.id) ? 'Tap to expand' : 'Tap name to collapse'}</Text>
                      </View>
                      {editingAreaId === area.id ? <View style={{alignItems:'flex-end',gap:7}}>
                        <TouchableOpacity disabled={!editingAreaName.trim() || savingAreaName} onPress={() => void saveTravelPlanAreaName(area.id)}><Text style={{fontSize:10,color:'#39758A',fontWeight:'900'}}>{savingAreaName ? 'Saving…' : 'Save'}</Text></TouchableOpacity>
                        <TouchableOpacity onPress={() => {setEditingAreaId(null);setEditingAreaName('');}}><Text style={{fontSize:10,color:'#A45F48',fontWeight:'800'}}>Cancel</Text></TouchableOpacity>
                      </View> : <View style={{alignItems:'flex-end',gap:7}}>
                        <Text style={s.travelPlanAreaPin}>⌖</Text>
                        <TouchableOpacity onPress={() => {setEditingAreaId(area.id);setEditingAreaName(area.name);setTravelPlansError('');}}><Text style={{fontSize:10,color:'#39758A',fontWeight:'900'}}>Rename</Text></TouchableOpacity>
                        <TouchableOpacity onPress={() => void removeTravelPlanArea(area.id)}><Text style={{fontSize:10,color:'#A45F48',fontWeight:'900'}}>Remove</Text></TouchableOpacity>
                      </View>}
                    </View>
                    {!collapsedTravelPlanAreas.includes(area.id) && <>
                    {travelPlanItems.filter((item) => item.area_id === area.id).map((item) => {
                      const activity = savedActivities.find((saved) => saved.id === item.activity_id) || allActivities.find((catalogueItem) => catalogueItem.id === item.activity_id);
                      const firstWeekday = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1).getDay();
                      const daysInMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0).getDate();
                      const calendarCells = [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, index) => index + 1)];
                      return activity ? <View key={item.id} style={{paddingVertical:12,borderBottomWidth:1,borderBottomColor:'#F0EDE7'}}>
                        <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
                          <View style={{flex:1}}>
                            <Text style={s.travelPlanLinkedTitle}>{activity.title}</Text>
                            <Text style={s.sub}>{activity.cityName} · {activity.country}{activity.publicationStatus==='archived'?' · Archived':''}</Text>
                            {renderPublicRatingSummary(activity)}
                          </View>
                          {activeTravelPlan.owner_id === session?.user?.id && <TouchableOpacity onPress={() => confirmRemoveTravelPlanItem(item.id, activity.title)} style={{padding:7}}><Text style={{fontSize:11,color:'#A45F48',fontWeight:'900'}}>Remove</Text></TouchableOpacity>}<Text style={s.travelPlanLinkedCheck}>✓</Text>
                        </View>
                        <View style={{marginTop:9,flexDirection:'row',alignItems:'center',gap:8,flexWrap:'wrap'}}>
                          <TouchableOpacity onPress={() => {
                            const match = item.planned_time?.match(/^(\d{2}):(\d{2})/);
                            const hour24 = match ? Number(match[1]) : 9;
                            setTimePicker({itemId:item.id,hour:hour24%12||12,minute:match?Number(match[2]):0,period:hour24>=12?'PM':'AM'});
                            setDayTimePickerItemId(null);
                          }} style={{paddingVertical:9,paddingHorizontal:12,backgroundColor:item.planned_time?'#E7F0EF':'#F7F5ED',borderRadius:9,borderWidth:1,borderColor:'#E8E1D6'}}>
                            <Text style={{fontSize:11,color:'#39758A',fontWeight:'800'}}>{item.planned_time ? (() => { const [h,m]=item.planned_time!.slice(0,5).split(':').map(Number); return `${h%12||12}:${String(m).padStart(2,'0')} ${h>=12?'PM':'AM'}`; })() : '＋ Add time'}</Text>
                          </TouchableOpacity>
                          {item.planned_time && <TouchableOpacity disabled={travelItineraryBusy} onPress={()=>void updateTravelPlanExperienceSchedule(item.id,{planned_time:null})}><Text style={{fontSize:10,color:'#A45F48',fontWeight:'800'}}>Clear time</Text></TouchableOpacity>}
                        </View>
                        {timePicker?.itemId === item.id && dayTimePickerItemId !== item.id && <View style={{marginTop:10,padding:12,backgroundColor:'#F7F5ED',borderRadius:13,borderWidth:1,borderColor:'#E8E1D6'}}>
                          <Text style={{fontSize:11,fontWeight:'900',color:'#263238',marginBottom:8}}>Choose a time</Text>
                          <View style={{flexDirection:'row',justifyContent:'center',gap:8}}>
                            {([
                              {key:'hour',values:Array.from({length:12},(_,index)=>index+1),value:timePicker.hour},
                              {key:'minute',values:Array.from({length:60},(_,index)=>index),value:timePicker.minute},
                              {key:'period',values:['AM','PM'],value:timePicker.period}
                            ] as const).map((column) => {
                              const selectedIndex = Math.max(0,column.values.findIndex((value)=>value===column.value));
                              const columnWidth = column.key==='period'?74:68;
                              const renderValue = (value: number | string) => <Text style={{fontSize:column.key==='period'?17:19,fontWeight:value===column.value?'900':'600',color:value===column.value?'#174B65':'#89938F'}}>{column.key==='minute'?String(value).padStart(2,'0'):value}</Text>;
                              if (Platform.OS === 'web') {
                                const columnId = `${item.id}-${column.key}`;
                                return React.createElement('div' as any, {
                                  key:column.key,
                                  'data-picker-column':columnId,
                                  ref:(node:any)=>{if(node && node.dataset.initialized!=='true'){node.scrollTop=selectedIndex*34;node.dataset.initialized='true';}},
                                  onPointerDown:(event:any)=>{
                                    if(event.pointerType==='mouse'&&event.button!==0)return;
                                    event.preventDefault();
                                    const node=event.currentTarget;
                                    node.setPointerCapture?.(event.pointerId);
                                    timePickerPointerDrags.current[columnId]={pointerId:event.pointerId,startY:event.clientY,startScrollTop:node.scrollTop};
                                  },
                                  onPointerMove:(event:any)=>{
                                    const drag=timePickerPointerDrags.current[columnId];
                                    if(!drag||drag.pointerId!==event.pointerId)return;
                                    event.preventDefault();
                                    event.currentTarget.scrollTop=drag.startScrollTop-(event.clientY-drag.startY);
                                  },
                                  onPointerUp:(event:any)=>{
                                    const drag=timePickerPointerDrags.current[columnId];
                                    if(!drag||drag.pointerId!==event.pointerId)return;
                                    delete timePickerPointerDrags.current[columnId];
                                    const node=event.currentTarget;
                                    const snappedIndex=Math.max(0,Math.min(column.values.length-1,Math.round(node.scrollTop/34)));
                                    node.scrollTo({top:snappedIndex*34,behavior:'smooth'});
                                  },
                                  onPointerCancel:(event:any)=>{
                                    delete timePickerPointerDrags.current[columnId];
                                  },
                                  onScroll:(event:any)=>{
                                    const node=event.currentTarget;
                                    const timerKey=columnId;
                                    if(timePickerScrollTimers.current[timerKey])clearTimeout(timePickerScrollTimers.current[timerKey]);
                                    timePickerScrollTimers.current[timerKey]=setTimeout(()=>{
                                      const index=Math.max(0,Math.min(column.values.length-1,Math.round(node.scrollTop/34)));
                                      const value=column.values[index];
                                      setTimePicker((current)=>current&&current.itemId===item.id?{...current,[column.key]:value} as typeof current:current);
                                    },120);
                                  },
                                  style:{width:columnWidth,height:116,overflowY:'auto',overflowX:'hidden',scrollSnapType:'y mandatory',scrollBehavior:'smooth',overscrollBehavior:'contain',backgroundColor:'#FFFFFF',borderRadius:10,border:'1px solid #E8E1D6',boxSizing:'border-box',paddingTop:41,paddingBottom:41,scrollbarWidth:'none',touchAction:'none',cursor:'grab',userSelect:'none'}
                                }, column.values.map((value)=>
                                  React.createElement('div' as any,{key:String(value),style:{height:34,minHeight:34,display:'flex',alignItems:'center',justifyContent:'center',scrollSnapAlign:'center',scrollSnapStop:'always',boxSizing:'border-box'}},renderValue(value))
                                ));
                              }
                              return <View key={column.key} style={{width:columnWidth,height:116,backgroundColor:'#FFFFFF',borderRadius:10,overflow:'hidden',borderWidth:1,borderColor:'#E8E1D6'}}>
                                <ScrollView nestedScrollEnabled snapToInterval={34} decelerationRate="fast" showsVerticalScrollIndicator={false} contentOffset={{x:0,y:selectedIndex*34}} scrollEventThrottle={16} contentContainerStyle={{paddingVertical:41}} onMomentumScrollEnd={(event) => {
                                  const index=Math.max(0,Math.min(column.values.length-1,Math.round(event.nativeEvent.contentOffset.y/34)));
                                  const value=column.values[index];
                                  setTimePicker((current)=>current&&current.itemId===item.id?{...current,[column.key]:value} as typeof current:current);
                                }} onScrollEndDrag={(event) => {
                                  const index=Math.max(0,Math.min(column.values.length-1,Math.round(event.nativeEvent.contentOffset.y/34)));
                                  const value=column.values[index];
                                  setTimePicker((current)=>current&&current.itemId===item.id?{...current,[column.key]:value} as typeof current:current);
                                }}>
                                  {column.values.map((value)=><View key={String(value)} style={{height:34,alignItems:'center',justifyContent:'center'}}>{renderValue(value)}</View>)}
                                </ScrollView>
                                <View pointerEvents="none" style={{position:'absolute',top:41,left:0,right:0,height:34,borderTopWidth:1,borderBottomWidth:1,borderColor:'#B9D3D1',backgroundColor:'rgba(231,240,239,0.35)'}} />
                              </View>;
                            })}
                          </View>
                          <View style={{flexDirection:'row',justifyContent:'flex-end',gap:8,marginTop:10}}>
                            <TouchableOpacity onPress={()=>{setTimePicker(null);setDayTimePickerItemId(null);}} style={{padding:9}}><Text style={{fontSize:11,color:'#78817E',fontWeight:'800'}}>Cancel</Text></TouchableOpacity>
                            <TouchableOpacity disabled={travelItineraryBusy} onPress={()=>saveTravelPlanActivityTime(item.id)} style={{paddingVertical:9,paddingHorizontal:14,backgroundColor:'#174B65',borderRadius:9}}><Text style={{fontSize:11,color:'#FFFFFF',fontWeight:'900'}}>Save time</Text></TouchableOpacity>
                          </View>
                        </View>}
                        <TouchableOpacity
                          style={{marginTop:9,alignSelf:'flex-start',backgroundColor:item.planned_date ? '#E7F0EF' : '#F7F5ED',borderRadius:10,paddingVertical:9,paddingHorizontal:12,borderWidth:1,borderColor:item.planned_date ? '#B9D3D1' : '#E8E1D6'}}
                          onPress={() => {
                            if (openDatePickerItemId === item.id) setOpenDatePickerItemId(null);
                            else {
                              const initial = item.planned_date ? new Date(item.planned_date + 'T12:00:00') : new Date();
                              setCalendarMonth(new Date(initial.getFullYear(), initial.getMonth(), 1));
                              setOpenDatePickerItemId(item.id);
                            }
                          }}>
                          <Text style={{color:'#39758A',fontSize:11,fontWeight:'800'}}>{item.planned_date ? '▦  ' + new Date(item.planned_date + 'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}) : '＋  Choose a day'}</Text>
                        </TouchableOpacity>
                        {openDatePickerItemId === item.id && <View style={{marginTop:10,padding:12,backgroundColor:'#F7F5ED',borderRadius:13,borderWidth:1,borderColor:'#E8E1D6'}}>
                          <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:10}}>
                            <TouchableOpacity onPress={() => setCalendarMonth(new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()-1,1))} style={{padding:7}}><Text style={{fontSize:18,color:'#39758A',fontWeight:'800'}}>‹</Text></TouchableOpacity>
                            <Text style={{fontSize:13,fontWeight:'900',color:'#263238'}}>{calendarMonth.toLocaleDateString(undefined,{month:'long',year:'numeric'})}</Text>
                            <TouchableOpacity onPress={() => setCalendarMonth(new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()+1,1))} style={{padding:7}}><Text style={{fontSize:18,color:'#39758A',fontWeight:'800'}}>›</Text></TouchableOpacity>
                          </View>
                          <View style={{flexDirection:'row',flexWrap:'wrap'}}>
                            {['S','M','T','W','T','F','S'].map((day,index)=><View key={'weekday-'+index} style={{width:'14.2857%',alignItems:'center',paddingVertical:5}}><Text style={{fontSize:9,color:'#78817E',fontWeight:'800'}}>{day}</Text></View>)}
                            {calendarCells.map((day,index) => {
                              if (day === null) return <View key={'blank-'+index} style={{width:'14.2857%',height:38}} />;
                              const dateValue = [calendarMonth.getFullYear(),String(calendarMonth.getMonth()+1).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
                              const selected = item.planned_date === dateValue;
                              const today = new Date().toISOString().slice(0,10) === dateValue;
                              return <TouchableOpacity key={dateValue} disabled={travelItineraryBusy} onPress={() => updateTravelPlanActivityDate(item.id,dateValue)} style={{width:'14.2857%',height:38,alignItems:'center',justifyContent:'center',borderRadius:19,backgroundColor:selected ? '#174B65' : today ? '#E8D8C6' : 'transparent'}}>
                                <Text style={{fontSize:11,fontWeight:selected || today ? '900' : '600',color:selected ? '#FFF' : '#263238'}}>{day}</Text>
                              </TouchableOpacity>;
                            })}
                          </View>
                          <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginTop:8,borderTopWidth:1,borderTopColor:'#E8E1D6',paddingTop:8}}>
                            <TouchableOpacity disabled={travelItineraryBusy} onPress={() => updateTravelPlanActivityDate(item.id,null)}><Text style={{fontSize:10,color:'#A45F48',fontWeight:'800'}}>Clear date</Text></TouchableOpacity>
                            <TouchableOpacity onPress={() => setOpenDatePickerItemId(null)}><Text style={{fontSize:10,color:'#39758A',fontWeight:'800'}}>Close calendar</Text></TouchableOpacity>
                          </View>
                        </View>}
                      </View> : null;
                    })}
                    {travelPlanLogistics.filter(item=>item.area_id===area.id).map(entry=>renderLogisticsEntry(entry,'area:'+area.id))}
                    {renderAddLogistics('area:'+area.id,area.id)}
                    <TouchableOpacity style={s.travelPlanAddIdeaLink} onPress={() => setShowPlanIdeas(true)}><Text style={s.travelPlanAddIdeaText}>＋ Add an idea to {area.name}</Text></TouchableOpacity>
                    {showPlanIdeas && savedActivities.filter((activity) => activity.publicationStatus==='published'&&!travelPlanItems.some((item) => item.activity_id === activity.id)).map((activity) => <TouchableOpacity key={activity.id} style={s.travelPlanPickerItem} disabled={travelItineraryBusy||addingPlanActivity === activity.id} onPress={() => addActivityToPlan(activity, area.id)}><View style={{flex:1}}><Text style={s.travelPlanLinkedTitle}>{activity.title}</Text><Text style={s.sub}>{activity.cityName} · {activity.country}</Text></View><Text style={s.travelPlanPickerAction}>{addingPlanActivity === activity.id ? 'Adding…' : 'Add ＋'}</Text></TouchableOpacity>)}
                    </>}
                    </>;
                    if (Platform.OS === 'web') {
                      return React.createElement('div' as any, {
                        key:area.id,
                        onMouseDown:(event:any)=>{if(editingAreaId===area.id||event.target?.closest?.('button,input,textarea,[role="button"],[data-no-area-drag]'))return;event.preventDefault();draggedTravelPlanAreaId.current=area.id;setDraggingTravelPlanAreaId(area.id);},
                        onMouseUp:(event:any)=>{const sourceId=draggedTravelPlanAreaId.current;if(!sourceId)return;event.preventDefault();draggedTravelPlanAreaId.current=null;setDraggingTravelPlanAreaId(null);if(sourceId!==area.id)void moveTravelPlanArea(sourceId,area.id);},
                        style:{cursor:editingAreaId===area.id?'default':draggingTravelPlanAreaId===area.id?'grabbing':'grab',userSelect:'none',opacity:draggingTravelPlanAreaId===area.id?0.6:1}
                      },areaCardContent);
                    }
                    return <View key={area.id} style={s.travelPlanAreaCard}>{areaCardContent}</View>;
                  })}
                    </View>
                  </View>
                  <View style={s.travelPlanForm}>
                     {renderTravelSectionHeader('days','Plan by day',itineraryDays.length+' '+(itineraryDays.length===1?'planned day':'planned days'))}
                     <View style={[s.travelSectionContent,collapsedTravelSections.includes('days')&&s.travelSectionHidden]} accessibilityElementsHidden={collapsedTravelSections.includes('days')} importantForAccessibility={collapsedTravelSections.includes('days')?'no-hide-descendants':'auto'}>
                     <Text style={s.sub}>Drag or use the arrows to arrange entries. Timed entries stay in chronological order; untimed items can sit between them.</Text>
                     {itineraryDays.map((date) => <View key={date} style={{marginTop:12}}>
                       <TouchableOpacity onPress={() => setCollapsedTravelPlanDays((current) => current.includes(date) ? current.filter((day) => day !== date) : [...current, date])} style={{alignSelf:'flex-start',paddingVertical:5}}>
                         <Text style={s.travelPlanAreaName}>{new Date(date + 'T12:00:00').toLocaleDateString(undefined,{month:'long',day:'numeric',year:'numeric'})}  {collapsedTravelPlanDays.includes(date) ? '＋' : '−'}</Text>
                         <Text style={s.travelPlanAreaCount}>{orderedDayRows(mixedItinerary,date).length} entries · {collapsedTravelPlanDays.includes(date) ? 'Tap to expand' : 'Tap date to collapse'}</Text>
                       </TouchableOpacity>
                       {!collapsedTravelPlanDays.includes(date) && orderedDayRows(mixedItinerary,date).map((row,_index,ordered) => {
                         const anchor='day:'+date;
                         if(row.kind==='logistics')return renderDayDragRow(row,ordered,renderLogisticsBody(row,anchor,true),renderLogisticsEditor(anchor,row.id));
                         const item=row;
                         const activity = savedActivities.find((saved) => saved.id === item.activity_id) || allActivities.find((catalogueItem) => catalogueItem.id === item.activity_id);
                         const area = travelPlanAreas.find((entry) => entry.id === item.area_id);
                         const rowContent = <View style={[s.travelPlanLinkedItem,{flexDirection:'row',alignItems:'center',gap:10,backgroundColor:draggingTravelPlanItemId===itineraryKey(row)?'#E7F0EF':'transparent'}]}>
                           <Text style={{fontSize:21,color:'#8A9996',paddingHorizontal:3}}>⠿</Text>
                           <View style={{flex:1}}>
                             <Text style={s.travelPlanLinkedTitle}>{activity?.title||'Unavailable catalogue experience'}</Text>
                             <Text style={s.sub}>{area?.name || 'No neighbourhood assigned'} · {activity?.cityName||'Catalogue item unavailable'}{activity?.publicationStatus==='archived'?' · Archived':''}</Text>
                             {activity&&renderPublicRatingSummary(activity)}
                             {item.planned_time && <Text style={{fontSize:11,color:'#39758A',fontWeight:'800',marginTop:3}}>{(() => { const [h,m]=item.planned_time!.slice(0,5).split(':').map(Number); return `${h%12||12}:${String(m).padStart(2,'0')} ${h>=12?'PM':'AM'}`; })()}</Text>}
                           </View>
                           {activeTravelPlan.owner_id === session?.user?.id && <TouchableOpacity onPress={() => confirmRemoveTravelPlanItem(item.id, activity?.title||'Unavailable catalogue experience')} style={{padding:8}}><Text style={{fontSize:10,color:'#A45F48',fontWeight:'900'}}>Remove</Text></TouchableOpacity>}
                         </View>;
                         const dayTimeEditor = <View style={{paddingLeft:34,paddingTop:7,paddingBottom:9}}>
                           <View style={{flexDirection:'row',alignItems:'center',gap:8,flexWrap:'wrap'}}>
                             <TouchableOpacity onPress={() => {
                               const match = item.planned_time?.match(/^(\d{2}):(\d{2})/);
                               const hour24 = match ? Number(match[1]) : 9;
                               setTimePicker({itemId:item.id,hour:hour24%12||12,minute:match?Number(match[2]):0,period:hour24>=12?'PM':'AM'});
                               setDayTimePickerItemId(item.id);
                             }} style={{paddingVertical:7,paddingHorizontal:10,backgroundColor:item.planned_time?'#E7F0EF':'#F7F5ED',borderRadius:9,borderWidth:1,borderColor:'#E8E1D6'}}>
                               <Text style={{fontSize:10,color:'#39758A',fontWeight:'800'}}>{item.planned_time ? 'Edit time' : '＋ Add time'}</Text>
                             </TouchableOpacity>
                             {item.planned_time && <TouchableOpacity disabled={travelItineraryBusy} onPress={()=>void updateTravelPlanExperienceSchedule(item.id,{planned_time:null})}><Text style={{fontSize:10,color:'#A45F48',fontWeight:'800'}}>Clear time</Text></TouchableOpacity>}
                           </View>
                                                   {timePicker?.itemId === item.id && dayTimePickerItemId === item.id && <View style={{marginTop:10,padding:12,backgroundColor:'#F7F5ED',borderRadius:13,borderWidth:1,borderColor:'#E8E1D6'}}>
                          <Text style={{fontSize:11,fontWeight:'900',color:'#263238',marginBottom:8}}>Choose a time</Text>
                          <View style={{flexDirection:'row',justifyContent:'center',gap:8}}>
                            {([
                              {key:'hour',values:Array.from({length:12},(_,index)=>index+1),value:timePicker.hour},
                              {key:'minute',values:Array.from({length:60},(_,index)=>index),value:timePicker.minute},
                              {key:'period',values:['AM','PM'],value:timePicker.period}
                            ] as const).map((column) => {
                              const selectedIndex = Math.max(0,column.values.findIndex((value)=>value===column.value));
                              const columnWidth = column.key==='period'?74:68;
                              const renderValue = (value: number | string) => <Text style={{fontSize:column.key==='period'?17:19,fontWeight:value===column.value?'900':'600',color:value===column.value?'#174B65':'#89938F'}}>{column.key==='minute'?String(value).padStart(2,'0'):value}</Text>;
                              if (Platform.OS === 'web') {
                                const columnId = `${item.id}-${column.key}`;
                                return React.createElement('div' as any, {
                                  key:column.key,
                                  'data-picker-column':columnId,
                                  ref:(node:any)=>{if(node && node.dataset.initialized!=='true'){node.scrollTop=selectedIndex*34;node.dataset.initialized='true';}},
                                  onPointerDown:(event:any)=>{
                                    if(event.pointerType==='mouse'&&event.button!==0)return;
                                    event.preventDefault();
                                    const node=event.currentTarget;
                                    node.setPointerCapture?.(event.pointerId);
                                    timePickerPointerDrags.current[columnId]={pointerId:event.pointerId,startY:event.clientY,startScrollTop:node.scrollTop};
                                  },
                                  onPointerMove:(event:any)=>{
                                    const drag=timePickerPointerDrags.current[columnId];
                                    if(!drag||drag.pointerId!==event.pointerId)return;
                                    event.preventDefault();
                                    event.currentTarget.scrollTop=drag.startScrollTop-(event.clientY-drag.startY);
                                  },
                                  onPointerUp:(event:any)=>{
                                    const drag=timePickerPointerDrags.current[columnId];
                                    if(!drag||drag.pointerId!==event.pointerId)return;
                                    delete timePickerPointerDrags.current[columnId];
                                    const node=event.currentTarget;
                                    const snappedIndex=Math.max(0,Math.min(column.values.length-1,Math.round(node.scrollTop/34)));
                                    node.scrollTo({top:snappedIndex*34,behavior:'smooth'});
                                  },
                                  onPointerCancel:(event:any)=>{
                                    delete timePickerPointerDrags.current[columnId];
                                  },
                                  onScroll:(event:any)=>{
                                    const node=event.currentTarget;
                                    const timerKey=columnId;
                                    if(timePickerScrollTimers.current[timerKey])clearTimeout(timePickerScrollTimers.current[timerKey]);
                                    timePickerScrollTimers.current[timerKey]=setTimeout(()=>{
                                      const index=Math.max(0,Math.min(column.values.length-1,Math.round(node.scrollTop/34)));
                                      const value=column.values[index];
                                      setTimePicker((current)=>current&&current.itemId===item.id?{...current,[column.key]:value} as typeof current:current);
                                    },120);
                                  },
                                  style:{width:columnWidth,height:116,overflowY:'auto',overflowX:'hidden',scrollSnapType:'y mandatory',scrollBehavior:'smooth',overscrollBehavior:'contain',backgroundColor:'#FFFFFF',borderRadius:10,border:'1px solid #E8E1D6',boxSizing:'border-box',paddingTop:41,paddingBottom:41,scrollbarWidth:'none',touchAction:'none',cursor:'grab',userSelect:'none'}
                                }, column.values.map((value)=>
                                  React.createElement('div' as any,{key:String(value),style:{height:34,minHeight:34,display:'flex',alignItems:'center',justifyContent:'center',scrollSnapAlign:'center',scrollSnapStop:'always',boxSizing:'border-box'}},renderValue(value))
                                ));
                              }
                              return <View key={column.key} style={{width:columnWidth,height:116,backgroundColor:'#FFFFFF',borderRadius:10,overflow:'hidden',borderWidth:1,borderColor:'#E8E1D6'}}>
                                <ScrollView nestedScrollEnabled snapToInterval={34} decelerationRate="fast" showsVerticalScrollIndicator={false} contentOffset={{x:0,y:selectedIndex*34}} scrollEventThrottle={16} contentContainerStyle={{paddingVertical:41}} onMomentumScrollEnd={(event) => {
                                  const index=Math.max(0,Math.min(column.values.length-1,Math.round(event.nativeEvent.contentOffset.y/34)));
                                  const value=column.values[index];
                                  setTimePicker((current)=>current&&current.itemId===item.id?{...current,[column.key]:value} as typeof current:current);
                                }} onScrollEndDrag={(event) => {
                                  const index=Math.max(0,Math.min(column.values.length-1,Math.round(event.nativeEvent.contentOffset.y/34)));
                                  const value=column.values[index];
                                  setTimePicker((current)=>current&&current.itemId===item.id?{...current,[column.key]:value} as typeof current:current);
                                }}>
                                  {column.values.map((value)=><View key={String(value)} style={{height:34,alignItems:'center',justifyContent:'center'}}>{renderValue(value)}</View>)}
                                </ScrollView>
                                <View pointerEvents="none" style={{position:'absolute',top:41,left:0,right:0,height:34,borderTopWidth:1,borderBottomWidth:1,borderColor:'#B9D3D1',backgroundColor:'rgba(231,240,239,0.35)'}} />
                              </View>;
                            })}
                          </View>
                          <View style={{flexDirection:'row',justifyContent:'flex-end',gap:8,marginTop:10}}>
                            <TouchableOpacity onPress={()=>{setTimePicker(null);setDayTimePickerItemId(null);}} style={{padding:9}}><Text style={{fontSize:11,color:'#78817E',fontWeight:'800'}}>Cancel</Text></TouchableOpacity>
                            <TouchableOpacity disabled={travelItineraryBusy} onPress={()=>saveTravelPlanActivityTime(item.id)} style={{paddingVertical:9,paddingHorizontal:14,backgroundColor:'#174B65',borderRadius:9}}><Text style={{fontSize:11,color:'#FFFFFF',fontWeight:'900'}}>Save time</Text></TouchableOpacity>
                          </View>
                        </View>}
                         </View>;
                         return renderDayDragRow(row,ordered,rowContent,dayTimeEditor);
                       })}
                       {!collapsedTravelPlanDays.includes(date)&&renderAddLogistics('day:'+date,null,date)}
                     </View>)}
                     {itineraryDays.length===0&&<Text style={s.sub}>No days planned yet. Assign a date to an experience or itinerary entry to build your itinerary.</Text>}
                     </View>
                   </View>
                  <View style={s.travelPlanForm}>
                    {renderTravelSectionHeader('add-neighbourhood','Add a neighbourhood')}
                    <View style={[s.travelSectionContent,collapsedTravelSections.includes('add-neighbourhood')&&s.travelSectionHidden]} accessibilityElementsHidden={collapsedTravelSections.includes('add-neighbourhood')} importantForAccessibility={collapsedTravelSections.includes('add-neighbourhood')?'no-hide-descendants':'auto'}>
                      <TextInput style={s.input} placeholder="e.g. Soho, Covent Garden, Notting Hill" value={newAreaName} onChangeText={setNewAreaName} />
                      <TouchableOpacity style={[s.profileSaveButton, (!newAreaName.trim() || addingArea) && s.disabled]} disabled={!newAreaName.trim() || addingArea} onPress={addTravelPlanArea}><Text style={s.profileSaveText}>{addingArea ? 'Adding…' : 'Add neighbourhood'}</Text></TouchableOpacity>
                    </View>
                  </View>
                  {savedActivities.length === 0 && <Text style={s.sub}>Save some experiences to My Ideas first, then you can add them to this plan.</Text>}
                </>}
              </View> : <>{(travelPlansLoading||travelPlanListOwner!==currentUserId&&!travelPlansError) ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Loading your travel plans…</Text></View> : travelPlansError ? <Text style={s.catalogueError}>{travelPlansError}</Text> : travelPlans.length === 0 ? <View style={s.empty}>
                <Text style={{fontSize:52, marginBottom:16}}>🧭</Text><Text style={s.emptyText}>Your next great trip starts here. Create a plan and start gathering the experiences you want to share.</Text>
                {!showCreatePlan && <TouchableOpacity style={s.cta} onPress={() => setShowCreatePlan(true)}><Text style={s.ctaText}>Create your first plan →</Text></TouchableOpacity>}
              </View> : travelPlans.map((plan) => <TouchableOpacity key={plan.id} style={s.travelPlanCard} onPress={() => { setActiveTravelPlan(plan);setShowManageTravelGroup(false);setTravelPlansError(''); }}>
                <View style={s.travelPlanCardTop}><Text style={s.travelPlanCardEyebrow}>{plan.owner_id === session?.user?.id ? 'YOUR TRAVEL PLAN' : 'SHARED WITH YOU'}</Text><Text style={s.travelPlanCardIcon}>✈</Text></View>
                <Text style={s.travelPlanCardTitle}>{plan.name}</Text><Text style={s.travelPlanCardDestination}>⌖  {plan.destination_name}{plan.destination_country ? ', ' + plan.destination_country : ''}</Text>
                <Text style={s.travelPlanCardHint}>A place for your ideas, neighbourhoods and next adventures.</Text><View style={s.travelPlanCardFooter}><Text style={s.travelPlanCardStatus}>{plan.owner_id === session?.user?.id ? 'PERSONAL PLAN · READY TO ORGANISE' : 'SHARED PLAN · READY TO EXPLORE'}</Text></View>
              </TouchableOpacity>)}
              </>}
            </View> : <>
            <View style={s.myListHero}>
              <Text style={s.myListEyebrow}>YOUR NEXT ADVENTURE STARTS HERE</Text>
              <Text style={s.myListTitle}>My List</Text>
              <Text style={s.myListIntro}>Everywhere you want to go, all in one place.</Text>
              <View style={s.myListStats}>
                <View style={s.myListStat}><Text style={s.myListStatValue}>{savedIdeaCount}</Text><Text style={s.myListStatLabel}>SAVED IDEAS</Text></View>
                <View style={s.myListStatDivider} />
                <View style={s.myListStat}><Text style={s.myListStatValue}>{savedDestinationCount}</Text><Text style={s.myListStatLabel}>DESTINATIONS</Text></View>
                <View style={s.myListStatDivider} />
                <View style={s.myListStat}><Text style={s.myListStatValue}>{savedContinentCount}</Text><Text style={s.myListStatLabel}>CONTINENTS</Text></View>
              </View>
            </View>
            {renderMyIdeasSections()}
            </>}
          </View> : <View style={s.listPage}>
            <Text style={s.sectionTitle}>Memories</Text>
            <Text style={s.sub}>The experiences you've completed</Text>
            {completedActivities.length === 0 ? <View style={s.empty}>
              <Text style={{fontSize:52, marginBottom:16}}>📸</Text>
              <Text style={s.emptyText}>Your completed experiences will appear here. When you've done something on your list, mark it as completed to keep the memory.</Text>
              <TouchableOpacity style={s.cta} onPress={() => { setTab('Explore'); setScreen('home'); }}><Text style={s.ctaText}>Discover experiences  →</Text></TouchableOpacity>
            </View> : completedActivities.map((activity) => <TouchableOpacity key={activity.id} style={s.activity} onPress={() => { setActivityCityReturnId(null); setActivityCollectionReturnId(null); setSelectedActivity(activity); setSaveMessage(''); setCompletionMessage('Experience completed! It is now in Memories.'); setTab('Explore'); setScreen('activity'); }}>
              {activity.photoUrl ? <Image source={{uri:activity.photoUrl}} style={s.activityIcon} /> : <View style={[s.activityIcon, {backgroundColor:'#E7EFE7'}]}><Text style={{fontSize:27}}>✓</Text></View>}
              <View style={{flex:1,paddingHorizontal:12}}><Text style={s.tag}>COMPLETED</Text><Text style={s.activityTitle}>{activity.revealedAt ? memoryTitle(activity) : '✦ Tap to reveal your memory'}</Text><Text style={s.sub}>{memoryLocation(activity)}</Text>{!!activity.story?.trim() && <Text style={s.memoryListStory} numberOfLines={2}>{activity.story.trim()}</Text>}</View>
              <Text style={s.plus}>›</Text>
            </TouchableOpacity>)}
          </View>}
        </ScrollView>
        {communityDeleteConfirmation && <View style={{position:'absolute',top:0,left:0,right:0,bottom:0,zIndex:30,backgroundColor:'rgba(24,32,28,0.48)',justifyContent:'center',alignItems:'center',padding:22}}>
          <TouchableOpacity activeOpacity={1} onPress={() => setCommunityDeleteConfirmation(null)} style={{position:'absolute',top:0,left:0,right:0,bottom:0}} />
          <View style={{width:'100%',maxWidth:390,backgroundColor:'#FFF',borderRadius:18,padding:20,borderWidth:1,borderColor:'#EAE6DE'}}>
            <Text style={{fontSize:17,fontWeight:'900',color:'#263B35'}}>{communityDeleteConfirmation.type==='post'?'Delete this post?':'Delete this comment?'}</Text>
            <Text style={{fontSize:12,lineHeight:18,color:'#68736F',marginTop:9}}>{communityDeleteConfirmation.type==='post'?'This will permanently remove the post, its comments and likes.':'This comment will be replaced with “Comment deleted”.'}</Text>
            <View style={{flexDirection:'row',justifyContent:'flex-end',gap:10,marginTop:20}}>
              <TouchableOpacity onPress={() => setCommunityDeleteConfirmation(null)} style={{paddingVertical:11,paddingHorizontal:15,borderRadius:10,borderWidth:1,borderColor:'#D9CFC3'}}><Text style={{fontSize:11,fontWeight:'800',color:'#68736F'}}>Cancel</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => void confirmCommunityDeletion()} style={{paddingVertical:11,paddingHorizontal:15,borderRadius:10,backgroundColor:'#A45F48'}}><Text style={{fontSize:11,fontWeight:'900',color:'#FFF'}}>Delete</Text></TouchableOpacity>
            </View>
          </View>
        </View>}
        {ownCatalogueShareDraft&&<CatalogueShareDialog key={ownCatalogueShareDraft.userId+':'+catalogueShareKey(ownCatalogueShareDraft.preview)}
          userId={ownCatalogueShareDraft.userId} target={ownCatalogueShareDraft.preview}
          isCurrentUser={()=>currentUserIdRef.current===ownCatalogueShareDraft.userId}
          onClose={()=>setCatalogueShareDraft(null)} onSent={()=>void loadConversations(false)}
          onViewConversation={(sent:SentCatalogueShare,recipient:ShareRecipient)=>showDirectConversation(sent.conversationId,recipient.id,recipientLabel(recipient))}/>}
        <View style={s.tabs}>
          {([['Explore','⌕'],['My Lists','♡'],['Community','◎'],['Profile','◯']] as [Tab,string][]).map(([name,icon]) =>
            <TouchableOpacity key={name} style={s.tab} onPress={() => { closeSubmissionScreen();setAdminScreenOwner(null);conversationOpenVersion.current++;setMessagesScreen(false);setActiveConversation(null);setThreadSnapshot(null);setMessageDraft('');if(messagesScreen||sharedCatalogueReturn)setScreen('home');setSharedCatalogueReturn(null);if (name === 'Profile') {setNotificationScreen(false);setViewedProfileId(null);setViewedProfile(null);setViewedProfileMemories([]);setConnectionListType(null);setScreen('home');}setNotificationScreen(false);setTab(name); }}>
              <Text style={[s.tabIcon, tab === name && s.active]}>{icon}</Text>
              <Text style={[s.tabLabel, tab === name && s.active]}>{name}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  adminHero:{backgroundColor:'#E6EFE8',borderRadius:18,padding:18,gap:8},
  adminStats:{flexDirection:'row',flexWrap:'wrap',gap:9,marginBottom:15},
  adminStat:{flexGrow:1,minWidth:100,backgroundColor:'#FFF',borderRadius:12,borderWidth:1,borderColor:'#EEEAE3',padding:12},
  adminStatNumber:{fontSize:22,fontWeight:'800',color:'#174B65'},
  adminRecord:{backgroundColor:'#FFF',borderRadius:14,borderWidth:1,borderColor:'#EEEAE3',padding:13,marginTop:10,gap:6},
  notificationTargetCard:{borderColor:'#4D91A5',borderWidth:2,backgroundColor:'#F7FBF9'},
  adminStatus:{color:'#42584D',backgroundColor:'#E6EFE8',borderRadius:8,paddingHorizontal:8,paddingVertical:5,fontSize:9,fontWeight:'800'},
  questCard:{borderTopWidth:1,borderTopColor:'#EAE5DB',paddingVertical:14,gap:7},
  questHeader:{flexDirection:'row',alignItems:'center',gap:12},
  questIcon:{width:40,height:40,borderRadius:20,backgroundColor:'#E9F0E8',alignItems:'center',justifyContent:'center'},
  questDescription:{fontSize:13,lineHeight:20,color:'#555C54'},
  questActions:{flexDirection:'row',flexWrap:'wrap',gap:8,marginTop:8,alignItems:'center'},
  questButton:{borderWidth:1,borderColor:'#D9D5C9',backgroundColor:'#F7F5F0',paddingVertical:8,paddingHorizontal:12,borderRadius:14},
  questButtonText:{fontSize:11,fontWeight:'800',color:'#42584D'},
  questDangerButton:{backgroundColor:'#FFF6F2',borderColor:'#E8C9BE'},
  questDangerText:{color:'#A45F48'},
  questComposer:{backgroundColor:'#F7F6F1',borderRadius:13,padding:12,marginVertical:8,gap:8},
  questNotes:{minHeight:80,textAlignVertical:'top'},
  collectionSection:{marginTop:28},
  collectionSectionHeading:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:12},
  collectionCard:{backgroundColor:'#FFF',borderRadius:17,borderWidth:1,borderColor:'#EAE5DB',padding:14,marginBottom:10},
  collectionCardRow:{flexDirection:'row',alignItems:'center'},
  collectionProgress:{marginTop:10,gap:7},
  collectionProgressText:{fontSize:12,fontWeight:'700',color:'#536C62'},
  collectionProgressTrack:{height:6,borderRadius:3,backgroundColor:'#E5EAE5',overflow:'hidden'},
  collectionProgressFill:{height:6,borderRadius:3,backgroundColor:'#397454'},
  collectionEarned:{fontSize:12,fontWeight:'800',color:'#397454',marginTop:3},
  collectionItemNumber:{fontSize:17,fontWeight:'800',color:'#6F604B'},
  safe:{flex:1,backgroundColor:'#F7F5ED'}, app:{flex:1,backgroundColor:'#F7F5ED'},
  authPage:{flex:1},authContent:{paddingHorizontal:26,paddingTop:44,paddingBottom:40},
  authHero:{backgroundColor:'#263B35',borderRadius:24,padding:23,marginTop:28,marginBottom:28},
  authTitle:{color:'#FFF9F1',fontSize:34,lineHeight:39,fontWeight:'800',letterSpacing:-1,marginTop:12},
  input:{backgroundColor:'#FFF',borderWidth:1,borderColor:'#EAE6DE',borderRadius:13,paddingHorizontal:15,paddingVertical:14,fontSize:14,color:'#282B27',marginTop:12},
  authButton:{alignSelf:'stretch',alignItems:'center',marginTop:18},disabled:{opacity:0.65},
  authMessage:{color:'#9B553E',fontSize:12,lineHeight:18,marginTop:12},
  switchAuth:{textAlign:'center',color:'#B56549',fontWeight:'700',fontSize:12,marginTop:22},
  configWarning:{color:'#9B553E',fontSize:11,lineHeight:16,textAlign:'center',marginTop:18},
  loading:{flex:1,alignItems:'center',justifyContent:'center',gap:12},
  header:{paddingHorizontal:24,paddingTop:12,paddingBottom:16,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  notificationBell:{width:40,height:40,borderRadius:20,backgroundColor:'#F2EAE2',alignItems:'center',justifyContent:'center'},notificationBellText:{fontSize:22,color:'#8E5845'},notificationDot:{position:'absolute',right:7,top:6,width:9,height:9,borderRadius:5,backgroundColor:'#D65F4A',borderWidth:1,borderColor:'#FFF'},
  notificationRow:{backgroundColor:'#FFF',borderRadius:15,padding:13,marginTop:10,flexDirection:'row',alignItems:'center',gap:11,borderWidth:1,borderColor:'#F0EDE7'},notificationUnread:{backgroundColor:'#FCF6F1',borderColor:'#E8D5C8'},notificationIcon:{width:42,height:42,borderRadius:21,backgroundColor:'#F1E8DE',alignItems:'center',justifyContent:'center'},notificationUnreadDot:{width:8,height:8,borderRadius:4,backgroundColor:'#C96E4F'},
  logo:{fontSize:25,fontWeight:'800',letterSpacing:-1.2,color:'#263238'},accent:{color:'#D88968'},
  kicker:{marginTop:3,fontSize:9,fontWeight:'700',letterSpacing:1.8,color:'#898C85'},
  avatar:{width:42,height:42,borderRadius:21,backgroundColor:'#F0E7DC',alignItems:'center',justifyContent:'center',overflow:'hidden'},headerProfileButton:{width:68,alignItems:'center',justifyContent:'center',gap:3},headerAvatarImage:{width:42,height:42,borderRadius:21},headerAccountLabel:{maxWidth:68,color:'#777B74',fontSize:9,fontWeight:'700',textAlign:'center'},
  avatarText:{color:'#C56D4D',fontSize:22},content:{width:'100%',maxWidth:1240,alignSelf:'center',paddingHorizontal:22,paddingBottom:28},
  exploreSectionsRow:{flexDirection:'row',alignItems:'stretch',gap:16},
  hero:{borderRadius:24,backgroundColor:'#244E4C',overflow:'hidden'},
  heroWide:{flexDirection:'row',minHeight:316},
  heroMedia:{height:196,position:'relative',backgroundColor:'#D5BDA0',overflow:'hidden'},
  heroMediaWide:{position:'absolute',right:0,top:0,width:'85%',height:'100%',backgroundColor:'#244E4C',overflow:'hidden'},
  heroImage:{position:'absolute',left:0,right:0,top:0,bottom:0,width:'100%',height:'100%'},
  heroCopy:{padding:24,justifyContent:'center'},
  heroCopyWide:{width:'48%',padding:32,zIndex:1},
  heroFadeWide:{position:'absolute',left:0,top:0,bottom:0,width:'64%',height:'100%'},
  heroFadeMobile:{position:'absolute',left:0,right:0,bottom:0,width:'100%',height:84},
  eyebrow:{color:'#F2C477',fontSize:10,fontWeight:'800',letterSpacing:2},
  heroTitle:{color:'#FFF9F0',fontSize:39,lineHeight:42,fontWeight:'800',letterSpacing:-1.5,marginTop:14},
  heroBody:{color:'#DCE8E0',fontSize:14,lineHeight:21,maxWidth:310,marginTop:13},
  cta:{alignSelf:'flex-start',backgroundColor:'#F2C477',borderRadius:22,paddingVertical:12,paddingHorizontal:17,marginTop:18},
  ctaText:{color:'#174B65',fontSize:12,fontWeight:'800'},flight:{position:'absolute',right:18,top:20,fontSize:82,opacity:0.22},
  heading:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginTop:28,marginBottom:14},
  sectionTitle:{color:'#242923',fontSize:21,fontWeight:'800',letterSpacing:-0.6},sub:{color:'#898C85',fontSize:11,marginTop:4},
  seeAll:{color:'#C96E4F',fontWeight:'700',fontSize:11},cityRow:{gap:12,paddingRight:22},
  areaSection:{backgroundColor:'#F5F1EA',borderRadius:22,padding:17,marginTop:16,marginBottom:12,borderWidth:1,borderColor:'#EAE3D9'},
   areaHeadingRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
   areaHeadingCopy:{flex:1},
   areaEyebrow:{color:'#B56549',fontSize:9,fontWeight:'900',letterSpacing:1.5},
   areaTitle:{color:'#263B35',fontSize:27,fontWeight:'900',letterSpacing:-0.7,marginTop:7},
   areaSubtitle:{color:'#73776F',fontSize:11,lineHeight:16,marginTop:5},
   areaPin:{fontSize:31,marginLeft:12},
   areaPreviewNotice:{backgroundColor:'#EAE3D9',borderRadius:11,padding:10,marginTop:15},
   areaPreviewNoticeText:{color:'#8E533E',fontSize:8,fontWeight:'900',letterSpacing:1},
   areaPreviewBody:{color:'#686C66',fontSize:10,lineHeight:14,marginTop:4},
   areaEventList:{gap:9,marginTop:12},
   areaEventCard:{backgroundColor:'#FFFFFF',borderRadius:14,padding:11,flexDirection:'row',alignItems:'center',borderWidth:1,borderColor:'#EEEAE3'},
   areaEventIcon:{width:48,height:48,borderRadius:12,alignItems:'center',justifyContent:'center'},
   areaEventEmoji:{fontSize:24},
   areaEventInfo:{flex:1,paddingHorizontal:11},
   areaEventCategory:{color:'#B56549',fontSize:8,fontWeight:'900',letterSpacing:0.8},
   areaEventTitle:{color:'#282B27',fontSize:13,fontWeight:'800',marginTop:3},
   areaEventMeta:{color:'#898C85',fontSize:9,marginTop:4},
   areaEventArrow:{color:'#C96E4F',fontSize:25,fontWeight:'500',paddingHorizontal:3},
   alleyHeader:{backgroundColor:'#EAF1EF',borderRadius:22,padding:18,marginTop:18,marginBottom:12,overflow:'hidden',borderWidth:1.5,borderColor:'#C3D8D9',borderLeftWidth:4,borderLeftColor:'#4D91A5'},
  alleyTitle:{color:'#174B65',fontSize:29,lineHeight:34,fontWeight:'900',letterSpacing:-0.8,marginTop:13},
  alleySubtitle:{color:'#52666C',fontSize:11,lineHeight:17,marginTop:7,maxWidth:300},
  alleyPager:{},
  alleyPage:{paddingTop:17},
  alleyCard:{minHeight:205,backgroundColor:'#FFFEFC',borderRadius:17,padding:17,borderWidth:1.5,borderColor:'#C8DCDD',borderLeftWidth:4,borderLeftColor:'#4D91A5',justifyContent:'space-between',shadowColor:'#174B65',shadowOffset:{width:0,height:3},shadowOpacity:0.07,shadowRadius:7,elevation:2},
  alleyCardTop:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:14},
  alleyCardNumber:{color:'#174B65',fontSize:9,fontWeight:'900',letterSpacing:1.3},
  alleyCardEmoji:{fontSize:29},
  alleyCardCategory:{color:'#4D91A5',fontSize:9,fontWeight:'900',letterSpacing:1.1},
  alleyCardTitle:{color:'#282B27',fontSize:22,lineHeight:27,fontWeight:'800',marginTop:9,minHeight:54},
  alleyCardLocation:{color:'#898C85',fontSize:11,marginTop:8},
  alleyCardBottom:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginTop:20,paddingTop:13,borderTopWidth:1,borderTopColor:'#F0EDE7'},
  alleyCardHint:{color:'#898C85',fontSize:9,flex:1},
  alleyCardLink:{color:'#D88968',fontSize:11,fontWeight:'900',marginLeft:8},
  alleyPagerFooter:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingTop:13},
  alleyDots:{flexDirection:'row',alignItems:'center',gap:6},
  alleyDot:{width:6,height:6,borderRadius:4,backgroundColor:'#C9CEC9'},
  alleyDotActive:{width:19,backgroundColor:'#4D91A5'},
  alleyCounter:{color:'#626C67',fontSize:10,fontWeight:'700'},
  featuredDestination:{backgroundColor:'#263B35',borderRadius:22,padding:21,minHeight:220,overflow:'hidden'},
  featuredTopline:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  featuredEyebrow:{color:'#237F78',fontSize:9,fontWeight:'900',letterSpacing:1.7},
  featuredPill:{color:'#268F88',fontSize:8,fontWeight:'900',letterSpacing:1,backgroundColor:'rgba(255,255,255,0.12)',paddingVertical:6,paddingHorizontal:9,borderRadius:12},
  featuredEmoji:{fontSize:38,marginTop:18},featuredTitle:{color:'#FFF9F1',fontSize:29,fontWeight:'900',letterSpacing:-0.8,marginTop:5},
  featuredCountry:{color:'#D8DED8',fontSize:11,marginTop:5},featuredButton:{alignSelf:'flex-start',backgroundColor:'#E18A68',borderRadius:20,paddingVertical:10,paddingHorizontal:15,marginTop:16},
  featuredButtonText:{color:'#241F1B',fontSize:11,fontWeight:'900'},categoryRow:{gap:8,paddingRight:22},
  categoryChip:{borderWidth:1,borderColor:'#E7E0D7',backgroundColor:'#FFF',borderRadius:20,paddingVertical:10,paddingHorizontal:13},
  categoryChipActive:{backgroundColor:'#263B35',borderColor:'#263B35'},categoryChipText:{color:'#686C66',fontSize:10,fontWeight:'700'},categoryChipTextActive:{color:'#FFF9F1'},
  exploreDestinationFilters:{gap:8,marginBottom:14},
  exploreDestinationFilterRow:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:8},
  exploreDestinationInput:{flex:1,minWidth:155,marginTop:0,paddingVertical:11},
  exploreCountryButton:{maxWidth:'100%',borderRadius:13,borderWidth:1,borderColor:'#E7E0D7',backgroundColor:'#FFF',paddingHorizontal:14,paddingVertical:14},
  exploreCountryPanel:{padding:12,borderRadius:14,borderWidth:1,borderColor:'#E7E0D7',backgroundColor:'#FFFDF8',gap:10},
  exploreRegionStatus:{flexDirection:'row',alignItems:'center',gap:10,marginBottom:12},
  exploreRegionPanel:{borderRadius:18,backgroundColor:'#F2F5F0',borderWidth:1,borderColor:'#DFE8DF',padding:13,gap:11,marginBottom:16},
  exploreRegionHeader:{flexDirection:'row',alignItems:'center',gap:10},
  exploreRegionHeading:{color:'#263B35',fontWeight:'800',fontSize:16},
  exploreRegionGrid:{flexDirection:'row',flexWrap:'wrap',gap:9},
  exploreRegionCard:{flexBasis:150,flexGrow:1,minWidth:128,maxWidth:300,borderRadius:13,backgroundColor:'#FFFDF8',borderWidth:1,borderColor:'#DCE5DD',padding:12,justifyContent:'center',gap:4},
  exploreRegionCardActive:{backgroundColor:'#263B35',borderColor:'#263B35'},
  exploreRegionKind:{fontSize:10,fontWeight:'700',color:'#92614A',textTransform:'capitalize'},
  exploreRegionKindActive:{color:'#F0B79C'},
  exploreRegionName:{fontSize:15,fontWeight:'800',color:'#263B35'},
  exploreRegionNameActive:{color:'#FFF9F1'},
  exploreRegionMeta:{fontSize:11,lineHeight:16,color:'#59776D'},
  exploreRegionMetaActive:{color:'#D8E8D9'},
  exploreInterestRow:{flexDirection:'row',flexWrap:'wrap',gap:8},
  city:{width:234,borderRadius:20,overflow:'hidden',backgroundColor:'#FFFDF8',borderWidth:1,borderColor:'#E4E8E3',shadowColor:'#174B65',shadowOffset:{width:0,height:5},shadowOpacity:0.08,shadowRadius:12,elevation:3},
  cityArtwork:{height:104,justifyContent:'center',alignItems:'center',overflow:'hidden'},
  cityArtworkOrb:{position:'absolute',width:116,height:116,borderRadius:58,backgroundColor:'rgba(255,255,255,0.42)',right:-12,top:-26},
  cityIcon:{fontSize:48, zIndex:1},
  cityExplorePill:{position:'absolute',left:11,top:11,backgroundColor:'rgba(255,255,255,0.78)',paddingHorizontal:9,paddingVertical:5,borderRadius:12},
  cityExplorePillText:{fontSize:8,fontWeight:'900',letterSpacing:1,color:'#174B65'},
  cityInfo:{paddingHorizontal:13,paddingTop:11,paddingBottom:12,backgroundColor:'#FFFEFC'},
  cityName:{fontSize:20,color:'#263B35',fontWeight:'800',letterSpacing:-0.5},
  cityCountry:{fontSize:12,color:'#596D65',marginTop:3},
  exploreCityCount:{color:'#59776D',fontSize:11,fontWeight:'700',marginTop:9},
  exploreCityPreview:{backgroundColor:'#F4F2E9',borderRadius:10,padding:10,marginTop:12,minHeight:69},
  exploreCityPreviewLabel:{color:'#92614A',fontSize:9,fontWeight:'800',letterSpacing:0.8,marginBottom:4},
  exploreCityPreviewTitle:{color:'#263B35',fontSize:12,fontWeight:'700',lineHeight:17},
  exploreCityProgress:{marginTop:11,gap:5},
  exploreCityProgressText:{color:'#486B58',fontSize:10,fontWeight:'700'},
  exploreCityTrack:{height:5,borderRadius:5,backgroundColor:'#E2E8DE',overflow:'hidden'},
  exploreCityFill:{height:5,borderRadius:5,backgroundColor:'#4D8B77'},
  cityMeta:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginTop:10,paddingTop:8,borderTopWidth:1,borderTopColor:'#EEF0EC'},
  cityCount:{fontSize:9,color:'#4D91A5',fontWeight:'800'},cityArrow:{fontSize:16,color:'#D88968',fontWeight:'800'},
  activityDetailLink:{flex:1,flexDirection:'row',alignItems:'center',minWidth:0},
  communityPhotoPreview:{width:'100%',height:180,borderRadius:12,backgroundColor:'#F4F1EB'},
  linkedExperienceCard:{backgroundColor:'#F8F6F0',borderWidth:1,borderColor:'#E6E0D4',borderRadius:12,padding:10,marginTop:12},
  linkedExperienceRow:{flexDirection:'row',alignItems:'center',gap:8},
  linkedExperienceHint:{color:'#6F786F',fontSize:10,fontWeight:'700',marginTop:5},
  bucketButton:{width:44,height:44,borderRadius:22,borderWidth:1,borderColor:'#D9D5C9',backgroundColor:'#FFFDF7',alignItems:'center',justifyContent:'center',marginLeft:8},
  bucketButtonSaved:{backgroundColor:'#FFF2C7',borderColor:'#D1A039'},
  bucketButtonDisabled:{opacity:0.65},
  bucketIcon:{width:24,height:25,alignItems:'center',justifyContent:'center'},
  bucketHandle:{width:16,height:11,borderWidth:2,borderColor:'#817D73',borderTopLeftRadius:10,borderTopRightRadius:10,borderBottomWidth:0},
  bucketHandleSaved:{borderColor:'#A97919'},
  bucketBody:{width:21,height:14,backgroundColor:'#F8F5ED',borderWidth:2,borderColor:'#817D73',borderBottomLeftRadius:6,borderBottomRightRadius:6},
  bucketBodySaved:{backgroundColor:'#D8A63C',borderColor:'#A97919'},
  bucketCompleted:{fontSize:20,fontWeight:'800',color:'#397454'},
  savedDetailButton:{backgroundColor:'#F2D98D',borderColor:'#D1A039'},
  activityInfo:{flex:1,paddingHorizontal:13},
  activityLocation:{color:'#718087',fontSize:11,marginTop:4},
  activityArrow:{width:32,height:32,borderRadius:16,backgroundColor:'#F7F1E6',alignItems:'center',justifyContent:'center'},
  activityArrowText:{color:'#174B65',fontSize:17,fontWeight:'800'},
  backLink:{marginBottom:16,paddingVertical:6},backText:{color:'#B56549',fontSize:12,fontWeight:'800'},
  cityBucketOverlay:{position:'absolute',right:6,top:6},
  cityVisitedPill:{backgroundColor:'#E4F0E5'},
  cityVisitedPillText:{color:'#397454'},
  cityActionsRow:{flexDirection:'row',gap:9,marginTop:15},
  cityAction:{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',gap:9,padding:11,minHeight:68,backgroundColor:'#FFFEFC',borderWidth:1,borderColor:'#D9CFC3',borderRadius:13},
  citySaveSelected:{backgroundColor:'#FFF2C7',borderColor:'#D1A039'},
  cityVisitSelected:{backgroundColor:'#E7F0E7',borderColor:'#98BB9D'},
  cityActionDisabled:{opacity:0.65},
  cityActionTitle:{fontSize:12,fontWeight:'800',color:'#282B27'},
  cityActionHint:{fontSize:10,color:'#686C66',marginTop:3},
  cityVisitIcon:{width:30,height:30,borderRadius:15,borderWidth:1.5,borderColor:'#8E9F93',alignItems:'center',justifyContent:'center',backgroundColor:'#F5F7F1'},
  cityVisitIconSelected:{backgroundColor:'#397454',borderColor:'#397454'},
  cityVisitIconText:{fontSize:19,fontWeight:'800',color:'#587064'},
  cityVisitIconTextSelected:{color:'#FFF'},
  cityStatusText:{fontSize:10,fontWeight:'800',color:'#397454',marginTop:3},
  ideasLayoutTools:{gap:9,marginBottom:12},
  ideasLayoutRow:{flexDirection:'row',alignItems:'center',gap:7,backgroundColor:'#FFF',borderRadius:12,padding:10,borderWidth:1,borderColor:'#EEEAE3'},
  ideasSectionHeader:{flexDirection:'row',alignItems:'center',minHeight:44,paddingVertical:3},
  ideasSectionHeaderOpen:{marginBottom:10},
  myListCitiesSection:{backgroundColor:'#FFF',padding:13,borderRadius:17,borderWidth:1,borderColor:'#EEEAE3',marginBottom:15},
  myListCityEmpty:{paddingVertical:14,gap:8},
  myListCityRow:{flexDirection:'row',alignItems:'center',paddingVertical:11,borderTopWidth:1,borderTopColor:'#F0EDE7'},
  cityDiscoveryTabs:{flexDirection:'row',gap:8,marginTop:14,marginBottom:4},
  cityDiscoveryTab:{flex:1,minWidth:0,borderWidth:1,borderColor:'#D9DAD2',borderRadius:14,paddingHorizontal:12,paddingVertical:13,backgroundColor:'#FFF'},
  cityDiscoveryTabActive:{backgroundColor:'#174B65',borderColor:'#174B65'},
  cityDiscoveryTabText:{color:'#27444A',fontSize:15,fontWeight:'800'},
  cityDiscoveryTabCount:{fontSize:12,color:'#59615D',marginTop:4},
  cityDiscoveryTabTextActive:{color:'#FFF'},
  cityDiscoveryDescription:{color:'#526664',fontSize:13,lineHeight:20,marginTop:12,marginBottom:12},
  cityDiscoveryFilters:{gap:10,marginBottom:12,padding:12,borderRadius:14,backgroundColor:'#F5F7F2',borderWidth:1,borderColor:'#DDE5DE'},
  cityDiscoveryResults:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:8},
  cityDiscoveryResultText:{color:'#526664',fontSize:12,flexShrink:1},
  cityHero:{backgroundColor:'#F1E8DE',borderRadius:22,padding:22,marginBottom:8},cityHeroIcon:{fontSize:42},cityHeroTitle:{fontSize:32,fontWeight:'800',color:'#282B27',marginTop:8},
  cityDescription:{color:'#686C66',fontSize:13,lineHeight:19,marginTop:12},detailHero:{backgroundColor:'#F1E8DE',borderRadius:22,padding:22,marginBottom:18},
  detailEmoji:{fontSize:52,marginBottom:16},detailTitle:{fontSize:28,lineHeight:34,fontWeight:'800',color:'#282B27',marginTop:8},
  detailDescription:{color:'#686C66',fontSize:14,lineHeight:22,marginTop:8},duration:{color:'#898C85',fontSize:12,marginTop:16},
  saveButton:{alignSelf:'stretch',alignItems:'center',paddingVertical:16},
  scratchCard:{backgroundColor:'#263B35',borderRadius:20,padding:22,marginTop:22,marginBottom:10},scratchEyebrow:{color:'#D6B99D',fontSize:9,fontWeight:'800',letterSpacing:1.6},scratchTitle:{color:'#FFF9F1',fontSize:22,lineHeight:28,fontWeight:'800',marginTop:14},scratchCopy:{color:'#D8DED8',fontSize:12,lineHeight:18,marginTop:8},scratchSurface:{backgroundColor:'#D9B99C',borderRadius:16,padding:18,marginTop:18,minHeight:112,justifyContent:'center',borderWidth:2,borderColor:'#E8CFB8'},scratchSurfaceTitle:{color:'#3D342D',fontSize:11,fontWeight:'900',letterSpacing:1.5,textAlign:'center'},scratchSurfaceCopy:{color:'#5E5146',fontSize:11,lineHeight:17,textAlign:'center',marginTop:8},scratchTrack:{height:7,backgroundColor:'#B99A7F',borderRadius:5,overflow:'hidden',marginTop:14},scratchFill:{height:7,backgroundColor:'#F8E8D8',borderRadius:5},scratchHint:{color:'#6A5849',fontSize:9,fontWeight:'700',textAlign:'right',marginTop:6},
  successMessage:{color:'#397454',fontSize:13,fontWeight:'700',marginTop:18},
  publicRatingSummary:{color:'#9A5A28',fontSize:12,fontWeight:'800',marginTop:5},publicRatingPanel:{backgroundColor:'#FFF',borderRadius:18,borderWidth:1,borderColor:'#EEEAE3',padding:16,marginTop:16,gap:6},publicRatingConsent:{flexDirection:'row',gap:10,alignItems:'center',padding:12,backgroundColor:'#F3F7F2',borderRadius:12,borderWidth:1,borderColor:'#DCE8DC'},
  memoryComposer:{backgroundColor:'#FFF',borderRadius:18,borderWidth:1,borderColor:'#EEEAE3',padding:16,marginTop:18},photoPicker:{height:150,borderRadius:14,borderWidth:1,borderStyle:'dashed',borderColor:'#D9CFC3',backgroundColor:'#FBF9F6',alignItems:'center',justifyContent:'center',marginTop:14,overflow:'hidden'},photoPickerText:{color:'#B56549',fontSize:13,fontWeight:'800'},photoPreview:{width:'100%',height:'100%',resizeMode:'cover'},storyInput:{height:110,textAlignVertical:'top'},memoryFieldLabel:{color:'#686C66',fontSize:11,fontWeight:'800',marginTop:16},ratingRow:{flexDirection:'row',gap:12,marginTop:8},ratingStar:{fontSize:27,color:'#D9CFC3'},ratingStarSelected:{color:'#D78A4E'},cancelComposer:{alignSelf:'center',padding:12,marginTop:4},memoryJournal:{backgroundColor:'#FFF',borderRadius:18,padding:16,marginTop:16,borderWidth:1,borderColor:'#EEEAE3'},memoryPhoto:{width:'100%',height:210,borderRadius:12,marginTop:12,resizeMode:'cover'},memoryStory:{color:'#4D514B',fontSize:14,lineHeight:22,marginTop:12},memoryMeta:{color:'#898C85',fontSize:11,marginTop:8},
  memoryDetail:{backgroundColor:'#FFF',borderRadius:22,overflow:'hidden',borderWidth:1,borderColor:'#EEEAE3',marginBottom:18},
  memoryCover:{width:'100%',height:270,resizeMode:'cover'},memoryCoverEmpty:{backgroundColor:'#F1E8DE',alignItems:'center',justifyContent:'center'},
  memoryDetailBody:{padding:20},memoryDetailTitle:{color:'#242923',fontSize:28,lineHeight:34,fontWeight:'800',letterSpacing:-0.8,marginTop:8},
  memoryDetailLocation:{color:'#686C66',fontSize:12,fontWeight:'600',marginTop:8},
  memoryDetailMeta:{flexDirection:'row',flexWrap:'wrap',gap:8,marginTop:14},
  memoryMetaPill:{backgroundColor:'#F7F2EC',borderRadius:16,paddingVertical:7,paddingHorizontal:11},
  memoryMetaPillText:{color:'#7B6759',fontSize:11,fontWeight:'700'},
  memoryDetailStory:{color:'#4D514B',fontSize:14,lineHeight:23,marginTop:18},
  memoryPointsRow:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',borderTopWidth:1,borderTopColor:'#EEEAE3',marginTop:20,paddingTop:16},
  messageBubble:{maxWidth:'84%',borderRadius:16,padding:12,marginBottom:4},messageMine:{alignSelf:'flex-end',backgroundColor:'#263B35'},messageTheirs:{alignSelf:'flex-start',backgroundColor:'#FFF',borderWidth:1,borderColor:'#EEEAE3'},messageBody:{fontSize:13,lineHeight:19},messageMineText:{color:'#FFF9F1'},messageTheirsText:{color:'#282B27'},messageTime:{fontSize:8,marginTop:6,opacity:0.7},messageComposer:{flexDirection:'row',alignItems:'flex-end',gap:8,marginTop:16,paddingTop:10,borderTopWidth:1,borderTopColor:'#EEEAE3'},messageInput:{flex:1,minHeight:44,maxHeight:110,backgroundColor:'#FFF',borderWidth:1,borderColor:'#E8E1D8',borderRadius:14,padding:12,color:'#282B27'},messageSend:{backgroundColor:'#263B35',borderRadius:14,paddingVertical:13,paddingHorizontal:16},messageSendText:{color:'#FFF9F1',fontSize:12,fontWeight:'800'},messageUnread:{backgroundColor:'#C96E4F',borderRadius:12,minWidth:22,height:22,alignItems:'center',justifyContent:'center'},messageUnreadText:{color:'#FFF',fontSize:10,fontWeight:'800'},
  privateShareButton:{alignSelf:'flex-start',paddingVertical:10,paddingHorizontal:14,borderWidth:1,borderColor:'#DCE5DD',borderRadius:12,backgroundColor:'#F6F8F3',marginVertical:9},
  privateShareCompact:{alignSelf:'flex-start',paddingVertical:8,marginTop:4},
  privateShareButtonText:{fontSize:12,fontWeight:'800',color:'#397454'},
  messageWithShare:{width:320,maxWidth:'92%'},
  directShareCard:{marginTop:9,padding:11,borderRadius:12,backgroundColor:'#FFFDF8',borderWidth:1,borderColor:'#DFE5DC',gap:8},
  directShareRow:{flexDirection:'row',alignItems:'center',gap:10},
  directShareIcon:{width:50,height:50,borderRadius:12,backgroundColor:'#E5EDE2',alignItems:'center',justifyContent:'center'},
  directShareActions:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},
  directShareOpen:{flex:1,minHeight:40,borderRadius:10,backgroundColor:'#EDF2E9',justifyContent:'center',paddingHorizontal:11},
  memoryPointsLabel:{color:'#898C85',fontSize:8,fontWeight:'800',letterSpacing:1},
  memoryPointsValue:{color:'#397454',fontSize:19,fontWeight:'900',marginTop:4},
  memoryBonusHint:{color:'#A16B50',fontSize:10,fontWeight:'700',maxWidth:120,textAlign:'right'},
  viewListsLink:{alignSelf:'center',padding:16},listPage:{paddingTop:8},
  travelPlanBack:{paddingVertical:8,marginBottom:10},travelPlanBackText:{color:'#39758A',fontWeight:'800',fontSize:13},
  travelPlanDetailHero:{backgroundColor:'#174B65',borderRadius:20,padding:19,marginBottom:18},
  travelPlanDetailTitle:{color:'#FFF',fontSize:26,fontWeight:'900',marginTop:10},travelPlanDetailSub:{color:'#D9E5E6',fontSize:11,marginTop:14,fontWeight:'700'},
  travelPlanSectionTitle:{color:'#263238',fontSize:17,fontWeight:'900',marginBottom:6},
  travelSectionHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10,minHeight:43},
  travelSectionHeading:{color:'#263238',fontSize:18,fontWeight:'900'},
  travelSectionSummary:{color:'#68736F',fontSize:11,fontWeight:'700',marginTop:4},
  travelSectionChevron:{width:35,height:35,borderRadius:10,alignItems:'center',justifyContent:'center',backgroundColor:'#E8F0EF'},
  travelSectionChevronText:{fontSize:22,fontWeight:'800',color:'#39758A'},
  travelSectionContent:{gap:9},travelSectionHidden:{display:'none'},
  travelPlanAreaCard:{backgroundColor:'#FFF',borderRadius:17,padding:15,marginTop:13,borderWidth:1,borderColor:'#E8E1D6'},
  travelPlanAreaHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingBottom:10,borderBottomWidth:1,borderBottomColor:'#EEEAE2'},
  travelPlanAreaName:{color:'#263238',fontSize:17,fontWeight:'900'},travelPlanAreaCount:{color:'#8A7568',fontSize:10,marginTop:3},travelPlanAreaPin:{fontSize:22,color:'#4D91A5'},
  travelPlanLinkedItem:{flexDirection:'row',alignItems:'center',paddingVertical:11,borderBottomWidth:1,borderBottomColor:'#F0EDE7'},
  travelPlanLinkedTitle:{color:'#263238',fontSize:12,fontWeight:'800'},travelPlanLinkedCheck:{color:'#4D91A5',fontSize:17,fontWeight:'900'},
  travelPlanAddIdeaLink:{paddingVertical:12},travelPlanAddIdeaText:{color:'#A45F48',fontSize:11,fontWeight:'900'},
  travelPlanPickerItem:{flexDirection:'row',alignItems:'center',paddingVertical:10,paddingHorizontal:9,backgroundColor:'#F7F5ED',borderRadius:10,marginBottom:6},
  travelPlanPickerAction:{color:'#39758A',fontSize:10,fontWeight:'900'},
  travelLogisticsBody:{padding:12,borderRadius:12,backgroundColor:'#F3F7F3',borderWidth:1,borderColor:'#DCE6DB',marginVertical:5,gap:9},
  travelLogisticsIcon:{width:42,height:42,borderRadius:12,backgroundColor:'#E2EDE6',alignItems:'center',justifyContent:'center'},
  travelLogisticsKind:{fontSize:10,fontWeight:'800',letterSpacing:0.7,color:'#577B6D'},
  travelLogisticsTitle:{fontSize:14,fontWeight:'800',color:'#263238'},
  travelLogisticsMeta:{fontSize:12,lineHeight:17,color:'#64766F'},
  travelLogisticsReference:{borderRadius:8,padding:9,backgroundColor:'#FFFFFF',gap:3},
  travelLogisticsNote:{fontSize:13,lineHeight:19,color:'#41554E'},
  travelLogisticsActions:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:8},
  travelLogisticsAction:{paddingVertical:8,paddingHorizontal:10,borderRadius:8,backgroundColor:'#FFF'},
  travelLogisticsAdd:{alignSelf:'flex-start',paddingVertical:10,paddingHorizontal:12,borderRadius:9,backgroundColor:'#E8F0EF',marginVertical:5},
  travelDayMove:{width:36,height:32,alignItems:'center',justifyContent:'center',backgroundColor:'#F7F5ED',borderWidth:1,borderColor:'#E8E1D6',borderRadius:8},
  myListSectionSwitch:{flexDirection:'row',backgroundColor:'#EDE9DF',borderRadius:15,padding:4,marginBottom:16},
  myListSectionTab:{flex:1,paddingVertical:11,paddingHorizontal:8,borderRadius:12,alignItems:'center'},
  myListSectionTabActive:{backgroundColor:'#174B65'},myListSectionTabText:{color:'#53636A',fontSize:13,fontWeight:'800'},
  myListSectionTabTextActive:{color:'#FFF'},myListSectionTabHint:{color:'#78817E',fontSize:9,marginTop:3},
  myListSectionTabHintActive:{color:'#D9E5E6'},travelPlansHero:{backgroundColor:'#174B65',borderRadius:22,padding:20,marginBottom:18,overflow:'hidden'},
  travelPlanCreateButton:{alignSelf:'flex-start',backgroundColor:'#F2C477',paddingVertical:11,paddingHorizontal:15,borderRadius:12,marginTop:18},
  travelPlanCreateButtonText:{color:'#263238',fontSize:12,fontWeight:'900'},
  travelPlanForm:{backgroundColor:'#FFF',borderRadius:17,padding:16,marginBottom:17,borderWidth:1,borderColor:'#E8E1D6',gap:10},
  travelPlanCard:{backgroundColor:'#FFF',borderRadius:18,padding:17,marginBottom:13,borderWidth:1,borderColor:'#E8E1D6'},
  travelPlanCardTop:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
  travelPlanCardEyebrow:{color:'#A16B50',fontSize:9,fontWeight:'900',letterSpacing:1.3},travelPlanCardIcon:{fontSize:23},
  travelPlanCardTitle:{color:'#263238',fontSize:21,fontWeight:'900',marginTop:10},travelPlanCardDestination:{color:'#39758A',fontSize:13,fontWeight:'800',marginTop:5},
  travelPlanCardHint:{color:'#68736F',fontSize:11,lineHeight:17,marginTop:10},travelPlanCardFooter:{borderTopWidth:1,borderTopColor:'#EEEAE2',marginTop:14,paddingTop:11},
  travelPlanCardStatus:{color:'#8E5845',fontSize:8,fontWeight:'900',letterSpacing:1},
  myListHero:{backgroundColor:'#174B65',borderRadius:22,padding:20,marginBottom:18,overflow:'hidden'},
  myListEyebrow:{color:'#F2C477',fontSize:9,fontWeight:'900',letterSpacing:1.6},
  myListTitle:{color:'#F7F5ED',fontSize:32,fontWeight:'900',letterSpacing:-1,marginTop:7},
  myListIntro:{color:'#E1EBED',fontSize:12,lineHeight:18,marginTop:4},
  myListStats:{flexDirection:'row',alignItems:'center',marginTop:22},
  myListStat:{flex:1},
  myListStatValue:{color:'#FFF',fontSize:24,fontWeight:'900'},
  myListStatLabel:{color:'#D9E5E6',fontSize:8,fontWeight:'800',letterSpacing:1,marginTop:3},
  myListStatDivider:{width:1,height:31,backgroundColor:'rgba(255,255,255,0.22)',marginHorizontal:12},
  myListControls:{backgroundColor:'#F3EFE7',borderRadius:17,padding:14,marginBottom:17,borderWidth:1,borderColor:'#E8E1D6'},
  myListControlTitle:{color:'#8E5845',fontSize:9,fontWeight:'900',letterSpacing:1.3,marginBottom:11},
  myListChipRow:{flexDirection:'row',flexWrap:'wrap',gap:7},
  myListChip:{paddingVertical:8,paddingHorizontal:11,borderRadius:18,backgroundColor:'#FFF',borderWidth:1,borderColor:'#E8E1D6'},
  myListChipActive:{backgroundColor:'#174B65',borderColor:'#174B65'},
  myListChipText:{color:'#59615D',fontSize:10,fontWeight:'700'},
  myListChipTextActive:{color:'#FFF'},
  myListChipDisabled:{backgroundColor:'#EAE5DC',borderColor:'#EAE5DC'},
  myListChipDisabledText:{color:'#92938C',fontSize:10,fontWeight:'700'},
  myListPrivacyNote:{color:'#85877F',fontSize:9,lineHeight:14,marginTop:10},
  myListGroup:{backgroundColor:'#FFF',borderRadius:16,padding:13,marginBottom:11,borderWidth:1,borderColor:'#EEEAE3'},
  myListGroupHeader:{flexDirection:'row',alignItems:'center',paddingVertical:3},
  myListGroupTitle:{color:'#263B35',fontSize:16,fontWeight:'800'},
  myListGroupCount:{color:'#8A8D85',fontSize:10,marginTop:3},
  myListGroupChevron:{color:'#B56549',fontSize:22,fontWeight:'700',paddingHorizontal:7},
  myListActivity:{flexDirection:'row',alignItems:'center',paddingVertical:12,borderTopWidth:1,borderTopColor:'#F0EDE7'},
  ideaMoveButton:{width:40,minHeight:44,alignItems:'center',justifyContent:'center',borderRadius:10,backgroundColor:'#F3EFE7',borderWidth:1,borderColor:'#E8E1D6'},
  ideaMoveText:{color:'#174B65',fontSize:20,fontWeight:'800'},
  myListActivityIcon:{width:42,height:42,borderRadius:13,backgroundColor:'#F5E9E1',alignItems:'center',justifyContent:'center'},
  catalogueStatus:{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:16,paddingHorizontal:8},catalogueError:{color:'#9B553E',fontSize:12,lineHeight:18,paddingVertical:12},
  activity:{backgroundColor:'#FFF',borderRadius:17,padding:12,marginBottom:10,flexDirection:'row',alignItems:'center',borderWidth:1,borderColor:'#F0EDE7'},
  activityIcon:{width:58,height:58,borderRadius:13,backgroundColor:'#F3EAE0',alignItems:'center',justifyContent:'center',resizeMode:'cover'},memoryListStory:{color:'#686C66',fontSize:11,lineHeight:15,marginTop:5},
  tag:{color:'#C47759',fontSize:8,fontWeight:'800',letterSpacing:1.2},activityTitle:{color:'#282B27',fontSize:13,fontWeight:'800',marginTop:4},
  plus:{color:'#C96E4F',fontSize:24,paddingHorizontal:5},footer:{textAlign:'center',color:'#A3A49E',fontSize:10,marginTop:24,letterSpacing:0.5},
  empty:{alignItems:'center',justifyContent:'center',paddingTop:110,paddingHorizontal:18},emptyText:{color:'#858981',fontSize:13,lineHeight:20,textAlign:'center',marginTop:10,maxWidth:270},
  profile:{alignItems:'center',paddingTop:34,paddingHorizontal:8},profileInput:{width:'100%',backgroundColor:'#FFF',borderWidth:1,borderColor:'#E8E1D8',borderRadius:12,padding:13,color:'#282B27',fontSize:14,marginBottom:10},profileBioInput:{minHeight:84,textAlignVertical:'top'},profileBio:{color:'#777B74',fontSize:13,lineHeight:19,textAlign:'center',marginTop:8,maxWidth:300},editProfileButton:{borderWidth:1,borderColor:'#D9CFC3',borderRadius:20,paddingVertical:8,paddingHorizontal:18,marginTop:14},editProfileText:{color:'#8E5845',fontSize:11,fontWeight:'800'},profileActions:{flexDirection:'row',gap:10,marginBottom:8},profileSaveButton:{backgroundColor:'#263B35',borderRadius:20,paddingVertical:10,paddingHorizontal:18},profileSaveText:{color:'#FFF9F1',fontSize:11,fontWeight:'800'},profileCancelButton:{borderWidth:1,borderColor:'#D9CFC3',borderRadius:20,paddingVertical:10,paddingHorizontal:18},profileCancelText:{color:'#8E5845',fontSize:11,fontWeight:'700'},profileMessage:{color:'#397454',fontSize:11,marginTop:8,textAlign:'center'},profileAvatar:{width:88,height:88,borderRadius:44,backgroundColor:'#F0E7DC',alignItems:'center',justifyContent:'center',marginBottom:18},
  profileAvatarButton:{alignItems:'center',marginBottom:4},profileAvatarImage:{width:88,height:88,borderRadius:44},avatarUploading:{position:'absolute',left:0,right:0,top:0,bottom:0,borderRadius:44,backgroundColor:'rgba(38,59,53,0.65)',alignItems:'center',justifyContent:'center'},changePhotoText:{color:'#B56549',fontSize:10,fontWeight:'800',marginTop:8},profileAvatarText:{fontSize:42,color:'#C56D4D'},profileCard:{backgroundColor:'#FFF',borderRadius:17,padding:18,marginTop:18,width:'100%',borderWidth:1,borderColor:'#F0EDE7'},
  progressCard:{backgroundColor:'#263B35',borderRadius:20,padding:20,marginTop:24,width:'100%'},pointsValue:{color:'#FFF9F1',fontSize:34,fontWeight:'800',marginTop:10},pointsUnit:{color:'#D6B99D',fontSize:10,letterSpacing:1.5},progressCaption:{color:'#D8DED8',fontSize:11,marginTop:4},progressStats:{flexDirection:'row',marginTop:20,borderTopWidth:1,borderTopColor:'#53645D',paddingTop:14},progressStat:{flex:1},statNumber:{color:'#FFF9F1',fontSize:22,fontWeight:'800'},statLabel:{color:'#D6B99D',fontSize:8,fontWeight:'800',letterSpacing:1.2,marginTop:3},
  pointRow:{flexDirection:'row',alignItems:'center',paddingVertical:12,borderBottomWidth:1,borderBottomColor:'#F0EDE7'},pointReason:{color:'#282B27',fontSize:12,fontWeight:'700'},pointDate:{color:'#898C85',fontSize:10,marginTop:3},pointAmount:{color:'#397454',fontSize:13,fontWeight:'800'},
  badgeRow:{flexDirection:'row',alignItems:'center',paddingVertical:12,borderBottomWidth:1,borderBottomColor:'#F0EDE7',gap:12},badgeIcon:{fontSize:28},badgeName:{color:'#282B27',fontSize:13,fontWeight:'800'},badgeDescription:{color:'#898C85',fontSize:10,marginTop:3},badgeCheck:{color:'#397454',fontSize:18,fontWeight:'800'},
  profileCopy:{color:'#777B74',fontSize:13,lineHeight:20,marginTop:10},rewardValue:{color:'#E8B58E',fontSize:14,fontWeight:'900',letterSpacing:1.2,marginTop:14},secondaryButton:{borderWidth:1,borderColor:'#D9CFC3',borderRadius:22,paddingVertical:12,paddingHorizontal:24,marginTop:24},
  secondaryButtonText:{color:'#8E5845',fontWeight:'700',fontSize:12},
  profilePage:{paddingTop:8,paddingBottom:24},
  profileIdentityCard:{backgroundColor:'#FFF',borderRadius:22,padding:16,flexDirection:'row',flexWrap:'wrap',alignItems:'flex-start',gap:12,borderWidth:1,borderColor:'#F0EDE7'},
  profileIdentityDetails:{flex:1,minWidth:0},
  profileDisplayName:{color:'#242923',fontSize:23,lineHeight:28,fontWeight:'800',letterSpacing:-0.7,marginTop:3},
  profileEmail:{color:'#969991',fontSize:10,marginTop:4},
  profileEditLabel:{color:'#A36B52',fontSize:8,fontWeight:'800',letterSpacing:1,marginTop:4,marginBottom:4},
  profileLevelHeader:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
  profileLevelName:{color:'#FFF9F1',fontSize:14,fontWeight:'700',marginTop:7},
  profileLevelIcon:{color:'#E6B58F',fontSize:30},
  levelTrack:{height:6,backgroundColor:'#53645D',borderRadius:6,overflow:'hidden',marginTop:17},
  levelFill:{height:6,backgroundColor:'#E18A68',borderRadius:6},
  profileStatsGrid:{width:'100%',flexDirection:'row',gap:5,marginTop:2,paddingTop:11,borderTopWidth:1,borderTopColor:'#F0EDE7'},
  profileStatTile:{flex:1,alignItems:'center',backgroundColor:'transparent',paddingVertical:2,paddingHorizontal:1,minHeight:0},
  profileStatIcon:{fontSize:17,color:'#C47759'},
  profileStatNumber:{color:'#282B27',fontSize:17,fontWeight:'800'},
  profileStatLabel:{color:'#898C85',fontSize:7,fontWeight:'800',letterSpacing:0.5,marginTop:2,textAlign:'center'},
  profileSection:{marginTop:26},
  profileSectionHeading:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:13},
  profileSectionCount:{color:'#B56549',fontSize:8,fontWeight:'800',letterSpacing:1},
  profileEmptyCard:{backgroundColor:'#FFF',borderRadius:17,padding:20,alignItems:'center',borderWidth:1,borderColor:'#F0EDE7'},
  profileEmptyIcon:{fontSize:32,marginBottom:8},
  profileEmptyTitle:{color:'#282B27',fontSize:14,fontWeight:'800'},
  badgeGrid:{flexDirection:'row',flexWrap:'wrap',gap:10},
  badgeTile:{width:'48%',flexGrow:1,backgroundColor:'#FFF',borderRadius:16,padding:14,borderWidth:1,borderColor:'#F0EDE7',minHeight:132},
  badgeGridIcon:{fontSize:27,marginBottom:8},
  badgeGridName:{color:'#282B27',fontSize:12,fontWeight:'800'},
  badgeGridDescription:{color:'#898C85',fontSize:9,lineHeight:14,marginTop:4},
  profileMemoryRow:{gap:12,paddingRight:20},
  profileMemoryCard:{width:150,backgroundColor:'#FFF',borderRadius:16,padding:9,borderWidth:1,borderColor:'#F0EDE7'},
  profileMemoryPhoto:{width:'100%',height:112,borderRadius:11,resizeMode:'cover'},
  profileMemoryPhotoEmpty:{backgroundColor:'#F1E8DE',alignItems:'center',justifyContent:'center'},
  profileMemoryEmoji:{fontSize:32,color:'#B56549'},
  earnedCityHeading:{color:'#397454',fontSize:13,fontWeight:'800',lineHeight:18},
  profileMemoryTitle:{color:'#282B27',fontSize:11,fontWeight:'800',lineHeight:15,marginTop:9},
  profileMemoryLocation:{color:'#898C85',fontSize:9,marginTop:4},
  highlightChoice:{backgroundColor:'#FFF',borderRadius:15,padding:10,marginBottom:9,flexDirection:'row',alignItems:'center',gap:12,borderWidth:1,borderColor:'#F0EDE7'},
  highlightChoiceSelected:{borderColor:'#C96E4F',backgroundColor:'#FCF6F1'},
  highlightChoicePhoto:{width:58,height:58,borderRadius:11,resizeMode:'cover'},
  highlightChoiceMark:{width:28,height:28,borderRadius:14,textAlign:'center',textAlignVertical:'center',backgroundColor:'#F1E8DE',color:'#B56549',fontSize:18,fontWeight:'800'},
  highlightPinnedLabel:{color:'#B56549',fontSize:7,fontWeight:'900',letterSpacing:1,marginTop:7},
  tabs:{flexDirection:'row',borderTopWidth:1,borderTopColor:'#EEEAE3',backgroundColor:'#FFFEFC',paddingTop:10,paddingBottom:8},
  tab:{flex:1,alignItems:'center',gap:3},tabIcon:{color:'#A2A49D',fontSize:21,height:24},
  tabLabel:{color:'#969991',fontSize:9,fontWeight:'600'},active:{color:'#C96E4F',fontWeight:'800'}
});
