// Member proposals share the existing guarded suggestion workflow.
// Similarity is advisory, never a publication/approval or ownership decision.
export const PROPOSAL_CATEGORIES: readonly string[] = ['Adventure','Culture','Food & Drink','Iconic View','Neighbourhood','Outdoors'];

export type ProposalValues = {
  cityId:string;title:string;description:string;websiteUrl:string;
  category:string;address:string;estimatedMinutes:string;
};
export function emptyProposal(cityId=''):ProposalValues {
  return {cityId,title:'',description:'',websiteUrl:'',category:'',address:'',estimatedMinutes:''};
}
const length=(value:string)=>Array.from(value).length;
function validatedWebsite(value:string):URL {
  if(!/^https?:\/\/[^/?#\s]+/i.test(value)||/[\s\\\u0000-\u001f\u007f]/u.test(value)
      || /^https?:\/\/[^/?#]*@/i.test(value)) throw new Error('Enter a valid http:// or https:// website, or leave it blank.');
  const url=new URL(value);
  if(!['http:','https:'].includes(url.protocol)||!url.hostname||url.username||url.password)
    throw new Error('Enter a valid http:// or https:// website, or leave it blank.');
  return url;
}

export function proposalPayload(values:ProposalValues,cities:readonly {id:string}[]) {
  if(!cities.some(city=>city.id===values.cityId))throw new Error('Choose an existing catalogue city.');
  const title=values.title.trim().replace(/\s+/g,' '),description=values.description.trim(),website=values.websiteUrl.trim();
  const category=values.category.trim(),address=values.address.trim(),duration=values.estimatedMinutes.trim();
  if(!title||length(title)>160)throw new Error('Enter an experience title of 1–160 characters.');
  if(length(description)>4000||length(website)>1000)throw new Error('The description or website is too long.');
  if(category&&!PROPOSAL_CATEGORIES.includes(category))throw new Error('Choose an existing catalogue category, or leave it blank.');
  if(length(address)>240)throw new Error('Enter an address of at most 240 characters, or leave it blank.');
  const minutes=duration?Number(duration):null;
  if(minutes!==null&&(!/^\d+$/.test(duration)||!Number.isInteger(minutes)||minutes<1||minutes>10080))
    throw new Error('Enter a duration of 1–10,080 minutes, or leave it blank.');
  if(website)try{validatedWebsite(website);}catch{throw new Error('Enter a valid http:// or https:// website, or leave it blank.');}
  return {p_city_id:values.cityId,p_title:title,p_description:description||null,p_website_url:website||null,
    p_category:category||null,p_address:address||null,p_estimated_minutes:minutes};
}

type ProposalIdentity = {cityId:string;title:string;address?:string|null;websiteUrl?:string|null};
type MatchCandidate = ProposalIdentity & {id:string;publicationStatus?:'draft'|'published'|'archived'};
type MatchReason = 'Same title'|'Similar title'|'Same address'|'Same website';
export type ProposalMatch<T> = {candidate:T;reasons:MatchReason[]};

export function proposalTitleKey(title:string):string {
  return title.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
}
const folded=(value:string)=>value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'');
const words=(value:string)=>folded(value).match(/[\p{L}\p{N}]+/gu)??[];
const ignored=new Set(['a','an','the','of','at','in','to','on','and','for','visit','see','explore','enjoy','experience','discover','take','walk','through']);
function similarTitle(a:string,b:string):boolean {
  const left=new Set(words(a).filter(word=>!ignored.has(word))),right=new Set(words(b).filter(word=>!ignored.has(word)));
  const shared=[...left].filter(word=>right.has(word)).length;
  return shared>=2&&shared/Math.min(left.size,right.size)>=0.8&&shared/Math.max(left.size,right.size)>=0.5;
}
const addressKey=(value:string|null|undefined)=>words(value??'').join(' ');
function websiteKey(value:string|null|undefined):string {
  if(!value?.trim())return '';
  try {
    const url=validatedWebsite(value.trim());
    // Exact path/query only; different pages on a venue's website are not a match.
    return url.host.toLowerCase().replace(/^www\./,'')+url.pathname.replace(/\/+$/,'')+url.search;
  } catch {return '';}
}
export function findProposalMatches<T extends MatchCandidate>(
  proposal:ProposalIdentity,candidates:readonly T[],scope:'public'|'editorial'
):ProposalMatch<T>[] {
  const title=proposalTitleKey(proposal.title),address=addressKey(proposal.address),website=websiteKey(proposal.websiteUrl);
  if(!proposal.cityId||!title)return [];
  const matches: (ProposalMatch<T>&{score:number})[]=[];
  const seen=new Set<string>();
  for(const candidate of candidates) {
    if(candidate.cityId!==proposal.cityId||seen.has(candidate.id)||
      (scope==='public'?candidate.publicationStatus!=='published':!['draft','published','archived'].includes(candidate.publicationStatus??'')))continue;
    const reasons:MatchReason[]=[];
    let score=0;
    if(title===proposalTitleKey(candidate.title)){reasons.push('Same title');score+=100;}
    else if(similarTitle(proposal.title,candidate.title)){reasons.push('Similar title');score+=10;}
    if(address.length>=8&&address===addressKey(candidate.address)){reasons.push('Same address');score+=3;}
    if(website&&website===websiteKey(candidate.websiteUrl)){reasons.push('Same website');score+=2;}
    if(reasons.length){seen.add(candidate.id);matches.push({candidate,reasons,score});}
  }
  return matches.sort((a,b)=>b.score-a.score||a.candidate.title.localeCompare(b.candidate.title)||a.candidate.id.localeCompare(b.candidate.id))
    .map(({candidate,reasons})=>({candidate,reasons}));
}
