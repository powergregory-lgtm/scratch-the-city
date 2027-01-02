import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import type { CommunitySection } from '../lib/communityPresentation';

type Props = {
  section: CommunitySection;
  onSection: (section: CommunitySection) => void;
  followers: number;
  following: number;
};

export function CommunityMasthead({section,onSection,followers,following}:Props) {
  const {width}=useWindowDimensions();
  const wide=width>=720;
  return <View style={s.wrapper}>
    <View style={[s.hero,wide&&s.heroWide]}>
      <View style={[s.copy,wide&&s.copyWide]}>
        <Text style={s.eyebrow}>SCRATCH THE CITY COMMUNITY</Text>
        <Text style={s.title}>The world is waiting.</Text>
        <Text style={s.description}>Real adventures. Real people. Find inspiration for your next journey.</Text>
        <View style={s.stats}>
          <View style={s.stat}><Text style={s.number}>{followers}</Text><Text style={s.label}>Followers</Text></View>
          <View style={s.stat}><Text style={s.number}>{following}</Text><Text style={s.label}>Following</Text></View>
        </View>
      </View>
      <View style={[s.photoFrame,wide&&s.photoWide]}>
        <Image source={require('../assets/community-hero.jpg')} resizeMode="cover" style={s.photo} accessible accessibilityLabel="Illustrative scene of travellers sharing memories at a café" />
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
  hero:{backgroundColor:'#263B35',borderRadius:23,overflow:'hidden'},
  heroWide:{flexDirection:'row',minHeight:206},
  copy:{padding:22},
  copyWide:{flex:1.08,justifyContent:'center'},
  eyebrow:{fontSize:10,fontWeight:'800',letterSpacing:1.2,color:'#E6B58F'},
  title:{fontSize:30,lineHeight:35,fontWeight:'900',letterSpacing:-0.8,color:'#FFF9F1',marginTop:7},
  description:{fontSize:14,lineHeight:20,color:'#E1EBE5',marginTop:8},
  stats:{flexDirection:'row',gap:23,marginTop:17},
  stat:{borderTopWidth:1,borderTopColor:'#6A8074',paddingTop:7,flex:1},
  number:{color:'#FFF9F1',fontSize:22,fontWeight:'900'},
  label:{color:'#D6B99D',fontSize:11,fontWeight:'700'},
  photoFrame:{height:152,overflow:'hidden',backgroundColor:'#C8B69D'},
  photoWide:{flex:1,height:undefined,alignSelf:'stretch'},
  photo:{width:'100%',height:'100%',position:'absolute',top:0,left:0},
  tabs:{flexDirection:'row',gap:5,padding:5,borderRadius:15,backgroundColor:'#EEE9DE',borderWidth:1,borderColor:'#E5DFD4'},
  tab:{flex:1,minHeight:43,alignItems:'center',justifyContent:'center',borderRadius:11,paddingHorizontal:8},
  selectedTab:{backgroundColor:'#263B35'},
  tabLabel:{color:'#42584D',fontWeight:'800',fontSize:14},
  selectedLabel:{color:'#FFF9F1'},
});
