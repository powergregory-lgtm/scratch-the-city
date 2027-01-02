import React,{useEffect,useRef,useState} from 'react';
import {View,Text,TextInput,TouchableOpacity,ActivityIndicator,StyleSheet} from 'react-native';
import type {SupabaseClient} from '@supabase/supabase-js';
import {confirmGeographyResult,geographyActionLabels,newGeographyForm,reviewGeography} from '../lib/geographyManagement';
import type {Country,Region,GeographyCity,Geography,GeographyAction,GeographyForm,GeographyReview} from '../lib/geographyManagement';

type GeoState={name?:string;country?:string;region_id?:string|null;region_kind?:string};
type AuditRow={id:string;actor_id:string;action:GeographyAction;target_id:string;reason:string;before_state:GeoState|null;after_state:GeoState;created_at:string};
const empty:Geography={countries:[],regions:[],cities:[]};
const errorText=(e:unknown)=>e&&typeof e==='object'&&'message' in e?String(e.message):'The request could not be completed.';
const PAGE_SIZE=250,AUDIT_SIZE=30,DISPLAY_SIZE=40;
async function readPages<T>(read:(from:number,to:number)=>PromiseLike<{data:T[]|null;error:unknown}>):Promise<T[]>{
  const out:T[]=[];
  for(let offset=0;;offset+=PAGE_SIZE){
    const {data,error}=await read(offset,offset+PAGE_SIZE-1);
    if(error)throw error;
    if(!Array.isArray(data))throw new Error('The geography catalogue could not be read.');
    out.push(...data);
    if(data.length<PAGE_SIZE)return out;
  }
}
const matches=(value:string,query:string)=>value.toLowerCase().includes(query.trim().toLowerCase());

