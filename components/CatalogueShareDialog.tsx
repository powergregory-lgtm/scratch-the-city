import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,KeyboardAvoidingView,Modal,Platform,ScrollView,StyleSheet,Text,TextInput,TouchableOpacity,View} from 'react-native';
import {supabase} from '../lib/supabase';
import {catalogueShareLabel,catalogueShareRecipients,parseSentCatalogueShare,recipientLabel,recipientSearchTerm} from '../lib/catalogueMessageShares';
import type {CatalogueSharePreview,ShareRecipient,SentCatalogueShare} from '../lib/catalogueMessageShares';

type Props={
  userId:string; target:CatalogueSharePreview; isCurrentUser:()=>boolean;
  onClose:()=>void; onSent:()=>void;
  onViewConversation:(sent:SentCatalogueShare,recipient:ShareRecipient)=>void;
};
export function CatalogueShareDialog({userId,target,isCurrentUser,onClose,onSent,onViewConversation}:Props){
  const [search,setSearch]=useState('');
  const [recipients,setRecipients]=useState<ShareRecipient[]>([]);
  const [recipient,setRecipient]=useState<ShareRecipient|null>(null);
  const [note,setNote]=useState('');
  const [loading,setLoading]=useState(true);
  const [searchError,setSearchError]=useState('');
  const [searchRefresh,setSearchRefresh]=useState(0);
  const [sending,setSending]=useState(false);
  const [sendError,setSendError]=useState('');
  const [sent,setSent]=useState<SentCatalogueShare|null>(null);
  const pending=useRef(false);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{
    if(!supabase)return;
    const client=supabase;
    let active=true;
    setLoading(true);setSearchError('');setRecipients([]);
    const term=recipientSearchTerm(search);
    const timer=setTimeout(async()=>{
      try {
        const base=()=>client.from('profiles').select('id,username,display_name').eq('is_public',true).neq('id',userId);
        const results=term?await Promise.all([
          base().ilike('display_name','%'+term+'%').order('display_name').limit(30),
          base().ilike('username','%'+term+'%').order('username').limit(30)
        ]):[await base().order('display_name').limit(30)];
        for(const result of results)if(result.error)throw result.error;
        if(active&&isCurrentUser())setRecipients(catalogueShareRecipients(results.flatMap(result=>result.data??[]),userId));
      }catch{
        if(active&&isCurrentUser())setSearchError('Could not find explorers. Please try again.');
      }finally{if(active&&isCurrentUser())setLoading(false);}
    },200);
    return()=>{active=false;clearTimeout(timer);};
  },[userId,search,searchRefresh]);
  async function send(){
    if(!supabase||!recipient||pending.current||sent||!isCurrentUser())return;
    pending.current=true;setSending(true);setSendError('');
    try{
      const result=await supabase.rpc('send_catalogue_share',{
        p_other_user_id:recipient.id,p_target_kind:target.kind,p_target_id:target.id,p_note:note.trim()||null,
      });
      if(result.error)throw result.error;
      const acknowledgement=parseSentCatalogueShare(result.data);
      if(!acknowledgement)throw new Error('Could not confirm the send. Check your messages before trying again.');
      if(mounted.current&&isCurrentUser()){setSent(acknowledgement);onSent();}
    }catch(error){
      if(mounted.current&&isCurrentUser())setSendError(error&&typeof error==='object'&&'message' in error&&typeof error.message==='string'?error.message:'Could not confirm the send. Check your messages before trying again.');
    }finally{
      pending.current=false;
      if(mounted.current&&isCurrentUser())setSending(false);
    }
  }
  const close=()=>{if(!pending.current)onClose();};
  const kind=catalogueShareLabel(target.kind);
  return <Modal transparent animationType="fade" visible onRequestClose={close}>
    <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS==='ios'?'padding':undefined}>
      <View style={styles.sheet} accessibilityViewIsModal>
        <View style={styles.header}>
          <Text style={styles.title}>{sent?'Sent!':'Send '+kind}</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close private share" disabled={sending} onPress={close} style={styles.close}><Text style={styles.closeText}>×</Text></TouchableOpacity>
        </View>
        <View style={styles.preview}>
          <View style={styles.artwork}><Text style={{fontSize:28}}>{target.icon}</Text></View>
          <View style={{flex:1,minWidth:0}}>
            <Text style={styles.itemTitle}>{target.title}</Text>
            {!!target.subtitle&&<Text style={styles.sub}>{target.subtitle}</Text>}
          </View>
        </View>
        {sent&&recipient?<View style={{gap:12}}>
          <Text style={styles.success}>✓ Sent privately to {recipientLabel(recipient)}.</Text>
          <TouchableOpacity accessibilityRole="button" onPress={()=>onViewConversation(sent,recipient)} style={styles.primary}><Text style={styles.primaryText}>View conversation</Text></TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" onPress={close} style={styles.secondary}><Text style={styles.secondaryText}>Done</Text></TouchableOpacity>
        </View>:<ScrollView keyboardShouldPersistTaps="handled" style={styles.scroll} contentContainerStyle={{gap:10}}>
          <Text style={styles.label}>Send to</Text>
          {recipient?<View style={styles.selectedRecipient}>
            <View style={{flex:1}}><Text style={styles.itemTitle}>{recipientLabel(recipient)}</Text>{!!recipient.username&&<Text style={styles.sub}>@{recipient.username}</Text>}</View>
            <TouchableOpacity accessibilityRole="button" disabled={sending} onPress={()=>setRecipient(null)} style={{padding:8}}><Text style={styles.secondaryText}>Change</Text></TouchableOpacity>
          </View>:<>
            <TextInput accessibilityLabel="Find a public explorer" style={styles.input} value={search} onChangeText={setSearch} placeholder="Search name or username" placeholderTextColor="#969991" maxLength={100} autoCorrect={false} autoCapitalize="none" editable={!sending}/>
            {loading?<ActivityIndicator color="#397454" />:searchError?<View style={{gap:5}}><Text style={styles.error}>{searchError}</Text><TouchableOpacity accessibilityRole="button" onPress={()=>setSearchRefresh(n=>n+1)}><Text style={styles.secondaryText}>Try again</Text></TouchableOpacity></View>:
              recipients.length===0?<Text style={styles.sub}>No matching public explorers.</Text>:
              <View style={styles.recipients}>{recipients.map(person=><TouchableOpacity key={person.id} accessibilityRole="button" accessibilityLabel={'Send to '+recipientLabel(person)} onPress={()=>{setRecipient(person);setSendError('');}} style={styles.recipient}>
                <View style={styles.avatar}><Text style={styles.initial}>{recipientLabel(person).slice(0,1).toUpperCase()}</Text></View>
                <View style={{flex:1,minWidth:0}}><Text style={styles.itemTitle}>{recipientLabel(person)}</Text>{!!person.username&&<Text style={styles.sub}>@{person.username}</Text>}</View>
                <Text style={styles.secondaryText}>Select</Text>
              </TouchableOpacity>)}</View>}
          </>}
          <Text style={styles.label}>Add a note (optional)</Text>
          <TextInput accessibilityLabel="Optional message" value={note} onChangeText={setNote} placeholder="We should do this together!" placeholderTextColor="#969991" multiline maxLength={4000} editable={!sending} style={[styles.input,styles.note]}/>
          {!!sendError&&<Text accessibilityRole="alert" style={styles.error}>{sendError}</Text>}
          <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled:!recipient||sending,busy:sending}} disabled={!recipient||sending} style={[styles.primary,(!recipient||sending)&&styles.disabled]} onPress={()=>void send()}><Text style={styles.primaryText}>{sending?'Sending…':'Send privately'}</Text></TouchableOpacity>
          <Text style={styles.sub}>Only the catalogue entry and your note are shared.</Text>
        </ScrollView>}
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}
const styles=StyleSheet.create({
  overlay:{flex:1,backgroundColor:'rgba(25,39,33,0.56)',justifyContent:'center',alignItems:'center',padding:16},
  sheet:{backgroundColor:'#FFFDF8',borderRadius:22,padding:18,width:'100%',maxWidth:460,maxHeight:'90%',gap:13},
  header:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  title:{fontSize:23,fontWeight:'800',color:'#263B35',letterSpacing:-0.5},
  close:{paddingHorizontal:12,paddingVertical:3,borderRadius:18,backgroundColor:'#F0F1E9'},
  closeText:{fontSize:24,color:'#263B35',fontWeight:'600'},
  preview:{backgroundColor:'#F3F2E9',padding:12,borderRadius:14,flexDirection:'row',alignItems:'center',gap:12},
  artwork:{width:52,height:52,borderRadius:12,backgroundColor:'#DFE8DF',alignItems:'center',justifyContent:'center'},
  label:{fontSize:12,fontWeight:'800',color:'#263B35',marginTop:2},
  sub:{fontSize:12,lineHeight:17,color:'#68736F'},
  itemTitle:{fontSize:14,fontWeight:'800',color:'#263B35'},
  input:{borderWidth:1,borderColor:'#E0E2D9',backgroundColor:'#FFF',borderRadius:12,paddingHorizontal:12,paddingVertical:11,color:'#263B35',fontSize:14},
  note:{minHeight:76,maxHeight:140,textAlignVertical:'top'},
  scroll:{flexGrow:0,flexShrink:1},
  recipients:{gap:5},
  recipient:{flexDirection:'row',alignItems:'center',gap:10,padding:9,borderRadius:12,backgroundColor:'#F7F7F1'},
  selectedRecipient:{flexDirection:'row',alignItems:'center',gap:8,backgroundColor:'#E8EFE6',borderRadius:12,padding:12},
  avatar:{width:36,height:36,borderRadius:18,backgroundColor:'#DFE8DF',alignItems:'center',justifyContent:'center'},
  initial:{fontSize:15,fontWeight:'800',color:'#397454'},
  primary:{backgroundColor:'#263B35',borderRadius:13,padding:13,alignItems:'center'},
  primaryText:{color:'#FFF9F1',fontSize:14,fontWeight:'800'},
  secondary:{padding:10,alignItems:'center'},
  secondaryText:{color:'#397454',fontWeight:'800',fontSize:12},
  success:{fontSize:15,fontWeight:'700',color:'#397454'},
  error:{fontSize:12,lineHeight:17,color:'#A45F48'},
  disabled:{opacity:0.5},
});
