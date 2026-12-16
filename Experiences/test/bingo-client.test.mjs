import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

// Exercise the actual browser module with an isolated DOM and storage. The
// public HTTP/authorization protocol is covered separately by server tests.
const source=(await readFile(new URL('../bingo/bingo.js',import.meta.url),'utf8')).replace(/^import\s+\{\s*drawBingoArt\s*\}\s+from\s+[^;]+;\s*/,'').replace(/^import\s+\{\s*renderBingoPreview\s*\}\s+from\s+[^;]+;\s*/m,'');
const drawBingoArt=()=>{};
function harness({path='/bingo/',draft=null,token=null,remote=null,hash='',storageBlocked=false,failTokenWrite=false,initialStore=null}={}) {
  const listeners={}; const store=new Map(initialStore || []); const focused=[];
  if(draft) store.set('matchpoint.bingo.2027.v1',JSON.stringify(draft));
  if(token) store.set('matchpoint.bingo.editor.card123',token);
  const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>{if(storageBlocked || (failTokenWrite && k==='matchpoint.bingo.editor.card123'))throw Error('storage unavailable');store.set(k,String(v));},removeItem:k=>store.delete(k)};
  const app={innerHTML:'',addEventListener:(type,fn)=>{listeners[type]=fn;}};
  const toast={textContent:'',classList:{add(){},remove(){}}};
  const lang={addEventListener(){}};
  const document={documentElement:{lang:''},querySelectorAll:()=>[],querySelector:s=>s.startsWith('[data-action="select"]')?{focus:()=>focused.push(s)}:({'#app':app,'#toast':toast,'#lang':lang}[s]??null)};
  const requests=[],revocations=[]; class TestURL extends URL {static revokeObjectURL(v){revocations.push(v)}}
  const location={pathname:path,origin:'https://example.test',hash};
  const context=vm.createContext({drawBingoArt,document,localStorage:storage,sessionStorage:storage,location,
    window:{scrollTo(){}},history:{replaceState(_a,_b,p){const u=new URL(p,'https://example.test');location.pathname=u.pathname;location.hash=u.hash;}},
    navigator:{onLine:true},confirm:()=>true,URL:TestURL,URLSearchParams,Date,Intl,JSON,Math,Set,Object,
    crypto:{randomUUID:(()=>{let n=0;return()=>`test-cell-${++n}`;})()},
    setTimeout:()=>0,clearTimeout(){},fetch:async(url,options={})=>{requests.push({url,options});
      if(options.method==='POST') return {ok:true,status:201,json:async()=>({id:'card123',editToken:'token',locked:JSON.parse(options.body).lock===true,version:1})};
      if(options.method==='PUT') return {ok:true,status:200,json:async()=>({version:2,locked:!!JSON.parse(options.body).lock})};
      if(options.method==='DELETE') return {ok:true,status:200,json:async()=>({})};
      return {ok:!!remote,status:remote?200:404,json:async()=>remote};
    }});
  vm.runInContext(`${source}\n;globalThis.__bingoTest={get:()=>({state,cardId,version,editToken,locked,readOnly,dirty}),set:(v)=>{state=v;started=true;},setMode:(m,p,n)=>{state.mode=m;state.player=p;state.size=n;},setExport:()=>{exportURL="blob:stale";exportFilename="old.png";},exportMarkup:exportLinkMarkup,makeBoard,savePublic,saveDraft};`,context);
  async function click(action,extra={}) { const node={disabled:false,dataset:{action,...extra}};await listeners.click({target:{closest:()=>node}}); }
  return {context,api:context.__bingoTest,app,toast,store,requests,revocations,click,location,focused,input:(id,value)=>listeners.input({target:{id,value}}),change:(id,checked)=>listeners.change({target:{id,checked,value:checked}})};
}

test('player cards give the selected player a majority at both grid sizes',()=>{
  const h=harness();h.api.set(vm.runInContext('newState()',h.context));
  for(const size of [3,5]){h.api.setMode('player','Iga Świątek',size);const cells=h.api.makeBoard();assert.equal(cells.length,size*size);assert.ok(cells.filter(c=>c.category==='player'&&c.text.includes('Iga Świątek')).length>=Math.ceil(size*size*.6));assert.equal(new Set(cells.map(c=>c.text)).size,cells.length);}
});

