import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {personalityFor,PERSONALITY_COLORS} from '../wrapped/personality.mjs';

const source=(await readFile(new URL('../wrapped/wrapped.js',import.meta.url),'utf8')).replaceAll('export function ','function ').replaceAll('export const ','const ').replace("import { personalityFor, PERSONALITY_COLORS } from './personality.mjs';\nexport { personalityFor, PERSONALITY_COLORS } from './personality.mjs';\n\n",'').replace("if(typeof document!=='undefined'){installPreferenceEvents();init();}",'');
function harness({failAfterPost=false,blocked=false,path='/wrapped/',hash='',initialStore=new Map(),request,clock={}}={}){
  const store=initialStore,requests=[],nodes=new Map(),listeners=new Map(),timers=[];let posted=false;
  const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>{if(blocked||(failAfterPost&&posted))throw Error('storage unavailable');store.set(k,String(v))}};
  const document={documentElement:{lang:''},querySelector:s=>{if(!nodes.has(s))nodes.set(s,{innerHTML:'',textContent:'',dataset:{},classList:{add(){},remove(){}},focus(){},addEventListener(){}});return nodes.get(s)},getElementById(id){return this.querySelector('#'+id)},querySelectorAll:()=>[],addEventListener(name,fn){if(!listeners.has(name))listeners.set(name,[]);listeners.get(name).push(fn)}};
  const location={pathname:path,hash,origin:'https://example.test'};
  const context=vm.createContext({personalityFor,PERSONALITY_COLORS,document,localStorage:storage,location,URL,URLSearchParams,Date,JSON,Math,Set,Object,setTimeout:fn=>(timers.push(fn),timers.length),clearTimeout(){},AbortController,...clock,confirm:()=>true,window:{scrollTo(){}},history:{replaceState(_a,_b,p){location.pathname=p;location.hash=''}},fetch:async(url,options={})=>{requests.push({url,options});if(request)return request(url,options);if(options.method==='POST'){posted=true;return{ok:true,json:async()=>({id:'abcdefgh12345678',editToken:'abcdefghijklmnopqrstuv',url:'/w/abcdefgh12345678'})}}return{ok:true,json:async()=>({kind:'wrapped',data:{}})}}});
  vm.runInContext(`${source}\nrender=cancelSearches;globalThis.__test={seasonDate,revealSeason,createShare,ownedShares,shareManager,init,installPreferenceEvents,get:()=>({publicURL,volatileShares,data}),storyData,matchingSearch,dispatch,updateSearch,input,saveStatus,save,wizard,home,setStep:value=>{step=value;stage='wizard'},wizardFields, setMatchState:(state,query='',scopeLimited=false)=>Object.assign(matches,{state,query,scopeLimited,term:query}),setMatches:items=>{matches.items=items},setCatalog:(players,tournaments)=>{Object.assign(catalogs['players-list'],{items:players,state:'ready'});Object.assign(catalogs['tournaments-list'],{items:tournaments,state:'ready'});},cancelSearches};`,context);
  return {api:context.__test,location,requests,nodes,listeners,store,timers,document};
}

test('search normalizes accents and tournament aliases, and saves a selected WTA favourite',async()=>{
  const h=harness();await h.api.init();
  h.api.setCatalog([{name:'Beatriz Haddad Maia',tour:'WTA'},{name:'Linda Nosková',tour:'WTA'}],[{name:'Roland-Garros',aliases:['French Open','Paris']},{name:'Dubai Tennis Championships',aliases:['Dubai']}]);
  assert.equal(h.api.matchingSearch('players-list','noskova')[0].name,'Linda Nosková');
  assert.equal(h.api.matchingSearch('tournaments-list','french')[0].name,'Roland-Garros');
  assert.equal(h.api.matchingSearch('tournaments-list','notfound').length,0);
  const field={id:'favorite-input',dataset:{searchSource:'players-list'},value:'Linda',focus(){}};h.nodes.set('#favorite-input',field);h.nodes.set('#favorite-tour',{value:'ATP'});
  h.api.updateSearch(field);assert.match(h.nodes.get('[data-search-for="favorite-input"]').innerHTML,/Linda Nosková/);
  h.listeners.get('click')[0]({target:{closest:()=>({dataset:{searchTarget:'favorite-input',searchValue:'Linda Nosková',searchTour:'WTA'}})}});
  assert.equal(field.value,'Linda Nosková');assert.equal(h.nodes.get('#favorite-tour').value,'WTA');h.api.dispatch('add-favorite',{});
  assert.equal(h.api.get().data.favorites[0].tour,'WTA');assert.equal(JSON.parse(h.store.get('matchtime.wrapped.2026.v1')).favorites[0].name,'Linda Nosková');
});

