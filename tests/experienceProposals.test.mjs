import assert from 'node:assert/strict';
import { emptyProposal, proposalPayload, findProposalMatches, proposalTitleKey, PROPOSAL_CATEGORIES } from '../lib/experienceProposals.ts';
const cities=[{id:'paris'},{id:'london'}];
const base={...emptyProposal('paris'),title:'  Eiffel   Tower  '};
assert.deepEqual(proposalPayload(base,cities),{p_city_id:'paris',p_title:'Eiffel Tower',p_description:null,p_website_url:null,p_category:null,p_address:null,p_estimated_minutes:null});
const full={...base,description:' A view ',websiteUrl:'https://example.org/tower',category:PROPOSAL_CATEGORIES[0],address:' 5 Avenue A ',estimatedMinutes:'90'};
assert.deepEqual(proposalPayload(full,cities),{p_city_id:'paris',p_title:'Eiffel Tower',p_description:'A view',p_website_url:'https://example.org/tower',p_category:'Adventure',p_address:'5 Avenue A',p_estimated_minutes:90});
for(const invalid of [{cityId:'unknown'},{title:' '},{title:'x'.repeat(161)},{description:'x'.repeat(4001)},{websiteUrl:'javascript:alert(1)'},{websiteUrl:'https://user:secret@example.org'},{websiteUrl:'https://example.org\\bad'},{websiteUrl:'https://example.org/a b'},{websiteUrl:'https://example.org/a\u0001'},{websiteUrl:'https:example.org'},{category:'Not a category'},{address:'x'.repeat(241)},...['0','10081','-1','1.5','1e2','Infinity'].map(estimatedMinutes=>({estimatedMinutes}))]){
  assert.throws(()=>proposalPayload({...base,...invalid},cities),JSON.stringify(invalid));
}
assert.equal(proposalPayload({...base,estimatedMinutes:'10080'},cities).p_estimated_minutes,10080);
assert.equal(proposalTitleKey('  Ｅiffel   Tower '),'eiffel tower');
const rows=[
  {id:'exact',cityId:'paris',title:'Eiffel Tower',publicationStatus:'published'},
  {id:'similar',cityId:'paris',title:'See the Eiffel Tower sparkle',publicationStatus:'published'},
  {id:'draft',cityId:'paris',title:'Eiffel Tower',publicationStatus:'draft'},
  {id:'archive',cityId:'paris',title:'Eiffel Tower',publicationStatus:'archived'},
  {id:'unknown',cityId:'paris',title:'Eiffel Tower'},
  {id:'othercity',cityId:'london',title:'Eiffel Tower',publicationStatus:'published'},
  {id:'sameaddress',cityId:'paris',title:'A concert',address:'5 AVENUE A',publicationStatus:'published'},
  {id:'samewebsite',cityId:'paris',title:'Another attraction',websiteUrl:'http://www.example.org/tower/',publicationStatus:'published'},
  {id:'differentpage',cityId:'paris',title:'A show',websiteUrl:'https://example.org/show',publicationStatus:'published'},
  {id:'unrelated',cityId:'paris',title:'Explore Paris',publicationStatus:'published'}
];
const proposal={...full,title:'Eiffel Tower'};
assert.deepEqual(findProposalMatches(proposal,rows,'public').map(x=>x.candidate.id),['exact','similar','sameaddress','samewebsite']);
assert.deepEqual(findProposalMatches(proposal,rows,'public').map(x=>x.reasons),[['Same title'],['Similar title'],['Same address'],['Same website']]);
assert.deepEqual(new Set(findProposalMatches(proposal,rows,'editorial').map(x=>x.candidate.id)),new Set(['exact','draft','archive','similar','sameaddress','samewebsite']));
assert.equal(findProposalMatches(proposal,[...rows,...rows],'public').length,4);
assert.deepEqual(findProposalMatches({...proposal,title:''},rows,'public'),[]);
assert.deepEqual(findProposalMatches({...emptyProposal('paris'),title:'Explore Paris'},[{id:'x',cityId:'paris',publicationStatus:'published',title:'Visit Paris'}],'public'),[]);
assert.equal(findProposalMatches({...emptyProposal('paris'),title:'Café de la Paix'},[{id:'x',cityId:'paris',publicationStatus:'published',title:'Cafe de la Paix'}],'public')[0].reasons[0],'Similar title');
console.log('PASS: structured proposal validation, public/private candidate scope, normalized title and advisory duplicate hints.');
