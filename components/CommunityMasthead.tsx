import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import type { CommunitySection } from '../lib/communityPresentation';

const HERO_TEAL='#244E4C';
// Reuse Explore’s existing alpha fades, so both heroes blend into precisely the same teal.
const HORIZONTAL_FADE='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAABCAYAAAAxWXB3AAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAGYktHRAD/AP8A/6C9p5MAAAAHdElNRQfrAQIDEikfPvY8AAAAG0lEQVQ4y2NU8fP5z8DAMIpH8SgeYfjOpi3/ASUKAhHFCZgqAAAAJXRFWHRkYXRlOmNyZWF0ZQAyMDI3LTAxLTAyVDAzOjE4OjQxKzAwOjAwdKkLPQAAACV0RVh0ZGF0ZTptb2RpZnkAMjAyNy0wMS0wMlQwMzoxODo0MSswMDowMAX0s4EAAAAodEVYdGRhdGU6dGltZXN0YW1wADIwMjctMDEtMDJUMDM6MTg6NDErMDA6MDBS4ZJeAAAAAElFTkSuQmCC';
const VERTICAL_FADE='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAEACAYAAAByPhyYAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAGYktHRAD/AP8A/6C9p5MAAAAfSURBVDjLY2BgYGBgUPHzYWRiYGAYJUaJUWKUGDkEACDZA7pF3JOlAAAAJXRFWHRkYXRlOmNyZWF0ZQAyMDI3LTAxLTAyVDAzOjE4OjQxKzAwOjAwdKkLPQAAACV0RVh0ZGF0ZTptb2RpZnkAMjAyNy0wMS0wMlQwMzoxODo0MSswMDowMAX0s4EAAAAodEVYdGRhdGU6dGltZXN0YW1wADIwMjctMDEtMDJUMDM6MTg6NDErMDA6MDBS4ZJeAAAAAElFTkSuQmCC';

type Props = {
  section: CommunitySection;
  onSection: (section: CommunitySection) => void;
  followers: number;
  following: number;
};

export function CommunityMasthead({section,onSection,followers,following}:Props) {
  const {width}=useWindowDimensions();
  const wide=width>=720;
  const fade={uri:wide?HORIZONTAL_FADE:VERTICAL_FADE};
  return <View style={s.wrapper}>
    <View style={[s.hero,wide&&s.heroWide]}>
      <View pointerEvents="none" style={[s.media,wide?s.mediaWide:s.mediaMobile]}>
        <Image source={require('../assets/community-hero.jpg')} resizeMode="cover" style={s.photo} accessible={false}/>
        <Image source={fade} resizeMode="stretch" style={wide?s.fadeWide:s.fadeMobile} accessible={false}/>
        <Image source={fade} resizeMode="stretch" style={wide?s.fadeWide:s.fadeMobile} accessible={false}/>
      </View>
      <View style={[s.copy,wide?s.copyWide:s.copyMobile]}>
        <Text style={s.eyebrow}>SCRATCH THE CITY COMMUNITY</Text>
        <Text style={s.title}>The world is waiting.</Text>
        <Text style={s.description}>Real adventures. Real people. Find inspiration for your next journey.</Text>
        <View style={s.stats}>
          <View style={s.stat}><Text style={s.number}>{followers}</Text><Text style={s.label}>Followers</Text></View>
          <View style={s.stat}><Text style={s.number}>{following}</Text><Text style={s.label}>Following</Text></View>
        </View>
      </View>
    </View>
    <View style={s.tabs}>
      {([['stories','Stories'],['explorers','Find explorers']] as const).map(([value,label])=>
        <TouchableOpacity key={value} accessibilityRole="tab" accessibilityState={{selected:section===value}} onPress={()=>onSection(value)} style={[s.tab,section===value&&s.selectedTab]}>
          <Text style={[s.tabLabel,section===value&&s.selectedLabel]}>{label}</Text>
        </TouchableOpacity>
      )}
    </View>
  </View>;
}

const s=StyleSheet.create({
  wrapper:{gap:14,marginBottom:18},
  hero:{backgroundColor:HERO_TEAL,borderRadius:23,overflow:'hidden',position:'relative'},
  heroWide:{minHeight:230},
  copy:{padding:22,zIndex:1,justifyContent:'center'},
  copyWide:{width:'48%',minHeight:230,padding:26},
  copyMobile:{paddingTop:155},
  media:{position:'absolute',right:0,top:0,bottom:0,height:'100%',overflow:'hidden',backgroundColor:HERO_TEAL},
  mediaWide:{width:'85%'},
  mediaMobile:{left:0,width:'100%'},
  photo:{position:'absolute',left:0,right:0,top:0,bottom:0,width:'100%',height:'100%'},
  fadeWide:{position:'absolute',left:0,top:0,bottom:0,width:'76%',height:'100%'},
  fadeMobile:{position:'absolute',left:0,right:0,top:0,bottom:0,width:'100%',height:'100%'},
  eyebrow:{fontSize:10,fontWeight:'800',letterSpacing:1.2,color:'#F2C477'},
  title:{fontSize:30,lineHeight:35,fontWeight:'900',letterSpacing:-0.8,color:'#FFF9F1',marginTop:7},
  description:{fontSize:14,lineHeight:20,color:'#DCE8E0',marginTop:8},
  stats:{flexDirection:'row',gap:23,marginTop:17},
  stat:{borderTopWidth:1,borderTopColor:'rgba(255,255,255,0.32)',paddingTop:7,flex:1},
  number:{color:'#FFF9F1',fontSize:22,fontWeight:'900'},
  label:{color:'#E0C9AC',fontSize:11,fontWeight:'700'},
  tabs:{flexDirection:'row',gap:5,padding:5,borderRadius:15,backgroundColor:'#EEE9DE',borderWidth:1,borderColor:'#E5DFD4'},
  tab:{flex:1,minHeight:43,alignItems:'center',justifyContent:'center',borderRadius:11,paddingHorizontal:8},
  selectedTab:{backgroundColor:HERO_TEAL},
  tabLabel:{color:'#42584D',fontWeight:'800',fontSize:14},
  selectedLabel:{color:'#FFF9F1'},
});