test('selecting a match does not reopen search with its full label',async()=>{
  const h=harness();await h.api.init();
  const field={id:'memorableMatch',dataset:{searchSource:'matches-list',field:'memorableMatch'},value:'Alcaraz',focus(){}};
  h.nodes.set('#memorableMatch',field);
  h.listeners.get('click')[0]({target:{closest:()=>({dataset:{searchTarget:'memorableMatch',searchValue:'Alcaraz vs Djokovic — Australian Open Final',searchTour:''}})}});
  h.api.updateSearch(field);
  assert.equal(h.nodes.get('[data-search-for="memorableMatch"]').hidden,true);
  assert.equal(h.api.get().data.memorableMatch,'Alcaraz vs Djokovic — Australian Open Final');
});

test('saved match is marked selected when the step is rendered again',async()=>{
 const h=harness();await h.api.init();const field={id:'memorableMatch',dataset:{searchSource:'matches-list',field:'memorableMatch'},value:'Iga',focus(){}};h.nodes.set('#memorableMatch',field);
 h.listeners.get('click')[0]({target:{closest:s=>s==='[data-search-value]'?({dataset:{searchTarget:'memorableMatch',searchValue:'Iga Świątek vs Beatriz Haddad Maia — Rome',searchTour:''}}):null}});
 const saved=JSON.parse(h.store.get('matchtime.wrapped.2026.v1')).memorableMatch;assert.equal(saved,field.value);
 assert.match(h.api.input('memorableMatch','Match','','matches-list',true),/data-search-selected="Iga Świątek vs Beatriz Haddad Maia — Rome"/);
});

test('changing a selected match persists across a fresh load',async()=>{
 const h=harness();await h.api.init();const field={id:'memorableMatch',dataset:{searchSource:'matches-list',field:'memorableMatch'},value:'Iga',focus(){}};h.nodes.set('#memorableMatch',field);
 const select=name=>h.listeners.get('click')[0]({target:{closest:s=>s==='[data-search-value]'?({dataset:{searchTarget:'memorableMatch',searchValue:name,searchTour:''}}):null}});
 select('Iga Świątek vs Beatriz Haddad Maia — Rome');field.value='Madrid';delete field.dataset.searchSelected;h.listeners.get('input')[0]({target:field});select('Carlos Alcaraz vs Jannik Sinner — Madrid');
 const restarted=harness({initialStore:h.store});await restarted.api.init();assert.equal(restarted.api.get().data.memorableMatch,'Carlos Alcaraz vs Jannik Sinner — Madrid');
});

test('real match errors offer retry without a contradictory no-results message',async()=>{
 const h=harness();await h.api.init();const field={id:'memorableMatch',dataset:{searchSource:'matches-list',field:'memorableMatch'},value:'Swiatek',focus(){}};h.nodes.set('#memorableMatch',field);
 h.api.setMatchState('error','swiatek');h.api.updateSearch(field);let html=h.nodes.get('[data-search-for="memorableMatch"]').innerHTML;
 assert.match(html,/unavailable/);assert.match(html,/Try again/);assert.doesNotMatch(html,/No results/);
 h.listeners.get('click')[0]({target:{closest:s=>s==='[data-retry-match]'?({dataset:{retryMatch:'memorableMatch'}}):null}});
 html=h.nodes.get('[data-search-for="memorableMatch"]').innerHTML;assert.match(html,/Searching/);assert.doesNotMatch(html,/unavailable/);
});

test('partial match results disclose their limits and can be retried',async()=>{
 const h=harness();await h.api.init();const field={id:'memorableMatch',dataset:{searchSource:'matches-list'},value:'Madrid',focus(){}};h.nodes.set('#memorableMatch',field);
 h.api.setMatchState('partial','madrid',true);h.api.updateSearch(field);const html=h.nodes.get('[data-search-for="memorableMatch"]').innerHTML;
 assert.match(html,/Some matches may be missing/);assert.match(html,/ranked players/);assert.match(html,/Try again/);assert.match(html,/No results in the available data/);assert.doesNotMatch(html,/Catalog incomplete or unavailable/);
});

test('partial match result counts are explicit and translated without claiming unavailability',async()=>{
 for(const [language,notice,count,missing] of [
  ['en',/Some matches may be missing/,/Showing 12 of 30 available results/,/unavailable/],
  ['pt',/Algumas partidas podem estar faltando/,/Mostrando 12 de 30 resultados disponíveis/,/indisponível/]
 ]){
  const h=harness({initialStore:new Map([['matchpoint.experiences.language',language]])});await h.api.init();
  const field={id:'memorableMatch',dataset:{searchSource:'matches-list'},value:'Madrid',focus(){}};h.nodes.set('#memorableMatch',field);
  h.api.setMatchState('partial','madrid',true);h.api.setMatches(Array.from({length:30},(_,i)=>({name:`Madrid match ${i+1}`})));h.api.updateSearch(field);
  const html=h.nodes.get('[data-search-for="memorableMatch"]').innerHTML;assert.match(html,notice);assert.match(html,count);assert.doesNotMatch(html,missing);
 }
});

