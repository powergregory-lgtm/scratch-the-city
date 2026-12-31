import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase } from '../lib/supabase';
import {
  REVIEW_PAGE_SIZE, MODERATION_PAGE_SIZE, REVIEW_CATEGORIES, REVIEW_CATEGORY_LABELS, REVIEW_ACTION_LABELS,
  availableModerationActions, reviewLength, validReviewText, validModerationReason, reviewError,
  readPublicReviewPage, readOwnReview, saveWrittenReview, reportWrittenReview, readModerationPage, moderateWrittenReview,
} from '../lib/experienceReviews';
import type { PublicReview, OwnReview, ModerationReview, ReviewCategory, ReviewAction } from '../lib/experienceReviews';

type Notice={message:string;error?:boolean};
function Action({label,onPress,disabled=false,primary=false,selected=false}:{label:string;onPress:()=>void;disabled?:boolean;primary?:boolean;selected?:boolean}){
  return <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled,selected}} disabled={disabled}
    style={[styles.button,(primary||selected)&&styles.primary,disabled&&styles.disabled]} onPress={onPress}>
    <Text style={[styles.buttonText,(primary||selected)&&styles.primaryText]}>{label}</Text>
  </TouchableOpacity>;
}
function Feedback({notice}:{notice:Notice|null}){
  return notice?<Text accessibilityRole="alert" style={notice.error?styles.error:styles.success}>{notice.message}</Text>:null;
}
function readableDate(raw:string){return new Date(raw).toLocaleDateString();}

// Each parent instance is keyed to account/activity. Scope changes invalidate
// in-flight results immediately; raw review text is never reused across scopes.
function useReviewScope(scope:string){
  const current=useRef(scope);
  current.current=scope;
  const mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  return ()=>mounted.current&&current.current===scope;
}

