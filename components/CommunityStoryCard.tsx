import React, { useState } from 'react';
import { Image, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { communityAudienceLabel, communityStoryHasMore } from '../lib/communityPresentation';

type Props = {
  authorName:string;
  avatarUrl:string|null;
  createdAt:string;
  visibility:'public'|'followers'|'private';
  imageUrl:string|null;
  title:string|null;
  body:string;
  heading:React.ReactNode;
  editingContent?:React.ReactNode;
  onAuthor:()=>void;
  onEdit?:()=>void;
  onDelete?:()=>void;
  children:React.ReactNode;
};

export function CommunityStoryCard({authorName,avatarUrl,createdAt,visibility,imageUrl,title,body,heading,editingContent,onAuthor,onEdit,onDelete,children}:Props) {
  const [expanded,setExpanded]=useState(false);
  const [photoOpen,setPhotoOpen]=useState(false);
  const hasMore=communityStoryHasMore(body);
  return <View style={s.card}>
    <View style={s.authorRow}>
      <TouchableOpacity style={s.author} onPress={onAuthor} accessibilityRole="button" accessibilityLabel={`Open ${authorName}'s profile`}>
        {avatarUrl?<Image source={{uri:avatarUrl}} style={s.avatar}/>:<View style={[s.avatar,s.avatarFallback]}><Text style={s.initial}>{authorName.trim().slice(0,1).toUpperCase()||'✦'}</Text></View>}
        <View style={{flex:1,minWidth:0}}>
          <Text style={s.authorName}>{authorName}</Text>
          <Text style={s.meta}>{new Date(createdAt).toLocaleDateString()} · {communityAudienceLabel(visibility)}</Text>
        </View>
      </TouchableOpacity>
      {!!onEdit&&<TouchableOpacity accessibilityRole="button" onPress={onEdit} style={s.manage}><Text style={s.edit}>Edit</Text></TouchableOpacity>}
      {!!onDelete&&<TouchableOpacity accessibilityRole="button" onPress={onDelete} style={s.manage}><Text style={s.remove}>Delete</Text></TouchableOpacity>}
    </View>
    {heading}
    {editingContent || <>
      {!!title&&<Text style={s.title}>{title}</Text>}
      <View style={s.story}>
        {!!imageUrl&&<TouchableOpacity accessibilityRole="button" accessibilityLabel="View full travel photo" onPress={()=>setPhotoOpen(true)} style={s.thumbnail}>
          <Image source={{uri:imageUrl}} style={s.thumbnailImage} resizeMode="cover"/>
          <View style={s.photoHint}><Text style={s.photoHintText}>View photo</Text></View>
        </TouchableOpacity>}
        <View style={{flex:1,minWidth:0}}>
          <Text style={s.body}>{hasMore&&!expanded?body.split(/\r?\n/).slice(0,4).join('\n').slice(0,200).trimEnd()+'…':body}</Text>
          {hasMore&&<TouchableOpacity accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>setExpanded(value=>!value)} style={s.read}><Text style={s.readText}>{expanded?'Show less':'Read full story'}</Text></TouchableOpacity>}
        </View>
      </View>
    </>}
    {children}
    {imageUrl&&photoOpen&&<Modal visible transparent onRequestClose={()=>setPhotoOpen(false)}>
      <View style={s.modal}>
        <TouchableOpacity accessible={false} style={StyleSheet.absoluteFill} onPress={()=>setPhotoOpen(false)}/>
        <View style={s.photoViewer}>
          <TouchableOpacity accessibilityRole="button" onPress={()=>setPhotoOpen(false)} style={s.close}><Text style={s.closeText}>Close ×</Text></TouchableOpacity>
          <Image source={{uri:imageUrl}} style={s.fullPhoto} resizeMode="contain" accessible accessibilityLabel="Travel photo"/>
        </View>
      </View>
    </Modal>}
  </View>;
}

const s=StyleSheet.create({
  card:{backgroundColor:'#FFF',borderWidth:1,borderColor:'#E6E1D8',borderRadius:18,padding:16,marginBottom:12},
  authorRow:{flexDirection:'row',alignItems:'center',gap:7,marginBottom:14},
  author:{flexDirection:'row',alignItems:'center',gap:10,flex:1,minWidth:0},
  avatar:{width:43,height:43,borderRadius:22,backgroundColor:'#E4ECE6'},
  avatarFallback:{alignItems:'center',justifyContent:'center'},
  initial:{fontSize:19,color:'#426858',fontWeight:'800'},
  authorName:{fontSize:14,fontWeight:'800',color:'#263B35'},
  meta:{fontSize:11,lineHeight:15,color:'#69746D',marginTop:2},
  manage:{paddingVertical:10,paddingHorizontal:4},
  edit:{fontSize:12,fontWeight:'700',color:'#39758A'},
  remove:{fontSize:12,fontWeight:'700',color:'#A45F48'},
  title:{fontSize:19,lineHeight:25,fontWeight:'800',color:'#263B35',marginTop:5,marginBottom:4},
  story:{flexDirection:'row',gap:13,alignItems:'flex-start',marginTop:7},
  thumbnail:{width:108,height:108,borderRadius:12,overflow:'hidden',backgroundColor:'#EEEAE3'},
  thumbnailImage:{width:'100%',height:'100%'},
  photoHint:{position:'absolute',bottom:0,left:0,right:0,backgroundColor:'rgba(25,48,42,0.72)',paddingVertical:5,alignItems:'center'},
  photoHintText:{fontSize:10,fontWeight:'700',color:'#FFF'},
  body:{fontSize:14,lineHeight:21,color:'#4C584F'},
  read:{alignSelf:'flex-start',paddingVertical:9},
  readText:{color:'#397454',fontSize:12,fontWeight:'800'},
  modal:{flex:1,backgroundColor:'rgba(19,30,27,0.94)',justifyContent:'center',alignItems:'center',padding:14},
  photoViewer:{width:'100%',maxWidth:960,height:'86%'},
  close:{alignSelf:'flex-end',paddingVertical:12,paddingHorizontal:15,marginBottom:5,backgroundColor:'#FFF9F1',borderRadius:12},
  closeText:{color:'#263B35',fontSize:14,fontWeight:'900'},
  fullPhoto:{flex:1,width:'100%'},
});
