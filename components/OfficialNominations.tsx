import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,StyleSheet,Text,TextInput,TouchableOpacity,View} from 'react-native';
import {supabase} from '../lib/supabase';
import {NOMINATION_PAGE_SIZE,nominationFields,nominationActivityFields,nominationStatusLabels,nominationDecisionLabels,
  nominationEventLabels,nominationTextValid,isActiveNomination,canManageNomination,canReviewNomination,canNominateActivity,canEditNomination,
  acceptanceBlock,nominationConfirmation,parseNomination,nominationResult,saveNominationArgs,reviewNominationArgs,nominationError} from '../lib/officialNominations';
import type {OfficialNomination,NominationActivity,NominationDecision,NominationEvent,NominationStatus} from '../lib/officialNominations';

type MemberActivity={id:string;cityId:string;title:string;publicationStatus?:string;officialCityList?:boolean};
type City={id:string;name:string;country:string};
type Props={userId:string;mode:'detail'|'member'|'admin';activity?:MemberActivity;activities?:MemberActivity[];cities:City[];
  focusId?:string|null;isAdmin?:boolean;scopedAdmin?:boolean;onOpenActivity?:(id:string)=>void;onAccepted?:(activityId:string)=>void};
type Form={kind:'save';row?:OfficialNomination;activityId:string;cityId:string;reason:string}
  |{kind:'withdraw';row:OfficialNomination}
  |{kind:'review';row:OfficialNomination;activity:NominationActivity;action:NominationDecision|null;notes:string};
type History={id:string;rows:NominationEvent[];more:boolean;loading:boolean;error:string};
type AdminFilter='pending'|'changes_requested'|'all';

function Action({label,onPress,disabled=false,primary=false,selected=false}:{label:string;onPress:()=>void;disabled?:boolean;primary?:boolean;selected?:boolean}){
  return <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled,selected}} disabled={disabled}
    style={[styles.button,(primary||selected)&&styles.primary,disabled&&styles.disabled]} onPress={onPress}>
    <Text style={[styles.buttonText,(primary||selected)&&styles.primaryText]}>{label}</Text>
  </TouchableOpacity>;
}

