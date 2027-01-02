import React from 'react';
import {ActivityIndicator,Image,StyleSheet,Text,TouchableOpacity,View,useWindowDimensions} from 'react-native';
import {littleTravellerProgress} from '../lib/littleTravellerProgress';

type Props={points:number|null;loading:boolean;onExplore:()=>void};
export function LittleTravellerCard({points,loading,onExplore}:Props){
  const {width}=useWindowDimensions();
  const compact=width<390;
  const progress=points===null?null:littleTravellerProgress(points);
  const nextText=progress?progress.toNext.toLocaleString()+(progress.toNext===1?' point':' points')+' to Level '+(progress.level+1):null;
  return <View style={styles.card}>
    <View style={[styles.hero,compact&&styles.compactHero]}>
      <View style={[styles.art,compact&&styles.compactArt]}>
        <View style={styles.halo}/><View style={styles.ground}/>
        <Image accessible accessibilityLabel="Your Little Traveller wearing a teal explorer jacket and a backpack" source={require('../assets/little-traveller-starter.png')} resizeMode="contain" style={styles.character}/>
      </View>
      <View style={styles.copy}>
        <Text style={styles.title}>Your Little Traveller</Text>
        <Text style={styles.description}>A little companion for all the places you'll go and the memories you'll make.</Text>
        <View style={styles.outfit}><Text style={styles.outfitText}>Starter outfit</Text></View>
        {progress?<View style={styles.levelStamp}><Text style={styles.levelText}>LEVEL {progress.level}</Text></View>:null}
      </View>
    </View>
    <View style={styles.progress}>
      {progress?<>
        <View style={styles.progressHeader}><Text style={styles.progressLabel}>Explorer progress</Text><Text style={styles.points}>{progress.total.toLocaleString()} pts</Text></View>
        <View accessibilityRole="progressbar" accessibilityValue={{min:0,max:250,now:progress.within,text:nextText??undefined}} style={styles.track}><View style={[styles.fill,{width:`${progress.percent}%` as `${number}%`}]}/></View>
        <Text style={styles.next}>{nextText}</Text>
      </>:loading?<View style={styles.loading}><ActivityIndicator color="#39758A"/><Text style={styles.next}>Loading your explorer progress…</Text></View>:<Text style={styles.next}>Explorer progress is temporarily unavailable.</Text>}
      <TouchableOpacity accessibilityRole="button" onPress={onExplore} style={styles.explore}><Text style={styles.exploreText}>Find your next adventure</Text><Text style={styles.exploreText}>→</Text></TouchableOpacity>
    </View>
  </View>;
}
const styles=StyleSheet.create({
  card:{marginTop:16,backgroundColor:'#FFFDF8',borderRadius:23,borderWidth:1,borderColor:'#E1E6DA',overflow:'hidden'},
  hero:{flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:17,paddingTop:14,paddingBottom:10,backgroundColor:'#EAF1E8'},
  compactHero:{paddingHorizontal:12,gap:8},
  art:{width:150,height:181,alignItems:'center',justifyContent:'center'},
  compactArt:{width:124,height:166},
  halo:{position:'absolute',width:'94%',aspectRatio:1,borderRadius:100,backgroundColor:'#F8F3E6',bottom:25},
  ground:{position:'absolute',width:'72%',height:13,borderRadius:30,backgroundColor:'#C6D3C4',bottom:6},
  character:{width:'100%',height:'100%'},
  copy:{flex:1,minWidth:0,gap:9,paddingVertical:6},
  title:{fontSize:23,lineHeight:27,fontWeight:'900',color:'#174B4B',letterSpacing:-0.6},
  description:{fontSize:12,lineHeight:18,color:'#50665E'},
  outfit:{alignSelf:'flex-start',backgroundColor:'#FFFDF8',borderRadius:8,paddingVertical:5,paddingHorizontal:9},
  outfitText:{fontSize:10,fontWeight:'700',color:'#68736F'},
  levelStamp:{alignSelf:'flex-start',backgroundColor:'#174B65',paddingVertical:7,paddingHorizontal:11,borderRadius:9},
  levelText:{fontSize:11,fontWeight:'900',color:'#FFF9F1',letterSpacing:0.7},
  progress:{padding:16,gap:10},
  progressHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},
  progressLabel:{fontSize:13,fontWeight:'800',color:'#314842'},
  points:{fontSize:16,fontWeight:'900',color:'#174B65'},
  track:{height:9,borderRadius:6,backgroundColor:'#DFE7DD',overflow:'hidden'},
  fill:{height:9,backgroundColor:'#C96E4F',borderRadius:6},
  next:{fontSize:12,color:'#68736F',lineHeight:17},
  loading:{flexDirection:'row',alignItems:'center',gap:8},
  explore:{backgroundColor:'#174B65',borderRadius:11,flexDirection:'row',justifyContent:'space-between',alignItems:'center',paddingHorizontal:13,paddingVertical:12},
  exploreText:{fontSize:13,fontWeight:'800',color:'#FFFDF8'}
});