test('match search reveals every returned result in accessible batches',async()=>{
 const h=harness();await h.api.init();const field={id:'memorableMatch',dataset:{searchSource:'matches-list'},value:'Madrid',focus(){}};h.nodes.set('#memorableMatch',field);
 h.api.setMatchState('ready','madrid');h.api.setMatches(Array.from({length:30},(_,i)=>({name:`Madrid match ${i+1}`})));
 h.api.updateSearch(field);const panel=h.nodes.get('[data-search-for="memorableMatch"]');assert.equal((panel.innerHTML.match(/data-search-value=/g)||[]).length,12);assert.match(panel.innerHTML,/Show more results/);assert.match(panel.innerHTML,/Showing 12 of 30 available results/);
 const more=()=>h.listeners.get('click')[0]({target:{closest:s=>s==='[data-search-more]'?({dataset:{searchMore:'memorableMatch'}}):null}});
 more();assert.equal((panel.innerHTML.match(/data-search-value=/g)||[]).length,24);assert.match(panel.innerHTML,/Showing 24 of 30 available results/);more();assert.equal((panel.innerHTML.match(/data-search-value=/g)||[]).length,30);assert.doesNotMatch(panel.innerHTML,/Show more results/);
 h.listeners.get('input')[0]({target:field});assert.equal((panel.innerHTML.match(/data-search-value=/g)||[]).length,12);
});

test('more results stays open when delayed focusout runs after focus returns to the input',async()=>{
 const h=harness();await h.api.init();const field={id:'memorableMatch',dataset:{searchSource:'matches-list'},value:'Madrid',focus(){h.document.activeElement=field}};h.nodes.set('#memorableMatch',field);
 h.api.setMatchState('ready','madrid');h.api.setMatches(Array.from({length:30},(_,i)=>({name:`Madrid match ${i+1}`})));h.api.updateSearch(field);
 const panel=h.nodes.get('[data-search-for="memorableMatch"]');panel.contains=()=>false;const button={dataset:{searchMore:'memorableMatch'}};h.document.activeElement=button;
 h.listeners.get('focusout')[0]({target:field});h.listeners.get('click')[0]({target:{closest:s=>s==='[data-search-more]'?button:null}});
 assert.equal(h.document.activeElement,field);for(const timer of h.timers.splice(0))timer();assert.equal(panel.hidden,false);assert.equal((panel.innerHTML.match(/data-search-value=/g)||[]).length,24);
});

test('Safari can hold a result or pagination button without blurring the active lookup before click',async()=>{
 const h=harness();await h.api.init();
 h.document.activeElement={id:'memorableMatch',dataset:{searchSource:'matches-list'}};
 const press=(id,button=0,option=true)=>{
  let prevented=false;
  const target={closest:selector=>selector==='[data-search-for]'?{dataset:{searchFor:id}}:option&&selector==='.search-result'?{}:null};
  h.listeners.get('mousedown')[0]({button,target,preventDefault(){prevented=true}});
  return prevented;
 };
 assert.equal(press('memorableMatch'),true);
 assert.equal(press('memorableMatch',2),false);
 assert.equal(press('memorableMatch',0,false),false);
 assert.equal(press('favorite-input'),false);
});

test('long manual match answers do not issue an invalid catalog query',async()=>{
 const h=harness();await h.api.init();const field={id:'memorableMatch',dataset:{searchSource:'matches-list',field:'memorableMatch'},value:'A'.repeat(81),focus(){}};h.nodes.set('#memorableMatch',field);
 h.api.updateSearch(field);const panel=h.nodes.get('[data-search-for="memorableMatch"]');assert.match(panel.innerHTML,/at most 80 characters/);assert.doesNotMatch(panel.innerHTML,/unavailable|No results/);assert.equal(h.requests.length,0);
});

test('the result paginates every followed player and keeps ranking order',async()=>{
 const h=harness();await h.api.init();const data=h.api.get().data;
 data.followedPlayers=Array.from({length:19},(_,i)=>`Player ${i+1}`);
 data.favoriteTournaments=['Rome','Madrid'];data.grandSlams=['Wimbledon','US Open'];data.surfaces=['grass','clay'];
 const slides=h.api.storyData(data);const followed=slides.filter(s=>s.label==='THE ROMAN EMPIRE');
 assert.equal(followed.length,3);assert.deepEqual(Array.from(followed.flatMap(s=>s.value.split(' / '))),data.followedPlayers);
 const destination=slides.find(s=>s.label==='THE DESTINATION');assert.match(destination.value,/1\. Rome · 2\. Madrid/);assert.match(destination.body,/1\. Wimbledon · 2\. US Open/);
});

