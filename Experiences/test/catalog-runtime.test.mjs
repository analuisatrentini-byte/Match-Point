import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {createCatalogRuntime,SIX_HOURS} from '../catalog-runtime.mjs';
import {searchMatches} from '../match-catalog.mjs';
import {rankedPlayerCatalog} from '../player-catalog.mjs';
import {providerEvents,resolveTournaments} from '../tournament-catalog.mjs';
const response=(result,props={})=>Response.json({success:1,result,...props});
const fixture=(id,fields={})=>({event_key:id,event_date:'2026-01-02',event_first_player:'Player A',event_second_player:'Player B',...fields});
const playerSource=async()=>({players:[{name:'Test Player',key:'11'}]});
const noWait=async()=>{};
function setup(opts={}) {
  let clock=1000;
  const runtime=createCatalogRuntime({now:()=>clock,pause:noWait,...opts});
  return {runtime,tick:(ms=1)=>{clock+=ms;},run:fetchImpl=>searchMatches('Test Player',{playerSource,runtime,fetchImpl})};
}

test('global concurrent request and sliding window limits cover distinct searches and retries', async()=>{
  const {runtime,tick}=setup({perMinute:10,concurrency:3});
  let active=0,high=0,calls=0;
  const fetchImpl=async()=>{
    calls++;high=Math.max(high,++active);await sleep(4);active--;
    return response([]);
  };
  const request=()=>runtime.request({method:'get_fixtures'},fetchImpl);
  const attempts=await Promise.allSettled(Array.from({length:15},request));
  assert.equal(high,3);assert.equal(calls,10);
  assert.equal(attempts.filter(x=>x.reason?.status===429).length,5);
  tick(60000);await request();assert.equal(calls,11);
});

test('retry a transient failure once, never fan out an outage or a throttled season',async()=>{
  const {run}=setup();let attempts=0;
  const result=await run(async()=>++attempts===1?new Response(null,{status:503}):response([fixture(9)]));
  assert.equal(attempts,2);assert.equal(result.matches.length,1);
  for(const status of [503,429,403]){
    const {run}=setup();let calls=0;
    await assert.rejects(run(async()=>{calls++;return new Response(null,{status});}));
    assert.equal(calls,status===503?2:1);
  }
});

test('expired data remains visible, incomplete refresh and equal-size omission cannot erase it, confirmed cancellation can',async()=>{
  const {run,runtime,tick}=setup();
  let rows=[fixture(1),fixture(2)],calls=0;
  const fetchImpl=async()=>{calls++;return response(rows);};
  const ids=value=>value.matches.map(x=>x.id);
  assert.deepEqual(ids(await run(fetchImpl)),['1','2']);
  tick(SIX_HOURS+1);
  for(const incomplete of [[],[fixture(1),fixture(3)],[fixture(1),{bad:true}]]) {
    rows=incomplete;
    const snapshots=await Promise.all(Array.from({length:20},()=>run(fetchImpl)));
    assert.ok(snapshots.every(x=>x.stale&&x.refreshing));
    await runtime.settled();
    const stale=await run(fetchImpl);
    assert.equal(stale.stale,true);assert.deepEqual(ids(stale),['1','2']);tick(5100);
  }
  rows=[fixture(1),fixture(2,{event_status:'Cancelled'}),fixture(3)];
  await run(fetchImpl);await runtime.settled();
  const current=await run(fetchImpl);
  assert.deepEqual(ids(current),['1','3']);assert.equal(current.stale,false);assert.equal(calls,5);
});

test('a stalled storage read or write has a deadline and does not trap all subsequent requests',async()=>{
  const stalled=()=>new Promise(()=>{});
  for(const op of ['get','put']){
    let warnings=0;
    const {run}=setup({store:{get:async()=>null,put:async(k,v)=>v,[op]:stalled},storageTimeout:20,warn:()=>warnings++});
    const first=await run(async()=>response([fixture(1)]));
    const second=await run(async()=>{throw Error('unexpected request');});
    assert.deepEqual(second,first);assert.equal(warnings,1);
  }
});

test('previously missing WTA circuit recovers independently while ATP remains cached',async()=>{
  const {runtime}=setup();const calls={ATP:0,WTA:0};
  const fetchImpl=async url=>{
    const tour=url.searchParams.get('event_type');calls[tour]++;
    return tour==='WTA'&&calls.WTA<=2?new Response(null,{status:503}):response([{player_name:tour+' Player',player_key:tour}]);
  };
  const read=()=>rankedPlayerCatalog({runtime,fetchImpl});
  assert.equal((await read()).partial,true);
  const both=await read();assert.equal(both.players.length,2);assert.equal(both.partial,false);
  assert.deepEqual(calls,{ATP:1,WTA:3});
});