type MemberProps={
  userId:string;activityId:string;visibility:'visible'|'hidden'|'unavailable';
  ratingReady:boolean;ownRating:number|null;externalBusy:boolean;
  onRefreshRatings:()=>void;
};
type MemberPage={scope:string;rows:PublicReview[];mine:OwnReview|null;hasMore:boolean};
export function ExperienceReviews({userId,activityId,visibility,ratingReady,ownRating,externalBusy,onRefreshRatings}:MemberProps){
  const [expanded,setExpanded]=useState(false);
  const [revision,setRevision]=useState(0);
  const [page,setPage]=useState<MemberPage|null>(null);
  const [loadError,setLoadError]=useState<{scope:string;message:string}|null>(null);
  const [notice,setNotice]=useState<Notice|null>(null);
  const [editor,setEditor]=useState<{scope:string;text:string}|null>(null);
  const [withdraw,setWithdraw]=useState<string|null>(null);
  const [report,setReport]=useState<{scope:string;id:string;category:ReviewCategory|null}|null>(null);
  const [pending,setPending]=useState(false);
  const operation=useRef<object|null>(null);
  const scope=JSON.stringify([userId,activityId,visibility,ratingReady,ownRating,expanded,revision]);
  const stillCurrent=useReviewScope(scope);
  const visiblePage=page?.scope===scope?page:null;
  const visibleError=loadError?.scope===scope?loadError.message:null;
  const currentEditor=editor?.scope===scope?editor:null;
  const currentReport=report?.scope===scope?report:null;
  const isWithdrawing=withdraw===scope;
  const busy=pending||externalBusy;
  const mine=visiblePage?.mine;
  const canWrite=ratingReady&&ownRating!==null&&visibility==='visible'&&!!visiblePage&&!!mine;
  const canWithdraw=!!mine?.review_id&&ratingReady&&ownRating!==null;

  useEffect(()=>{
    setPage(null);setLoadError(null);setEditor(null);setWithdraw(null);setReport(null);
    const client=supabase;
    if(!expanded||!ratingReady||!client)return;
    let active=true;
    const guard=()=>active&&stillCurrent();
    void (async()=>{
      try{
        const [rows,own]=await Promise.all([
          visibility==='visible'?readPublicReviewPage(client,userId,activityId,null,guard):Promise.resolve([] as PublicReview[]),
          ownRating!==null?readOwnReview(client,userId,activityId,guard):Promise.resolve(null),
        ]);
        if(guard())setPage({scope,rows,mine:own,hasMore:rows.length===REVIEW_PAGE_SIZE});
      }catch(error){
        if(guard())setLoadError({scope,message:reviewError(error,'Could not load written reviews. Refresh to try again.')});
      }
    })();
    return()=>{active=false;};
  },[scope]);

  function reload(refreshRatings=false){
    setRevision(value=>value+1);
    if(refreshRatings)onRefreshRatings();
  }
  // A failed/ambiguous write or stale page requires a fresh server read.
  async function perform(work:(guard:()=>boolean)=>Promise<void>,failure:string,refreshOnError=true){
    if(busy||operation.current||!stillCurrent())return;
    const token={};
    operation.current=token;setPending(true);setNotice(null);
    try{await work(stillCurrent);}
    catch(error){
      if(stillCurrent()){
        setNotice({message:reviewError(error,failure),error:true});
        if(refreshOnError)reload(true);
      }
    }finally{
      if(operation.current===token){operation.current=null;setPending(false);}
    }
  }
  function save(value:string|null){
    const client=supabase;
    if(!client||(value===null?!canWithdraw:!canWrite||!validReviewText(value)))return;
    void perform(async guard=>{
      const result=await saveWrittenReview(client,userId,activityId,value,guard);
      if(!guard())return;
      setNotice({message:value===null?'Written review withdrawn. Your public star rating is unchanged.':result.hidden?'Review saved. Its text remains hidden by moderation.':'Your written review was saved.'});
      reload();
    },'Could not confirm the review change. Refresh and check your contribution before trying again.');
  }
  function sendReport(){
    const client=supabase,selected=currentReport;
    if(!client||!selected?.category||visibility!=='visible'||!visiblePage?.rows.some(row=>row.review_id===selected.id&&!row.is_mine))return;
    const category=selected.category;
    void perform(async guard=>{
      await reportWrittenReview(client,userId,selected.id,category,guard);
      if(guard()){setReport(null);setNotice({message:'Report submitted for STC review. Reporting does not automatically hide a review.'});}
    },'Could not confirm the report. Refresh before trying again.');
  }
  function more(){
    const client=supabase,previous=visiblePage;
    if(!client||visibility!=='visible'||!previous?.hasMore||previous.rows.length===0)return;
    void perform(async guard=>{
      const last=previous.rows[previous.rows.length-1];
      const rows=await readPublicReviewPage(client,userId,activityId,last,guard);
      if(!guard())return;
      const seen=new Set(previous.rows.map(row=>row.review_id));
      if(rows.some(row=>seen.has(row.review_id)))throw new Error('Review page changed.');
      setPage({...previous,rows:[...previous.rows,...rows],hasMore:rows.length===REVIEW_PAGE_SIZE});
    },'Could not load more reviews. Refresh to check the latest list.');
  }

  return <View style={styles.panel}>
    <TouchableOpacity accessibilityRole="button" accessibilityState={{expanded,disabled:pending}} disabled={pending}
      onPress={()=>{setNotice(null);setExpanded(value=>!value);}} style={styles.header}>
      <Text style={styles.heading}>Written reviews</Text><Text style={styles.link}>{expanded?'Collapse −':'Read reviews +'}</Text>
    </TouchableOpacity>
    {expanded&&<>
      <Text style={styles.muted}>First-hand experiences from STC members. Written reviews are optional and separate from private memories.</Text>
      <Action label={externalBusy?'Refreshing ratings…':'Refresh reviews'} disabled={busy||!!currentEditor||isWithdrawing||!!currentReport} onPress={()=>{setNotice(null);reload(true);}}/>
      <Feedback notice={notice}/>
      {!ratingReady?<Text style={styles.muted}>Waiting for public rating information. If it is unavailable, refresh above.</Text>:null}
      {visibility==='hidden'?<Text style={styles.muted}>Public written reviews are not displayed for this experience.</Text>:
        visibility==='unavailable'?<Text style={styles.muted}>Public reviews are currently unavailable.</Text>:null}
      {ratingReady&&!visiblePage&&!visibleError&&<ActivityIndicator color="#167477"/>}
      {!!visibleError&&<Text accessibilityRole="alert" style={styles.error}>{visibleError}</Text>}
      {!!visiblePage&&<>
        <View style={styles.card}>
          <Text style={styles.subheading}>Your written review</Text>
          {mine?.moderation_hidden&&<Text style={styles.warning}>The text is under a moderation hold. Editing or withdrawing and reposting does not lift the hold.</Text>}
          {!!mine?.review_id&&!currentEditor&&<Text style={styles.body}>{mine.review_text}</Text>}
          {ownRating===null?<Text style={styles.muted}>Complete this experience and contribute a public star rating before writing a review.</Text>:
            <Text style={styles.muted}>Your public rating: {ownRating}/5. Your review text will be attributed to “STC member” for other members. Avoid personal information.</Text>}
          {currentEditor?<View style={styles.form}>
            <TextInput accessibilityLabel="Write your public experience review" multiline textAlignVertical="top" style={[styles.input,styles.reviewInput]}
              editable={!busy} value={currentEditor.text} maxLength={4000} onChangeText={text=>setEditor({scope,text})} placeholder="What should another explorer know?" />
            <Text style={styles.muted}>{reviewLength(currentEditor.text.trim())}/2,000 characters</Text>
            <Text style={styles.muted}>Publishing makes this written text public to STC members when reviews are displayed. Your private journal and photos are not included.</Text>
            <Action primary label={mine?.review_id?'Save review changes':'Publish written review'} disabled={busy||!canWrite||!validReviewText(currentEditor.text)} onPress={()=>save(currentEditor.text)}/>
            <Action label="Cancel" disabled={busy} onPress={()=>setEditor(null)}/>
          </View>:isWithdrawing?<View style={styles.form}>
            <Text style={styles.warning}>Withdraw your written review? Your public star rating stays in the average, and your private memory is unchanged.</Text>
            <Action primary label="Confirm withdrawal of text" disabled={busy||!canWithdraw} onPress={()=>save(null)}/>
            <Action label="Cancel" disabled={busy} onPress={()=>setWithdraw(null)}/>
          </View>:<View style={styles.actions}>
            {canWrite&&<Action label={mine?.review_id?'Edit written review':'Write a review'} primary disabled={busy||!!currentReport} onPress={()=>setEditor({scope,text:mine?.review_text??''})}/>}
            {canWithdraw&&<Action label="Withdraw written review" disabled={busy||!!currentReport} onPress={()=>setWithdraw(scope)}/>}
          </View>}
        </View>
        {visibility==='visible'&&<>
          <Text style={styles.subheading}>Latest reviews</Text>
          {visiblePage.rows.length===0&&<Text style={styles.muted}>No public written reviews yet.</Text>}
          {visiblePage.rows.map(row=><View key={row.review_id} style={styles.card}>
            <View style={styles.header}><Text style={styles.subheading}>{row.is_mine?'You':'STC member'}</Text><Text style={styles.stars}>★ {row.rating}/5</Text></View>
            <Text style={styles.muted}>{readableDate(row.created_at)}{row.updated_at!==row.created_at?' · Edited':''}</Text>
            <Text style={styles.body}>{row.review_text}</Text>
            {!row.is_mine&&(currentReport?.id===row.review_id?<View style={styles.form}>
              <Text style={styles.subheading}>Why are you reporting this review?</Text>
              {REVIEW_CATEGORIES.map(category=><Action key={category} label={REVIEW_CATEGORY_LABELS[category]} selected={currentReport.category===category} disabled={busy} onPress={()=>setReport({scope,id:row.review_id,category})}/>)}
              <Action primary label="Submit report" disabled={busy||!currentReport.category} onPress={sendReport}/>
              <Action label="Cancel" disabled={busy} onPress={()=>setReport(null)}/>
            </View>:<Action label="Report review" disabled={busy||!!currentEditor||isWithdrawing||!!currentReport} onPress={()=>setReport({scope,id:row.review_id,category:null})}/>)}
          </View>)}
          {visiblePage.hasMore&&<Action label={pending?'Working…':'Load more reviews'} disabled={busy||!!currentEditor||isWithdrawing||!!currentReport} onPress={more}/>}
        </>}
      </>}
      {pending&&<ActivityIndicator color="#167477"/>}
    </>}
  </View>;
}

