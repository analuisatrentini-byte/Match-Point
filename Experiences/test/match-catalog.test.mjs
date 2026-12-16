import test from 'node:test';
import assert from 'node:assert/strict';
import {searchMatches} from '../match-catalog.mjs';

test('match search restricts upstream requests to matching players, caches fixtures and rejects provider errors',async()=>{
 const calls=[],players={players:[{name:'Carlos Alcaraz',key:'481',tour:'ATP'},{name:'Jannik Sinner',key:'482',tour:'ATP'},{name:'Iga Swiatek',key:'222',tour:'WTA'}],partial:false};
 const fetchImpl=async url=>{calls.push(url);return {ok:true,json:async()=>url.searchParams.get('method')==='get_tournaments'?{success:1,result:[{tournament_key:'77',tournament_name:'Roland Garros'}]}:({success:1,result:[{event_date:'2026-06-05',event_first_player:'C. Alcaraz',event_second_player:'J. Sinner',tournament_name:'Roland Garros',tournament_round:'Semi-final'}]})}};
 const source=async()=>players;
 const first=await searchMatches('alcaraz',{fetchImpl,playerSource:source});
 assert.match(first.matches[0].name,/Alcaraz.*Sinner.*Roland Garros/);assert.equal(calls.length,1);
 assert.equal(calls[0].searchParams.get('method'),'get_fixtures');assert.equal(calls[0].searchParams.get('player_key'),'481');assert.equal(calls[0].searchParams.get('date_start'),'2026-01-01');
 await searchMatches('alcaraz',{fetchImpl,playerSource:source});assert.equal(calls.length,1);
 assert.equal((await searchMatches('unknown',{fetchImpl,playerSource:source})).matches.length,0);assert.equal(calls.length,1);
 const byTournament=await searchMatches('roland',{fetchImpl,playerSource:source});assert.equal(byTournament.matches.length,1);assert.equal(calls.length,3);assert.equal(calls[2].searchParams.get('tournament_key'),'77');assert.equal(calls[2].searchParams.get('tournament_season'),'2026');
 const pair=await searchMatches('Alcaraz vs Sinner',{fetchImpl,playerSource:source});assert.equal(pair.matches.length,1);assert.match(pair.matches[0].name,/Alcaraz.*Sinner/);assert.equal(calls.length,4);
 const stalePlayers={players:[{name:'Elena Rybakina',key:'12345',tour:'WTA'}],stale:false};
 const stale=await searchMatches('rybakina',{playerSource:async()=>stalePlayers,fetchImpl:async()=>({ok:true,headers:{get:()=> 'STALE'},json:async()=>({success:1,result:[{event_date:'2026-01-12',event_first_player:'Elena Rybakina',event_second_player:'Player B'}]})})});
 assert.equal(stale.stale,true);assert.equal(stale.matches.length,1);
 await assert.rejects(()=>searchMatches('swiatek',{playerSource:source,fetchImpl:async()=>({ok:true,json:async()=>({error:'1',result:[{msg:'Please make the payment for your account!',cod:1006}]})})}));
});

test('stale tournament catalogue is surfaced even if fixtures are fresh',async()=>{
 const isolated=await import('../match-catalog.mjs?test=stale-tournament');
 const source=async()=>({players:[],stale:false});
 const fetchImpl=async url=>url.searchParams.get('method')==='get_tournaments'
   ? {ok:true,headers:{get:()=> 'STALE'},json:async()=>({result:[{tournament_key:'77',tournament_name:'Roland Garros'}]})}
   : {ok:true,headers:{get:()=> 'HIT'},json:async()=>({result:[{event_date:'2026-06-05',event_first_player:'A',event_second_player:'B'}]})};
 const value=await isolated.searchMatches('roland',{fetchImpl,playerSource:source});assert.equal(value.stale,true);assert.equal(value.matches.length,1);
});

