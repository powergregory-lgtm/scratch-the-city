import assert from 'node:assert/strict';
import {parseCatalogueShare,uniqueCatalogueShares,catalogueShareKey,parseSentCatalogueShare,recipientSearchTerm,catalogueShareRecipients,recipientLabel} from '../lib/catalogueMessageShares.ts';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',c='33333333-3333-4333-8333-333333333333';
const experience={kind:'experience',id:a},city={kind:'city',id:a};
assert.deepEqual(parseCatalogueShare({target_kind:'experience',target_id:a}),experience);
assert.deepEqual(parseCatalogueShare([{target_kind:'city',target_id:a}]),city);
assert.deepEqual(parseCatalogueShare({target_kind:'collection',target_id:b}),{kind:'collection',id:b});
for(const invalid of [null,[],[{},{}],{target_kind:'personal_experience',target_id:a},{target_kind:'experience',target_id:'bad'},'ordinary text']){
  assert.equal(parseCatalogueShare(invalid),null);
}
assert.deepEqual(uniqueCatalogueShares([experience,null,experience,city]),[experience,city]);
assert.notEqual(catalogueShareKey(experience),catalogueShareKey(city));
assert.deepEqual(parseSentCatalogueShare({message_id:a,conversation_id:b}),{messageId:a,conversationId:b});
assert.equal(parseSentCatalogueShare({message_id:a}),null);
assert.equal(recipientSearchTerm('  @Greg_name  '),'Greg\\_name');
assert.equal(recipientSearchTerm('  @Greg%* '),'Greg\\%');
const person=(id,display_name,username=null)=>({id,display_name,username});
assert.deepEqual(catalogueShareRecipients([person(a,'Self'),person(b,'Zoe'),person(c,null,'alex'),person(b,'Zoe')],a).map(x=>x.id),[c,b]);
assert.equal(recipientLabel(person(c,' ','alex')),'alex');
console.log('PASS: canonical catalogue references, relationship shapes, invalid/private reference exclusion, recipient search/deduplication and send acknowledgement');