test('monthly windows repair explicit truncation and only the failed window is repeated',async()=>{
  const {runtime,run,tick}=setup();const calls=new Map();
  const fetchImpl=async url=>{
    const p=url.searchParams;const key=p.get('date_stop');
    const count=(calls.get(key)||0)+1;calls.set(key,count);
    if(p.get('date_start')==='2026-01-01'&&key==='2026-12-31')return response([fixture(1)],{total:2});
    if(key==='2026-02-28'&&count<=2)return new Response(null,{status:503});
    if(key==='2026-02-28')return response([fixture(2,{event_date:'2026-02-01'})]);
    if(key==='2026-01-31')return response([fixture(1)]);
    return Response.json({success:1});
  };
  const first=await run(fetchImpl);
  assert.equal(first.partial,true);assert.equal(first.matches.length,1);
  tick(5100);await run(fetchImpl);await runtime.settled();
  const last=await run(fetchImpl);
  assert.equal(last.matches.length,2);assert.equal(last.partial,false);assert.equal(last.stale,false);
  assert.equal(calls.get('2026-01-31'),1);assert.equal(calls.get('2026-02-28'),3);
});

test('player batches beyond the fourth candidate can be reached and team identifiers never impersonate members',async()=>{
  const {runtime}=setup();
  const source=async()=>({players:[1,2,3,4,5].map(key=>({name:'Player Silva',key}))});
  const fetchImpl=async u=>response([fixture(u.searchParams.get('player_key'))]);
  const first=await searchMatches('Silva',{playerSource:source,runtime,fetchImpl,pageSize:250});
  assert.ok(first.nextCursor);assert.equal(first.partial,false);
  const last=await searchMatches('Silva',{playerSource:source,runtime,fetchImpl,pageSize:250,cursor:first.nextCursor});
  assert.equal(last.matches[0].id,'5');assert.equal(last.nextCursor,undefined);
  const pair=async()=>({players:[{name:'Alice Alves',key:'11'},{name:'Beth Braga',key:'22'}]});
  const matches=async()=>response([
    fixture(9,{first_player_key:91,second_player_key:92,first_player_dp1_key:11,first_player_dp2_key:22,
      second_player_dp1_key:33,second_player_dp2_key:44}),
    fixture(10,{first_player_key:93,second_player_key:94,first_player_dp1_key:11,first_player_dp2_key:33,
      second_player_dp1_key:22,second_player_dp2_key:44})
  ]);
  for(const query of ['Alves','Alves vs Braga','Alves Braga']){
    const r=await searchMatches(query,{playerSource:pair,fetchImpl:matches,runtime});
    assert.deepEqual(r.matches.map(x=>x.id),query==='Alves'?['9','10']:['10']);assert.equal(r.partial,false);
  }
});

test('main draw labels, city collisions, doubles and exact tour resolution exclude lookalikes',()=>{
  const rows=[['London',265],['London',266],['Tokyo',265],['Tokyo',266],['Tokyo 2',266],
    ['Halle',265],['Halle',281],['Verizon Tennis Challenge',265],['Finals - Riyadh',266],
    ['Athens (Greece) - Qualification',266],['Lyon (France) - Qualification',265],
    ['Memphis (Usa) - Qualification',266],['Washington',268],['Stuttgart',265],['Stuttgart',266]];
  const index=providerEvents(rows.map(([name,type],i)=>({tournament_key:i+1,tournament_name:name,event_type_key:type})));
  const expect=(q,ids)=>assert.deepEqual(resolveTournaments(q,index).candidates.map(x=>+x.key),ids);
  expect('Queen’s Club',[1,2]);expect('Japan Open',[3]);expect('Pan Pacific',[4]);
  expect('Halle',[6]);expect('WTA Finals',[9]);expect('Athens Open',[10]);
  expect('Lyon',[11]);expect('Memphis',[12]);expect('Washington',[13]);expect('Stuttgart',[14,15]);
});

test('a tournament qualifier works on both sides of a head-to-head and alone with a round',async()=>{
  const {runtime}=setup();
  const roster=async()=>({players:[{name:'Alice Alves',key:'11'},{name:'Beth Braga',key:'22'}]});
  const fetchImpl=async url=>url.searchParams.get('method')==='get_tournaments'?
    response([{tournament_key:2156,tournament_name:'French Open',event_type_key:266}]):
    response([fixture(21,{first_player_key:11,second_player_key:22,tournament_key:2156,tournament_name:'French Open',tournament_round:'Final'}),
      ...(url.searchParams.has('player_key')?[fixture(22,{first_player_key:11,second_player_key:22,tournament_key:555,tournament_name:'Wimbledon'})]:[])]);
  for(const term of ['Alves vs Braga Roland Garros','French Open Alves x Braga','Roland Garros final']){
    const result=await searchMatches(term,{playerSource:roster,runtime,fetchImpl});
    assert.deepEqual(result.matches.map(x=>x.id),['21']);assert.equal(result.partial,false);
  }
});

test('HTTP 200 provider quota and nested incomplete flags are respected before the proxy is upgraded',async()=>{
  const {runtime,tick}=setup();let calls=0;
  const request=()=>runtime.request({method:'get_fixtures'},async()=>{
    calls++;return calls===1?response([{code:429}]):response([],{meta:{complete:false}});
  });
  await assert.rejects(request(),{status:429});await assert.rejects(request(),{status:429});
  assert.equal(calls,1);tick(60000);
  assert.equal((await request()).partial,true);
});