type ModerationProps={userId:string;activities:{id:string;title:string}[]};
type QueuePage={scope:string;rows:ModerationReview[]};
export function ReviewModerationQueue({userId,activities}:ModerationProps){
  const [offset,setOffset]=useState(0);
  const [revision,setRevision]=useState(0);
  const [page,setPage]=useState<QueuePage|null>(null);
  const [loadError,setLoadError]=useState<{scope:string;message:string}|null>(null);
  const [notice,setNotice]=useState<Notice|null>(null);
  const [proposal,setProposal]=useState<{scope:string;row:ModerationReview;action:ReviewAction;reason:string}|null>(null);
  const [pending,setPending]=useState(false);
  const operation=useRef<object|null>(null);
  const scope=JSON.stringify([userId,offset,revision]);
  const stillCurrent=useReviewScope(scope);
  const visiblePage=page?.scope===scope?page:null;
  const visibleError=loadError?.scope===scope?loadError.message:null;
  const selected=proposal?.scope===scope?proposal:null;
  const titleById=new Map(activities.map(activity=>[activity.id,activity.title]));
  useEffect(()=>{
    setPage(null);setLoadError(null);setProposal(null);
    const client=supabase;
    if(!client)return;
    let active=true;
    const guard=()=>active&&stillCurrent();
    void (async()=>{
      try{const rows=await readModerationPage(client,userId,offset,guard);if(guard())setPage({scope,rows});}
      catch(error){if(guard())setLoadError({scope,message:reviewError(error,'Could not load the moderation queue. Refresh to try again.')});}
    })();
    return()=>{active=false;};
  },[scope]);
  function reload(){setOffset(0);setRevision(value=>value+1);}
  async function apply(){
    const client=supabase;
    if(!client||!selected||pending||operation.current||!stillCurrent()||!validModerationReason(selected.reason))return;
    const token={};operation.current=token;setPending(true);setNotice(null);
    try{
      await moderateWrittenReview(client,userId,selected.row,selected.action,selected.reason,stillCurrent);
      if(stillCurrent()){
        setNotice({message:selected.action==='hide'?'Written review hidden and reports resolved.':selected.action==='restore'?'Moderation hold removed and reports resolved.':'Reports dismissed. No visibility change.'});
        reload();
      }
    }catch(error){
      if(stillCurrent()){
        setNotice({error:true,message:reviewError(error,'Could not confirm the moderation action. The queue has been refreshed; review the current state before trying again.')});
        reload();
      }
    }finally{
      if(operation.current===token){operation.current=null;setPending(false);}
    }
  }
  return <View style={styles.panel}>
    <Text style={styles.heading}>Review moderation</Text>
    <Text style={styles.muted}>Reported reviews and active moderation holds. Hiding written text never changes a member's public star rating or private memory. Actions are audited.</Text>
    <Action label="Refresh moderation queue" disabled={pending||!!selected} onPress={()=>{setNotice(null);reload();}}/>
    <Feedback notice={notice}/>
    {!!visibleError&&<Text accessibilityRole="alert" style={styles.error}>{visibleError}</Text>}
    {!visiblePage&&!visibleError&&<ActivityIndicator color="#167477"/>}
    {!!visiblePage&&<>
      {visiblePage.rows.length===0&&<Text style={styles.muted}>{offset===0?'No reported or hidden written reviews.':'There are no more reviews on this page.'}</Text>}
      {visiblePage.rows.map(row=><View key={row.review_id} style={styles.card}>
        <Text style={styles.subheading}>{titleById.get(row.activity_id)??'Catalogue experience'}</Text>
        <Text style={row.moderation_hidden?styles.warning:styles.muted}>{row.moderation_hidden?'Moderation hold active':'Not hidden by moderation'} · {row.open_report_count} open {row.open_report_count===1?'report':'reports'}</Text>
        {REVIEW_CATEGORIES.filter(category=>row.report_categories[category]!==undefined).map(category=><Text key={category} style={styles.muted}>{REVIEW_CATEGORY_LABELS[category]}: {row.report_categories[category]}</Text>)}
        <Text style={styles.muted}>Last changed: {readableDate(row.updated_at)}</Text>
        <Text style={styles.body}>{row.review_text}</Text>
        {selected?.row.review_id===row.review_id?<View style={styles.form}>
          <Text style={styles.subheading}>{REVIEW_ACTION_LABELS[selected.action]}</Text>
          <Text style={styles.muted}>{selected.action==='restore'?'Remove the text moderation hold. Catalogue visibility still applies.':selected.action==='hide'?'Suppress this written text and resolve open reports. The score remains unchanged.':'Resolve open reports without changing text visibility.'}</Text>
          <TextInput accessibilityLabel="Moderation reason" multiline textAlignVertical="top" style={[styles.input,styles.reasonInput]} editable={!pending} value={selected.reason} maxLength={1000} placeholder="Required reason for the audit log" onChangeText={reason=>setProposal({...selected,reason})}/>
          <Text style={styles.muted}>{reviewLength(selected.reason.trim())}/500 characters</Text>
          <Action primary label={pending?'Saving…':'Confirm moderation action'} disabled={pending||!validModerationReason(selected.reason)} onPress={()=>void apply()}/>
          <Action label="Cancel" disabled={pending} onPress={()=>setProposal(null)}/>
        </View>:<View style={styles.actions}>
          {availableModerationActions(row).map(action=><Action key={action} label={REVIEW_ACTION_LABELS[action]} disabled={pending||!!selected} onPress={()=>setProposal({scope,row,action,reason:''})}/>)}
        </View>}
      </View>)}
      <View style={styles.actions}>
        {offset>0&&<Action label="Previous page" disabled={pending||!!selected} onPress={()=>setOffset(value=>Math.max(0,value-MODERATION_PAGE_SIZE))}/>}
        {visiblePage.rows.length===MODERATION_PAGE_SIZE&&<Action label="Next page" disabled={pending||!!selected} onPress={()=>setOffset(value=>value+MODERATION_PAGE_SIZE)}/>}
      </View>
    </>}
  </View>;
}

