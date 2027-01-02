import React, {useRef,useState} from 'react';
import {Modal,Platform,ScrollView,StyleSheet,Text,TouchableOpacity,View} from 'react-native';
import {FIRST_YEAR,LAST_YEAR,WHEEL_ROW_HEIGHT,initialTimeWheel,localCalendarKey,pickerCalendarCells,pickerMonth,shiftPickerMonth,timeWheelLabel,wheelIndex} from '../lib/travelSchedulePicker';
import type {CalendarMonth,TimeWheelValue} from '../lib/travelSchedulePicker';

const ROW=WHEEL_ROW_HEIGHT,HEIGHT=ROW*5,PAD=ROW*2;
const HOURS=Array.from({length:12},(_,i)=>String(i+1));
const MINUTES=Array.from({length:60},(_,i)=>String(i).padStart(2,'0'));
const PERIODS=['AM','PM'];

type WheelProps={label:string;values:string[];index:number;onIndex:(index:number)=>void};
function WheelColumn({label,values,index,onIndex}:WheelProps){
  const native=useRef<React.ComponentRef<typeof ScrollView>|null>(null);
  const web=useRef<any>(null);
  const drag=useRef<{id:number;y:number;top:number;row:number|null;}|null>(null);
  const current=useRef(index);current.current=index;
  const initialIndex=useRef(index);
  const suppressMouseClick=useRef(false);

  function select(value:number){
    const next=Math.max(0,Math.min(values.length-1,value));
    if(next!==current.current){current.current=next;onIndex(next);}
    return next;
  }
  function go(value:number){
    const next=select(value);
    if(Platform.OS==='web'&&web.current)web.current.scrollTop=next*ROW;
    else native.current?.scrollTo({y:next*ROW,animated:false});
  }
  function finishDrag(node:any,value:number){
    node.style.scrollSnapType='y mandatory';
    go(value);
    drag.current=null;
  }

  const valueText=(value:string,i:number)=><Text style={[styles.wheelValue,index===i&&styles.wheelValueSelected]}>{value}</Text>;
  return <View style={styles.wheelColumn}>
    <Text style={styles.wheelLabel}>{label}</Text>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Previous '+label.toLowerCase()} disabled={index===0} style={[styles.wheelStep,index===0&&styles.stepDisabled]} onPress={()=>go(current.current-1)}><Text style={styles.stepText}>⌃</Text></TouchableOpacity>
    <View style={styles.wheelFrame}>
      {Platform.OS==='web'?React.createElement('div' as any,{
        role:'spinbutton',tabIndex:0,'aria-label':label,'aria-valuemin':0,'aria-valuemax':values.length-1,'aria-valuenow':index,'aria-valuetext':values[index],
        ref:(node:any)=>{web.current=node;if(node&&node.dataset.pickerInitialized!=='true'){node.dataset.pickerInitialized='true';node.scrollTop=current.current*ROW;}},
        onScroll:(event:any)=>select(wheelIndex(event.currentTarget.scrollTop,values.length)),
        onPointerDown:(event:any)=>{
          suppressMouseClick.current=event.pointerType==='mouse';
          if(event.pointerType!=='mouse'||event.button!==0)return;
          const node=event.currentTarget;
          const target=event.target?.closest?.('[data-wheel-index]');
          const row=target?Number(target.dataset.wheelIndex):null;
          event.preventDefault();node.focus?.({preventScroll:true});node.setPointerCapture?.(event.pointerId);
          node.style.scrollSnapType='none';
          drag.current={id:event.pointerId,y:event.clientY,top:node.scrollTop,row};
        },
        onPointerMove:(event:any)=>{
          const start=drag.current;if(!start||start.id!==event.pointerId)return;
          event.preventDefault();event.currentTarget.scrollTop=start.top+start.y-event.clientY;
          select(wheelIndex(event.currentTarget.scrollTop,values.length));
        },
        onPointerUp:(event:any)=>{
          const start=drag.current;if(!start||start.id!==event.pointerId)return;
          const node=event.currentTarget;
          const tapped=Math.abs(event.clientY-start.y)<5&&start.row!==null;
          finishDrag(node,tapped?start.row!:wheelIndex(node.scrollTop,values.length));
        },
        onPointerCancel:(event:any)=>{
          if(drag.current?.id===event.pointerId)finishDrag(event.currentTarget,wheelIndex(event.currentTarget.scrollTop,values.length));
        },
        onLostPointerCapture:(event:any)=>{
          if(drag.current?.id===event.pointerId)finishDrag(event.currentTarget,wheelIndex(event.currentTarget.scrollTop,values.length));
        },
        onClick:(event:any)=>{
          if(suppressMouseClick.current){suppressMouseClick.current=false;return;}
          const target=event.target?.closest?.('[data-wheel-index]');
          // Mouse clicks are already handled on pointer release; touch taps and
          // assistive activation may use the click path.
          if(target&&!drag.current)go(Number(target.dataset.wheelIndex));
        },
        onKeyDown:(event:any)=>{
          const offsets:Record<string,number>={ArrowUp:-1,ArrowDown:1,PageUp:-5,PageDown:5};
          if(event.key in offsets){event.preventDefault();go(current.current+offsets[event.key]);}
          else if(event.key==='Home'||event.key==='End'){event.preventDefault();go(event.key==='Home'?0:values.length-1);}
        },
        style:{width:'100%',height:HEIGHT,overflowY:'auto',overflowX:'hidden',scrollSnapType:'y mandatory',overscrollBehavior:'contain',scrollbarWidth:'none',paddingTop:PAD,paddingBottom:PAD,boxSizing:'border-box',userSelect:'none',cursor:drag.current?'grabbing':'grab',touchAction:'pan-y'}
      },values.map((value,i)=>React.createElement('div' as any,{key:value,'data-wheel-index':i,style:{height:ROW,display:'flex',alignItems:'center',justifyContent:'center',scrollSnapAlign:'center',boxSizing:'border-box'}},valueText(value,i)))):<ScrollView
        ref={native} nestedScrollEnabled showsVerticalScrollIndicator={false}
        contentOffset={{x:0,y:initialIndex.current*ROW}} contentContainerStyle={{paddingVertical:PAD}}
        snapToInterval={ROW} decelerationRate="fast" scrollEventThrottle={16}
        onScroll={event=>select(wheelIndex(event.nativeEvent.contentOffset.y,values.length))}
        onMomentumScrollEnd={event=>select(wheelIndex(event.nativeEvent.contentOffset.y,values.length))}
        onScrollEndDrag={event=>select(wheelIndex(event.nativeEvent.contentOffset.y,values.length))}
      >{values.map((value,i)=><TouchableOpacity key={value} accessibilityRole="button" accessibilityLabel={label+' '+value} accessibilityState={{selected:index===i}} onPress={()=>go(i)} style={styles.wheelRow}>{valueText(value,i)}</TouchableOpacity>)}</ScrollView>}
      <View pointerEvents="none" style={styles.wheelHighlight}/>
    </View>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Next '+label.toLowerCase()} disabled={index===values.length-1} style={[styles.wheelStep,index===values.length-1&&styles.stepDisabled]} onPress={()=>go(current.current+1)}><Text style={styles.stepText}>⌄</Text></TouchableOpacity>
  </View>;
}

