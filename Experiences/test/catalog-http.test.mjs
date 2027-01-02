import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createExperienceServer, createFileStore } from '../server.mjs';

const players='/api/catalog/players';
const matches='/api/catalog/matches?q=Silva';
const ranking={
  ATP:{player_name:'Alex Silva',player_key:'11'},
  WTA:{player_name:'María Pérez',player_key:'22'}
};

// Only the upstream provider is synthetic. Every visitor uses a real HTTP
// connection to an ephemeral loopback server and the file-backed adapter.
function provider({count=1,gate,limited=false}={}) {
  const calls=[];
  async function catalogFetch(url) {
    const params=url.searchParams,method=params.get('method');
    if(method==='get_standings') {
      const tour=params.get('event_type');
      calls.push('ranking:'+tour);
      await gate;
      return Response.json({result:[ranking[tour]]});
    }
    if(method!=='get_fixtures')throw Error('Unexpected method '+method);
    const key=params.get('player_key');
    calls.push('player:'+key);
    if(limited)return new Response(null,{status:429,headers:{'Retry-After':'75'}});
    const player=Object.values(ranking).find(p=>p.player_key===key);
    return Response.json({result:Array.from({length:count},(_,i)=>({
      event_date:'2026-01-02',event_key:String(i+1),event_status:'Finished',
      first_player_key:key,event_first_player:player.player_name,event_second_player:'Opponent '+(i+1),
      tournament_name:'Test Open'
    }))});
  }
  return {calls,catalogFetch};
}

async function localServer(t,catalogFetch,options={}) {
  const root=await mkdtemp(path.join(tmpdir(),'matchtime-catalog-http-'));
  const filename=path.join(root,'cards.json');
  let store,server,origin;
  async function stop() {
    if(server?.listening)await new Promise(resolve=>server.close(resolve));
    await store?.close();
  }
  t.after(async()=>{await stop();await rm(root,{recursive:true,force:true})});
  async function start(upstream) {
    await stop();
    store=await createFileStore(filename);
    server=createExperienceServer({root,store,publicBaseURL:'http://localhost',catalogFetch:upstream,...options});
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    origin='http://127.0.0.1:'+server.address().port;
  }
  await start(catalogFetch);
  async function get(route) {
    const response=await fetch(origin+route,{signal:AbortSignal.timeout(5000)});
    return {status:response.status,headers:response.headers,body:await response.json()};
  }
  return {get,restart:start,root,filename};
}

test('HTTP concurrent visitors share rankings across both endpoints and fixtures across queries',async t=>{
  const mock=provider();
  const {get}=await localServer(t,mock.catalogFetch);
  const routes=[players,matches,matches.replace('Silva','Alex%20Silva'),matches.replace('Silva','Perez')];
  const visits=await Promise.all(Array.from({length:24},(_,i)=>get(routes[i%routes.length])));
  for(const [i,{status,body,headers}] of visits.entries()) {
    assert.equal(status,200);
    assert.equal(headers.get('cache-control'),'no-store');
    assert.equal(body.partial,false);
    assert.equal(body.stale,false);
    if(i%4===0)assert.deepEqual(body.players.map(p=>p.tour),['ATP','WTA']);
    else {
      assert.equal(body.matches.length,1);
      assert.match(body.matches[0].name,i%4===3?/María Pérez/:/Alex Silva/);
    }
  }
  assert.deepEqual(mock.calls.sort(),['player:11','player:22','ranking:ATP','ranking:WTA']);
});

test('HTTP 202 lets slow requests finish once despite concurrent polls from other visitors',async t=>{
  let release;
  const gate=new Promise(resolve=>{release=resolve});
  const mock=provider({gate});
  const {get}=await localServer(t,mock.catalogFetch,{catalogWaitMs:100});
  try {
    for(let round=0;round<2;round++){
      const batch=await Promise.all([get(players),get(matches),get(matches)]);
      for(const [index,{status,headers,body}] of batch.entries()){
        assert.equal(status,202);
        assert.equal(body.refreshing,true);
        assert.deepEqual(index===0?body.players:body.matches,[]);
        assert.ok(body.retryAfterMs>0);
        assert.equal(Number(headers.get('retry-after')),Math.ceil(body.retryAfterMs/1000));
      }
    }
    assert.deepEqual(mock.calls.slice().sort(),['ranking:ATP','ranking:WTA']);
  } finally { release(); }
  // The HTTP contract permits 202 until the shared refresh finishes. Releasing
  // the provider promise does not mean its cache write and downstream fixture
  // request have completed, especially while other suites use the CI runner.
  // Require eventual 200 within a bounded deadline and validate every
  // intermediate response; never silently accept a perpetual refresh.
  async function waitForResult(route) {
    const deadline=performance.now()+5000;
    do {
      const response=await get(route);
      if(response.status===200) return response;
      assert.equal(response.status,202);
      assert.equal(response.body.refreshing,true);
      assert.ok(response.body.retryAfterMs>0);
      assert.equal(Number(response.headers.get('retry-after')),Math.ceil(response.body.retryAfterMs/1000));
      await new Promise(resolve=>setTimeout(resolve,25));
    } while(performance.now()<deadline);
    assert.fail('Catalog never completed after the provider gate was released');
  }
  const [roster,results]=await Promise.all([waitForResult(players),waitForResult(matches)]);
  assert.equal(roster.status,200);assert.equal(roster.body.players.length,2);
  assert.equal(results.status,200);assert.equal(results.body.matches.length,1);
  assert.equal(results.body.partial,false);
  assert.deepEqual(mock.calls.sort(),['player:11','ranking:ATP','ranking:WTA']);
});