const styles=StyleSheet.create({
  panel:{borderWidth:1,borderColor:'#d7e1dd',borderRadius:16,padding:14,gap:12,marginVertical:10,backgroundColor:'#f8faf7'},
  header:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8},
  heading:{fontSize:18,fontWeight:'700',color:'#193b3b',flexShrink:1},
  subheading:{fontSize:15,fontWeight:'700',color:'#193b3b',flexShrink:1},
  muted:{fontSize:13,lineHeight:20,color:'#526664'},
  body:{fontSize:15,lineHeight:23,color:'#233e3d'},
  link:{fontSize:13,fontWeight:'700',color:'#167477'},
  stars:{fontSize:15,fontWeight:'700',color:'#99641b'},
  card:{backgroundColor:'#ffffff',borderWidth:1,borderColor:'#dce5e0',borderRadius:12,padding:12,gap:9},
  actions:{flexDirection:'row',flexWrap:'wrap',gap:8},
  form:{gap:9},
  button:{borderWidth:1,borderColor:'#b5ccc5',borderRadius:10,backgroundColor:'#fff',paddingHorizontal:12,paddingVertical:10,alignSelf:'flex-start',maxWidth:'100%'},
  buttonText:{fontSize:14,fontWeight:'600',color:'#14696b'},
  primary:{backgroundColor:'#167477',borderColor:'#167477'},
  primaryText:{color:'#fff'},
  disabled:{opacity:0.5},
  input:{borderWidth:1,borderColor:'#bdccc5',borderRadius:10,backgroundColor:'#fff',padding:12,fontSize:15,color:'#233e3d'},
  reviewInput:{minHeight:110},
  reasonInput:{minHeight:80},
  warning:{fontSize:13,lineHeight:20,color:'#845026'},
  error:{fontSize:13,lineHeight:20,color:'#a23636',fontWeight:'600'},
  success:{fontSize:13,lineHeight:20,color:'#176252',fontWeight:'600'},
});