export function OfficialNominations({userId,mode,activity,activities=[],cities,focusId=null,isAdmin=false,scopedAdmin=false,onOpenActivity,onAccepted}:Props){
  const [expanded,setExpanded]=useState(mode!=='detail');
  const [rows,setRows]=useState<OfficialNomination[]>([]);
  const [page,setPage]=useState(0);
  const [more,setMore]=useState(false);
  const [filter,setFilter]=useState<AdminFilter>(focusId?'all':'pending');
  const [focused,setFocused]=useState(!!focusId);
  const [cityFilter,setCityFilter]=useState('');
  const [authorizedCityIds,setAuthorizedCityIds]=useState<string[]>([]);
  const [refresh,setRefresh]=useState(0);
  const [loading,setLoading]=useState(true);
  const [loadError,setLoadError]=useState('');
  const [form,setForm]=useState<Form|null>(null);
  const [history,setHistory]=useState<History|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const scope=mode+':'+userId+':'+(activity?.id??'')+':'+(scopedAdmin?'scoped':'standard');
  const scopeRef=useRef(scope);scopeRef.current=scope;
  const mounted=useRef(false);
  const operation=useRef<object|null>(null);
  const version=useRef(0);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;version.current++;};},[]);
  const current=()=>mounted.current&&scopeRef.current===scope;
  const cityLabel=(id:string)=>{const c=cities.find(x=>x.id===id);return c?c.name+' · '+c.country:'City unavailable';};
  const memberActivity=(id:string)=>activity?.id===id?activity:activities.find(a=>a.id===id);
  const availableOwnActivity=(row:OfficialNomination)=>memberActivity(row.activity_id);
  const unavailable=busy||loading||!!loadError;
  const visibleCities=scopedAdmin?cities.filter(city=>authorizedCityIds.includes(city.id)):cities;
  async function checkReviewAccess(client:NonNullable<typeof supabase>,cityId?:string):Promise<string[]>{
    const {data,error}=await client.rpc('read_my_catalogue_admin_access');
    if(error)throw error;
    if(!current()||data?.user_id!==userId||typeof data.is_global!=='boolean'||!Array.isArray(data.scopes)||!Array.isArray(data.city_ids)||data.city_ids.some((id:unknown)=>typeof id!=='string')||
      (!data.is_global&&(!scopedAdmin||!data.scopes.length))||(cityId&&!data.city_ids.includes(cityId)))throw new Error('Administrator access is required for this city. Refresh your assignments.');
    return data.city_ids as string[];
  }
  function hideUnauthorizedData(e:unknown){
    if(nominationError(e).includes('Administrator access is required')){
      setRows([]);setForm(null);setHistory(null);setAuthorizedCityIds([]);setMore(false);
      setLoadError('Administrator access is required. Refresh your assignments.');
    }
  }

  useEffect(()=>{
    if(!expanded)return;
    const ticket=++version.current;
    const valid=()=>current()&&version.current===ticket;
    setLoading(true);setLoadError('');setRows([]);setMore(false);
    async function read(){
      const client=supabase;
      if(!client)throw new Error('Catalogue connection unavailable.');
      const auth=await client.auth.getSession();
      if(!valid())return;
      if(auth.error||auth.data.session?.user.id!==userId)throw new Error('Please sign in again.');
      const allowed=mode==='admin'?await checkReviewAccess(client):null;
      if(!valid())return;
      if(scopedAdmin&&allowed){
        setAuthorizedCityIds(allowed);
        if(!allowed.length||(cityFilter&&!allowed.includes(cityFilter))){
          if(focused&&focusId)throw new Error('This nomination is no longer available to your account.');
          setLoading(false);return;
        }
      }
      let query=client.from('catalogue_official_nominations').select(nominationFields);
      if(scopedAdmin&&allowed)query=query.in('city_id',allowed);
      if(mode!=='admin')query=query.eq('nominator_id',userId);
      if(mode==='detail'&&activity)query=query.eq('activity_id',activity.id);
      if(focused&&focusId)query=query.eq('id',focusId);
      if(mode==='admin'&&!focused&&filter!=='all')query=query.eq('status',filter);
      if(mode==='admin'&&!focused&&cityFilter)query=query.eq('city_id',cityFilter);
      const result=await query.order('updated_at',{ascending:false}).order('id',{ascending:false})
        .range(page*NOMINATION_PAGE_SIZE,page*NOMINATION_PAGE_SIZE+NOMINATION_PAGE_SIZE);
      if(!valid())return;
      if(result.error)throw result.error;
      const all=(result.data??[]).map(parseNomination);
      if(mode==='admin'){
        const latest=await checkReviewAccess(client);
        if(!valid())return;
        if(scopedAdmin)setAuthorizedCityIds(latest);
        if(all.some(row=>!latest.includes(row.city_id)))throw new Error('Administrator access is required for this city. Refresh your assignments.');
      }
      if(mode!=='admin'&&all.some(r=>r.nominator_id!==userId||(mode==='detail'&&r.activity_id!==activity?.id)))throw new Error('Could not confirm nomination ownership.');
      if(focused&&focusId&&(all.length!==1||all[0].id!==focusId))throw new Error('This nomination is no longer available to your account.');
      setRows(all.slice(0,NOMINATION_PAGE_SIZE));setMore(all.length>NOMINATION_PAGE_SIZE);setLoading(false);
    }
    void read().catch(e=>{if(valid()){hideUnauthorizedData(e);setLoadError(nominationError(e));setLoading(false);}});
    return()=>{version.current++;};
  },[scope,expanded,filter,cityFilter,page,refresh,focused,focusId]);

  function reload(clearNotice=true){
    if(operation.current)return;
    setForm(null);setHistory(null);setError('');if(clearNotice)setNotice('');
    setLoading(true);setRows([]);setMore(false);setRefresh(v=>v+1);
  }
  function changePage(next:number){
    if(operation.current)return;
    setForm(null);setHistory(null);setError('');setNotice('');setLoading(true);setRows([]);setPage(next);
  }
  function switchFilter(next:AdminFilter){
    if(operation.current||filter===next)return;
    setForm(null);setHistory(null);setError('');setNotice('');setLoading(true);setRows([]);setPage(0);setFilter(next);
  }
  function switchCity(next:string){
    if(operation.current||cityFilter===next)return;
    setForm(null);setHistory(null);setError('');setNotice('');setLoading(true);setRows([]);setPage(0);setCityFilter(next);
  }
  // All writes are independently checked by the database. Check session
  // ownership again immediately before dispatch; ignore stale UI responses.
  async function checkedClient(){
    const client=supabase;
    if(!client||!current())throw new Error('Catalogue connection unavailable.');
    const auth=await client.auth.getSession();
    if(!current()||auth.error||auth.data.session?.user.id!==userId)throw new Error('Your session changed. Sign in again.');
    return client;
  }
  function begin(){
    if(operation.current||!current())return null;
    const marker={};operation.current=marker;setBusy(true);setError('');setNotice('');return marker;
  }
  function finish(marker:object){
    if(operation.current===marker){operation.current=null;if(current())setBusy(false);}
  }
  function selectSave(row?:OfficialNomination){
    const a=row?availableOwnActivity(row):activity;
    if(unavailable||operation.current||!a||!canNominateActivity(a)||(row&&!canEditNomination(row,userId,a)))return;
    setError('');setNotice('');setHistory(null);
    setForm({kind:'save',row,activityId:a.id,cityId:a.cityId,reason:row?.reason??''});
  }
  function selectWithdraw(row:OfficialNomination){
    if(unavailable||operation.current||!canManageNomination(row,userId))return;
    setError('');setNotice('');setHistory(null);setForm({kind:'withdraw',row});
  }
  async function selectReview(row:OfficialNomination){
    if(mode!=='admin'||unavailable||!canReviewNomination(row,userId))return;
    const marker=begin();if(!marker)return;
    setForm(null);setHistory(null);
    try{
      const client=await checkedClient();
      if(!current())return;
      await checkReviewAccess(client,row.city_id);
      if(!current())return;
      const result=await client.from('activities').select(nominationActivityFields).eq('id',row.activity_id).eq('city_id',row.city_id).maybeSingle();
      if(!current())return;
      if(result.error)throw result.error;
      const a=result.data as NominationActivity|null;
      if(!a||a.id!==row.activity_id||a.city_id!==row.city_id)throw new Error('The canonical experience or city is unavailable. Refresh and review again.');
      await checkReviewAccess(client,row.city_id);
      if(!current())return;
      setForm({kind:'review',row,activity:a,action:null,notes:''});
    }catch(e){if(current()){hideUnauthorizedData(e);setError(nominationError(e));}}finally{finish(marker);}
  }
  async function readHistory(row:OfficialNomination,next=false){
    if(unavailable||operation.current||(!next&&history?.id===row.id)){if(!operation.current&&history?.id===row.id)setHistory(null);return;}
    if(mode!=='admin'&&row.nominator_id!==userId)return;
    const marker=begin();if(!marker)return;
    setForm(null);
    const previous=next&&history?.id===row.id?history.rows:[];
    setHistory({id:row.id,rows:previous,more:false,loading:true,error:''});
    try{
      const client=await checkedClient();
      if(!current())return;
      if(mode==='admin')await checkReviewAccess(client,row.city_id);
      if(!current())return;
      const result=await client.from('catalogue_official_nomination_events').select('id,nomination_id,action,from_status,to_status,note,created_at,official_action')
        .eq('nomination_id',row.id).order('created_at',{ascending:false}).order('id',{ascending:false})
        .range(previous.length,previous.length+NOMINATION_PAGE_SIZE);
      if(!current())return;
      if(result.error)throw result.error;
      const all=result.data as NominationEvent[];
      if(!Array.isArray(all)||all.some(r=>r.nomination_id!==row.id||!Object.prototype.hasOwnProperty.call(nominationEventLabels,r.action)))throw new Error('Could not validate nomination history.');
      if(mode==='admin')await checkReviewAccess(client,row.city_id);
      if(!current())return;
      setHistory({id:row.id,rows:[...previous,...all.slice(0,NOMINATION_PAGE_SIZE)],more:all.length>NOMINATION_PAGE_SIZE,loading:false,error:''});
    }catch(e){if(current()){setHistory({id:row.id,rows:previous,more:false,loading:false,error:nominationError(e)});hideUnauthorizedData(e);}}finally{finish(marker);}
  }
  async function submit(){
    const f=form;
    if(!f||unavailable||error||operation.current)return;
    if(f.kind==='save'&&(!nominationTextValid(f.reason)||(f.row&&!canEditNomination(f.row,userId,availableOwnActivity(f.row)))))return;
    if(f.kind==='withdraw'&&!canManageNomination(f.row,userId))return;
    if(f.kind==='review'&&(mode!=='admin'||!canReviewNomination(f.row,userId)||!f.action||!nominationTextValid(f.notes)||(f.action==='accept'&&acceptanceBlock(f.row,f.activity))))return;
    const marker=begin();if(!marker)return;
    try{
      const client=await checkedClient();if(!current())return;
      let next:OfficialNomination;
      if(f.kind==='save'){
        const result=await client.rpc('save_official_nomination',saveNominationArgs(f.activityId,f.reason,f.row));
        if(result.error)throw result.error;
        next=nominationResult(result.data,{id:f.row?.id,activityId:f.activityId,cityId:f.cityId,ownerId:userId,status:'pending'});
      }else if(f.kind==='withdraw'){
        const result=await client.rpc('withdraw_official_nomination',{p_nomination_id:f.row.id,p_expected_updated_at:f.row.updated_at});
        if(result.error)throw result.error;
        next=nominationResult(result.data,{id:f.row.id,activityId:f.row.activity_id,cityId:f.row.city_id,ownerId:userId,status:'withdrawn'});
      }else{
        await checkReviewAccess(client,f.row.city_id);
        if(!current())return;
        const action=f.action!;
        const target:NominationStatus=action==='accept'?'accepted':action==='decline'?'declined':'changes_requested';
        const result=await client.rpc('review_official_nomination',reviewNominationArgs(f.row,action,f.notes,f.activity));
        if(result.error)throw result.error;
        next=nominationResult(result.data,{id:f.row.id,activityId:f.row.activity_id,cityId:f.row.city_id,ownerId:f.row.nominator_id,status:target});
        if(current()&&next.status==='accepted')onAccepted?.(next.activity_id);
      }
      if(!current())return;
      setNotice(nominationConfirmation(next));setForm(null);setHistory(null);
      setLoading(true);setRows([]);setPage(0);setRefresh(v=>v+1);
    }catch(e){if(current()){hideUnauthorizedData(e);setError(nominationError(e));}}finally{finish(marker);}
  }

  const active=rows.some(isActiveNomination);
  const formRowId=form?.row?.id;
  const canStart=mode==='detail'&&page===0&&!!activity&&canNominateActivity(activity)&&!active&&!unavailable&&!form&&!error;
  function renderForm(){
    if(!form)return null;
    const f=form;
    const blocked=f.kind==='review'?acceptanceBlock(f.row,f.activity):null;
    const disabled=unavailable||!!error||(f.kind==='save'?!nominationTextValid(f.reason):
      f.kind==='review'?(!f.action||!nominationTextValid(f.notes)||(f.action==='accept'&&!!blocked)):false);
    return <View style={styles.form}>
      {f.kind==='save'?<>
        <Text style={styles.title}>{f.row?.status==='changes_requested'?'Revise and resubmit':f.row?'Edit nomination':'Nominate for the official city list'}</Text>
        <Text style={styles.caption}>Explain why this experience deserves a place on the official city list. Your reason is visible only to you and catalogue administrators.</Text>
        <TextInput value={f.reason} onChangeText={reason=>setForm({...f,reason})} editable={!unavailable&&!error}
          accessibilityLabel="Nomination reason" placeholder="What makes this experience special to this city?" multiline maxLength={2000} style={styles.input}/>
      </>:f.kind==='withdraw'?<>
        <Text style={styles.title}>Withdraw nomination?</Text>
        <Text style={styles.caption}>This ends the active request and retains your history. The existing experience stays unchanged.</Text>
      </>:<>
        <Text style={styles.title}>Review the current catalogue experience</Text>
        <Text style={styles.title}>{f.activity.title}</Text>
        <Text style={styles.caption}>{cityLabel(f.activity.city_id)} · {f.activity.publication_status} · {f.activity.verification_status} · {f.activity.is_official_city_list?'Official city list':'Off the Grid'}</Text>
        {f.activity.title!==f.row.activity_title&&<Text style={styles.caption}>Title at nomination: {f.row.activity_title}</Text>}
        {!!f.activity.description&&<Text style={styles.body}>{f.activity.description}</Text>}
        {!!f.activity.category&&<Text style={styles.caption}>Category: {f.activity.category}</Text>}
        {!!f.activity.address&&<Text style={styles.caption}>Address: {f.activity.address}</Text>}
        {!!f.activity.website_url&&<Text selectable style={styles.caption}>Website: {f.activity.website_url}</Text>}
        {!!f.activity.image_url&&<Text selectable style={styles.caption}>Image: {f.activity.image_url}</Text>}
        {f.activity.estimated_minutes!==null&&<Text style={styles.caption}>Duration: {f.activity.estimated_minutes} minutes</Text>}
        {!!blocked&&<Text style={styles.caption}>{blocked}</Text>}
        <View style={styles.actions}>{(['accept','request_changes','decline'] as const).map(action=><Action key={action} label={nominationDecisionLabels[action]}
          selected={f.action===action} disabled={unavailable||!!error||(action==='accept'&&!!blocked)}
          onPress={()=>setForm({...f,action})}/>)}</View>
        {f.action==='accept'&&<Text style={styles.caption}>{f.activity.is_official_city_list?'This acknowledges existing official membership without modifying the experience.':'This places this existing verified experience in the official city list. Its ID, ratings, saved ideas, memories and earned achievements are retained.'}</Text>}
        {f.action==='decline'&&<Text style={styles.caption}>Declining changes only the nomination, not the catalogue experience.</Text>}
        <TextInput value={f.notes} onChangeText={notes=>setForm({...f,notes})} editable={!unavailable&&!error} accessibilityLabel="Decision reason"
          placeholder="Explain your editorial decision" multiline maxLength={2000} style={styles.input}/>
      </>}
      <View style={styles.actions}>
        <Action label={busy?'Saving…':f.kind==='save'?(f.row?'Save nomination':'Submit nomination'):f.kind==='withdraw'?'Confirm withdrawal':'Confirm decision'} primary
          disabled={disabled} onPress={()=>void submit()}/>
        <Action label="Cancel" disabled={busy} onPress={()=>{setForm(null);setError('');}}/>
      </View>
    </View>;
  }
  function renderRow(row:OfficialNomination){
    const item=availableOwnActivity(row);
    const canEdit=mode!=='admin'&&canEditNomination(row,userId,item);
    const editable=mode!=='admin'&&canManageNomination(row,userId);
    return <View key={row.id} style={[styles.record,focused&&row.id===focusId&&{borderColor:'#23746E',borderWidth:2}]}>
      <Text style={styles.title}>{row.activity_title}</Text>
      <Text style={styles.caption}>{cityLabel(row.city_id)} · {new Date(row.created_at).toLocaleDateString()}</Text>
      <Text style={styles.status}>{nominationStatusLabels[row.status]}</Text>
      <Text style={styles.body}>{row.reason}</Text>
      {!!row.review_notes&&<View style={styles.form}><Text style={styles.title}>Administrator feedback</Text><Text style={styles.body}>{row.review_notes}</Text></View>}
      {row.status==='accepted'&&<Text style={styles.caption}>{nominationConfirmation(row)}</Text>}
      {mode==='admin'&&row.status==='pending'&&row.nominator_id===userId&&<Text style={styles.caption}>Another administrator must review your own nomination. You can withdraw it in My submissions or use the separate Experiences editorial workflow.</Text>}
      {mode!=='admin'&&editable&&!canEdit&&<Text style={styles.caption}>This experience is no longer eligible for nomination. You may withdraw the active request.</Text>}
      <View style={styles.actions}>
        {mode==='member'&&item?.publicationStatus==='published'&&onOpenActivity&&<Action label="View experience" disabled={busy} onPress={()=>onOpenActivity(row.activity_id)}/>}
        {canEdit&&<Action label={row.status==='changes_requested'?'Revise and resubmit':'Edit nomination'} disabled={unavailable} onPress={()=>selectSave(row)}/>}
        {editable&&<Action label="Withdraw" disabled={unavailable} onPress={()=>selectWithdraw(row)}/>}
        {mode==='admin'&&canReviewNomination(row,userId)&&<Action label="Review nomination" disabled={unavailable} primary onPress={()=>void selectReview(row)}/>}
        <Action label={history?.id===row.id?'Hide history':'Review history'} disabled={unavailable} onPress={()=>void readHistory(row)}/>
      </View>
      {history?.id===row.id&&<View style={styles.form}>
        {history.loading&&<ActivityIndicator color="#23746E"/>}
        {!!history.error&&<Text accessibilityRole="alert" style={styles.error}>{history.error}</Text>}
        {history.rows.map(event=><View key={event.id} style={styles.event}>
          <Text style={styles.title}>{nominationEventLabels[event.action]}</Text><Text style={styles.caption}>{new Date(event.created_at).toLocaleString()}</Text>
          {!!event.note&&<Text style={styles.body}>{event.note}</Text>}
        </View>)}
        {history.more&&<Action label="Load older history" disabled={unavailable} onPress={()=>void readHistory(row,true)}/>}
      </View>}
      {formRowId===row.id&&renderForm()}
    </View>;
  }
  return <View style={styles.panel}>
    {mode==='detail'?<Action label={expanded?'Hide official city-list nomination':'Nominate for the official city list'} selected={expanded}
      disabled={busy} onPress={()=>{setExpanded(v=>!v);setForm(null);setHistory(null);setError('');setNotice('');setPage(0);}}/>:
      <Text style={styles.heading}>{mode==='admin'?'Official city-list nominations':'My official-list nominations'}</Text>}
    {expanded&&<>
      <Text style={styles.caption}>{mode==='admin'?'Review nominations of existing published Off the Grid experiences. Official recognition is editorial, not a new catalogue item.':
        mode==='detail'?'Think this Off the Grid experience belongs on this city’s official list? Nominate it for independent review.':'Track requests for existing experiences to join the official city list. Nominate an experience from its Off the Grid detail page.'}</Text>
      {mode!=='admin'&&isAdmin&&<Text style={styles.caption}>Your own nominations require another administrator. You can use the separate catalogue editorial workflow for direct administrative decisions.</Text>}
      {focused&&<View style={styles.actions}><Text style={styles.status}>Opened from your notifications</Text><Action label="Show all nominations" disabled={busy} onPress={()=>{setFocused(false);setPage(0);setFilter('all');reload();}}/></View>}
      {mode==='admin'&&!focused&&<>
        <View style={styles.actions}>{([['pending','Awaiting review'],['changes_requested','Changes requested'],['all','All nominations']] as const).map(([value,label])=>
          <Action key={value} label={label} disabled={busy} selected={filter===value} onPress={()=>switchFilter(value)}/>)}</View>
        <View style={styles.actions}><Action label={scopedAdmin?'All assigned cities':'All cities'} selected={!cityFilter} disabled={busy} onPress={()=>switchCity('')}/>
          {visibleCities.map(city=><Action key={city.id} label={city.name} selected={cityFilter===city.id} disabled={busy} onPress={()=>switchCity(city.id)}/>)}
        </View>
      </>}
      <View style={styles.actions}><Action label="Refresh nominations" disabled={busy} onPress={()=>reload()}/></View>
      {!!notice&&<Text accessibilityRole="alert" style={styles.success}>{notice}</Text>}
      {!!error&&<View><Text accessibilityRole="alert" style={styles.error}>{error}</Text><Text style={styles.caption}>Refresh before trying again.</Text></View>}
      {loading?<View style={styles.actions}><ActivityIndicator color="#23746E"/><Text style={styles.caption}>Loading nominations…</Text></View>:
        loadError?<Text accessibilityRole="alert" style={styles.error}>{loadError}</Text>:<>
          {canStart&&<Action label="Start nomination" primary onPress={()=>selectSave()}/>}
          {form?.kind==='save'&&!form.row&&renderForm()}
          {rows.length===0&&mode!=='detail'&&<Text style={styles.caption}>No nominations in this view.</Text>}
          {rows.map(renderRow)}
          {(page>0||more)&&<View style={styles.actions}>
            <Action label="Previous page" disabled={busy||page===0} onPress={()=>changePage(page-1)}/>
            <Text style={styles.caption}>Page {page+1}</Text>
            <Action label="Next page" disabled={busy||!more} onPress={()=>changePage(page+1)}/>
          </View>}
        </>}
    </>}
  </View>;
}
const styles=StyleSheet.create({
  panel:{gap:10,marginVertical:14,padding:14,borderRadius:14,borderWidth:1,borderColor:'#D9E7E1',backgroundColor:'#F6FAF7'},
  heading:{fontSize:19,fontWeight:'800',color:'#243B37'},title:{fontSize:15,fontWeight:'700',color:'#243B37'},
  caption:{fontSize:13,lineHeight:19,color:'#546962'},body:{fontSize:14,lineHeight:21,color:'#273E39'},
  record:{padding:12,gap:8,backgroundColor:'#FFF',borderWidth:1,borderColor:'#D9E7E1',borderRadius:12},
  form:{padding:12,gap:10,borderRadius:10,backgroundColor:'#EEF5F1'},event:{gap:4,paddingVertical:8,borderBottomWidth:1,borderBottomColor:'#D9E7E1'},
  actions:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:8},
  button:{borderWidth:1,borderColor:'#C1D6CE',paddingHorizontal:13,paddingVertical:10,borderRadius:10,backgroundColor:'#FFF'},
  primary:{backgroundColor:'#23746E',borderColor:'#23746E'},buttonText:{fontWeight:'700',fontSize:13,color:'#245B54'},
  primaryText:{color:'#FFF'},disabled:{opacity:0.5},status:{alignSelf:'flex-start',fontWeight:'700',fontSize:13,color:'#245B54'},
  input:{backgroundColor:'#FFF',borderWidth:1,borderColor:'#C1D6CE',borderRadius:9,padding:12,minHeight:100,textAlignVertical:'top',fontSize:14,color:'#273E39'},
  error:{color:'#A13C31',fontWeight:'600',fontSize:14},success:{color:'#216A50',fontWeight:'700',fontSize:14},
});