test('multiple fan styles can be selected, deselected, saved and displayed',async()=>{
  const h=harness();await h.api.init();const change=h.listeners.get('change')[0];
  const toggle=(name,checked)=>change({target:{dataset:{fanStyle:name},checked}});
  toggle('loyal',true);toggle('chaos',true);
  assert.deepEqual(Array.from(h.api.get().data.fanStyles),['loyal','chaos']);
  assert.match(h.api.storyData(h.api.get().data)[7].note,/Loyal Believer/);assert.match(h.api.storyData(h.api.get().data)[7].note,/Chaos Enjoyer/);
  assert.deepEqual(JSON.parse(h.store.get('matchtime.wrapped.2026.v1')).fanStyles,['loyal','chaos']);
  toggle('loyal',false);assert.deepEqual(Array.from(h.api.get().data.fanStyles),['chaos']);assert.equal(h.api.get().data.fanStyle,'chaos');
});

test('ranked preferences reorder, remove and reject duplicate entries while followed players remain unranked',async()=>{
  const h=harness();h.api.installPreferenceEvents();await h.api.init();
  const handler=h.listeners.get('click')[0];
  const action=(list,operation,index)=>handler({target:{closest:()=>({dataset:{list,listAction:operation,index:String(index)}})}});
  const add=(list,value)=>{h.nodes.set('#list-input-'+list,{value});action(list,'add',0)};
  add('grandSlams','Australian Open');add('grandSlams','Wimbledon');action('grandSlams','up',1);
  assert.deepEqual(Array.from(h.api.get().data.grandSlams),['Wimbledon','Australian Open']);
  add('favoriteTournaments','Roland-Garros');add('favoriteTournaments','roland garros');
  assert.equal(h.api.get().data.favoriteTournaments.length,1);
  add('surfaces','carpet');assert.equal(h.api.get().data.surfaces[0],'carpet');
  add('followedPlayers','Iga Świątek');add('followedPlayers','Iga Swiatek');
  assert.equal(h.api.get().data.followedPlayers.length,1);
  action('grandSlams','remove',0);assert.deepEqual(Array.from(h.api.get().data.grandSlams),['Australian Open']);
  assert.deepEqual(JSON.parse(h.store.get('matchtime.wrapped.2026.v1')).grandSlams,['Australian Open']);
});

