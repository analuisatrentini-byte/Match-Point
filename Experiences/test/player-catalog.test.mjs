import test from 'node:test';
import assert from 'node:assert/strict';
import { rankedPlayerCatalog } from '../player-catalog.mjs';

test('player catalog reads only the two configured ranking endpoints and preserves tours', async () => {
 const original=globalThis.fetch, calls=[];
 globalThis.fetch=async url=>{calls.push(url);const tour=url.searchParams.get('event_type');return {ok:true,json:async()=>({result:[{player_name:tour==='ATP'?'A Player':'B Player'},{player:'C '+tour}]})}};
 try{
  const value=await rankedPlayerCatalog();
  assert.deepEqual(value.players,[{name:'A Player',tour:'ATP'},{name:'C ATP',tour:'ATP'},{name:'B Player',tour:'WTA'},{name:'C WTA',tour:'WTA'}]);
  assert.equal(value.partial,false);assert.equal(calls.length,2);
  assert.ok(calls.every(url=>url.origin==='https://match-point-rr8b.onrender.com'&&url.pathname==='/tennis'&&url.searchParams.get('method')==='get_standings'));
  await rankedPlayerCatalog();assert.equal(calls.length,2);
 }finally{globalThis.fetch=original;}
});

test('stale upstream rankings are marked as stale, including mixed fresh and stale circuits',async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async url=>({ok:true,headers:{get:()=>url.searchParams.get('event_type')==='ATP'?'STALE':'HIT'},json:async()=>({result:[{player_name:'Player '+url.searchParams.get('event_type'),player_key:'1'}]})});
 try{const isolated=await import('../player-catalog.mjs?test=stale');const result=await isolated.rankedPlayerCatalog();assert.equal(result.stale,true);assert.equal(result.players.length,2);}
 finally{globalThis.fetch=original;}
});

test('an upstream error encoded in HTTP 200 cannot make a missing tour look complete',async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async url=>({ok:true,json:async()=>url.searchParams.get('event_type')==='ATP'?{result:[{player_name:'ATP Player',player_key:'1'}]}:{error:'1',result:[{cod:1006,msg:'Payment required'}]}});
 try{const isolated=await import('../player-catalog.mjs?test=payment');const result=await isolated.rankedPlayerCatalog();assert.equal(result.partial,true);assert.deepEqual(result.players,[{name:'ATP Player',tour:'ATP',key:'1'}]);}
 finally{globalThis.fetch=original;}
});