export function GeographyManagement({client,userId,isCurrentUser,onBack,onChanged}:{
  client:SupabaseClient;userId:string;isCurrentUser:()=>boolean;onBack:()=>void;onChanged:()=>void;
}){
  const [geo,setGeo]=useState<Geography>(empty);
  const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [countryId,setCountryId]=useState<string|null>(null),[search,setSearch]=useState(''),[regionSearch,setRegionSearch]=useState('');
  const [limit,setLimit]=useState(DISPLAY_SIZE),[regionLimit,setRegionLimit]=useState(DISPLAY_SIZE);
  const [form,setForm]=useState<GeographyForm|null>(null),[review,setReview]=useState<GeographyReview|null>(null);
  const [history,setHistory]=useState(false),[audit,setAudit]=useState<AuditRow[]>([]),[moreAudit,setMoreAudit]=useState(false),[auditOffset,setAuditOffset]=useState(0);
  const alive=useRef(false),pending=useRef(false),version=useRef(0);
  const country=geo.countries.find(c=>c.id===countryId);
  const active=()=>alive.current&&isCurrentUser();
  async function authorize(current:()=>boolean){
    if(!current())throw new Error('The administrator session changed.');
    const {data,error}=await client.rpc('read_my_catalogue_admin_access');
    if(error)throw error;
    if(!current()||data?.user_id!==userId||data?.is_global!==true)throw new Error('Global administrator access is required.');
  }
  async function readAudit(offset:number){
    const {data,error}=await client.from('catalogue_geography_edits')
      .select('id,actor_id,action,target_id,reason,before_state,after_state,created_at')
      .order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+AUDIT_SIZE-1);
    if(error)throw error;
    if(!Array.isArray(data))throw new Error('The geography history could not be read.');
    return data as AuditRow[];
  }
  async function readSnapshot(current:()=>boolean){
    await authorize(current);
    const [countries,regions,cities,rows]=await Promise.all([
      readPages<Country>((from,to)=>client.from('catalogue_countries').select('id,name').order('name').order('id').range(from,to)),
      readPages<Region>((from,to)=>client.from('catalogue_regions').select('id,country,name,region_kind').order('name').order('id').range(from,to)),
      readPages<GeographyCity>((from,to)=>client.from('cities').select('id,name,country,region_id').order('name').order('id').range(from,to)),
      readAudit(0),
    ]);
    await authorize(current);
    if(!current())return;
    setGeo({countries,regions,cities});setAudit(rows);setAuditOffset(rows.length);setMoreAudit(rows.length===AUDIT_SIZE);setReady(true);
  }
  async function execute(operation:(current:()=>boolean)=>Promise<void>,closeOnFailure=true){
    if(pending.current||!active())return;
    const token=++version.current;
    pending.current=true;setBusy(true);setError('');
    const current=()=>active()&&version.current===token;
    try{await operation(current);}catch(e){
      if(current()){
        setError(errorText(e));
        if(closeOnFailure||errorText(e).includes('Global administrator')){
          setReady(false);setGeo(empty);setAudit([]);setAuditOffset(0);setMoreAudit(false);setReview(null);setForm(null);
        }
      }
    }finally{
      if(version.current===token){pending.current=false;if(current())setBusy(false);}
    }
  }
  function refresh(){
    if(pending.current)return;
    setReady(false);setMessage('');setReview(null);setForm(null);
    void execute(readSnapshot);
  }
  useEffect(()=>{
    alive.current=true;refresh();
    return()=>{alive.current=false;version.current++;pending.current=false;};
  },[client,userId]);
  function selectCountry(id:string|null){setCountryId(id);setSearch('');setRegionSearch('');setLimit(DISPLAY_SIZE);setRegionLimit(DISPLAY_SIZE);}
  function begin(action:GeographyAction,city?:GeographyCity){
    if(!ready||busy||!active())return;
    setForm(newGeographyForm(action,action==='create_country'?null:countryId,city));setReview(null);setError('');setMessage('');setRegionSearch('');setRegionLimit(DISPLAY_SIZE);
  }
  function update(values:Partial<GeographyForm>){setForm(old=>old?{...old,...values}:null);setReview(null);setError('');}
  function prepare(){
    if(!form||!ready||busy||!active())return;
    try{setReview(reviewGeography(form,geo));setError('');}
    catch(e){setError(errorText(e));}
  }
  function confirm(){
    const confirmed=review;
    if(!confirmed||!ready||busy||!active())return;
    void execute(async current=>{
      await authorize(current);
      if(!current())return;
      // Any RPC attempt may have a committed result even if its response is
      // lost. Refresh member catalogue and require a fresh snapshot on error.
      let id:string;
      try{
        const {data,error}=await client.rpc('manage_catalogue_geography',confirmed.request);
        if(error)throw error;
        id=confirmGeographyResult(confirmed,data);
      }finally{if(isCurrentUser())onChanged();}
      if(!current())return;
      setReview(null);setForm(null);setReady(false);setSearch('');setRegionSearch('');setLimit(DISPLAY_SIZE);setRegionLimit(DISPLAY_SIZE);
      setMessage(geographyActionLabels[confirmed.request.p_action]+' saved.');
      if(confirmed.request.p_action==='create_country')selectCountry(id);
      await readSnapshot(current);
    });
  }
  function loadMoreAudit(){
    void execute(async current=>{
      await authorize(current);
      const rows=await readAudit(auditOffset);
      await authorize(current);
      if(current()){
        setAudit(old=>[...old,...rows.filter(row=>!old.some(existing=>existing.id===row.id))]);
        setAuditOffset(v=>v+rows.length);setMoreAudit(rows.length===AUDIT_SIZE);
      }
    });
  }
  function back(){
    if(busy)return;
    setError('');setMessage('');
    if(review){setReview(null);return;}
    if(form){setForm(null);return;}
    if(history){setHistory(false);return;}
    if(country){selectCountry(null);return;}
    onBack();
  }
  const button=(label:string,action:()=>void,disabled=false,secondary=false)=><TouchableOpacity accessibilityRole="button" accessibilityState={{disabled:busy||disabled}} disabled={busy||disabled}
    onPress={action} style={[secondary?styles.secondary:styles.button,(busy||disabled)&&styles.disabled]}>
      <Text style={secondary?styles.secondaryText:styles.buttonText}>{label}</Text>
    </TouchableOpacity>;
  const input=(label:string,value:string,onChangeText:(text:string)=>void,maxLength:number,placeholder:string,multiline=false)=><View style={styles.field}>
    <Text style={styles.label}>{label}</Text><TextInput accessibilityLabel={label} editable={!busy} value={value} onChangeText={onChangeText} maxLength={maxLength}
      placeholder={placeholder} multiline={multiline} style={[styles.input,multiline&&styles.multiline]}/>
  </View>;
  const choice=(label:string,selected:boolean,action:()=>void,key:string)=><TouchableOpacity key={key} accessibilityRole="button" accessibilityState={{selected,disabled:busy}}
    disabled={busy} onPress={action} style={[styles.choice,selected&&styles.selected]}>
      <Text style={styles.label}>{label}{selected?' ✓':''}</Text>
    </TouchableOpacity>;
  const regionLabel=(id:string|null|undefined)=>id==null?'No region':geo.regions.find(r=>r.id===id)?.name??'Region unavailable';
  const localRegions=country?geo.regions.filter(r=>r.country===country.name):[];
  const localCities=country?geo.cities.filter(c=>c.country===country.name):[];
  const filteredRegions=localRegions.filter(r=>matches(r.name+' '+r.region_kind,regionSearch));
  const filteredCities=localCities.filter(c=>matches(c.name+' '+regionLabel(c.region_id),search));
  const filteredCountries=geo.countries.filter(c=>matches(c.name,search));
  const selectedCity=form?.cityId?geo.cities.find(c=>c.id===form.cityId):null;
  return <View style={styles.page}>
    <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={back}><Text style={styles.link}>← {review?'Edit details':form?'Cancel':history||country?'Geography':'Administration'}</Text></TouchableOpacity>
    <Text style={styles.title}>{history?'Geography history':review?'Review geographic change':form?geographyActionLabels[form.action]:country?country.name:'Manage geography'}</Text>
    {busy&&<ActivityIndicator color="#16877e"/>}
    {!!error&&<Text style={styles.error} accessibilityRole="alert">{error}</Text>}
    {!!message&&<Text style={styles.success}>{message}</Text>}
    {!ready?<>
      {!busy&&button('Refresh geography',refresh)}
      {!busy&&<Text style={styles.sub}>Refresh before retrying any unconfirmed change.</Text>}
    </>:review?<>
      <View style={styles.card}><Text style={styles.heading}>{review.heading}</Text><Text style={styles.sub}>{review.description}</Text>
        {review.changesAuthority&&<Text style={styles.notice}>This can change geographically scoped access. Confirm only verified geography.</Text>}
        <Text style={styles.label}>Private reason</Text><Text style={styles.sub}>{review.request.p_reason}</Text>
        {button('Confirm change',confirm)}
        {button('Back to details',()=>setReview(null),false,true)}
      </View>
    </>:form?<>
      <View style={styles.card}>
        {form.action!=='create_country'&&<Text style={styles.sub}>Country: {country?.name}</Text>}
        {form.action==='map_city_region'?<><Text style={styles.heading}>{selectedCity?.name}</Text><Text style={styles.sub}>Current region: {regionLabel(form.expectedRegionId)}</Text></>:
          input(form.action==='create_country'?'Country name':form.action==='create_region'?'Region name':'City name',form.name,v=>update({name:v}),160,'Enter verified name')}
        {form.action==='create_region'&&input('Region type',form.kind,v=>update({kind:v}),80,'Province, state, territory…')}
        {(form.action==='create_city'||form.action==='map_city_region')&&<>
          <Text style={styles.label}>Region (optional)</Text>
          {choice('No region',form.regionId===null,()=>update({regionId:null}),'unmapped')}
          {localRegions.length>DISPLAY_SIZE&&input('Find region',regionSearch,v=>{setRegionSearch(v);setRegionLimit(DISPLAY_SIZE);},160,'Search regions')}
          {filteredRegions.slice(0,regionLimit).map(r=>choice(r.name+' · '+r.region_kind,form.regionId===r.id,()=>update({regionId:r.id}),r.id))}
          {filteredRegions.length>regionLimit&&button('Show more regions',()=>setRegionLimit(v=>v+DISPLAY_SIZE),false,true)}
          {!localRegions.length&&<Text style={styles.sub}>No regions are registered for this country. You may leave the city unmapped.</Text>}
          {form.regionId!==null&&<Text style={styles.sub}>Selected: {regionLabel(form.regionId)}</Text>}
        </>}
        {input('Private reason',form.reason,v=>update({reason:v}),2000,'Record why the geography is correct',true)}
        {button('Review change',prepare,!form.reason.trim()||(form.action!=='map_city_region'&&!form.name.trim())||(form.action==='create_region'&&!form.kind.trim())||(form.action==='map_city_region'&&form.regionId===form.expectedRegionId))}
      </View>
    </>:history?<>
      <Text style={styles.sub}>Private record of confirmed geographic changes.</Text>
      {button('Refresh history',refresh,false,true)}
      {!audit.length&&<Text style={styles.sub}>No geography changes have been recorded yet.</Text>}
      {audit.map(row=><View key={row.id} style={styles.card}>
        <Text style={styles.heading}>{geographyActionLabels[row.action]??'Geography change'} · {row.after_state?.name??'Unavailable'}</Text>
        {!!row.after_state?.country&&<Text style={styles.sub}>{row.after_state.country}</Text>}
        {row.action==='create_region'&&<Text style={styles.sub}>{row.after_state?.region_kind}</Text>}
        {row.action==='create_city'&&<Text style={styles.sub}>Region: {regionLabel(row.after_state?.region_id)}</Text>}
        {row.action==='map_city_region'&&<Text style={styles.sub}>{regionLabel(row.before_state?.region_id)} → {regionLabel(row.after_state?.region_id)}</Text>}
        <Text style={styles.sub}>{new Date(row.created_at).toLocaleString()} · {row.actor_id===userId?'You':'Administrator '+row.actor_id}</Text>
        <Text style={styles.label}>Reason: {row.reason}</Text>
      </View>)}
      {moreAudit&&button('Load older history',loadMoreAudit,false,true)}
    </>:country?<>
      {button('Refresh geography',refresh,false,true)}
      <View style={styles.card}>
        <Text style={styles.heading}>Regions ({localRegions.length})</Text>
        {button('Add region',()=>begin('create_region'))}
        {localRegions.length>DISPLAY_SIZE&&input('Find region',regionSearch,v=>{setRegionSearch(v);setRegionLimit(DISPLAY_SIZE);},160,'Search regions')}
        {filteredRegions.slice(0,regionLimit).map(r=><View key={r.id} style={styles.record}><Text style={styles.label}>{r.name}</Text><Text style={styles.sub}>{r.region_kind} · {localCities.filter(c=>c.region_id===r.id).length} mapped cities</Text></View>)}
        {filteredRegions.length>regionLimit&&button('Show more regions',()=>setRegionLimit(v=>v+DISPLAY_SIZE),false,true)}
        {!localRegions.length&&<Text style={styles.sub}>No regions registered yet.</Text>}
      </View>
      <View style={styles.card}>
        <Text style={styles.heading}>Cities ({localCities.length})</Text>
        {button('Add city',()=>begin('create_city'))}
        {input('Find city',search,v=>{setSearch(v);setLimit(DISPLAY_SIZE);},160,'Search cities or regions')}
        {filteredCities.slice(0,limit).map(c=><View key={c.id} style={styles.record}>
          <Text style={styles.label}>{c.name}</Text><Text style={styles.sub}>{regionLabel(c.region_id)}</Text>
          {button(c.region_id?'Change region':'Assign region',()=>begin('map_city_region',c),false,true)}
        </View>)}
        {!filteredCities.length&&<Text style={styles.sub}>{localCities.length?'No matching cities.':'No cities registered yet.'}</Text>}
        {filteredCities.length>limit&&button('Show more cities',()=>setLimit(v=>v+DISPLAY_SIZE),false,true)}
      </View>
    </>:<>
      <Text style={styles.sub}>Register countries, regions and cities. Only global administrators can make geographic changes.</Text>
      <View style={styles.row}>{button('Add country',()=>begin('create_country'))}{button('View history',()=>setHistory(true),false,true)}{button('Refresh',refresh,false,true)}</View>
      <View style={styles.card}>
        <Text style={styles.heading}>Countries ({geo.countries.length})</Text>
        {input('Find country',search,v=>{setSearch(v);setLimit(DISPLAY_SIZE);},160,'Search countries')}
        {filteredCountries.slice(0,limit).map(c=><TouchableOpacity key={c.id} accessibilityRole="button" disabled={busy} onPress={()=>selectCountry(c.id)} style={styles.record}>
          <Text style={styles.heading}>{c.name} →</Text>
          <Text style={styles.sub}>{geo.regions.filter(r=>r.country===c.name).length} regions · {geo.cities.filter(city=>city.country===c.name).length} cities</Text>
        </TouchableOpacity>)}
        {!filteredCountries.length&&<Text style={styles.sub}>No matching countries.</Text>}
        {filteredCountries.length>limit&&button('Show more countries',()=>setLimit(v=>v+DISPLAY_SIZE),false,true)}
      </View>
    </>}
  </View>;
}
const styles=StyleSheet.create({
  page:{padding:16,gap:14},title:{fontSize:26,fontWeight:'800',color:'#263B35'},heading:{fontSize:17,fontWeight:'700',color:'#263B35'},
  sub:{fontSize:13,lineHeight:19,color:'#52645D'},label:{fontSize:14,fontWeight:'600',color:'#263B35'},link:{fontSize:14,fontWeight:'700',color:'#16877e'},
  success:{color:'#246D66',fontWeight:'700',fontSize:14},error:{color:'#a33',fontSize:13},notice:{color:'#875A27',backgroundColor:'#FAF1E1',padding:10,borderRadius:8,fontSize:13},
  card:{backgroundColor:'#fff',borderColor:'#EAE6DE',borderWidth:1,borderRadius:14,padding:14,gap:10},
  field:{gap:5},input:{borderWidth:1,borderColor:'#D8DDD8',borderRadius:8,padding:10,color:'#263B35',minHeight:42},multiline:{minHeight:90,textAlignVertical:'top'},
  button:{backgroundColor:'#246D66',padding:11,borderRadius:8},buttonText:{color:'#fff',fontWeight:'700'},
  secondary:{backgroundColor:'#EDF3EE',padding:10,borderRadius:8},secondaryText:{color:'#246D66',fontWeight:'700'},
  row:{flexDirection:'row',gap:8,flexWrap:'wrap'},choice:{padding:10,borderWidth:1,borderColor:'#D8DDD8',borderRadius:8},
  selected:{backgroundColor:'#DCECE5',borderColor:'#16877e'},record:{borderTopWidth:1,borderColor:'#EAE6DE',paddingVertical:10,gap:6},disabled:{opacity:0.45}
});