test('Wrapped refuses publication when storage is unavailable before sending',async()=>{
  const h=harness({blocked:true});await h.api.createShare({disabled:false,textContent:''});assert.equal(h.requests.length,0);assert.match(h.nodes.get('#share-result').innerHTML,/Could not create/);
});
test('Wrapped provides a private recovery link if storage fails after publishing',async()=>{
  const h=harness({failAfterPost:true});await h.api.createShare({disabled:false,textContent:''});assert.equal(h.requests.length,1);assert.equal(h.api.get().volatileShares.length,1);assert.match(h.api.shareManager(),/#delete=abcdefghijklmnopqrstuv/);assert.match(h.api.shareManager(),/Do not share it/);
});
test('a Wrapped deletion link retains its secret if browser storage remains blocked',async()=>{
  const h=harness({blocked:true,path:'/w/abcdefgh12345678',hash:'#delete=abcdefghijklmnopqrstuv'});await h.api.init();assert.equal(h.location.hash,'#delete=abcdefghijklmnopqrstuv');assert.equal(h.api.ownedShares().length,1);assert.match(h.api.shareManager(),/Private deletion link/);
});


test('failure to save a draft never reports it as saved',async()=>{
 const h=harness({blocked:true});await h.api.init();h.api.save();
 assert.match(h.api.saveStatus(),/Could not save/);assert.match(h.api.wizard(),/Could not save/);assert.doesNotMatch(h.api.wizard(),/Saved on this device/);
});

test('tournament aliases refer to one ranked selection',async()=>{
 const h=harness();h.api.installPreferenceEvents();await h.api.init();
 h.api.setCatalog([],[{name:'Roland-Garros',aliases:['French Open','Paris']},{name:'Paris Masters',aliases:['Paris Bercy']}]);
 const action=value=>{h.nodes.set('#list-input-favoriteTournaments',{value});h.listeners.get('click')[0]({target:{closest:s=>s==='[data-list-action]'?({dataset:{list:'favoriteTournaments',listAction:'add',index:'0'}}):null}})};
 action('Roland-Garros');action('French Open');assert.deepEqual(Array.from(h.api.get().data.favoriteTournaments),['Roland-Garros']);
 assert.match(h.nodes.get('#list-error-favoriteTournaments').textContent,/already selected/);
});

test('Portuguese story labels and extra followed-player chapters are translated',async()=>{
 const h=harness({initialStore:new Map([['matchpoint.experiences.language','pt']])});await h.api.init();const data=h.api.get().data;data.followedPlayers=Array.from({length:9},(_,i)=>`Jogador ${i+1}`);const slides=h.api.storyData(data);
 assert.equal(slides[0].label,'A INTRODUÇÃO');assert.equal(slides[1].label,'QUEM VOCÊ ACOMPANHOU');assert.equal(slides[2].label,'QUEM VOCÊ ACOMPANHOU');assert.ok(slides.some(s=>s.label==='A PARTIDA'));assert.equal(slides.at(-1).value,'SEU ANO NO TÊNIS');
});



test('custom match entries are clearly labeled and included in the saved result',async()=>{
 const h=harness();await h.api.init();const field={id:'memorableMatch',dataset:{searchSource:'matches-list',field:'memorableMatch'},value:'A memorable local-club final'};h.nodes.set('#memorableMatch',field);
 for(const listener of h.listeners.get('input'))listener({target:field});const data=h.api.get().data;assert.equal(data.memorableMatchSource,'custom');
 const slide=h.api.storyData(data).find(x=>x.label==='THE MATCH');assert.equal(slide.value,field.value);assert.match(slide.note,/not verified in the official match catalog/);
 const restarted=harness({initialStore:h.store});await restarted.api.init();assert.equal(restarted.api.get().data.memorableMatchSource,'custom');assert.match(restarted.api.storyData(restarted.api.get().data).find(x=>x.label==='THE MATCH').note,/Custom entry/);
});

test('personality survey choices auto-save and shape a deterministic share card',async()=>{
 const h=harness();await h.api.init();const change=h.listeners.get('change')[0];
 change({target:{dataset:{field:'emotionalInvestment'},value:'crisis'}});
 change({target:{dataset:{matchRitual:'lateNight'},checked:true}});
 change({target:{dataset:{matchRitual:'everyPoint'},checked:true}});
 const blocked={dataset:{matchRitual:'draw'},checked:true};change({target:blocked});assert.equal(blocked.checked,false);
 change({target:{dataset:{field:'tennisAesthetic'},value:'newYork'}});
 const saved=JSON.parse(h.store.get('matchtime.wrapped.2026.v1'));
 assert.deepEqual(saved.matchRituals,['lateNight','everyPoint']);assert.equal(saved.emotionalInvestment,'crisis');assert.equal(saved.tennisAesthetic,'newYork');
 const profile=h.api.storyData(h.api.get().data).find(x=>x.label==='YOUR TENNIS FAN PERSONALITY');assert.equal(profile.tone,'midnight');assert.match(profile.value,/Midnight Match Warrior/);assert.match(profile.note,/New York night sessions/);
 const restarted=harness({initialStore:h.store});await restarted.api.init();assert.equal(restarted.api.get().data.matchRituals.length,2);assert.equal(restarted.api.storyData(restarted.api.get().data).find(x=>x.label==='YOUR TENNIS FAN PERSONALITY').value,profile.value);
});

test('home offers to resume when any answer is saved, including ranked and match-only drafts',async()=>{
 for(const draft of [{grandSlams:['Wimbledon']},{memorableMatch:'Iga vs Aryna'},{followedPlayers:['Player']}]){
  const h=harness({initialStore:new Map([['matchtime.wrapped.2026.v1',JSON.stringify(draft)]])});await h.api.init();assert.match(h.api.home(),/Continue your Wrapped/);
 }
});
// Exercise the real client in a VM with a virtual clock. Advancing through a
// retry window runs its timer and the fetch/json promise chain, never real I/O.
function catalogClock(){
 let now=Date.UTC(2026,11,16),sequence=0;
 const jobs=new Map();
 return {
  Date:class extends Date{static now(){return now}},
  setTimeout(fn,ms=0){const id=++sequence;jobs.set(id,{fn,due:now+ms});return id},
  clearTimeout(id){jobs.delete(id)},
  async advance(ms){
   const end=now+ms;
   for(let ticks=0;ticks<100;ticks++){
    const due=[...jobs].filter(([,j])=>j.due<=end).sort(([,a],[,b])=>a.due-b.due)[0];
    if(!due){now=end;return}
    jobs.delete(due[0]);now=due[1].due;due[1].fn();await new Promise(resolve=>setImmediate(resolve));
   }
   assert.fail('catalog ran too many timers');
  }
 };
}
const response=(status,body,after=null)=>({ok:status>=200&&status<300,status,json:async()=>body,headers:{get:key=>key.toLowerCase()==='retry-after'?after:null}});
async function searchHarness(request,source='matches-list',lang='en'){
 const clock=catalogClock(),h=harness({request,clock,initialStore:new Map([['matchpoint.experiences.language',lang]])});
 await h.api.init();
 const id=source==='matches-list'?'memorableMatch':source==='players-list'?'favorite-input':'dreamTournament';
 const note={textContent:''};
 const field={id,dataset:{searchSource:source,field:id},focus(){h.document.activeElement=field},parentElement:{querySelector:()=>note}};
 h.nodes.set('#'+id,field);field.focus();
 const panel=h.document.querySelector('[data-search-for="'+id+'"]');
 function type(value){field.value=value;for(const listener of h.listeners.get('input'))listener({target:field})}
 function click(selector,dataset){h.listeners.get('click')[0]({target:{closest:s=>s===selector?{dataset}:null}})}
 return {...h,clock,field,advance:clock.advance,panel,note,type,more:()=>click('[data-search-more]',{searchMore:id}),retry:()=>click('[data-retry-match]',{retryMatch:id}),select:name=>click('[data-search-value]',{searchTarget:id,searchValue:name})};
}
test('cold searches wait for a 202, then honor 503 Retry-After without reporting false emptiness',async()=>{
 const replies=[response(202,{refreshing:true,matches:[],retryAfterMs:5000}),response(503,{retryAfterMs:1000},'9'),response(200,{matches:[{name:'Iga Świątek vs Beatriz Haddad Maia — Rome'}]})];
 const h=await searchHarness(()=>replies.shift());
 h.type('haddad maia rome');assert.equal(h.panel.dataset.searchState,'loading');
 await h.advance(450);assert.equal(h.panel.dataset.searchState,'waiting');
 assert.doesNotMatch(h.panel.innerHTML,/No results|unavailable|Try again/);
 await h.advance(4999);assert.equal(h.requests.length,1);
 await h.advance(1);assert.equal(h.requests.length,2);
 await h.advance(8999);assert.equal(h.requests.length,2);
 await h.advance(1);assert.equal(h.panel.dataset.searchState,'ready');assert.match(h.panel.innerHTML,/Iga Świątek/);
 await h.advance(180000);assert.equal(h.requests.length,3);
});
test('a 429 cooldown also covers replacement terms and supports HTTP-date retry hints',async()=>{
 let h=await searchHarness(()=>h.requests.length===1?response(429,{},new Date(h.clock.Date.now()+60550).toUTCString()):response(200,{matches:[]}));
 h.type('Roma');await h.advance(450);h.type('Paris Masters');await h.advance(60549);
 assert.equal(h.requests.length,1);assert.equal(h.panel.dataset.searchState,'waiting');
 await h.advance(1);assert.equal(h.requests.length,2);assert.match(h.requests[1].url,/q=Paris%20Masters/);assert.match(h.panel.innerHTML,/No results/);
});
test('pagination is on demand, retries the failed page only and does not duplicate labels',async()=>{
 const replies=[response(200,{matches:[{name:'Rome one'}],nextCursor:'page+2=/'}),response(503,{},'3'),response(200,{matches:[{name:'Rome one'},{name:'Rome two'}]})];
 const h=await searchHarness(()=>replies.shift());h.type('Rome');await h.advance(9000);
 assert.equal(h.requests.length,1);assert.match(h.panel.innerHTML,/Show more/);
 h.more();h.more();assert.equal(h.panel.dataset.searchState,'refreshing');await h.advance(0);
 assert.match(h.panel.innerHTML,/Rome one/);assert.doesNotMatch(h.panel.innerHTML,/No results/);
 await h.advance(3000);assert.equal(h.requests.length,3);
 assert.equal(h.requests[1].url,h.requests[2].url);assert.match(h.requests[1].url,/&cursor=page%2B2%3D%2F/);
 assert.equal((h.panel.innerHTML.match(/data-search-value=/g)||[]).length,2);assert.doesNotMatch(h.panel.innerHTML,/Show more|unavailable/);
});
test('an interrupted match lookup cannot replace a newer result or reactivate after navigation',async()=>{
 let finish;
 const h=await searchHarness(()=>h.requests.length===1?new Promise(resolve=>{finish=resolve}):response(200,{matches:[{name:'Paris Masters result'}],partial:true}));
 h.type('Mad');h.type('Madrid');await h.advance(450);h.type('Paris Masters');
 assert.equal(h.requests[0].options.signal.aborted,true);await h.advance(450);
 finish(response(200,{matches:[{name:'Madrid old'}]}));await new Promise(resolve=>setImmediate(resolve));
 assert.match(h.panel.innerHTML,/Paris Masters result/);assert.doesNotMatch(h.panel.innerHTML,/Madrid old/);
 h.api.dispatch('back',{});await h.advance(60000);assert.equal(h.requests.length,2);
});
test('automatic refresh preserves related partial results and stops on selection',async()=>{
 const h=await searchHarness(()=>response(200,{partial:true,stale:true,matches:[{name:'Madrid Open — Iga Świątek'}],retryAfterMs:4000}),'matches-list','pt');
 h.type('Madrid');await h.advance(450);assert.match(h.panel.innerHTML,/desatualizados/);assert.match(h.panel.innerHTML,/automaticamente/);
 h.type('Madrid Open');assert.match(h.panel.innerHTML,/Madrid Open — Iga Świątek/);assert.match(h.panel.innerHTML,/Atualizando/);
 await h.advance(450);const oldNote=h.note.textContent;h.select('Madrid Open — Iga Świątek');assert.notEqual(h.note.textContent,oldNote);
 await h.advance(120000);assert.equal(h.requests.length,2);assert.equal(h.panel.hidden,true);
 const saved=JSON.parse(h.store.get('matchtime.wrapped.2026.v1'));
 assert.equal(saved.memorableMatchSource,'catalog');assert.equal(saved.memorableMatch,'Madrid Open — Iga Świątek');
});
test('permanent limits disclose partial coverage without polling, and a manual refresh retains valid data',async()=>{
 const replies=[response(200,{matches:[{name:'Lyon event'}],partial:true,retryable:false}),response(200,{matches:[],partial:true,retryable:false}),response(200,{matches:[{name:'Lyon event'},{name:'Lyon final'}]})];
 const h=await searchHarness(()=>replies.shift());
 h.type('Lyon');await h.advance(180000);assert.equal(h.requests.length,1);
 assert.match(h.panel.innerHTML,/Some matches may be missing/);assert.match(h.panel.innerHTML,/Try again/);
 h.retry();h.retry();await h.advance(40000);assert.equal(h.requests.length,2);assert.match(h.panel.innerHTML,/Lyon event/);
 h.retry();await h.advance(1);assert.equal(h.panel.dataset.searchState,'ready');assert.match(h.panel.innerHTML,/Lyon final/);
});
test('a stalled response body times out, retries stop, and manual recovery still works',async()=>{
 const h=await searchHarness((_,{signal})=>h.requests.length<=3?{ok:true,json:()=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('timeout'))))}:response(200,{matches:[]}));
 h.type('Halle');await h.advance(14449);assert.equal(h.requests[0].options.signal.aborted,false);
 await h.advance(1);assert.equal(h.requests[0].options.signal.aborted,true);
 await h.advance(120000);assert.equal(h.requests.length,3);assert.match(h.panel.innerHTML,/unavailable/);assert.match(h.panel.innerHTML,/Try again/);assert.doesNotMatch(h.panel.innerHTML,/No results/);
 h.retry();await h.advance(1);assert.equal(h.requests.length,4);assert.match(h.panel.innerHTML,/No results/);
});
test('one player catalog serves changing terms and retains the prior ranked player during a failed refresh',async()=>{
 const player={name:'Maja Chwalińska',tour:'WTA'};
 const replies=[response(200,{players:[player],stale:true,refreshing:true}),response(503,{},'4'),response(200,{players:[player,{name:'Chwalinska example',tour:'WTA'}]})];
 const h=await searchHarness(()=>replies.shift(),'players-list');h.type('Chw');h.type('Chwalinska');await h.advance(0);
 assert.match(h.panel.innerHTML,/Maja Chwalińska/);assert.match(h.panel.innerHTML,/stale/);assert.equal(h.requests.length,1);
 await h.advance(2000);assert.equal(h.requests.length,2);assert.match(h.panel.innerHTML,/Maja Chwalińska/);
 await h.advance(4000);assert.equal(h.requests.length,3);assert.match(h.panel.innerHTML,/Chwalinska example/);assert.doesNotMatch(h.panel.innerHTML,/stale/);
});
test('tournament aliases recover from a connection failure without typing twice',async()=>{
 const h=await searchHarness(()=>{if(h.requests.length===1)throw Error('connection');return response(200,[{name:'Roland-Garros',aliases:['French Open']}])},'tournaments-list');
 h.type('French');await h.advance(0);assert.equal(h.panel.dataset.searchState,'waiting');
 await h.advance(2000);assert.match(h.panel.innerHTML,/Roland-Garros/);assert.equal(h.panel.dataset.searchState,'ready');
});


