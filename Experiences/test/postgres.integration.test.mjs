import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createExperienceServer, createPostgresStore } from '../server.mjs';

// This test performs real writes. It accepts only a loopback connection to an
// explicitly supplied disposable database with schema.sql already applied.
const databaseURL=process.env.MATCH_POINT_TEST_DATABASE_URL;
const bingo=()=>({schema:1,title:'PostgreSQL integration test',author:'',size:3,mode:'mixed',player:'',theme:'clay',cells:Array.from({length:9},(_,i)=>({id:`cell-${i}`,text:`Prediction ${i}`,category:'slam',kind:'objective',marked:false})),history:[]});
const request=(base,method,path,body,token)=>fetch(base+path,{method,headers:{...(body?{'content-type':'application/json'}:{}),...(token?{authorization:`Bearer ${token}`}:{})},body:body?JSON.stringify(body):undefined});

test('PostgreSQL adapter preserves data, rejects conflicts and protects locked cards',{skip:!databaseURL},async t=>{
  const parsed=new URL(databaseURL);
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(parsed.hostname),'The integration test accepts a disposable loopback database only');
  const store=await createPostgresStore(databaseURL);
  const server=createExperienceServer({store,publicBaseURL:'http://localhost:4173'});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base=`http://127.0.0.1:${server.address().port}`, created=[];
  t.after(async()=>{for(const c of created)await store.delete(c.id,c.editToken).catch(()=>{});await new Promise(resolve=>server.close(resolve));await store.close();});
  const data=bingo(), response=await request(base,'POST','/api/cards',{kind:'bingo',data});assert.equal(response.status,201);
  const card=await response.json();created.push(card);const path=`/api/cards/${card.id}`;
  const first=await (await request(base,'GET',path)).json();assert.deepEqual(first.data,data);assert.equal(first.version,1);
  assert.equal((await request(base,'PUT',path,{data,version:1})).status,403);
  const a=structuredClone(data),b=structuredClone(data);a.cells[0].marked=true;b.cells[1].marked=true;
  const writes=await Promise.all([request(base,'PUT',path,{data:a,version:1},card.editToken),request(base,'PUT',path,{data:b,version:1},card.editToken)]);
  assert.deepEqual(writes.map(r=>r.status).sort(),[200,409]);
  const current=await (await request(base,'GET',path)).json();assert.equal(current.version,2);assert.equal(current.data.cells.filter(c=>c.marked).length,1);
  assert.equal((await request(base,'PUT',path,{data:current.data,version:2,lock:true},card.editToken)).status,200);
  const tampered=structuredClone(current.data);tampered.cells[0].text='Retroactive edit';
  assert.equal((await request(base,'PUT',path,{data:tampered,version:3},card.editToken)).status,409);
  assert.equal((await request(base,'DELETE',path,undefined,'incorrect')).status,403);
  const another=await createPostgresStore(databaseURL);try{const saved=await another.get(card.id);assert.equal(saved.version,3);assert.equal(saved.locked,true);assert.equal(saved.data.cells.filter(c=>c.marked).length,1)}finally{await another.close()}
  assert.equal((await request(base,'DELETE',path,undefined,card.editToken)).status,204);created.pop();assert.equal((await request(base,'GET',path)).status,404);
});