test('club and grass generate distinctive bilingual suggestions without replacing saved choices on theme change',async()=>{
  const h=harness(); await h.click('start');
  const before=JSON.stringify(h.api.get().state.cells);
  await h.click('theme',{value:'grass'});
  assert.equal(JSON.stringify(h.api.get().state.cells),before);
  const grass=h.api.makeBoard().map(c=>c.text);
  assert.ok(grass.some(s=>/Wimbledon|grass.court/i.test(s)));
  assert.ok(!grass.some(s=>s==='I play tennis with a friend'));
  vm.runInContext("language='pt'",h.context);
  const pt=h.api.makeBoard().map(c=>c.text);
  assert.ok(pt.some(s=>/grama|Wimbledon/.test(s)));
  await h.click('theme',{value:'club'});
  const club=h.api.makeBoard().map(c=>c.text);
  assert.ok(club.some(s=>/quadra de tênis favorita|pessoa amiga/.test(s)));
  assert.ok(!club.some(s=>/temporada de grama/.test(s)));
});

test('Bingo works without a player-name field and preserves the five selectable aesthetics',async()=>{
  const h=harness();await h.click('start');
  assert.doesNotMatch(h.app.innerHTML,/id="b-player"|Player name|Nome do jogador/);
  for(const key of ['club','clay','grass','hard','scoreboard'])assert.match(h.app.innerHTML,new RegExp(`data-action="theme" data-value="${key}"`));
  for(const key of ['diary','ticket','love','editorial'])assert.doesNotMatch(h.app.innerHTML,new RegExp(`data-action="theme" data-value="${key}"`));
  assert.match(h.app.innerHTML,/<div class="bingo-surprise"><button[^>]*data-action="replace"/);
  h.api.setMode('player','',3);await h.click('random');
  const {state}=h.api.get();assert.equal(state.cells.length,9);assert.ok(state.cells.some(c=>c.text.includes('Your favourite player')));assert.doesNotMatch(h.toast.textContent,/player name/i);
  await h.api.savePublic();assert.ok(h.requests.some(r=>r.options.method==='POST'));
});

test('undo preserves confirmations in append-only history',async()=>{
  const h=harness();await h.click('start');await h.click('mark');await h.click('undo');
  const {state}=h.api.get();assert.equal(state.cells[0].marked,false);assert.deepEqual(Array.from(state.history,x=>x.action),['Manually confirmed','Undid change']);
});

test('reload keeps unsent edits and their base version when remote changed',async()=>{
  const seed=harness();await seed.click('start');const local=JSON.parse(JSON.stringify(seed.api.get().state));local.title='My unsent edits';
  const remote=JSON.parse(JSON.stringify(local));remote.title='Other device';
  const h=harness({path:'/b/card123',token:'token',draft:{data:local,cardId:'card123',version:1,locked:false,dirty:true},remote:{kind:'bingo',data:remote,version:2,locked:false}});
  await new Promise(resolve=>setImmediate(resolve));const current=h.api.get();assert.equal(current.state.title,'My unsent edits');assert.equal(current.version,1);assert.equal(current.dirty,true);assert.match(h.toast.textContent,/changed elsewhere/);
});

test('locking a new card is atomic in the create request',async()=>{
  const h=harness();await h.click('start');await h.api.savePublic(true);const request=h.requests.find(r=>r.options.method==='POST');assert.equal(JSON.parse(request.options.body).lock,true);assert.equal(h.api.get().locked,true);
});

test('deleting a public link preserves the local draft',async()=>{
  const h=harness();await h.click('start');await h.api.savePublic();const title=h.api.get().state.title;await h.click('delete-public');assert.equal(h.api.get().cardId,null);assert.equal(h.api.get().state.title,title);assert.ok(h.requests.some(r=>r.options.method==='DELETE'));assert.ok(h.store.has('matchpoint.bingo.2027.v1.draft'));
});


test('publication is blocked if browser cannot store an editing key',async()=>{
  const h=harness({storageBlocked:true});await h.click('start');await h.api.savePublic();
  assert.equal(h.requests.some(r=>r.options.method==='POST'),false);assert.match(h.toast.textContent,/Enable browser storage/);
});