test('a partial page can advance after its cooldown without repeating the first page or losing coverage flags',async()=>{
 const replies=[response(200,{matches:[{name:'Paris first'}],partial:true,nextCursor:'p2',retryAfterMs:4000}),response(200,{matches:[{name:'Paris next'}]}),response(200,{matches:[{name:'Rome'}],nextCursor:'more'})];
 const h=await searchHarness(()=>replies.shift());
 h.type('Paris');await h.advance(450);assert.match(h.panel.innerHTML,/Some matches may be missing/);assert.match(h.panel.innerHTML,/Show more/);
 h.more();await h.advance(3999);assert.equal(h.requests.length,1);assert.match(h.panel.innerHTML,/Paris first/);
 await h.advance(10000);assert.equal(h.requests.length,2);assert.match(h.requests[1].url,/&cursor=p2/);assert.match(h.panel.innerHTML,/Paris next/);
 assert.match(h.panel.innerHTML,/Some matches may be missing/);
 h.type('Rome');await h.advance(450);assert.match(h.panel.innerHTML,/Show more/);assert.doesNotMatch(h.panel.innerHTML,/Some matches may be missing|Paris/);
});
test('persistent 202 polling ends with an explicit pending state, never a false no-results message',async()=>{
 const h=await searchHarness(()=>response(202,{matches:[],refreshing:true}));
 h.type('Halle');await h.advance(180000);
 assert.equal(h.requests.length,7);assert.equal(h.panel.dataset.searchState,'pending');assert.match(h.panel.innerHTML,/Try again/);
 assert.doesNotMatch(h.panel.innerHTML,/No results|unavailable/);
});
test('an authoritative empty catalog response is not replaced with preselected match suggestions',async()=>{
 const h=await searchHarness(()=>response(200,{matches:[]}));
 h.type('Zverev');await h.advance(450);assert.equal(h.panel.dataset.searchState,'empty');
 assert.doesNotMatch(h.panel.innerHTML,/data-search-value=/);assert.match(h.panel.innerHTML,/No results/);
});