test('HTTP pagination traverses over 500 matches exactly once and rejects a cursor for another search',async t=>{
  const mock=provider({count:517});
  const {get}=await localServer(t,mock.catalogFetch);
  const first=await get(matches);
  assert.equal(first.status,200);assert.equal(first.body.matches.length,250);
  assert.equal(first.body.partial,false);assert.ok(first.body.nextCursor);
  const cursor='&cursor='+encodeURIComponent(first.body.nextCursor);
  const wrong=await get(matches.replace('Silva','Perez')+cursor);
  assert.equal(wrong.status,400);assert.equal(wrong.body.retryable,false);
  const second=await get(matches+cursor);
  assert.equal(second.status,200);assert.equal(second.body.matches.length,250);
  assert.equal(second.body.partial,false);assert.ok(second.body.nextCursor);
  const third=await get(matches+'&cursor='+encodeURIComponent(second.body.nextCursor));
  assert.equal(third.status,200);assert.equal(third.body.matches.length,17);
  assert.equal(third.body.partial,false);assert.equal(third.body.nextCursor,undefined);
  const ids=[first,second,third].flatMap(page=>page.body.matches.map(row=>Number(row.id)));
  assert.deepEqual(ids.sort((a,b)=>a-b),Array.from({length:517},(_,i)=>i+1));
  assert.deepEqual(mock.calls.sort(),['player:11','ranking:ATP','ranking:WTA']);
});

test('a fresh server reads both catalogs offline and never serves private files as static content',async t=>{
  const mock=provider({count:3});
  const {get,root,restart,filename}=await localServer(t,mock.catalogFetch);
  const first=await Promise.all([get(players),get(matches)]);
  assert.equal(first[0].body.players.length,2);assert.equal(first[1].body.matches.length,3);
  const files=await readdir(filename+'.catalog');
  assert.equal(files.length,3);
  await writeFile(filename,JSON.stringify({private:{tokenHash:'private-card-data'}}));
  await writeFile(path.join(root,'catalog-cache.sql'),'private-schema');
  await mkdir(path.join(root,'shared'));
  await writeFile(path.join(root,'shared/tournaments-2026.json'),'[]');
  let calls=0;
  await restart(async()=>{calls++;throw Error('offline')});
  const restored=await Promise.all([get(players),get(matches)]);
  assert.deepEqual(restored.map(r=>r.status),[200,200]);
  assert.deepEqual(restored.map(r=>r.body),first.map(r=>r.body));
  assert.equal(calls,0);
  for(const route of ['/cards.json','/catalog-cache.sql',...files.map(file=>'/cards.json.catalog/'+file)]) {
    const res=await get(route);
    assert.equal(res.status,404,route);assert.deepEqual(res.body,{error:'Not found'});
  }
  assert.equal((await get('/shared/tournaments-2026.json')).status,200);
});

test('a provider 429 propagates a cooldown and blocks new upstream calls while cached rankings remain readable',async t=>{
  const mock=provider({limited:true});
  const {get}=await localServer(t,mock.catalogFetch);
  const blocked=await get(matches);
  assert.equal(blocked.status,429);assert.equal(blocked.body.retryable,true);
  assert.equal(blocked.headers.get('retry-after'),'75');
  assert.equal(blocked.body.retryAfterMs,75000);
  const [other,roster]=await Promise.all([get(matches.replace('Silva','Perez')),get(players)]);
  assert.equal(other.status,429);assert.ok(other.body.retryAfterMs>0);
  assert.equal(Number(other.headers.get('retry-after')),Math.ceil(other.body.retryAfterMs/1000));
  assert.equal(roster.status,200);assert.equal(roster.body.players.length,2);
  assert.deepEqual(mock.calls.sort(),['player:11','ranking:ATP','ranking:WTA']);
});

