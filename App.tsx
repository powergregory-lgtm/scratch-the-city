import React, { useState } from 'react';
import { SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

type Tab = 'Explore' | 'My Lists' | 'Memories' | 'Profile';

const cities = [
  { name: 'Paris', country: 'France', count: '42 experiences', icon: '🗼', color: '#F7E8DF' },
  { name: 'Tokyo', country: 'Japan', count: '38 experiences', icon: '🏮', color: '#F5E5E9' },
  { name: 'New York', country: 'United States', count: '31 experiences', icon: '🗽', color: '#E5ECF5' },
];

export default function App() {
  const [tab, setTab] = useState<Tab>('Explore');
  return (
    <SafeAreaView style={s.safe}>
      <StatusBar barStyle="dark-content" />
      <View style={s.app}>
        <View style={s.header}>
          <View>
            <Text style={s.logo}>scratch<Text style={s.accent}> the city.</Text></Text>
            <Text style={s.kicker}>YOUR NEXT STORY STARTS HERE</Text>
          </View>
          <View style={s.avatar}><Text style={s.avatarText}>✦</Text></View>
        </View>
        <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
          {tab === 'Explore' ? <>
            <View style={s.hero}>
              <Text style={s.eyebrow}>A WORLD OF EXPERIENCES</Text>
              <Text style={s.heroTitle}>Life’s better{ '\n' }off the list.</Text>
              <Text style={s.heroBody}>Discover places to go, things to do, and stories worth collecting.</Text>
              <TouchableOpacity style={s.cta} onPress={() => setTab('My Lists')}>
                <Text style={s.ctaText}>Explore your bucket list  →</Text>
              </TouchableOpacity>
              <Text style={s.flight}>✈️</Text>
            </View>
            <View style={s.heading}>
              <View><Text style={s.sectionTitle}>Where to next?</Text><Text style={s.sub}>A few cities to spark your imagination</Text></View>
              <Text style={s.seeAll}>See all</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.cityRow}>
              {cities.map(c => <TouchableOpacity key={c.name} style={[s.city, { backgroundColor: c.color }]}>
                <Text style={s.cityIcon}>{c.icon}</Text><Text style={s.cityName}>{c.name}</Text>
                <Text style={s.cityCountry}>{c.country}</Text><Text style={s.cityCount}>{c.count}</Text>
              </TouchableOpacity>)}
            </ScrollView>
            <View style={s.heading}><View><Text style={s.sectionTitle}>Worth the detour</Text><Text style={s.sub}>Experiences to add to your list</Text></View></View>
            {[['🌇','ICONIC VIEW','See the city from above','Paris · France'],['🍜','FOOD & DRINK','Find a hidden ramen spot','Tokyo · Japan']].map(x =>
              <TouchableOpacity key={x[2]} style={s.activity}>
                <View style={s.activityIcon}><Text style={{fontSize:27}}>{x[0]}</Text></View>
                <View style={{flex:1, paddingHorizontal:12}}><Text style={s.tag}>{x[1]}</Text><Text style={s.activityTitle}>{x[2]}</Text><Text style={s.sub}>{x[3]}</Text></View>
                <Text style={s.plus}>＋</Text>
              </TouchableOpacity>
            )}
            <Text style={s.footer}>Your journey. Your list. Your stories.</Text>
          </> : <View style={s.empty}>
            <Text style={{fontSize:52, marginBottom:16}}>{tab === 'My Lists' ? '🧳' : tab === 'Memories' ? '📸' : '✨'}</Text>
            <Text style={s.sectionTitle}>{tab}</Text>
            <Text style={s.emptyText}>{tab === 'My Lists' ? 'Your saved activities and completed experiences will live here.' : tab === 'Memories' ? 'The moments you collect along the way will show up here.' : 'Your traveller profile is coming together here.'}</Text>
            <TouchableOpacity style={s.cta} onPress={() => setTab('Explore')}><Text style={s.ctaText}>Discover experiences  →</Text></TouchableOpacity>
          </View>}
        </ScrollView>
        <View style={s.tabs}>
          {([['Explore','⌕'],['My Lists','♡'],['Memories','▧'],['Profile','◯']] as [Tab,string][]).map(([name,icon]) =>
            <TouchableOpacity key={name} style={s.tab} onPress={() => setTab(name)}>
              <Text style={[s.tabIcon, tab === name && s.active]}>{icon}</Text>
              <Text style={[s.tabLabel, tab === name && s.active]}>{name}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe:{flex:1,backgroundColor:'#FBF9F6'}, app:{flex:1,backgroundColor:'#FBF9F6'},
  header:{paddingHorizontal:24,paddingTop:12,paddingBottom:16,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  logo:{fontSize:25,fontWeight:'800',letterSpacing:-1.2,color:'#202522'},accent:{color:'#D66F4D'},
  kicker:{marginTop:3,fontSize:9,fontWeight:'700',letterSpacing:1.8,color:'#898C85'},
  avatar:{width:42,height:42,borderRadius:21,backgroundColor:'#F0E7DC',alignItems:'center',justifyContent:'center'},
  avatarText:{color:'#C56D4D',fontSize:22},content:{paddingHorizontal:22,paddingBottom:28},
  hero:{minHeight:270,borderRadius:24,padding:24,backgroundColor:'#263B35',overflow:'hidden',justifyContent:'center'},
  eyebrow:{color:'#D6B99D',fontSize:10,fontWeight:'800',letterSpacing:2},
  heroTitle:{color:'#FFF9F1',fontSize:39,lineHeight:43,fontWeight:'800',letterSpacing:-1.5,marginTop:12},
  heroBody:{color:'#D8DED8',fontSize:13,lineHeight:19,maxWidth:245,marginTop:10},
  cta:{alignSelf:'flex-start',backgroundColor:'#E18A68',borderRadius:22,paddingVertical:12,paddingHorizontal:17,marginTop:18},
  ctaText:{color:'#241F1B',fontSize:12,fontWeight:'800'},flight:{position:'absolute',right:18,top:20,fontSize:82,opacity:0.22},
  heading:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginTop:28,marginBottom:14},
  sectionTitle:{color:'#242923',fontSize:21,fontWeight:'800',letterSpacing:-0.6},sub:{color:'#898C85',fontSize:11,marginTop:4},
  seeAll:{color:'#C96E4F',fontWeight:'700',fontSize:11},cityRow:{gap:12,paddingRight:22},
  city:{width:148,minHeight:158,borderRadius:18,padding:15,justifyContent:'flex-end'},
  cityIcon:{fontSize:34,marginBottom:'auto'},cityName:{fontSize:17,color:'#282B27',fontWeight:'800'},
  cityCountry:{fontSize:10,color:'#686C66',marginTop:2},cityCount:{fontSize:9,color:'#777B74',marginTop:9,fontWeight:'700'},
  activity:{backgroundColor:'#FFF',borderRadius:17,padding:12,marginBottom:10,flexDirection:'row',alignItems:'center',borderWidth:1,borderColor:'#F0EDE7'},
  activityIcon:{width:58,height:58,borderRadius:13,backgroundColor:'#F3EAE0',alignItems:'center',justifyContent:'center'},
  tag:{color:'#C47759',fontSize:8,fontWeight:'800',letterSpacing:1.2},activityTitle:{color:'#282B27',fontSize:13,fontWeight:'800',marginTop:4},
  plus:{color:'#C96E4F',fontSize:24,paddingHorizontal:5},footer:{textAlign:'center',color:'#A3A49E',fontSize:10,marginTop:24,letterSpacing:0.5},
  empty:{alignItems:'center',justifyContent:'center',paddingTop:110,paddingHorizontal:18},emptyText:{color:'#858981',fontSize:13,lineHeight:20,textAlign:'center',marginTop:10,maxWidth:270},
  tabs:{flexDirection:'row',borderTopWidth:1,borderTopColor:'#EEEAE3',backgroundColor:'#FFFEFC',paddingTop:10,paddingBottom:8},
  tab:{flex:1,alignItems:'center',gap:3},tabIcon:{color:'#A2A49D',fontSize:21,height:24},
  tabLabel:{color:'#969991',fontSize:9,fontWeight:'600'},active:{color:'#C96E4F',fontWeight:'800'}
});