test('a failed token write after publication retains a private recovery link',async()=>{
  const h=harness({failTokenWrite:true});await h.click('start');await h.api.savePublic();
  assert.equal(h.api.get().cardId,'card123');assert.equal(h.location.hash,'#edit=token');assert.match(h.app.innerHTML,/Copy the private editing link/);
});

test('opening a private link never discards its token when storage fails',async()=>{
  const seed=harness();await seed.click('start');const data=JSON.parse(JSON.stringify(seed.api.get().state));
  const h=harness({path:'/b/card123',hash:'#edit=token',storageBlocked:true,remote:{kind:'bingo',data,version:1,locked:false}});
  await new Promise(resolve=>setImmediate(resolve));assert.equal(h.location.hash,'#edit=token');assert.equal(h.api.get().editToken,'token');assert.equal(h.api.get().readOnly,false);assert.match(h.app.innerHTML,/Copy the private editing link/);
});

test('card squares expose button selection semantics and retain keyboard focus',async()=>{
  const h=harness();await h.click('start');assert.match(h.app.innerHTML,/role="group" aria-label="Tennis bingo card"/);assert.doesNotMatch(h.app.innerHTML,/role="gridcell"|aria-selected=/);assert.match(h.app.innerHTML,/aria-pressed="true"[^>]*data-index="0"/);await h.click('select',{index:'2'});assert.match(h.app.innerHTML,/aria-pressed="true"[^>]*data-index="2"/);assert.equal(h.focused.at(-1),'[data-action="select"][data-index="2"]');
});

test('opening another owned card preserves a legacy unsent draft by card ID',async()=>{
  const seed=harness();await seed.click('start');const ownA=JSON.parse(JSON.stringify(seed.api.get().state));ownA.title='Unsent card A';
  const other=JSON.parse(JSON.stringify(ownA));other.title='Card B from server';
  const legacy={data:ownA,cardId:'cardA',version:1,locked:false,dirty:true};
  const stored=new Map([['matchpoint.bingo.2027.v1',JSON.stringify(legacy)],['matchpoint.bingo.editor.cardA','tokenA'],['matchpoint.bingo.editor.cardB','tokenB']]);
  const b=harness({path:'/b/cardB',initialStore:stored,remote:{kind:'bingo',data:other,version:3,locked:false}});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(b.api.get().state.title,'Card B from server');assert.equal(JSON.parse(b.store.get('matchpoint.bingo.2027.v1.card.cardA')).data.title,'Unsent card A');
  const a=harness({path:'/b/cardA',initialStore:b.store,remote:{kind:'bingo',data:other,version:2,locked:false}});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(a.api.get().state.title,'Unsent card A');assert.equal(a.api.get().version,1);assert.equal(a.api.get().dirty,true);assert.match(a.toast.textContent,/changed elsewhere/);
});

test('opening a public card does not overwrite a standalone draft or its resume pointer',async()=>{
  const own=harness();await own.click('start');own.api.get().state.title='Local draft';own.api.saveDraft();
  const other=JSON.parse(JSON.stringify(own.api.get().state));other.title='Shared card';
  const viewer=harness({path:'/b/public123',initialStore:own.store,remote:{kind:'bingo',data:other,version:1,locked:false}});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(viewer.api.get().readOnly,true);assert.equal(viewer.api.get().state.title,'Shared card');
  const home=harness({initialStore:viewer.store});await home.click('resume');assert.equal(home.api.get().state.title,'Local draft');assert.equal(home.api.get().cardId,null);
});

test('an owned card does not replace a separate unpublished draft',async()=>{
  const own=harness();await own.click('start');own.api.get().state.title='Unpublished card';own.api.saveDraft();
  const remote=JSON.parse(JSON.stringify(own.api.get().state));remote.title='Published card';
  own.store.set('matchpoint.bingo.editor.cardB','tokenB');
  const b=harness({path:'/b/cardB',initialStore:own.store,remote:{kind:'bingo',data:remote,version:1,locked:false}});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(JSON.parse(b.store.get('matchpoint.bingo.2027.v1.draft')).data.title,'Unpublished card');
  assert.equal(JSON.parse(b.store.get('matchpoint.bingo.2027.v1.card.cardB')).data.title,'Published card');
  const home=harness({initialStore:b.store});assert.match(home.app.innerHTML,/Continue unpublished card/);await home.click('resume-standalone');assert.equal(home.api.get().state.title,'Unpublished card');assert.equal(home.api.get().cardId,null);
});

