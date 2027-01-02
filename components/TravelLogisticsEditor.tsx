import React, {useState} from 'react';
import {ScrollView,StyleSheet,Text,TextInput,TouchableOpacity,View} from 'react-native';
import {LOGISTICS_KINDS,logisticsPayload} from '../lib/travelPlanItinerary';
import type {LogisticsDraft,LogisticsPayload} from '../lib/travelPlanItinerary';

type Props={initial:LogisticsDraft;editing:boolean;areas:{id:string;name:string}[];days:string[];busy:boolean;onCancel:()=>void;onSave:(payload:LogisticsPayload)=>Promise<void>};
export function TravelLogisticsEditor({initial,editing,areas,days,busy,onCancel,onSave}:Props) {
  const [draft,setDraft]=useState(initial);
  const [error,setError]=useState('');
  const patch=(values:Partial<LogisticsDraft>)=>{setDraft(current=>({...current,...values}));setError('');};
  const submit=async()=>{
    if(busy)return;
    try{setError('');await onSave(logisticsPayload(draft,areas.map(area=>area.id)));}
    catch(err){setError(err instanceof Error?err.message:'Could not save this entry. Try refreshing the plan.');}
  };
  const chip=(label:string,selected:boolean,press:()=>void,key=label)=><TouchableOpacity key={key} accessibilityRole="button" accessibilityState={{selected,disabled:busy}} disabled={busy} style={[styles.chip,selected&&styles.selected]} onPress={press}><Text style={[styles.chipText,selected&&styles.selectedText]}>{label}</Text></TouchableOpacity>;
  return <View style={styles.form}>
    <Text style={styles.title}>{editing?'Edit itinerary entry':'Add an itinerary entry'}</Text>
    <View style={styles.chips}>{LOGISTICS_KINDS.map(entry=>chip(entry.icon+' '+entry.label,draft.entry_kind===entry.kind,()=>patch({entry_kind:entry.kind}),entry.kind))}</View>
    <Text style={styles.label}>Title</Text>
    <TextInput accessibilityLabel="Itinerary entry title" editable={!busy} maxLength={160} style={styles.input} value={draft.title} onChangeText={title=>patch({title})} placeholder="e.g. Hotel check-in, train to Lyon"/>
    <Text style={styles.label}>Location (optional)</Text>
    <TextInput accessibilityLabel="Location" editable={!busy} maxLength={300} style={styles.input} value={draft.location} onChangeText={location=>patch({location})} placeholder="Address, station or meeting point"/>
    <Text style={styles.label}>Neighbourhood (optional)</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.chips}>
      {chip('No neighbourhood',draft.area_id===null,()=>patch({area_id:null}),'none')}
      {areas.map(area=>chip(area.name,draft.area_id===area.id,()=>patch({area_id:area.id}),area.id))}
    </ScrollView>
    <View style={styles.fields}>
      <View style={styles.field}><Text style={styles.label}>Date (optional)</Text>
        <TextInput accessibilityLabel="Date in YYYY-MM-DD format" editable={!busy} maxLength={10} style={styles.input} value={draft.planned_date} onChangeText={planned_date=>patch({planned_date})} placeholder="YYYY-MM-DD" autoCorrect={false} autoCapitalize="none"/>
      </View>
      <View style={styles.field}><Text style={styles.label}>Local time (optional)</Text>
        <TextInput accessibilityLabel="Local time" editable={!busy} maxLength={15} style={styles.input} value={draft.planned_time} onChangeText={planned_time=>patch({planned_time})} placeholder="9:30 AM or 14:30" autoCorrect={false} autoCapitalize="characters"/>
      </View>
    </View>
    {days.length>0&&<ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.chips}>{days.map(day=>chip(new Date(day+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}),draft.planned_date===day,()=>patch({planned_date:day}),day))}</ScrollView>}
    <Text style={styles.label}>Booking reference (optional)</Text>
    <TextInput accessibilityLabel="Booking reference" editable={!busy} maxLength={160} style={styles.input} value={draft.booking_reference} onChangeText={booking_reference=>patch({booking_reference})} autoCorrect={false} placeholder="Shared reservation reference"/>
    <Text style={styles.label}>Notes (optional)</Text>
    <TextInput accessibilityLabel="Itinerary notes" editable={!busy} maxLength={2000} multiline style={[styles.input,styles.notes]} value={draft.notes} onChangeText={notes=>patch({notes})} placeholder="Check-in instructions, meeting details, reminders"/>
    <Text style={styles.help}>Everyone who has accepted an invitation to this plan can see these details. Avoid passwords, payment or passport information, and booking codes that grant account access.</Text>
    {!!error&&<Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    <View style={styles.actions}>
      <TouchableOpacity accessibilityRole="button" disabled={busy} style={styles.cancel} onPress={onCancel}><Text style={styles.cancelText}>Cancel</Text></TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" disabled={busy} style={[styles.save,busy&&{opacity:0.5}]} onPress={()=>void submit()}><Text style={styles.saveText}>{busy?'Saving…':editing?'Save changes':'Add entry'}</Text></TouchableOpacity>
    </View>
  </View>;
}

const styles=StyleSheet.create({
  form:{padding:13,borderWidth:1,borderColor:'#C6D7D0',borderRadius:13,backgroundColor:'#F7FAF7',gap:9,marginVertical:9},
  title:{fontSize:16,fontWeight:'900',color:'#244C4B'},label:{fontSize:12,fontWeight:'800',color:'#364C4D'},
  chips:{flexDirection:'row',flexWrap:'wrap',gap:6,paddingVertical:2},
  chip:{borderWidth:1,borderColor:'#D9E0D9',borderRadius:10,paddingVertical:9,paddingHorizontal:11,backgroundColor:'#FFF'},
  selected:{backgroundColor:'#174B65',borderColor:'#174B65'},chipText:{fontSize:12,fontWeight:'700',color:'#45696E'},selectedText:{color:'#FFF'},
  input:{borderRadius:9,borderWidth:1,borderColor:'#D9E0D9',backgroundColor:'#FFF',paddingHorizontal:11,paddingVertical:11,fontSize:14,color:'#263238'},
  fields:{flexDirection:'row',flexWrap:'wrap',gap:10},field:{flexGrow:1,flexBasis:145,gap:6},notes:{minHeight:80,textAlignVertical:'top'},
  help:{fontSize:11,lineHeight:16,color:'#536C66'},error:{fontSize:12,fontWeight:'700',color:'#A45F48'},
  actions:{flexDirection:'row',justifyContent:'flex-end',alignItems:'center',flexWrap:'wrap',gap:9},
  cancel:{padding:11},cancelText:{fontSize:12,fontWeight:'800',color:'#53636A'},
  save:{paddingVertical:12,paddingHorizontal:16,borderRadius:9,backgroundColor:'#174B65'},saveText:{fontSize:12,fontWeight:'900',color:'#FFF'},
});
