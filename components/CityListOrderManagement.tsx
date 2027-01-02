import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,StyleSheet,Text,TextInput,TouchableOpacity,View} from 'react-native';
import type {SupabaseClient} from '@supabase/supabase-js';
import {moveCityOrderItem,orderedCityItems,parseCityOrder,sameCityOrder} from '../lib/cityListOrder';

type City={id:string;name:string;country:string};
type ListItem={id:string;title:string;category:string|null};
type Snapshot={cityId:string;ids:string[];items:ListItem[]};
const PAGE_SIZE=100,CITY_PAGE_SIZE=40;
const errorText=(err:unknown)=>err&&typeof err==='object'&&'message' in err?String(err.message):'Could not complete the request.';

async function readOfficialItems(client:SupabaseClient,cityId:string):Promise<ListItem[]>{
  const items:ListItem[]=[];
  for(let offset=0;;offset+=PAGE_SIZE){
    const {data,error}=await client.from('activities').select('id,title,category')
      .eq('city_id',cityId).eq('publication_status','published').eq('is_official_city_list',true)
      .order('id').range(offset,offset+PAGE_SIZE-1);
    if(error)throw error;
    if(!Array.isArray(data))throw new Error('Could not load official experiences.');
    items.push(...data);
    if(data.length<PAGE_SIZE)return items;
  }
}