test('Bingo preview includes clickable app and official social signature',async()=>{
  const h=harness();await h.click('start');
  assert.match(h.app.innerHTML,/bingo-card-signature/);
  assert.match(h.app.innerHTML,/https:\/\/apps\.apple\.com\/br\/app\/match-time\/id6821471967/);
  assert.match(h.app.innerHTML,/https:\/\/x\.com\/appmatchtime/);
  assert.match(h.app.innerHTML,/DOWNLOAD MATCH TIME/);
  assert.match(h.app.innerHTML,/@appmatchtime/);
});

test('changing aesthetics preserves predictions, confirmations and personalisation',async()=>{
  const h=harness();await h.click('start');
  const original=h.api.get().state;original.title='My season';original.author='Ana';original.phrase='In tennis we trust.';original.decorations=false;original.cells[0].marked=true;
  const cells=JSON.stringify(original.cells);
  for(const theme of ['club','clay','grass','hard','diary','ticket','love','editorial','scoreboard']){
    await h.click('theme',{value:theme});const current=h.api.get().state;
    assert.equal(current.theme,theme);assert.equal(JSON.stringify(current.cells),cells);assert.equal(current.title,'My season');assert.equal(current.author,'Ana');assert.equal(current.phrase,'In tennis we trust.');assert.equal(current.decorations,false);
    assert.ok(h.app.innerHTML.includes(`theme-${theme}`));
  }
  const resumed=harness({initialStore:h.store});await resumed.click('resume');const current=resumed.api.get().state;
  assert.equal(current.theme,'scoreboard');assert.equal(current.phrase,'In tennis we trust.');assert.equal(current.decorations,false);assert.equal(JSON.stringify(current.cells),cells);
});

test('phrase and decoration controls update the card and survive a reload',async()=>{
  const h=harness();await h.click('start');
  h.input('b-phrase','Delusional until proven right.');h.change('b-decorations',false);h.input('b-center','A favourite wins a title');
  const s=h.api.get().state;assert.equal(s.phrase,'Delusional until proven right.');assert.equal(s.decorations,false);assert.equal(s.cells[4].text,'A favourite wins a title');
  const resumed=harness({initialStore:h.store});await resumed.click('resume');const loaded=resumed.api.get().state;
  assert.equal(loaded.phrase,s.phrase);assert.equal(loaded.decorations,false);assert.equal(loaded.cells[4].text,s.cells[4].text);
});

test('changing theme revokes stale exported image before rendering a new card',async()=>{
 const h=harness();await h.click('start');h.api.setExport();assert.match(h.api.exportMarkup(),/blob:stale/);await h.click('theme',{value:'clay'});assert.deepEqual(h.revocations,['blob:stale']);assert.doesNotMatch(h.api.exportMarkup(),/blob:stale/);
});

test('starting a new unpublished card preserves and reopens the previous card with its confirmations',async()=>{
 const h=harness();await h.click('start');await h.click('mark');const old=h.api.get().state;const title=old.title;const first=old.cells[0].text;
 await h.click('start');const keys=JSON.parse(h.store.get('matchpoint.bingo.2027.v1.archived'));assert.equal(keys.length,1);assert.equal(JSON.parse(h.store.get(keys[0])).data.cells[0].marked,true);
 await h.click('resume-saved',{value:keys[0]});const restored=h.api.get().state;assert.equal(restored.title,title);assert.equal(restored.cells[0].text,first);assert.equal(restored.cells[0].marked,true);
});

test('library cannot place the same prediction in two squares',async()=>{
 const h=harness();await h.click('start');const entry=vm.runInContext('entries[0]',h.context);await h.click('library',{value:entry.id});await h.click('select',{index:'1'});const before=h.api.get().state.cells[1].text;await h.click('library',{value:entry.id});assert.equal(h.api.get().state.cells[1].text,before);assert.match(h.toast.textContent,/already on your card/);
});

