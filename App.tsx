import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';

type Tab = 'Explore' | 'My Lists' | 'Memories' | 'Profile';
type AuthMode = 'signIn' | 'signUp';
type City = { id: string; name: string; country: string; slug: string; activityCount: number };
type Activity = { id: string; title: string; description: string | null; category: string | null; estimated_minutes: number | null; cityName: string; country: string };

const cityVisuals: Record<string, { icon: string; color: string }> = {
  paris: { icon: '🗼', color: '#F7E8DF' },
  tokyo: { icon: '🏮', color: '#F5E5E9' },
  'new-york': { icon: '🗽', color: '#E5ECF5' },
};

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [tab, setTab] = useState<Tab>('Explore');
  const [authMode, setAuthMode] = useState<AuthMode>('signUp');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [profileName, setProfileName] = useState('');
  const [cities, setCities] = useState<City[]>([]);
  const [featuredActivities, setFeaturedActivities] = useState<Activity[]>([]);
  const [catalogueLoading, setCatalogueLoading] = useState(true);
  const [catalogueError, setCatalogueError] = useState('');

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) console.warn('Could not restore session:', error.message);
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user) {
      setProfileName('');
      return;
    }
    let active = true;
    supabase.from('profiles').select('display_name, username').eq('id', session.user.id).maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) console.warn('Profile lookup:', error.message);
        setProfileName(data?.display_name || data?.username || session.user.email || 'Traveller');
      });
    return () => { active = false; };
  }, [session]);

  useEffect(() => {
    if (!session?.user || !supabase) return;
    let active = true;
    async function loadCatalogue() {
      setCatalogueLoading(true);
      setCatalogueError('');
      const [cityResult, activityResult] = await Promise.all([
        supabase!.from('cities').select('id, name, country, slug').order('name'),
        supabase!.from('activities').select('id, title, description, category, estimated_minutes, city_id, created_at').order('created_at').limit(6),
      ]);
      if (!active) return;
      if (cityResult.error || activityResult.error) {
        setCatalogueError(cityResult.error?.message || activityResult.error?.message || 'Could not load the city catalogue.');
        setCatalogueLoading(false);
        return;
      }
      const cityRows = cityResult.data || [];
      const counts = new Map<string, number>();
      (activityResult.data || []).forEach((activity) => counts.set(activity.city_id, (counts.get(activity.city_id) || 0) + 1));
      setCities(cityRows.map((city) => ({ ...city, activityCount: counts.get(city.id) || 0 })));
      const cityById = new Map(cityRows.map((city) => [city.id, city]));
      setFeaturedActivities((activityResult.data || []).map((activity) => {
        const city = cityById.get(activity.city_id);
        return { id: activity.id, title: activity.title, description: activity.description, category: activity.category, estimated_minutes: activity.estimated_minutes, cityName: city?.name || 'Unknown city', country: city?.country || '' };
      }));
      setCatalogueLoading(false);
    }
    loadCatalogue().catch((error) => {
      if (active) {
        setCatalogueError(error instanceof Error ? error.message : 'Could not load the city catalogue.');
        setCatalogueLoading(false);
      }
    });
    return () => { active = false; };
  }, [session]);

  async function submitAuth() {
    if (!supabase) {
      setAuthMessage('Add your Supabase Project URL and publishable key to the .env file, then restart Expo.');
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setAuthMessage('Enter your email address and password to continue.');
      return;
    }
    if (password.length < 6) {
      setAuthMessage('Your password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    setAuthMessage('');
    try {
      if (authMode === 'signUp') {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: { data: { display_name: displayName.trim() } },
        });
        if (error) throw error;
        if (!data.session) {
          setAuthMessage('Account created! Check your email for a confirmation link, then come back and sign in.');
        } else {
          setAuthMessage('Welcome to Scratch the City!');
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
        if (error) throw error;
      }
    } catch (error) {
      setAuthMessage(error instanceof Error ? error.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) Alert.alert('Could not sign out', error.message);
    else setTab('Explore');
  }

  if (!authReady) {
    return <SafeAreaView style={s.safe}><View style={s.loading}><ActivityIndicator size="large" color="#C96E4F" /><Text style={s.sub}>Getting your journey ready…</Text></View></SafeAreaView>;
  }

  if (!session) {
    return (
      <SafeAreaView style={s.safe}>
        <StatusBar barStyle="dark-content" />
        <KeyboardAvoidingView style={s.authPage} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.authContent} keyboardShouldPersistTaps="handled">
            <Text style={s.logo}>scratch<Text style={s.accent}> the city.</Text></Text>
            <Text style={s.kicker}>YOUR NEXT STORY STARTS HERE</Text>
            <View style={s.authHero}>
              <Text style={s.eyebrow}>A WORLD OF EXPERIENCES</Text>
              <Text style={s.authTitle}>Life’s better off the list.</Text>
              <Text style={s.heroBody}>Save the places you dream of, collect the moments you make, and share your stories.</Text>
            </View>
            <Text style={s.sectionTitle}>{authMode === 'signUp' ? 'Create your account' : 'Welcome back'}</Text>
            <Text style={s.sub}>{authMode === 'signUp' ? 'Start collecting experiences worth remembering.' : 'Sign in to pick up where you left off.'}</Text>
            {authMode === 'signUp' && <TextInput style={s.input} placeholder="Your name" placeholderTextColor="#969991" value={displayName} onChangeText={setDisplayName} autoCapitalize="words" />}
            <TextInput style={s.input} placeholder="Email address" placeholderTextColor="#969991" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
            <TextInput style={s.input} placeholder="Password (at least 6 characters)" placeholderTextColor="#969991" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" />
            {!!authMessage && <Text style={s.authMessage}>{authMessage}</Text>}
            <TouchableOpacity style={[s.cta, s.authButton, busy && s.disabled]} onPress={submitAuth} disabled={busy}>
              {busy ? <ActivityIndicator color="#241F1B" /> : <Text style={s.ctaText}>{authMode === 'signUp' ? 'Create account  →' : 'Sign in  →'}</Text>}
            </TouchableOpacity>
            <TouchableOpacity onPress={() => { setAuthMode(authMode === 'signUp' ? 'signIn' : 'signUp'); setAuthMessage(''); }}>
              <Text style={s.switchAuth}>{authMode === 'signUp' ? 'Already have an account? Sign in' : 'New to Scratch the City? Create an account'}</Text>
            </TouchableOpacity>
            {!supabase && <Text style={s.configWarning}>Supabase connection details are missing. Check your local .env file and restart Expo.</Text>}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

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
              {catalogueLoading && cities.length === 0 ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Loading cities…</Text></View> : cities.length === 0 ? <Text style={s.catalogueError}>{catalogueError || 'No cities have been added yet.'}</Text> : cities.map(c => {
                const visual = cityVisuals[c.slug] || { icon: '📍', color: '#EEEAE3' };
                return <TouchableOpacity key={c.id} style={[s.city, { backgroundColor: visual.color }]}>
                  <Text style={s.cityIcon}>{visual.icon}</Text><Text style={s.cityName}>{c.name}</Text>
                  <Text style={s.cityCountry}>{c.country}</Text><Text style={s.cityCount}>{c.activityCount} {c.activityCount === 1 ? 'experience' : 'experiences'}</Text>
                </TouchableOpacity>;
              })}
            </ScrollView>
            <View style={s.heading}><View><Text style={s.sectionTitle}>Worth the detour</Text><Text style={s.sub}>Experiences to add to your list</Text></View></View>
            {catalogueLoading ? <View style={s.catalogueStatus}><ActivityIndicator color="#C96E4F" /><Text style={s.sub}>Loading experiences…</Text></View> : catalogueError ? <Text style={s.catalogueError}>We couldn’t load the catalogue: {catalogueError}</Text> : featuredActivities.map(activity =>
              <TouchableOpacity key={activity.id} style={s.activity}>
                <View style={s.activityIcon}><Text style={{fontSize:27}}>{activity.category === 'Food & Drink' ? '🍜' : activity.category === 'Culture' ? '🏛️' : activity.category === 'Outdoors' ? '🌳' : '🌇'}</Text></View>
                <View style={{flex:1, paddingHorizontal:12}}><Text style={s.tag}>{(activity.category || 'EXPERIENCE').toUpperCase()}</Text><Text style={s.activityTitle}>{activity.title}</Text><Text style={s.sub}>{activity.cityName} · {activity.country}</Text></View>
                <Text style={s.plus}>＋</Text>
              </TouchableOpacity>
            )}
            <Text style={s.footer}>Your journey. Your list. Your stories.</Text>
          </> : tab === 'Profile' ? <View style={s.profile}>
            <View style={s.profileAvatar}><Text style={s.profileAvatarText}>✦</Text></View>
            <Text style={s.sectionTitle}>{profileName || session.user.email || 'Traveller'}</Text>
            <Text style={s.sub}>{session.user.email}</Text>
            <View style={s.profileCard}><Text style={s.tag}>SCRATCH THE CITY MEMBER</Text><Text style={s.profileCopy}>Your next story starts here. Your saved places and completed experiences will live in your profile.</Text></View>
            <TouchableOpacity style={s.secondaryButton} onPress={signOut}><Text style={s.secondaryButtonText}>Sign out</Text></TouchableOpacity>
          </View> : <View style={s.empty}>
            <Text style={{fontSize:52, marginBottom:16}}>{tab === 'My Lists' ? '🧳' : '📸'}</Text>
            <Text style={s.sectionTitle}>{tab}</Text>
            <Text style={s.emptyText}>{tab === 'My Lists' ? 'Your saved activities and completed experiences will live here.' : 'The moments you collect along the way will show up here.'}</Text>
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
  authPage:{flex:1},authContent:{paddingHorizontal:26,paddingTop:44,paddingBottom:40},
  authHero:{backgroundColor:'#263B35',borderRadius:24,padding:23,marginTop:28,marginBottom:28},
  authTitle:{color:'#FFF9F1',fontSize:34,lineHeight:39,fontWeight:'800',letterSpacing:-1,marginTop:12},
  input:{backgroundColor:'#FFF',borderWidth:1,borderColor:'#EAE6DE',borderRadius:13,paddingHorizontal:15,paddingVertical:14,fontSize:14,color:'#282B27',marginTop:12},
  authButton:{alignSelf:'stretch',alignItems:'center',marginTop:18},disabled:{opacity:0.65},
  authMessage:{color:'#9B553E',fontSize:12,lineHeight:18,marginTop:12},
  switchAuth:{textAlign:'center',color:'#B56549',fontWeight:'700',fontSize:12,marginTop:22},
  configWarning:{color:'#9B553E',fontSize:11,lineHeight:16,textAlign:'center',marginTop:18},
  loading:{flex:1,alignItems:'center',justifyContent:'center',gap:12},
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
  catalogueStatus:{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:16,paddingHorizontal:8},catalogueError:{color:'#9B553E',fontSize:12,lineHeight:18,paddingVertical:12},
  activity:{backgroundColor:'#FFF',borderRadius:17,padding:12,marginBottom:10,flexDirection:'row',alignItems:'center',borderWidth:1,borderColor:'#F0EDE7'},
  activityIcon:{width:58,height:58,borderRadius:13,backgroundColor:'#F3EAE0',alignItems:'center',justifyContent:'center'},
  tag:{color:'#C47759',fontSize:8,fontWeight:'800',letterSpacing:1.2},activityTitle:{color:'#282B27',fontSize:13,fontWeight:'800',marginTop:4},
  plus:{color:'#C96E4F',fontSize:24,paddingHorizontal:5},footer:{textAlign:'center',color:'#A3A49E',fontSize:10,marginTop:24,letterSpacing:0.5},
  empty:{alignItems:'center',justifyContent:'center',paddingTop:110,paddingHorizontal:18},emptyText:{color:'#858981',fontSize:13,lineHeight:20,textAlign:'center',marginTop:10,maxWidth:270},
  profile:{alignItems:'center',paddingTop:54,paddingHorizontal:8},profileAvatar:{width:88,height:88,borderRadius:44,backgroundColor:'#F0E7DC',alignItems:'center',justifyContent:'center',marginBottom:18},
  profileAvatarText:{fontSize:42,color:'#C56D4D'},profileCard:{backgroundColor:'#FFF',borderRadius:17,padding:18,marginTop:28,width:'100%',borderWidth:1,borderColor:'#F0EDE7'},
  profileCopy:{color:'#777B74',fontSize:13,lineHeight:20,marginTop:10},secondaryButton:{borderWidth:1,borderColor:'#D9CFC3',borderRadius:22,paddingVertical:12,paddingHorizontal:24,marginTop:24},
  secondaryButtonText:{color:'#8E5845',fontWeight:'700',fontSize:12},
  tabs:{flexDirection:'row',borderTopWidth:1,borderTopColor:'#EEEAE3',backgroundColor:'#FFFEFC',paddingTop:10,paddingBottom:8},
  tab:{flex:1,alignItems:'center',gap:3},tabIcon:{color:'#A2A49D',fontSize:21,height:24},
  tabLabel:{color:'#969991',fontSize:9,fontWeight:'600'},active:{color:'#C96E4F',fontWeight:'800'}
});
