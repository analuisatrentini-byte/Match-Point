import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createExperienceServer, createFileStore } from '../server.mjs';

const bingo = () => ({schema:1,title:'My season',author:'',size:3,mode:'mixed',player:'',theme:'clay',cells:Array.from({length:9},(_,i)=>({id:`cell-${i}`,text:`Prediction ${i}`,category:'slam',kind:'objective',marked:false})),history:[]});
async function context(t, options={}) {
  const dir=await mkdtemp(path.join(tmpdir(),'matchpoint-experience-'));
  await mkdir(path.join(dir,'bingo')); await mkdir(path.join(dir,'wrapped'));
  await writeFile(path.join(dir,'index.html'),'<!doctype html><html><head><title>Home</title></head><body>Home</body></html>');
  await writeFile(path.join(dir,'bingo/index.html'),'<!doctype html><html><head><meta property="og:title" content="old"><title>Bingo</title></head><body>Bingo</body></html>');
  await writeFile(path.join(dir,'wrapped/index.html'),'<!doctype html><html><head><title>Wrapped</title></head><body>Wrapped</body></html>');
  const filename=path.join(dir,'cards.json'), store=await createFileStore(filename);
  const server=createExperienceServer({store,root:dir,publicBaseURL:'http://localhost:4173',...options});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const base=`http://127.0.0.1:${server.address().port}`;
  t.after(async()=>{ await new Promise(resolve=>server.close(resolve)); await store.close(); await rm(dir,{recursive:true,force:true}); });
  return {base, filename, store};
}
const request = (base,method,route,body,extra={}) => fetch(base+route,{method,headers:{...(body?{'content-type':'application/json'}:{}),...extra},body:body?JSON.stringify(body):undefined});

test('wrapped ranked preferences and followed players round-trip without merging or reordering',async t=>{
 const {base}=await context(t);
 const data={version:1,favorites:[],grandSlams:['Wimbledon','US Open','Australian Open','Roland-Garros'],surfaces:['grass','clay','hard','carpet'],favoriteTournaments:['Rome','Miami'],followedPlayers:['Player One','Player Two']};
 const created=await request(base,'POST','/api/cards',{kind:'wrapped',data});assert.equal(created.status,201);const {id}=await created.json();
 assert.deepEqual((await (await request(base,'GET',`/api/cards/${id}`)).json()).data,data);
 assert.equal((await request(base,'POST','/api/cards',{kind:'wrapped',data:{...data,followedPlayers:['Player One','player one']}})).status,400);
 assert.equal((await request(base,'POST','/api/cards',{kind:'wrapped',data:{...data,favoriteTournaments:Array.from({length:6},(_,i)=>String(i))}})).status,400);
});

test('new aesthetics round-trip while existing locked cards retain their progress',async t=>{
  const {base}=await context(t);
  for(const theme of ['club','clay','grass','hard','diary','ticket','love','editorial','scoreboard','vintage','slam','minimal']){
    const data={...bingo(),theme,phrase:'In tennis we trust.',decorations:false};
    const r=await request(base,'POST','/api/cards',{kind:'bingo',data}); assert.equal(r.status,201,theme);
    const created=await r.json(); const stored=await (await request(base,'GET',`/api/cards/${created.id}`)).json();
    assert.deepEqual(stored.data,data);
  }
  const legacy={...bingo(),theme:'vintage'};
  const c=await (await request(base,'POST','/api/cards',{kind:'bingo',data:legacy,lock:true})).json();
  const auth={authorization:`Bearer ${c.editToken}`}, updated={...legacy,phrase:'',decorations:true,cells:legacy.cells.map((cell,i)=>({...cell,marked:i===0}))};
  assert.equal((await request(base,'PUT',`/api/cards/${c.id}`,{data:updated,version:1},auth)).status,200);
  assert.equal((await request(base,'PUT',`/api/cards/${c.id}`,{data:{...updated,phrase:'Changed'},version:2},auth)).status,409);
  for(const bad of [{phrase:'x'.repeat(121)},{decorations:'yes'}]) assert.equal((await request(base,'POST','/api/cards',{kind:'bingo',data:{...bingo(),...bad}})).status,400);
});