test('an expired cursor retains prior results and restarts without the invalid cursor on explicit retry',async()=>{
 const replies=[response(200,{matches:[{name:'Paris initial'}],nextCursor:'old'}),response(400,{error:'expired'}),response(200,{matches:[{name:'Paris current'}],nextCursor:'new'})];
 const h=await searchHarness(()=>replies.shift(),'matches-list','pt');
 h.type('Paris');await h.advance(450);h.more();await h.advance(10000);
 assert.equal(h.requests.length,2);assert.match(h.panel.innerHTML,/O catálogo mudou/);assert.match(h.panel.innerHTML,/Paris initial/);
 h.retry();assert.match(h.panel.innerHTML,/Paris initial/);await h.advance(1);
 assert.equal(h.requests[2].url,h.requests[0].url);assert.match(h.panel.innerHTML,/Paris current/);assert.doesNotMatch(h.panel.innerHTML,/Paris initial|O catálogo mudou/);
 assert.match(h.panel.innerHTML,/Mostrar mais/);
});

test('Starting Five rejects an existing player despite accents, case and spacing',async()=>{
 const h=harness();await h.api.init();
 h.nodes.set('#favorite-tour',{value:'WTA'});
 for(const value of ['Iga Świątek','iga Swiatek','IGA    ŚWIĄTEK']){
  h.nodes.set('#favorite-input',{value});h.api.dispatch('add-favorite',{});
 }
 const draft=JSON.parse(h.store.get('matchtime.wrapped.2026.v1'));
 assert.deepEqual(draft.favorites,[{name:'Iga Świątek',tour:'WTA'}]);
 assert.match(h.nodes.get('#favorite-error').textContent,/already/);
});