test('separate club and grass drafts survive reload with their own progress',async()=>{
 const h=harness();await h.click('start');await h.click('mark');const club=h.api.get().state.cells[0].text;await h.click('start');await h.click('theme',{value:'grass'});await h.click('select',{index:'2'});await h.click('mark');const grass=h.api.get().state.cells[2].text;
 const reloaded=harness({initialStore:h.store});await reloaded.click('resume');assert.equal(reloaded.api.get().state.theme,'grass');assert.equal(reloaded.api.get().state.cells[2].text,grass);assert.equal(reloaded.api.get().state.cells[2].marked,true);
 const keys=JSON.parse(reloaded.store.get('matchpoint.bingo.2027.v1.archived'));await reloaded.click('resume-saved',{value:keys[0]});assert.equal(reloaded.api.get().state.theme,'club');assert.equal(reloaded.api.get().state.cells[0].text,club);assert.equal(reloaded.api.get().state.cells[0].marked,true);
});

test('Portuguese mode labels and activity are localized',async()=>{
 const h=harness();vm.runInContext("language='pt'",h.context);await h.click('start');await h.click('mark');assert.match(h.app.innerHTML,/Tênis misto/);assert.match(h.app.innerHTML,/Jogador específico/);assert.match(h.app.innerHTML,/Confirmada manualmente/);
});

test('all card types and aesthetics generate filled grids without repeated predictions',async()=>{
 const h=harness();await h.click('start');
 for(const theme of ['club','clay','grass','hard','scoreboard'])for(const mode of ['mixed','atp','wta','player','slam','custom'])for(const size of [3,4,5]){
  vm.runInContext(`state.theme=${JSON.stringify(theme)}`,h.context);h.api.setMode(mode,'Iga Świątek',size);
  const cells=h.api.makeBoard();assert.equal(cells.length,size*size,`${theme}/${mode}/${size}`);assert.ok(cells.every(c=>c.text.trim()),`${theme}/${mode}/${size}`);assert.equal(new Set(cells.map(c=>c.text.toLocaleLowerCase())).size,cells.length,`${theme}/${mode}/${size}`);
 }
});

test('complete rows, columns and both diagonals are counted for each grid size',async()=>{
 const h=harness();await h.click('start');
 for(const n of [3,4,5]){h.api.setMode('mixed','',n);vm.runInContext('state.cells=makeBoard()',h.context);assert.equal(vm.runInContext('linesComplete()',h.context),0);vm.runInContext('state.cells.forEach(c=>c.marked=true)',h.context);assert.equal(vm.runInContext('linesComplete()',h.context),2*n+2);vm.runInContext('state.cells[0].marked=false',h.context);assert.equal(vm.runInContext('linesComplete()',h.context),2*n-1);}
});

test('the single PNG selector changes the artwork without changing the draft or resetting on edits',async()=>{
  const h=harness();
  await h.click('start');
  await h.click('theme',{value:'grass'});
  h.input('b-title','Vitórias de 2027');
  h.input('b-phrase','Um ano de tênis');
  await h.click('mark');
  const state=JSON.stringify(h.api.get()),draft=Array.from(h.store);
  const preview=()=>vm.runInContext('previewHTML()',h.context);
  assert.equal((h.app.innerHTML.match(/id="b-format"/g)||[]).length,1);
  assert.doesNotMatch(preview(),/grass-fan-note|not affiliated with Wimbledon|sem associação oficial/);
  h.api.setExport();
  for(const [format,w,hgt] of [['feed',1080,1350],['square',1080,1080],['story',1080,1920],['wide',1600,900]]){
    h.change('b-format',format);
    const html=preview();
    assert.ok(html.includes(`aspect-ratio:${w}/${hgt}`));
    assert.ok(html.includes(`data-format="${format}" data-theme="grass" style="width:${w}px;height:${hgt}px"`));
    assert.match(html,/bingo-cell is-done/);
    assert.match(html,/Vitórias de 2027/);
    assert.match(html,/Um ano de tênis/);
    assert.equal(JSON.stringify(h.api.get()),state);
    assert.deepEqual(Array.from(h.store),draft);
  }
  assert.deepEqual(h.revocations,['blob:stale']);
  await h.click('theme',{value:'clay'});
  assert.match(h.app.innerHTML,/value="wide" selected/);
  assert.match(h.app.innerHTML,/data-format="wide" data-theme="clay"/);
  await h.click('undo');
  assert.match(h.app.innerHTML,/data-format="wide" data-theme="grass"/);
});