test('share links persist safely, hide owner token, and render a real PNG preview',async t=>{
  const {base,filename}=await context(t);
  const data=bingo(); data.title='<script>alert(1)</script>'; data.author='PRIVATE NAME';
  const response=await request(base,'POST','/api/cards',{kind:'bingo',data}); assert.equal(response.status,201);
  const {id,editToken,url,version}=await response.json();
  assert.match(id,/^[A-Za-z0-9_-]{22}$/); assert.match(editToken,/^[A-Za-z0-9_-]{43}$/); assert.equal(version,1); assert.equal(url,`http://localhost:4173/b/${id}`);
  const disk=await readFile(filename,'utf8'); assert.ok(!disk.includes(editToken),'plaintext edit token must not be stored');
  const publicResponse=await request(base,'GET',`/api/cards/${id}`), publicCard=await publicResponse.json();
  assert.equal(publicCard.data.author,'PRIVATE NAME'); assert.ok(!JSON.stringify(publicCard).includes(editToken)); assert.equal(publicCard.version,1);
  const html=await (await request(base,'GET',`/b/${id}`)).text();
  assert.match(html,/<meta property="og:image" content="http:\/\/localhost:4173\/og\/[^\"]+\?v=brand-20261215-v2"/); assert.doesNotMatch(html,/PRIVATE NAME|<script>alert\(1\)<\/script>/); assert.doesNotMatch(html,/content="old"/);
  assert.equal((await request(base,'HEAD',`/b/${id}`)).status,200);
  const image=await request(base,'GET',`/og/${id}.png`); assert.equal(image.headers.get('content-type'),'image/png');
  const bytes=Buffer.from(await image.arrayBuffer()); assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a'); assert.equal(bytes.readUInt32BE(16),1200); assert.equal(bytes.readUInt32BE(20),630);
  assert.equal((await request(base,'HEAD',`/og/${id}.png`)).status,200);
  const reopened=await createFileStore(filename); assert.equal((await reopened.get(id)).data.title,data.title); await reopened.close();
});

test('locked predictions cannot be edited, but manual progress can; stale writes conflict',async t=>{
  const {base}=await context(t), data=bingo();
  const created=await (await request(base,'POST','/api/cards',{kind:'bingo',data})).json();
  const endpoint=`/api/cards/${created.id}`, auth={authorization:`Bearer ${created.editToken}`};
  assert.equal((await request(base,'PUT',endpoint,{data,version:1})).status,403);
  assert.equal((await request(base,'PUT',endpoint,{data,version:1},{authorization:`Bearer ${'a'.repeat(43)}`})).status,403);
  let r=await request(base,'PUT',endpoint,{data,version:1,lock:true},auth); assert.equal(r.status,200); assert.equal((await r.json()).locked,true);
  const changed=structuredClone(data); changed.cells[0].text='Edited retrospectively';
  assert.equal((await request(base,'PUT',endpoint,{data:changed,version:2},auth)).status,409);
  changed.cells[0].text=data.cells[0].text; changed.cells[0].marked=true; changed.history.push({at:'2027-01-01T10:00:00.000Z',action:'mark',detail:'Manual'});
  r=await request(base,'PUT',endpoint,{data:changed,version:2},auth); assert.equal(r.status,200); assert.equal((await r.json()).version,3);
  const rewritten=structuredClone(changed); rewritten.history[0].detail='Altered after confirmation';
  assert.equal((await request(base,'PUT',endpoint,{data:rewritten,version:3},auth)).status,409);
  const appended=structuredClone(changed); appended.history.push({at:'2027-01-02T10:00:00.000Z',action:'unmark',detail:'Manual'});
  assert.equal((await request(base,'PUT',endpoint,{data:appended,version:3},auth)).status,200);
  assert.equal((await request(base,'PUT',endpoint,{data:changed,version:2},auth)).status,409);
  assert.equal((await request(base,'PUT',endpoint,{data:appended,version:4,lock:false},auth)).status,409);
  const final=await (await request(base,'GET',endpoint)).json(); assert.equal(final.data.cells[0].marked,true); assert.equal(final.data.history[0].action,'mark');
});