type Props={date:string;time:string;disabled?:boolean;onDate:(date:string)=>void;onTime:(time:string)=>void};
export function TravelScheduleFields({date,time,disabled,onDate,onTime}:Props){
  const [picker,setPicker]=useState<'date'|'time'|null>(null);
  const [month,setMonth]=useState<CalendarMonth>(()=>pickerMonth(date));
  const [wheel,setWheel]=useState<TimeWheelValue>(()=>initialTimeWheel(time));
  const wheelRef=useRef(wheel);wheelRef.current=wheel;
  const updateWheel=(change:Partial<TimeWheelValue>)=>{const next={...wheelRef.current,...change};wheelRef.current=next;setWheel(next);};
  const close=()=>setPicker(null);
  const openDate=()=>{setMonth(pickerMonth(date));setPicker('date');};
  const openTime=()=>{const next=initialTimeWheel(time);wheelRef.current=next;setWheel(next);setPicker('time');};
  const applyDate=(value:string)=>{onDate(value);close();};
  const applyTime=(value:string)=>{onTime(value);close();};
  const today=localCalendarKey(new Date());
  const todayMonth=pickerMonth(today);
  const displayDate=date?new Date(date+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'Choose date';
  const displayTime=time?timeWheelLabel(initialTimeWheel(time)):'Choose time';

  return <>
    <View style={styles.fieldRow}>
      <View style={styles.field}>
        <Text style={styles.fieldLabel}>Date (optional)</Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={date?'Change date, '+displayDate:'Choose date'} disabled={disabled} onPress={openDate} style={[styles.fieldButton,date?styles.fieldChosen:null,disabled&&styles.stepDisabled]}><Text style={styles.fieldIcon}>▦</Text><Text style={[styles.fieldText,!date&&styles.placeholder]}>{displayDate}</Text><Text style={styles.fieldChevron}>⌄</Text></TouchableOpacity>
      </View>
      <View style={styles.field}>
        <Text style={styles.fieldLabel}>Local time (optional)</Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={time?'Change time, '+displayTime:'Choose time'} disabled={disabled} onPress={openTime} style={[styles.fieldButton,time?styles.fieldChosen:null,disabled&&styles.stepDisabled]}><Text style={styles.fieldIcon}>◷</Text><Text style={[styles.fieldText,!time&&styles.placeholder]}>{displayTime}</Text><Text style={styles.fieldChevron}>⌄</Text></TouchableOpacity>
      </View>
    </View>
    {picker!==null&&<Modal visible transparent animationType="fade" onRequestClose={close}>
      <View style={styles.modalBackdrop}>
        <TouchableOpacity accessibilityLabel="Close schedule picker" accessibilityRole="button" activeOpacity={1} onPress={close} style={StyleSheet.absoluteFill}/>
        <View accessibilityViewIsModal style={styles.modalCard}>
          <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled contentContainerStyle={styles.modalContent}>
            <View style={styles.modalHeader}><Text style={styles.modalTitle}>{picker==='date'?'Choose a date':'Choose a local time'}</Text><TouchableOpacity accessibilityRole="button" accessibilityLabel="Close picker" onPress={close} style={styles.close}><Text style={styles.closeText}>×</Text></TouchableOpacity></View>
            {picker==='date'?<>
              <View style={styles.monthHeader}>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Previous month" disabled={month.year===FIRST_YEAR&&month.month===0} onPress={()=>setMonth(value=>shiftPickerMonth(value,-1))} style={styles.monthButton}><Text style={styles.monthArrow}>‹</Text></TouchableOpacity>
                <Text style={styles.monthTitle}>{new Date(month.year,month.month,1,12).toLocaleDateString(undefined,{month:'long',year:'numeric'})}</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Next month" disabled={month.year===LAST_YEAR&&month.month===11} onPress={()=>setMonth(value=>shiftPickerMonth(value,1))} style={styles.monthButton}><Text style={styles.monthArrow}>›</Text></TouchableOpacity>
              </View>
              <View style={styles.calendarGrid}>
                {['S','M','T','W','T','F','S'].map((day,i)=><View key={'weekday'+i} style={styles.weekday}><Text style={styles.weekdayText}>{day}</Text></View>)}
                {pickerCalendarCells(month).map((day,i)=>day===null?<View key={'blank'+i} style={styles.calendarCell}/>:<View key={day} style={styles.calendarCell}><TouchableOpacity accessibilityRole="button" accessibilityLabel={new Date(day+'T12:00:00').toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'})} accessibilityState={{selected:date===day}} onPress={()=>applyDate(day)} style={[styles.dayButton,day===today&&styles.today,day===date&&styles.daySelected]}><Text style={[styles.dayText,day===date&&styles.daySelectedText]}>{Number(day.slice(-2))}</Text></TouchableOpacity></View>)}
              </View>
              <TouchableOpacity accessibilityRole="button" style={styles.todayLink} onPress={()=>setMonth(todayMonth)}><Text style={styles.linkText}>Go to today</Text></TouchableOpacity>
              <View style={styles.modalActions}>
                <TouchableOpacity accessibilityRole="button" style={styles.clearButton} onPress={()=>applyDate('')}><Text style={styles.clearText}>Clear date</Text></TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" onPress={close} style={styles.cancel}><Text style={styles.cancelText}>Cancel</Text></TouchableOpacity>
              </View>
            </>:<>
              <Text style={styles.timePreview}>{timeWheelLabel(wheel)}</Text>
              <View style={styles.wheelRowLayout}>
                <WheelColumn label="Hour" values={HOURS} index={wheel.hour-1} onIndex={index=>updateWheel({hour:index+1})}/>
                <WheelColumn label="Minute" values={MINUTES} index={wheel.minute} onIndex={index=>updateWheel({minute:index})}/>
                <WheelColumn label="AM / PM" values={PERIODS} index={wheel.period==='PM'?1:0} onIndex={index=>updateWheel({period:index===1?'PM':'AM'})}/>
              </View>
              <View style={styles.modalActions}>
                <TouchableOpacity accessibilityRole="button" style={styles.clearButton} onPress={()=>applyTime('')}><Text style={styles.clearText}>Clear time</Text></TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" style={styles.cancel} onPress={close}><Text style={styles.cancelText}>Cancel</Text></TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" style={styles.confirm} onPress={()=>applyTime(timeWheelLabel(wheelRef.current))}><Text style={styles.confirmText}>Set time</Text></TouchableOpacity>
              </View>
            </>}
          </ScrollView>
        </View>
      </View>
    </Modal>}
  </>;
}

const styles=StyleSheet.create({
  fieldRow:{flexDirection:'row',flexWrap:'wrap',gap:10},
  field:{flexGrow:1,flexBasis:145,gap:6},
  fieldLabel:{fontSize:12,fontWeight:'800',color:'#364C4D'},
  fieldButton:{minHeight:46,flexDirection:'row',alignItems:'center',gap:7,borderRadius:9,borderWidth:1,borderColor:'#D9E0D9',backgroundColor:'#FFF',paddingHorizontal:10,paddingVertical:10},
  fieldChosen:{backgroundColor:'#E7F0EF',borderColor:'#B9D3D1'},
  fieldText:{flex:1,fontSize:13,color:'#244C4B',fontWeight:'800'},placeholder:{color:'#64766F',fontWeight:'600'},
  fieldIcon:{fontSize:19,color:'#39758A'},fieldChevron:{fontSize:16,color:'#39758A'},
  modalBackdrop:{flex:1,justifyContent:'center',alignItems:'center',padding:16,backgroundColor:'rgba(24,43,42,0.48)'},
  modalCard:{width:'100%',maxWidth:410,maxHeight:'92%',backgroundColor:'#FFFDF8',borderRadius:19,borderWidth:1,borderColor:'#E8E1D6',overflow:'hidden'},
  modalContent:{padding:17,gap:12},
  modalHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},modalTitle:{fontSize:19,fontWeight:'900',color:'#263238'},
  close:{width:36,height:36,alignItems:'center',justifyContent:'center',borderRadius:18,backgroundColor:'#E8F0EF'},closeText:{fontSize:24,color:'#39758A'},
  monthHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  monthTitle:{fontSize:16,fontWeight:'900',color:'#244C4B'},monthButton:{width:42,height:42,alignItems:'center',justifyContent:'center',backgroundColor:'#E8F0EF',borderRadius:11},monthArrow:{fontSize:26,lineHeight:29,color:'#39758A',fontWeight:'800'},
  calendarGrid:{flexDirection:'row',flexWrap:'wrap'},weekday:{width:'14.2857%',alignItems:'center',paddingVertical:6},weekdayText:{fontSize:11,fontWeight:'800',color:'#78817E'},
  calendarCell:{width:'14.2857%',height:41,alignItems:'center',justifyContent:'center'},dayButton:{width:38,height:38,borderRadius:19,alignItems:'center',justifyContent:'center'},today:{borderWidth:1,borderColor:'#9DBCB6'},daySelected:{backgroundColor:'#174B65'},dayText:{fontSize:14,fontWeight:'700',color:'#263238'},daySelectedText:{color:'#FFF'},
  todayLink:{alignSelf:'center',padding:8},linkText:{fontSize:12,fontWeight:'800',color:'#39758A'},
  modalActions:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'flex-end',gap:8,borderTopWidth:1,borderTopColor:'#E8E1D6',paddingTop:11},
  clearButton:{marginRight:'auto',paddingVertical:11,paddingHorizontal:4},clearText:{fontSize:12,fontWeight:'800',color:'#A45F48'},
  cancel:{padding:11},cancelText:{fontSize:12,fontWeight:'800',color:'#53636A'},
  confirm:{backgroundColor:'#174B65',borderRadius:10,paddingHorizontal:15,paddingVertical:12},confirmText:{fontSize:12,fontWeight:'900',color:'#FFF'},
  timePreview:{fontSize:25,fontWeight:'900',color:'#174B65',textAlign:'center'},
  wheelRowLayout:{flexDirection:'row',justifyContent:'center',gap:10},wheelColumn:{flex:1,maxWidth:95,minWidth:60,alignItems:'stretch',gap:4},
  wheelLabel:{fontSize:11,fontWeight:'800',color:'#64766F',textAlign:'center'},
  wheelFrame:{height:HEIGHT,overflow:'hidden',borderRadius:11,borderWidth:1,borderColor:'#D9E0D9',backgroundColor:'#FFF'},
  wheelHighlight:{position:'absolute',top:PAD,left:0,right:0,height:ROW,borderTopWidth:1,borderBottomWidth:1,borderColor:'#B9D3D1',backgroundColor:'rgba(231,240,239,0.28)'},
  wheelRow:{height:ROW,alignItems:'center',justifyContent:'center'},wheelValue:{fontSize:19,fontWeight:'600',color:'#89938F'},wheelValueSelected:{fontWeight:'900',color:'#174B65'},
  wheelStep:{height:29,justifyContent:'center',alignItems:'center',borderRadius:7,backgroundColor:'#E8F0EF'},stepText:{fontSize:22,lineHeight:24,color:'#39758A',fontWeight:'800'},stepDisabled:{opacity:0.45},
});