test('viewers and locked cards can change PNG format without editing the card',async()=>{
  for(const flag of ['readOnly','locked']){
    const h=harness();await h.click('start');
    vm.runInContext(flag+'=true',h.context);
    const before=JSON.stringify(h.api.get());
    h.input('b-format','feed');
    h.change('b-format','feed');
    assert.match(vm.runInContext('previewHTML()',h.context),/data-format="feed"/);
    assert.equal(JSON.stringify(h.api.get()),before);
  }
});

test('undoing a larger grid retains a valid square for subsequent edits and marks',async()=>{
  const h=harness();
  await h.click('start');
  await h.click('size',{value:'5'});
  await h.click('select',{index:'22'});
  await h.click('undo');
  assert.match(h.app.innerHTML,/SQUARE 9 \/ 9/);
  assert.match(h.app.innerHTML,/aria-pressed="true"[^>]*data-index="8"/);
  h.input('b-text','A title in Rome');
  await h.click('mark');
  assert.equal(h.api.get().state.cells[8].text,'A title in Rome');
  assert.equal(h.api.get().state.cells[8].marked,true);
});

test('a delayed share only creates one link and retains edits on the same draft after reload',async()=>{
  const h=harness();
  await h.click('start');
  const pending=h.api.savePublic();
  const again=h.api.savePublic();
  h.input('b-title','Made while saving');
  await Promise.all([pending,again]);
  assert.equal(h.requests.length,1);
  assert.equal(h.requests[0].options.method,'POST');
  const submitted=JSON.parse(h.requests[0].options.body).data;
  assert.notEqual(submitted.title,'Made while saving');
  assert.equal(h.api.get().dirty,true);
  assert.match(h.toast.textContent,/Save again/);
  const fresh=harness({path:'/b/card123',initialStore:h.store,remote:{kind:'bingo',data:submitted,version:1,locked:false}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(fresh.api.get().state.title,'Made while saving');
  assert.equal(fresh.api.get().dirty,true);
  await fresh.api.savePublic();
  assert.equal(fresh.requests.at(-1).options.method,'PUT');
  assert.equal(JSON.parse(fresh.requests.at(-1).options.body).data.title,'Made while saving');
  assert.equal(fresh.api.get().dirty,false);
});

test('optional blank title shares exactly the localized title shown by the preview',async()=>{
  const h=harness();
  vm.runInContext("language='pt'",h.context);
  await h.click('start');
  h.input('b-title','   ');
  assert.match(vm.runInContext('previewHTML()',h.context),/Meu bingo de tênis/);
  await h.api.savePublic();
  assert.equal(JSON.parse(h.requests[0].options.body).data.title,'Meu bingo de tênis');
  assert.match(h.app.innerHTML,/SUA TEMPORADA. SEU PALPITE./);
  assert.match(h.app.innerHTML,/EDIÇÃO DE SÓCIO/);
  assert.doesNotMatch(h.app.innerHTML,/YOUR SEASON. YOUR CALL.|MEMBER EDITION/);
});

test('a failed local save never reports a stored draft',async()=>{
  const h=harness({storageBlocked:true});
  await h.click('start');
  assert.match(h.app.innerHTML,/Could not save this draft/);
  assert.doesNotMatch(h.app.innerHTML,/Draft saved on this device/);
});

test('Bingo gallery stages match feed previews for all current themes',async()=>{
  const h=harness();
  await h.click('start');
  h.change('b-format','feed');
  assert.doesNotMatch(h.app.innerHTML,/Your name or username|Seu nome ou usuário|id="b-author"/);
  h.api.get().state.author='Cláudia';
  h.api.saveDraft();
  await h.click('mark');
  for(const theme of ['club','clay','grass','hard','scoreboard']){
    await h.click('theme',{value:theme});
    const art=vm.runInContext("stageHTML(state.theme,'feed')",h.context);
    assert.ok(vm.runInContext('previewHTML()',h.context).includes(art));
    assert.doesNotMatch(art,/Cláudia/);
    assert.ok(art.includes('YOUR SEASON. YOUR CALL.'));
    assert.ok(art.includes('bingo-cell is-done'));
  }
  const resumed=harness({initialStore:h.store});
  await resumed.click('resume');
  assert.equal(resumed.api.get().state.author,'Cláudia','legacy metadata remains saved for compatibility');
  assert.doesNotMatch(resumed.app.innerHTML,/Cláudia|Your name or username|Seu nome ou usuário|id="b-author"/);
});