test('HTTP 200 payment error triggers cooldown without inventing fixtures',async()=>{
 const isolated=await import('../match-catalog.mjs?test=payment');let calls=0;
 const source=async()=>({players:[{name:'Player One',key:'1'},{name:'Player Two',key:'2'}]});
 const fetchImpl=async()=>{calls++;return {ok:true,json:async()=>({error:'1',result:[{cod:1006,msg:'Please make the payment for your account!'}]})}};
 await assert.rejects(()=>isolated.searchMatches('Player One',{fetchImpl,playerSource:source}));
 await assert.rejects(()=>isolated.searchMatches('Player Two',{fetchImpl,playerSource:source}));
 assert.equal(calls,1);
});

test('namesakes, accents and compound names search independently instead of being mistaken for a head-to-head',async()=>{
 const isolated=await import('../match-catalog.mjs?test=namesakes');
 const source=async()=>({players:[{name:'Maria José Silva',key:'1',tour:'WTA'},{name:'Ana Silva',key:'2',tour:'WTA'}],partial:false});
 const fetchImpl=async url=>({ok:true,json:async()=>({result:[{event_key:url.searchParams.get('player_key'),event_date:'2026-01-04',event_first_player:url.searchParams.get('player_key')==='1'?'Maria José Silva':'Ana Silva',event_second_player:'Opponent',tournament_name:'Open'}]})});
 const namesakes=await isolated.searchMatches('silva',{playerSource:source,fetchImpl});
 assert.equal(namesakes.matches.length,2);assert.equal(namesakes.partial,false);assert.equal(namesakes.scopeLimited,true);
 const compound=await isolated.searchMatches('jose maria',{playerSource:source,fetchImpl});assert.equal(compound.matches.length,1);assert.match(compound.matches[0].name,/José/);
});

test('deduplicates provider events, excludes future and cancelled matches, and surfaces incomplete requests',async()=>{
 const isolated=await import('../match-catalog.mjs?test=coverage');
 const source=async()=>({players:[{name:'Player Silva',key:'1'},{name:'Other Silva',key:'2'}],partial:false});
 const fetchImpl=async url=>{if(url.searchParams.get('player_key')==='2')throw Error('offline');return {ok:true,json:async()=>({result:[
  {event_key:'22',event_date:'2026-01-03',event_first_player:'Player Silva',event_second_player:'Opponent'},
  {event_key:'22',event_date:'2026-01-03',event_first_player:'Player Silva',event_second_player:'Opponent'},
  {event_key:'23',event_date:'2026-01-03',event_status:'Cancelled',event_first_player:'Player Silva',event_second_player:'Opponent'},
  {event_key:'24',event_date:'2026-12-31',event_first_player:'Player Silva',event_second_player:'Opponent'}]})}};
 const result=await isolated.searchMatches('silva',{playerSource:source,fetchImpl});
 assert.equal(result.partial,true);assert.equal(result.matches.filter(x=>x.id==='22').length,1);assert.ok(!result.matches.some(x=>x.id==='23'));
 if(Date.now()<Date.parse('2026-12-31T00:00:00-05:00'))assert.ok(!result.matches.some(x=>x.id==='24'));
});


test('broad full-season errors retry as bounded monthly fixture windows and preserve truthful completeness',async()=>{
 const isolated=await import('../match-catalog.mjs?test=monthly-fallback');const calls=[];
 const source=async()=>({players:[{name:'Maya Tennis',key:'771'}],partial:false});
 const fetchImpl=async url=>{calls.push(url);const from=url.searchParams.get('date_start');if(from==='2026-01-01'&&url.searchParams.get('date_stop')==='2026-12-31')return {ok:false,status:502,json:async()=>({})};const month=Number(from.slice(5,7));return {ok:true,headers:{get:()=> 'HIT'},json:async()=>({result:[{event_key:`e${month}`,event_date:`2026-${from.slice(5,7)}-02`,event_first_player:'Maya Tennis',event_second_player:`Opponent ${month}`} ]})};};
 const result=await isolated.searchMatches('Maya Tennis',{fetchImpl,playerSource:source});
 assert.equal(calls.length,13);assert.equal(result.matches.length,12);assert.equal(result.partial,false);assert.equal(result.stale,false);
 for(const url of calls.slice(1))assert.ok(Number(url.searchParams.get('date_stop').slice(5,7))-Number(url.searchParams.get('date_start').slice(5,7))===0);
});