test('the season link reveals hidden sources without replacing the current form or losing its saved answers',async()=>{
 const h=harness({initialStore:new Map([['matchpoint.experiences.language','pt']])});await h.api.init();
 assert.equal(h.api.seasonDate('JAN / FEB'),'JAN / FEV');
 assert.equal(h.api.seasonDate('SEP'),'SET');
 assert.equal(h.api.seasonDate('2026'),'2026');
 let handled=false,scrolled=false;
 const section={hidden:true,focus(){},scrollIntoView(){scrolled=true}};
 h.nodes.set('#season',section);
 h.api.setStep(2);
 h.api.get().data.memorableMatch='Exemplo';h.api.save();
 h.api.revealSeason({preventDefault(){handled=true}});
 assert.ok(handled&&scrolled);assert.equal(section.hidden,false);
 assert.match(h.api.wizard(),/ETAPA 03 DE 05/);
 assert.equal(JSON.parse(h.store.get('matchtime.wrapped.2026.v1')).memorableMatch,'Exemplo');
 handled=false;h.api.revealSeason({metaKey:true,preventDefault(){handled=true}});
 assert.equal(handled,false);
});

test('a blur queued before adding or replacing a player cannot hide the new search panel',async()=>{
 const h=harness();await h.api.init();
 const old={id:'favorite-input',dataset:{searchSource:'players-list'},isConnected:true};
 h.listeners.get('focusout')[0]({target:old});
 old.isConnected=false;
 const replacement={...old,isConnected:true,value:'Sinner'};
 h.document.activeElement=replacement;
 h.api.setCatalog([{name:'Jannik Sinner',tour:'ATP'}],[]);
 h.api.updateSearch(replacement);
 const panel=h.nodes.get('[data-search-for="favorite-input"]');
 panel.contains=()=>false;
 for(const timer of h.timers.splice(0))timer();
 assert.equal(panel.hidden,false);
 assert.match(panel.innerHTML,/Jannik Sinner/);
});

test('only the generic provider bucket is translated for new suggestions, never earlier answers',async()=>{
 const old='J. Sinner vs C. Alcaraz — Others matches (2026-01-10)';
 const other='J. Sinner vs C. Alcaraz — Monte-Carlo Masters (2026-04-12)';
 for(const lang of ['en','pt']){
  const store=new Map([['matchpoint.experiences.language',lang],['matchtime.wrapped.2026.v1',JSON.stringify({memorableMatch:old})]]);
  const h=harness({initialStore:store});await h.api.init();
  h.api.setMatchState('ready','sinner');h.api.setMatches([{name:old},{name:other}]);
  h.api.updateSearch({id:'memorableMatch',dataset:{searchSource:'matches-list'},value:'Sinner'});
  const markup=h.nodes.get('[data-search-for="memorableMatch"]').innerHTML;
  assert.match(markup,lang==='pt'?/Torneio não informado/:/Tournament unavailable/);
  assert.match(markup,/Monte-Carlo Masters/);assert.doesNotMatch(markup,/Others matches/);
  assert.equal(h.api.get().data.memorableMatch,old);
 }
});
