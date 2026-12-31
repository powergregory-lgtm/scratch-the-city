// Submission lifecycle is owner-only. No UI operation deletes catalogue data.
export type SubmissionStatus='pending'|'under_review'|'changes_requested'|'approved'|'declined'|'withdrawn';
export type ApprovalAction='approve_existing'|'approve_draft';
export type SubmissionManagementAction='withdraw'|'dismiss'|'restore';
export type SubmissionLifecycleRow={
  id:string;submitter_id:string;status:SubmissionStatus;updated_at:string;
  resulting_activity_id:string|null;approval_action:ApprovalAction|null;dismissed_at:string|null;
};
const unresolved=new Set<SubmissionStatus>(['pending','under_review','changes_requested']);
const dismissible=new Set<SubmissionStatus>(['declined','withdrawn']);
export function memberSubmissionActions(row:SubmissionLifecycleRow,userId:string):SubmissionManagementAction[] {
  if(!userId||row.submitter_id!==userId)return [];
  if(unresolved.has(row.status)&&row.resulting_activity_id===null&&row.dismissed_at===null)return ['withdraw'];
  if(dismissible.has(row.status))return [row.dismissed_at===null?'dismiss':'restore'];
  return [];
}
export function visibleMemberSubmissions<T extends SubmissionLifecycleRow>(rows:readonly T[],userId:string,showDismissed:boolean,focusId:string|null):T[] {
  return rows.filter(row=>row.submitter_id===userId&&(showDismissed||row.dismissed_at===null||row.id===focusId));
}
export function approvalLabel(row:SubmissionLifecycleRow):string|null {
  if(row.status!=='approved')return null;
  if(row.approval_action==='approve_existing')return 'Approved · Linked existing';
  if(row.approval_action==='approve_draft')return 'Approved · New experience';
  return 'Approved';
}
export function approvalMessage(row:SubmissionLifecycleRow,publishedTitle?:string):string|null {
  if(row.status!=='approved')return null;
  if(row.approval_action==='approve_existing')return publishedTitle
    ? 'Thanks for your suggestion! This experience is already available as '+publishedTitle+'. Your submission is linked to it.'
    : 'Your suggestion was accepted and linked to an existing catalogue experience. It is not currently available in Explore.';
  if(row.approval_action==='approve_draft')return publishedTitle
    ? 'Your suggested experience has been published as '+publishedTitle+'.'
    : 'Your suggestion was accepted as a new private draft. Verification and publication are separate decisions.';
  return publishedTitle
    ? 'Your accepted submission is associated with '+publishedTitle+'.'
    : 'Your submission was accepted into the catalogue workflow. Its experience is not currently available in Explore.';
}
export const managementLabels:Record<SubmissionManagementAction,string>={withdraw:'Withdraw submission',dismiss:'Dismiss from view',restore:'Restore to view'};
export const managementDescriptions:Record<SubmissionManagementAction,string>={
  withdraw:'Withdraw this suggestion from review? Its submitted details and administrator feedback stay in your history. No catalogue experience will be deleted.',
  dismiss:'Hide this resolved submission from your default list? You can show dismissed submissions and restore it later.',
  restore:'Show this submission in your default list again? Its review status will stay unchanged.'
};
export const managementFeedback:Record<SubmissionManagementAction,string>={
  withdraw:'Submission withdrawn. Its history is retained.',
  dismiss:'Submission dismissed. Use Show dismissed to find it again.',
  restore:'Submission restored to your list.'
};
type ManagementPayload={p_submission_id:string;p_expected_updated_at:string;p_action:SubmissionManagementAction};
type Invoke=(name:'manage_own_catalogue_submission',args:ManagementPayload)=>PromiseLike<{data:unknown;error:unknown}>;
export async function manageOwnSubmission<T extends SubmissionLifecycleRow>(row:T,userId:string,action:SubmissionManagementAction,stillCurrent:()=>boolean,invoke:Invoke):Promise<T> {
  if(!stillCurrent()||!memberSubmissionActions(row,userId).includes(action)||!Number.isFinite(Date.parse(row.updated_at)))
    throw new Error('This submission is no longer available for that action. Refresh your submissions.');
  const result=await invoke('manage_own_catalogue_submission',{p_submission_id:row.id,p_expected_updated_at:row.updated_at,p_action:action});
  if(result.error)throw result.error;
  if(!stillCurrent())throw new Error('The submission screen has changed. Refresh before trying again.');
  const data=result.data as {success?:unknown;submission?:unknown}|null;
  const next=data?.submission as Record<string,unknown>|null|undefined;
  // Every selected field other than the three lifecycle fields is immutable
  // during these actions, including identity, content and review feedback.
  if(data?.success!==true||!next||typeof next!=='object'||Array.isArray(next)||
      typeof next.updated_at!=='string'||!Number.isFinite(Date.parse(next.updated_at))||next.updated_at===row.updated_at||
      next.status!==(action==='withdraw'?'withdrawn':row.status)||
      (action==='dismiss'?(typeof next.dismissed_at!=='string'||!Number.isFinite(Date.parse(next.dismissed_at))):next.dismissed_at!==null)||
      Object.entries(row).some(([key,value])=>!['status','updated_at','dismissed_at'].includes(key)&&next[key]!==value))
    throw new Error('Submission action was not confirmed. Refresh your submissions before trying again.');
  return next as unknown as T;
}