test('monthly recovery returns valid windows as partial when a month still fails',async()=>{
 const isolated=await import('../match-catalog.mjs?test=monthly-partial');
 const fetchImpl=async url=>{const from=url.searchParams.get('date_start');if(from==='2026-01-01'&&url.searchParams.get('date_stop')==='2026-12-31')return {ok:false,status:502,json:async()=>({})};if(from==='2026-03-01')return {ok:false,status:503,json:async()=>({})};return {ok:true,json:async()=>({result:[{event_key:from.slice(5,7),event_date:`${from.slice(0,7)}-02`,event_first_player:'Maya Tennis',event_second_player:'Opponent'}]})};};
 const result=await isolated.searchMatches('Maya Tennis',{fetchImpl,playerSource:async()=>({players:[{name:'Maya Tennis',key:'772'}],partial:false})});assert.equal(result.matches.length,11);assert.equal(result.partial,true);
});

test('temporarily unavailable provider falls back to cached results and labels them stale',async()=>{
 const isolated=await import('../match-catalog.mjs?test=retry-cache');let now=Date.now(),calls=0;
 const original=Date.now;Date.now=()=>now;
 try{
  const source=async()=>({players:[{name:'Elena Test',key:'919'}],partial:false});
  const fetchImpl=async()=>{calls++;if(calls>1)throw Error('temporary outage');return {ok:true,json:async()=>({result:[{event_date:'2026-01-03',event_first_player:'Elena Test',event_second_player:'Opponent'}]})}};
  assert.equal((await isolated.searchMatches('elena',{playerSource:source,fetchImpl})).stale,false);
  now+=7*60*60*1000;
  const recovered=await isolated.searchMatches('elena',{playerSource:source,fetchImpl});
  assert.equal(calls,2);assert.equal(recovered.stale,true);assert.equal(recovered.matches.length,1);
 }finally{Date.now=original}
});

test('head-to-head matches compound player names and abbreviated provider labels',async()=>{
 const isolated=await import('../match-catalog.mjs?test=compound-pair');
 const playerSource=async()=>({players:[{name:'Alex de Minaur',key:'41'},{name:'Juan Martín del Potro',key:'42'}],partial:false});
 const fetchImpl=async()=>({ok:true,json:async()=>({result:[{event_key:'9',event_date:'2026-01-03',event_first_player:'A. de Minaur',event_second_player:'J. M. del Potro',first_player_key:'41',second_player_key:'42'}, {event_key:'10',event_date:'2026-01-04',event_first_player:'A. de Minaur',event_second_player:'J. M. del Potro'}]})});
 const result=await isolated.searchMatches('A. de Minaur vs Juan Martin del Potro',{playerSource,fetchImpl});
 assert.equal(result.matches.length,2);
});

test('unavailable players are reported unless an independent tournament lookup succeeds',async()=>{
 const isolated=await import('../match-catalog.mjs?test=player-failure');
 const playerSource=async()=>{throw Error('offline')};
 const fetchImpl=async url=>({ok:true,json:async()=>url.searchParams.get('method')==='get_tournaments'?{result:[{tournament_key:'72',tournament_name:'Roland Garros'}]}:{result:[{event_date:'2026-01-03',event_first_player:'A',event_second_player:'B'}]}});
 await assert.rejects(()=>isolated.searchMatches('silva',{playerSource,fetchImpl}));
 const tournament=await isolated.searchMatches('roland',{playerSource,fetchImpl});assert.equal(tournament.matches.length,1);assert.equal(tournament.partial,true);
});

test('missing and conflicting event ids do not erase different fixtures',async()=>{
 const isolated=await import('../match-catalog.mjs?test=event-id');
 const playerSource=async()=>({players:[{name:'Player Unique',key:'31'}],partial:false});
 const fetchImpl=async()=>({ok:true,json:async()=>({result:[
  {event_key:'1',event_date:'2026-01-01',event_first_player:'Player Unique',event_second_player:'A'},
  {event_key:'1',event_date:'2026-01-02',event_first_player:'Player Unique',event_second_player:'B'},
  {event_date:'2026-01-03',event_first_player:'Player Unique',event_second_player:'C'},
  {event_date:'2026-01-03',event_first_player:'Player Unique',event_second_player:'C'}]})});
 const result=await isolated.searchMatches('unique',{playerSource,fetchImpl});assert.equal(result.matches.length,3);
});