test('concurrent updates have a single winner and cannot overwrite each other',async t=>{
  const {base}=await context(t), data=bingo();
  const c=await (await request(base,'POST','/api/cards',{kind:'bingo',data})).json(), auth={authorization:`Bearer ${c.editToken}`};
  const a=structuredClone(data),b=structuredClone(data); a.cells[0].marked=true;b.cells[1].marked=true;
  const r=await Promise.all([request(base,'PUT',`/api/cards/${c.id}`,{data:a,version:1},auth),request(base,'PUT',`/api/cards/${c.id}`,{data:b,version:1},auth)]);
  assert.deepEqual(r.map(x=>x.status).sort(),[200,409]);
});

test('publishing a new card locked is atomic and still allows manual confirmations',async t=>{
  const {base}=await context(t), data=bingo();
  const response=await request(base,'POST','/api/cards',{kind:'bingo',data,lock:true}); assert.equal(response.status,201);
  const c=await response.json(); assert.equal(c.locked,true);
  const auth={authorization:`Bearer ${c.editToken}`}, changed=structuredClone(data);
  changed.cells[0].text='Change after locking';
  assert.equal((await request(base,'PUT',`/api/cards/${c.id}`,{data:changed,version:1},auth)).status,409);
  changed.cells[0].text=data.cells[0].text; changed.cells[0].marked=true;
  assert.equal((await request(base,'PUT',`/api/cards/${c.id}`,{data:changed,version:1},auth)).status,200);
});

test('history can rotate at 100 entries without rewriting earlier confirmations',async t=>{
  const {base}=await context(t), data=bingo();
  data.history=Array.from({length:100},(_,i)=>({at:new Date(Date.UTC(2027,0,1,0,i)).toISOString(),action:'mark',detail:`Entry ${i}`}));
  const c=await (await request(base,'POST','/api/cards',{kind:'bingo',data,lock:true})).json();
  const next=structuredClone(data); next.history=next.history.slice(1); next.history.push({at:'2027-02-01T00:00:00.000Z',action:'mark',detail:'New'});
  const auth={authorization:`Bearer ${c.editToken}`};
  assert.equal((await request(base,'PUT',`/api/cards/${c.id}`,{data:next,version:1},auth)).status,200);
  next.history[0].detail='Forged';
  assert.equal((await request(base,'PUT',`/api/cards/${c.id}`,{data:next,version:2},auth)).status,409);
  const longOffline=structuredClone(data);
  longOffline.history=Array.from({length:100},(_,i)=>({at:new Date(Date.UTC(2028,0,1,0,i)).toISOString(),action:'mark',detail:`New ${i}`}));
  assert.equal((await request(base,'PUT',`/api/cards/${c.id}`,{data:longOffline,version:2},auth)).status,200);
});

test('only the owner can delete either type of published card, including after locking',async t=>{
  const {base,filename}=await context(t);
  for(const entry of [{kind:'bingo',data:bingo(),lock:true},{kind:'wrapped',data:{version:1,favorites:[],watchedEstimate:'',word:'joy'}}]) {
    const c=await (await request(base,'POST','/api/cards',entry)).json(); const url=`/api/cards/${c.id}`;
    assert.equal((await request(base,'DELETE',url)).status,403);
    assert.equal((await request(base,'DELETE',url,undefined,{authorization:`Bearer ${'a'.repeat(43)}`})).status,403);
    assert.equal((await request(base,'DELETE',url,undefined,{authorization:`Bearer ${c.editToken}`})).status,204);
    assert.equal((await request(base,'GET',url)).status,404);
    assert.equal((await request(base,'GET',`/${entry.kind==='bingo'?'b':'w'}/${c.id}`)).status,404);
    const reopened=await createFileStore(filename); assert.equal(await reopened.get(c.id),null); await reopened.close();
  }
});

