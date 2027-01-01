import React,{useEffect,useRef,useState} from 'react';
import {View,Text,TextInput,TouchableOpacity,ActivityIndicator,StyleSheet} from 'react-native';
import type {SupabaseClient} from '@supabase/supabase-js';

type Scope='country'|'region'|'city';
type Place={id:string;name:string;country?:string};
type Member={id:string;username:string;is_global:boolean};
type Assignment={id:string;username:string|null;scope_type:Scope;country_name:string|null;region_name:string|null;city_name:string|null;region_country:string|null;city_country:string|null;granted_at:string;grant_reason:string;revoked_at:string|null;revoke_reason:string|null;user_id:string|null};
const errorText=(e:unknown)=>e&&typeof e==='object'&&'message' in e?String(e.message):'Request failed. Please try again.';
const titleFor=(a:Assignment)=>a.scope_type==='country'?a.country_name:a.scope_type==='region'?[a.region_name,a.region_country].filter(Boolean).join(', '):[a.city_name,a.city_country].filter(Boolean).join(', ');
export function AdministratorManagement({client,userId,onBack}:{client:SupabaseClient;userId:string;onBack:()=>void}){
 const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [places,setPlaces]=useState<Record<Scope,Place[]>>({country:[],region:[],city:[]});
 const [rows,setRows]=useState<Assignment[]>([]),[more,setMore]=useState(false);
 const [username,setUsername]=useState(''),[member,setMember]=useState<Member|null>(null);
 const [scope,setScope]=useState<Scope>('city'),[target,setTarget]=useState<Place|null>(null),[filter,setFilter]=useState(''),[reason,setReason]=useState('');
 const [confirm,setConfirm]=useState(false),[revoking,setRevoking]=useState<Assignment|null>(null),[revokeReason,setRevokeReason]=useState('');
 const alive=useRef(false),pending=useRef(false);
 async function authorize(){
  const {data,error}=await client.rpc('read_my_catalogue_admin_access');
  if(error)throw error;
  if(!alive.current||data?.user_id!==userId||data?.is_global!==true)throw new Error('Global administrator access is required.');
 }
 async function audit(offset=0){
  const {data,error}=await client.rpc('read_catalogue_admin_assignments',{p_offset:offset});
  if(error)throw error;
  if(!Array.isArray(data))throw new Error('Could not read assignment history.');
  if(alive.current){setRows(old=>offset?[...old,...data]:data);setMore(data.length===50);}
 }
 async function execute(action:()=>Promise<void>){
  if(pending.current||!alive.current)return;
  pending.current=true;setBusy(true);setError('');setMessage('');
  try{await authorize();await action();}catch(e){if(alive.current){setError(errorText(e));if(String(errorText(e)).includes('Global administrator')){setReady(false);setRows([]);setMember(null);}}}
  finally{pending.current=false;if(alive.current)setBusy(false);}
 }
 async function load(){
  setReady(false);
  await execute(async()=>{
   const [countries,regions,cities]=await Promise.all([client.from('catalogue_countries').select('id,name').order('name'),client.from('catalogue_regions').select('id,name,country').order('name'),client.from('cities').select('id,name,country').order('name')]);
   for(const result of [countries,regions,cities])if(result.error)throw result.error;
   await audit();
   if(alive.current){setPlaces({country:countries.data??[],region:regions.data??[],city:cities.data??[]});setReady(true);}
  });
 }
 useEffect(()=>{alive.current=true;void load();return()=>{alive.current=false;};},[client,userId]);
 const label=(p:Place)=>p.country?p.name+', '+p.country:p.name;
 const eligible=!!member&&!member.is_global&&!!target&&!!reason.trim()&&reason.trim().length<=2000;
 const button=(label:string,action:()=>void,disabled=false)=><TouchableOpacity accessibilityRole="button" disabled={busy||disabled} onPress={action} style={[styles.button,(busy||disabled)&&{opacity:0.45}]}><Text style={styles.buttonText}>{label}</Text></TouchableOpacity>;
 return <View style={styles.page}>
  <TouchableOpacity accessibilityRole="button" onPress={onBack} disabled={busy}><Text style={styles.link}>← Administration</Text></TouchableOpacity>
  <Text style={styles.title}>Manage administrators</Text><Text style={styles.sub}>Global administrators only. Assign geographic authority and retain a private appointment history.</Text>
  {busy&&<ActivityIndicator color="#16877e"/>}{!!error&&<Text style={styles.error}>{error}</Text>}{!!message&&<Text style={styles.link}>{message}</Text>}
  {!ready?button('Retry access',()=>void load()):<>
   <View style={styles.card}><Text style={styles.heading}>Appoint an administrator</Text>
    <Text style={styles.sub}>Enter the exact username of an existing member.</Text>
    <TextInput editable={!busy} autoCapitalize="none" value={username} placeholder="@username" style={styles.input} onChangeText={v=>{setUsername(v);setMember(null);setConfirm(false);}}/>
    {button('Find member',()=>void execute(async()=>{setMember(null);setConfirm(false);const {data,error}=await client.rpc('find_catalogue_admin_member',{p_username:username.trim()});if(error)throw error;if(!alive.current)return;if(!data){setMessage('No matching member found.');return;}setMember(data);}),!username.trim())}
    {member&&<><Text style={styles.heading}>@{member.username}</Text>{member.is_global?<Text style={styles.sub}>This member is already a global administrator.</Text>:<>
     <View style={styles.row}>{(['country','region','city'] as Scope[]).map(v=><TouchableOpacity key={v} disabled={busy} onPress={()=>{setScope(v);setTarget(null);setFilter('');setConfirm(false);}} style={[styles.choice,scope===v&&styles.selected]}><Text style={styles.sub}>{v[0].toUpperCase()+v.slice(1)}</Text></TouchableOpacity>)}</View>
     {!places[scope].length?<Text style={styles.sub}>No canonical {scope} entries are available yet.</Text>:<>
      <TextInput editable={!busy} value={filter} placeholder={'Search '+scope} style={styles.input} onChangeText={setFilter}/>
      {places[scope].filter(p=>label(p).toLowerCase().includes(filter.toLowerCase())).map(p=><TouchableOpacity key={p.id} disabled={busy} onPress={()=>{setTarget(p);setConfirm(false);}} style={[styles.choice,target?.id===p.id&&styles.selected]}><Text style={styles.sub}>{label(p)}{target?.id===p.id?' ✓':''}</Text></TouchableOpacity>)}
     </>}
     <TextInput editable={!busy} multiline maxLength={2000} value={reason} placeholder="Private reason for appointment" style={styles.input} onChangeText={v=>{setReason(v);setConfirm(false);}}/>
     {!confirm?button('Review appointment',()=>setConfirm(true),!eligible):<><Text style={styles.heading}>Confirm @{member.username} as {scope} administrator for {target&&label(target)}?</Text><Text style={styles.sub}>{reason}</Text>
      {button('Confirm appointment',()=>void execute(async()=>{if(!eligible||!target)return;const {error}=await client.rpc('grant_catalogue_admin_scope',{p_user_id:member.id,p_scope_type:scope,p_scope_id:target.id,p_reason:reason.trim()});if(error)throw error;if(!alive.current)return;setConfirm(false);setMember(null);setUsername('');setReason('');setTarget(null);setMessage('Appointment saved.');await audit();}),!eligible)}
      {button('Cancel confirmation',()=>setConfirm(false))}</>}
    </>}</>}
   </View>
   <View style={styles.card}><Text style={styles.heading}>Appointment history</Text>{button('Refresh history',()=>void execute(()=>audit()))}
    {!rows.length&&<Text style={styles.sub}>No geographic administrator appointments yet.</Text>}
    {rows.map(a=><View key={a.id} style={styles.record}>
     <Text style={styles.heading}>{a.username?'@'+a.username:'Unavailable member'} · {a.revoked_at?'Revoked':'Active'}</Text>
     <Text style={styles.sub}>{a.scope_type} · {titleFor(a)||'Unavailable geography'}</Text><Text style={styles.sub}>Appointed: {new Date(a.granted_at).toLocaleDateString()}</Text><Text style={styles.sub}>Reason: {a.grant_reason}</Text>
     {a.revoked_at?<Text style={styles.sub}>Revoked: {new Date(a.revoked_at).toLocaleDateString()} · {a.revoke_reason}</Text>:a.user_id&&(!revoking||revoking.id!==a.id)?button('Review revocation',()=>{setRevoking(a);setRevokeReason('');}):null}
     {revoking?.id===a.id&&!a.revoked_at&&<><Text style={styles.heading}>Revoke this assignment?</Text><Text style={styles.sub}>Other active assignments will remain in effect.</Text><TextInput editable={!busy} style={styles.input} multiline maxLength={2000} placeholder="Private reason for revocation" value={revokeReason} onChangeText={setRevokeReason}/>
      {button('Confirm revocation',()=>void execute(async()=>{const {error}=await client.rpc('revoke_catalogue_admin_scope',{p_assignment_id:a.id,p_reason:revokeReason.trim()});if(error)throw error;if(!alive.current)return;setRevoking(null);setRevokeReason('');setMessage('Assignment revoked.');await audit();}),!revokeReason.trim())}{button('Cancel',()=>setRevoking(null))}</>}
    </View>)}
    {more&&button('Load more history',()=>void execute(()=>audit(rows.length)))}
   </View>
  </>}
 </View>;
}
const styles=StyleSheet.create({page:{padding:16,gap:14},title:{fontSize:26,fontWeight:'800',color:'#263B35'},heading:{fontSize:16,fontWeight:'700',color:'#263B35'},sub:{fontSize:13,color:'#52645D'},link:{fontSize:14,fontWeight:'700',color:'#16877e'},error:{color:'#a33',fontSize:13},card:{backgroundColor:'#fff',borderColor:'#EAE6DE',borderWidth:1,borderRadius:14,padding:14,gap:10},input:{borderWidth:1,borderColor:'#D8DDD8',borderRadius:8,padding:10,color:'#263B35'},button:{backgroundColor:'#246D66',padding:11,borderRadius:8},buttonText:{color:'#fff',fontWeight:'700'},row:{flexDirection:'row',gap:8,flexWrap:'wrap'},choice:{padding:9,borderWidth:1,borderColor:'#D8DDD8',borderRadius:8},selected:{backgroundColor:'#DCECE5',borderColor:'#16877e'},record:{borderTopWidth:1,borderColor:'#EAE6DE',paddingTop:12,gap:8}});