test('large tournament results remain available up to the bounded response limit and report actual truncation',async()=>{
 const source=async()=>({players:[],partial:false});
 const makeFixtures=count=>Array.from({length:count},(_,i)=>({event_key:String(i+1),event_date:'2026-01-01',event_first_player:`Player ${i}`,event_second_player:'Opponent',tournament_name:'Roland Garros'}));
 for(const count of [350,3001]){
  const isolated=await import(`../match-catalog.mjs?test=large-${count}`);
  const fetchImpl=async url=>({ok:true,json:async()=>url.searchParams.get('method')==='get_tournaments'?{result:[{tournament_key:'72',tournament_name:'Roland Garros'}]}:{result:makeFixtures(count)}});
  const result=await isolated.searchMatches('roland',{playerSource:source,fetchImpl});
  assert.equal(result.matches.length,Math.min(count,3000));assert.equal(result.partial,count>3000);assert.equal(result.scopeLimited,true);
 }
});

test('player and context searches filter by tournament aliases and other terms',async()=>{
 const isolated=await import('../match-catalog.mjs?test=player-context');
 const playerSource=async()=>({players:[{name:'Carlos Alcaraz',key:'481'},{name:'Tom Paris',key:'800'}],partial:false});
 const fetchImpl=async()=>({ok:true,json:async()=>({result:[
  {event_key:'1',event_date:'2026-06-03',event_first_player:'C. Alcaraz',event_second_player:'J. Sinner',tournament_name:'Roland Garros',tournament_round:'Final'},
  {event_key:'2',event_date:'2026-07-03',event_first_player:'C. Alcaraz',event_second_player:'J. Sinner',tournament_name:'Wimbledon',tournament_round:'Final'},
  {event_key:'3',event_date:'2026-07-01',event_first_player:'C. Alcaraz',event_second_player:'A. Player',tournament_name:'Wimbledon',tournament_round:'Quarter-final'}]})});
 const run=q=>isolated.searchMatches(q,{playerSource,fetchImpl});
 assert.deepEqual((await run('Alcaraz Wimbledon')).matches.map(x=>x.id),['2','3']);
 assert.deepEqual((await run('Carlos Alcaraz French Open')).matches.map(x=>x.id),['1']);
 assert.deepEqual((await run('Alcaraz The Championships Sinner')).matches.map(x=>x.id),['2']);
 assert.deepEqual((await run('Alcaraz Wimbledon Missing')).matches,[]);
});

test('ambiguous city aliases do not confuse French Open with Paris Masters',async()=>{
 const isolated=await import('../match-catalog.mjs?test=paris-ambiguity');
 const playerSource=async()=>({players:[{name:'Carlos Alcaraz',key:'481'}],partial:false});
 const fetchImpl=async()=>({ok:true,json:async()=>({result:[
  {event_key:'1',event_date:'2026-06-03',event_first_player:'C. Alcaraz',event_second_player:'J. Sinner',tournament_name:'Roland Garros'},
  {event_key:'2',event_date:'2026-11-03',event_first_player:'C. Alcaraz',event_second_player:'J. Sinner',tournament_name:'Paris Masters'},
  {event_key:'3',event_date:'2026-11-04',event_first_player:'C. Alcaraz',event_second_player:'A. Player',tournament_name:'Paris'},
  {event_key:'4',event_date:'2026-06-04',event_first_player:'C. Alcaraz',event_second_player:'A. Player',tournament_name:'French Open'}]})});
 const result=await isolated.searchMatches('Alcaraz French Open',{playerSource,fetchImpl});
 assert.deepEqual(result.matches.map(x=>x.id),['1','4']);
});