test('wrapped snapshots are validated and immutable; origins and request sizes are restricted',async t=>{
  const {base}=await context(t);
  const data={version:1,name:'Fan',favorites:[{name:'A Player',tour:'Other'}],watchedEstimate:'12',word:'joy',fanStyle:'loyal'};
  const multiple=await request(base,'POST','/api/cards',{kind:'wrapped',data:{...data,fanStyle:'chaos',fanStyles:['chaos','loyal'],memorableMatch:'Local club final',memorableMatchSource:'custom',emotionalInvestment:'crisis',matchRituals:['lateNight','everyPoint'],tennisAesthetic:'newYork'}});assert.equal(multiple.status,201);
  const multipleCard=await multiple.json();const stored=await (await request(base,'GET',`/api/cards/${multipleCard.id}`)).json();assert.deepEqual(stored.data.fanStyles,['chaos','loyal']);assert.deepEqual(stored.data.matchRituals,['lateNight','everyPoint']);assert.equal(stored.data.memorableMatchSource,'custom');
  assert.match(await (await request(base,'GET',`/w/${multipleCard.id}`)).text(),/The Midnight Match Warrior/);
  assert.equal((await request(base,'POST','/api/cards',{kind:'wrapped',data:{...data,fanStyles:['loyal','invalid']}})).status,400);
  assert.equal((await request(base,'POST','/api/cards',{kind:'wrapped',data:{...data,matchRituals:['draw','lucky','lateNight']}})).status,400);
  const r=await request(base,'POST','/api/cards',{kind:'wrapped',data}); assert.equal(r.status,201);
  const c=await r.json(); const shared=await request(base,'GET',`/w/${c.id}`); assert.equal(shared.status,200);
  assert.match(await shared.text(),/The Loyalist — My 2026 Tennis Wrapped/);
  const loyalImage=Buffer.from(await (await request(base,'GET',`/og/${c.id}.png`)).arrayBuffer());
  const second=await (await request(base,'POST','/api/cards',{kind:'wrapped',data:{...data,fanStyle:'chaos',watchedEstimate:'150'}})).json();
  const obsessiveHTML=await (await request(base,'GET',`/w/${second.id}`)).text();
  assert.match(obsessiveHTML,/The Midnight Match Warrior — My 2026 Tennis Wrapped/);
  const obsessiveImage=Buffer.from(await (await request(base,'GET',`/og/${second.id}.png`)).arrayBuffer());
  assert.notDeepEqual(loyalImage,obsessiveImage,'personalized previews must reflect distinct personalities');
  assert.equal((await request(base,'POST','/api/cards',{kind:'wrapped',data:{...data,watchedEstimate:''}})).status,201);
  assert.equal((await request(base,'POST','/api/cards',{kind:'wrapped',data:{...data,watchedEstimate:'10000'}})).status,400);
  const defaultImage=await request(base,'GET','/og/default.png'); assert.equal(defaultImage.status,200); assert.equal(defaultImage.headers.get('content-type'),'image/png');
  assert.match(await (await request(base,'GET','/')).text(),/content="http:\/\/localhost:4173\/og\/default.png\?v=brand-20261215-v2"/);
  assert.equal((await request(base,'GET','/server.mjs')).status,404);
  assert.equal((await request(base,'PUT',`/api/cards/${c.id}`,{data,version:1},{authorization:`Bearer ${c.editToken}`})).status,405);
  assert.equal((await request(base,'POST','/api/cards',{kind:'wrapped',data},{origin:'https://evil.example'})).status,403);
  assert.equal((await request(base,'POST','/api/cards',{kind:'wrapped',data:{...data,word:'x'.repeat(90000)}})).status,413);
  assert.equal((await request(base,'POST','/api/cards',{kind:'bingo',data:{...bingo(),cells:[]}})).status,400);
  assert.equal((await request(base,'GET','/api/cards/bad-id')).status,404);
});

test('dynamic requests are rate limited without blocking static pages behind a shared proxy',async t=>{
  const {base}=await context(t,{limit:2});
  for(let i=0;i<5;i++) assert.equal((await request(base,'GET','/wrapped/')).status,200);
  assert.equal((await request(base,'GET','/api/cards/bad-id')).status,404);
  assert.equal((await request(base,'GET','/api/cards/bad-id')).status,404);
  const limited=await request(base,'GET','/api/cards/bad-id'); assert.equal(limited.status,429); assert.equal(limited.headers.get('retry-after'),'60');
  assert.equal((await request(base,'GET','/wrapped/')).status,200);
});