export function CityListOrderManagement({client,userId,cities,isCurrentUser,onBack,onChanged}:{
  client:SupabaseClient;userId:string;cities:City[];isCurrentUser:()=>boolean;onBack:()=>void;onChanged:()=>void;
}){
  const [cityId,setCityId]=useState<string|null>(null);
  const [search,setSearch]=useState(''),[limit,setLimit]=useState(CITY_PAGE_SIZE);
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [order,setOrder]=useState<string[]>([]),[reason,setReason]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const alive=useRef(false),pending=useRef(false),version=useRef(0);
  const city=cities.find(item=>item.id===cityId);
  const active=()=>alive.current&&isCurrentUser();
  const dirty=!!snapshot&&!sameCityOrder(snapshot.ids,order);
  const ordered=snapshot&&city&&snapshot.cityId===city.id?orderedCityItems(snapshot.items,order):null;
  useEffect(()=>{
    alive.current=true;
    return()=>{alive.current=false;version.current++;pending.current=false;};
  },[client,userId]);
  async function authorize(id:string,current:()=>boolean){
    if(!current())throw new Error('The administrator session changed.');
    const {data,error}=await client.rpc('read_my_catalogue_admin_access');
    if(error)throw error;
    if(!current()||data?.user_id!==userId||!Array.isArray(data.city_ids)||!data.city_ids.includes(id))
      throw new Error('Administrator access to this city is required.');
  }
  async function execute(operation:(current:()=>boolean)=>Promise<void>){
    if(pending.current||!active())return;
    pending.current=true;const token=++version.current;setBusy(true);setError('');
    const current=()=>active()&&version.current===token;
    try{await operation(current);}
    catch(err){if(current()){setSnapshot(null);setOrder([]);setReason('');setError(errorText(err));}}
    finally{if(version.current===token){pending.current=false;if(current())setBusy(false);}}
  }
  async function loadSnapshot(id:string,current:()=>boolean){
    await authorize(id,current);
    const [{data,error},items]=await Promise.all([
      client.rpc('read_official_city_list_order',{p_city_id:id}),readOfficialItems(client,id)
    ]);
    if(error)throw error;
    const ids=parseCityOrder(data);
    if(!orderedCityItems(items,ids))throw new Error('The official city list changed while loading. Refresh to review the current list.');
    await authorize(id,current);
    if(current()){setSnapshot({cityId:id,ids,items});setOrder(ids);setReason('');}
  }
  function choose(id:string){
    if(pending.current||!active()||!cities.some(item=>item.id===id))return;
    setCityId(id);setSnapshot(null);setOrder([]);setReason('');setMessage('');
    void execute(current=>loadSnapshot(id,current));
  }
  function chooseAnother(){
    if(pending.current)return;
    setCityId(null);setSnapshot(null);setOrder([]);setReason('');setError('');setMessage('');setSearch('');setLimit(CITY_PAGE_SIZE);
  }
  function move(from:number,to:number){
    if(pending.current||!active()||!snapshot||!city)return;
    setOrder(ids=>moveCityOrderItem(ids,from,to));setMessage('');
  }
  function save(){
    if(pending.current||!active()||!city||!snapshot||snapshot.cityId!==city.id||!ordered||!dirty||!reason.trim())return;
    const id=city.id,expected=[...snapshot.ids],desired=[...order],why=reason.trim();
    setMessage('');
    void execute(async current=>{
      await authorize(id,current);
      if(!current())return;
      let saved:string[];
      try{
        const {data,error}=await client.rpc('set_official_city_list_order',{
          p_city_id:id,p_expected_activity_ids:expected,p_ordered_activity_ids:desired,p_reason:why
        });
        if(error)throw error;
        saved=parseCityOrder(data);
      }finally{
        // If the response is lost, the write may still have committed.
        // Invalidate the member read even on a failed response.
        if(isCurrentUser())onChanged();
      }
      if(!current())return;
      setSnapshot(null);setOrder([]);setReason('');
      await loadSnapshot(id,current);
      if(current())setMessage(sameCityOrder(saved,desired)?'Official city list order saved.':'Order saved; the official membership also changed. Review the refreshed list.');
    });
  }
  const button=(label:string,onPress:()=>void,disabled=false,primary=false)=>(
    <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled}
      style={[st.button,primary&&st.primary,disabled&&st.disabled]} onPress={onPress}>
      <Text style={[st.buttonText,primary&&st.primaryText]}>{label}</Text>
    </TouchableOpacity>
  );
  const matches=cities.filter(item=>(item.name+' '+item.country).toLowerCase().includes(search.trim().toLowerCase()));
  return <View style={st.page}>
    <TouchableOpacity accessibilityRole="button" disabled={busy} style={[st.back,busy&&st.disabled]} onPress={onBack}>
      <Text style={st.backText}>← {dirty?'Discard changes and return to Administration':'Administration'}</Text>
    </TouchableOpacity>
    <Text style={st.tag}>STC ADMINISTRATION</Text>
    <Text style={st.heading}>Order official city lists</Text>
    <Text style={st.copy}>Choose a city and arrange its official experiences. Numbering follows the saved order; completions and rewards are unchanged.</Text>
    {!cityId?<>
      <TextInput accessibilityLabel="Search authorized cities" style={st.input} value={search}
        onChangeText={value=>{setSearch(value);setLimit(CITY_PAGE_SIZE);}} placeholder="Search cities or countries" placeholderTextColor="#777B74"/>
      {!matches.length&&<Text style={st.copy}>No matching authorized cities.</Text>}
      {matches.slice(0,limit).map(item=><TouchableOpacity key={item.id} accessibilityRole="button" disabled={busy} style={st.card} onPress={()=>choose(item.id)}>
        <Text style={st.title}>{item.name}</Text><Text style={st.copy}>{item.country}</Text>
      </TouchableOpacity>)}
      {matches.length>limit&&button('Show more cities',()=>setLimit(value=>value+CITY_PAGE_SIZE))}
    </>:<>
      <Text style={st.cityName}>{city?city.name+', '+city.country:'City no longer assigned'}</Text>
      {button(dirty?'Discard changes and choose another city':'Choose another city',chooseAnother,busy)}
      {busy&&<View style={st.status}><ActivityIndicator color="#C96E4F"/><Text style={st.copy}>Working…</Text></View>}
      {!!error&&<Text accessibilityLiveRegion="polite" style={st.error}>{error}</Text>}
      {!!message&&<Text accessibilityLiveRegion="polite" style={st.success}>{message}</Text>}
      {!city?<Text style={st.error}>Administrator access to this city is required.</Text>:
        !ordered?(!busy&&button('Refresh official city list',()=>choose(city.id))):<>
        <Text style={st.copy}>{ordered.length} official {ordered.length===1?'experience':'experiences'}{dirty?' · Unsaved changes':''}</Text>
        {!ordered.length&&<Text style={st.copy}>There are no official experiences to order yet.</Text>}
        {ordered.length===1&&<Text style={st.copy}>At least two official experiences are needed to change the order.</Text>}
        {ordered.map((item,index)=><View style={st.card} key={item.id}>
          <View style={st.row}>
            <View style={st.number}><Text style={st.numberText}>#{index+1}</Text></View>
            <View style={st.itemBody}><Text style={st.title}>{item.title}</Text>{!!item.category&&<Text style={st.copy}>{item.category}</Text>}</View>
          </View>
          {ordered.length>1&&<View style={st.controls}>
            {button('↑ Up',()=>move(index,index-1),busy||index===0)}
            {button('↓ Down',()=>move(index,index+1),busy||index===ordered.length-1)}
            {button('To first',()=>move(index,0),busy||index===0)}
            {button('To last',()=>move(index,ordered.length-1),busy||index===ordered.length-1)}
          </View>}
        </View>)}
        {dirty&&<>
          <Text style={st.title}>Reason for the new order</Text>
          <TextInput style={st.input} accessibilityLabel="Editorial reason" value={reason} onChangeText={setReason} editable={!busy} maxLength={2000}
            placeholder="e.g. Highlight parks and local culture" placeholderTextColor="#777B74" multiline/>
          {button('Save official list order',save,busy||!reason.trim(),true)}
          {button('Reset unsaved changes',()=>{if(snapshot){setOrder([...snapshot.ids]);setReason('');}},busy)}
        </>}
        {button(dirty?'Discard changes and refresh':'Refresh official city list',()=>choose(city.id),busy)}
      </>}
    </>}
  </View>;
}
const st=StyleSheet.create({
  page:{paddingTop:10,paddingBottom:30,gap:12},back:{alignSelf:'flex-start',paddingVertical:8},backText:{color:'#48776F',fontWeight:'800',fontSize:13},
  tag:{color:'#C96E4F',fontWeight:'800',fontSize:11,letterSpacing:1.1},heading:{fontSize:25,fontWeight:'900',color:'#263B35'},cityName:{fontSize:20,fontWeight:'800',color:'#263B35'},
  copy:{fontSize:13,color:'#686C66',lineHeight:19},title:{fontSize:15,fontWeight:'800',color:'#263B35'},card:{backgroundColor:'#FFFFFF',borderWidth:1,borderColor:'#E5E8DF',borderRadius:13,padding:13,gap:9},
  row:{flexDirection:'row',alignItems:'center',gap:12},itemBody:{flex:1},number:{minWidth:42,padding:8,backgroundColor:'#E8F0E8',borderRadius:9,alignItems:'center'},numberText:{color:'#397454',fontSize:16,fontWeight:'900'},
  controls:{flexDirection:'row',flexWrap:'wrap',gap:7},button:{borderWidth:1,borderColor:'#D6E2D9',backgroundColor:'#EDF3EE',borderRadius:9,paddingHorizontal:12,paddingVertical:10,alignItems:'center'},
  primary:{backgroundColor:'#48776F',borderColor:'#48776F'},buttonText:{color:'#355F54',fontSize:13,fontWeight:'800'},primaryText:{color:'#FFFFFF'},disabled:{opacity:0.45},
  input:{borderWidth:1,borderColor:'#D6E2D9',backgroundColor:'#FFFFFF',padding:12,borderRadius:10,color:'#263B35',fontSize:14},status:{flexDirection:'row',alignItems:'center',gap:8},error:{color:'#A45F48',fontWeight:'700',fontSize:13},success:{color:'#397454',fontWeight:'800',fontSize:13}
});