test('provider IDs distinguish French Open and Paris Masters from other Paris events',async()=>{
 const isolated=await import('../match-catalog.mjs?test=verified-paris-ids');
 const playerSource=async()=>({players:[{name:'Carlos Alcaraz',key:'481'}],partial:false});
 const tournaments=[
  ...Array.from({length:9},(_,i)=>({tournament_key:2155+i,tournament_name:'French Open'})),
  {tournament_key:1725,tournament_name:'Paris',event_type_key:265,tournament_sourface:'Hard (Indoor)'},
  {tournament_key:1726,tournament_name:'Paris',event_type_key:267,tournament_sourface:'Hard (Indoor)'},
  {tournament_key:1835,tournament_name:'Paris',event_type_key:266,tournament_sourface:'Hard (Indoor)'}];
 const fixtures=[{event_key:'1',tournament_key:2155,event_date:'2026-06-03',event_first_player:'C. Alcaraz',event_second_player:'A',tournament_name:'French Open'},
 {event_key:'2',tournament_key:1725,event_date:'2026-11-03',event_first_player:'C. Alcaraz',event_second_player:'B',tournament_name:'Paris'},
 {event_key:'3',tournament_key:1835,event_date:'2026-11-04',event_first_player:'C. Alcaraz',event_second_player:'C',tournament_name:'Paris'}];
 const calls=[];let active=0,maxActive=0;
 const fetchImpl=async url=>{calls.push(url);if(url.searchParams.get('method')==='get_tournaments')return {ok:true,json:async()=>({result:tournaments})};active++;maxActive=Math.max(maxActive,active);await new Promise(resolve=>setTimeout(resolve,1));active--;const key=url.searchParams.get('tournament_key');return {ok:true,json:async()=>({result:key?fixtures.filter(x=>String(x.tournament_key)===key):fixtures})}};
 const run=q=>isolated.searchMatches(q,{playerSource,fetchImpl});
 assert.deepEqual((await run('Alcaraz French Open')).matches.map(x=>x.id),['1']);
 const paris=await run('Alcaraz Paris Masters');assert.deepEqual(paris.matches.map(x=>x.id),['2']);assert.match(paris.matches[0].name,/Paris Masters/);
 assert.match((await run('alcaraz')).matches.find(x=>x.id==='2').name,/Paris Masters/);
 const roland=await run('Roland Garros');assert.equal(roland.partial,false);assert.ok(roland.matches.length>0);assert.match(roland.matches[0].name,/Roland-Garros/);assert.doesNotMatch(roland.matches[0].name,/French Open/);
 assert.equal(calls.filter(x=>x.searchParams.get('tournament_key')).length,9);
 assert.ok(maxActive<=4);
});

test('a tournament response containing another tournament ID is rejected and reported partial',async()=>{
 const isolated=await import('../match-catalog.mjs?test=wrong-tournament');
 const playerSource=async()=>({players:[],partial:false});
 const fetchImpl=async url=>({ok:true,json:async()=>url.searchParams.get('method')==='get_tournaments'?{result:[{tournament_key:1725,tournament_name:'Paris',event_type_key:265,tournament_sourface:'Hard (Indoor)'}]}:{result:[{event_key:'9',tournament_key:1835,event_date:'2026-01-03',event_first_player:'A',event_second_player:'B',tournament_name:'Paris'}]}});
 const result=await isolated.searchMatches('Paris Masters',{playerSource,fetchImpl});assert.equal(result.partial,true);assert.equal(result.matches.length,0);
});

test('a known tournament and its translated alias need no ranking request or unrelated warning',async()=>{
 const isolated=await import('../match-catalog.mjs?test=team-no-ranking');
 let rankingCalls=0;
 const playerSource=async()=>{rankingCalls++;throw Error('offline')};
 const fetchImpl=async url=>({ok:true,json:async()=>({result:url.searchParams.get('method')==='get_tournaments'
  ?[{tournament_key:'2720',tournament_name:'Davis Cup World Group',event_type_key:'265'}]
  :[{tournament_key:'2720',event_key:'100',event_date:'2026-02-05',tournament_name:'Davis Cup World Group',event_first_player:'A',event_second_player:'B'}]})});
 for(const q of ['Copa Davis','Davis Cup']){
  const result=await isolated.searchMatches(q,{playerSource,fetchImpl});
  assert.equal(result.partial,false);assert.equal(result.matches[0].id,'100');
 }
 assert.equal(rankingCalls,0);
});
