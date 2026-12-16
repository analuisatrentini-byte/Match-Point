import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {personalityFor,PERSONALITY_COLORS} from '../wrapped/personality.mjs';
import {drawBingoArt} from '../bingo/bingo-art.js';
import {renderBingoPreview} from '../bingo/export-renderer.js';

const wrapped=(await readFile(new URL('../wrapped/wrapped.js',import.meta.url),'utf8')).replaceAll('export function ','function ').replaceAll('export const ','const ').replace("import { personalityFor, PERSONALITY_COLORS } from './personality.mjs';\nexport { personalityFor, PERSONALITY_COLORS } from './personality.mjs';\n\n",'').replace("if(typeof document!=='undefined') init();",'');
const bingo=(await readFile(new URL('../bingo/bingo.js',import.meta.url),'utf8')).replace(/^import\s+\{\s*drawBingoArt\s*\}\s+from\s+[^;]+;\s*/,'').replace(/^import\s+\{\s*renderBingoPreview\s*\}\s+from\s+[^;]+;\s*/m,'').replace(/\ninit\(\);\s*$/,'');
const bingoCSS=await readFile(new URL('../bingo/bingo.css',import.meta.url),'utf8');
const brandPath='/shared/brand-mark.png?v=20261215';
const removedGrassNote=/grass-fan-note|fan-made grass-season theme|not affiliated with Wimbledon|sem associação oficial com Wimbledon/i;
async function fetchAsset(url) {
  assert.equal(new URL(url).pathname,'/bingo/bingo.css');
  return {ok:true,text:async()=>bingoCSS};
}

// Isolate the actual stage, excluding preview controls, progress and wrappers.
function stageMarkup(html) {
  const start=html.indexOf('<div class="bingo-export-stage"');
  assert.notEqual(start,-1,'preview includes the export stage');
  const stage=html.slice(start);
  let depth=0;
  for(const tag of stage.matchAll(/<\/?div\b[^>]*>/g)){
    depth+=tag[0].startsWith('</')?-1:1;
    if(!depth)return stage.slice(0,tag.index+tag[0].length);
  }
  assert.fail('unterminated export stage');
}

// Stub browser primitives, not the export function. Use the actual previewHTML,
// layout stylesheet, SVG generation, canvas sizing and download code.
function installBingoDOM(document,elements) {
  document.location={href:'https://example.test/bingo/'};
  document.defaultView={
    getComputedStyle:()=>({backgroundSize:'122% auto'}),
    Image:class {
      complete=true;naturalWidth=1024;naturalHeight=1024;
      set src(url){this.url=new URL(url,document.location.href).href;queueMicrotask(()=>this.onload?.())}
      get src(){return this.url}
    },
    XMLSerializer:class {serializeToString(stage){return stage.outerHTML}}
  };
  const createElement=document.createElement;
  document.createElement=type=>{
    const canvas=createElement(type);
    if(type!=='canvas')return canvas;
    const ctx=canvas.getContext('2d');
    ctx.scale=(...args)=>{canvas.brandScale=args};
    canvas.clips=[];
    ctx.rect=(...args)=>{canvas.clips.push(args)};
    return canvas;
  };
  return html=>{
    const outerHTML=stageMarkup(html);
    const [,w,h]=outerHTML.match(/^<div [^>]*style="width:(\d+)px;height:(\d+)px/);
    // A narrow live preview is scaled down by its parent. Logo positions must
    // map back to the original dimensions when rasterized at 2×.
    const scale=.25,left=17,top=42,width=Number(w)*scale,height=Number(h)*scale;
    elements.set('#b-preview .bingo-export-stage',{
      outerHTML,
      getBoundingClientRect:()=>({left,top,width,height}),
      querySelectorAll(selector){
        assert.equal(selector,'.app-brand-icon');
        return Array.from(outerHTML.matchAll(/class="app-brand-icon"/g),(_,i)=>({
          ownerDocument:document,
          getBoundingClientRect:()=>({left:left+320*scale+0.00002,top:top+height*(i?0.8:0.2)-0.00001,width:44*scale+0.00004,height:25*scale})
        }));
      },
      cloneNode(deep){
        assert.equal(deep,true);
        const parts=outerHTML.split(/(<button\b[^>]*>)/g);
        return {
          get outerHTML(){return parts.join('')},
          querySelectorAll(selector){
            assert.equal(selector,'.bingo-cell');
            return parts.flatMap((_,i)=>i%2?[{
              removeAttribute(name){parts[i]=parts[i].replace(new RegExp(' '+name+'="[^"]*"'),'')}
            }]:[]);
          }
        };
      }
    });
  };
}

function bingoSVG(h) {
  const image=h.logos.findLast(({src})=>src.startsWith('data:image/svg+xml'));
  assert.ok(image,'the preview was drawn onto the canvas');
  assert.match(image.src,/^data:image\/svg\+xml;charset=utf-8,/);
  return decodeURIComponent(image.src.slice(image.src.indexOf(',')+1));
}

function canvasHarness(source,product,{format='story',nullBlob=false,brandUnavailable=false,brandFailures=0,delayedFailure=false}={}) {
  const painted=[],downloads=[],canvases=[],messages=[],paths=[],revocations=[],logos=[],images=[],fills=[];let attached=0;
  const ctx={font:'12px sans-serif',fillStyle:'',strokeStyle:'',textAlign:'left',globalAlpha:1,
    measureText(value){const size=Number(this.font.match(/([\d.]+)px/)?.[1]||12);return {width:Array.from(String(value)).reduce((n,c)=>n+(c.codePointAt(0)>0xffff||c==='W'?1:.56)*size,0)}},
    fillText(text,x,y){painted.push({text:String(text),x,y,font:this.font,color:this.fillStyle,baseline:this.textBaseline,width:this.measureText(text).width})},
    drawImage(image,...args){logos.push({src:image.src,args})},fillRect(x,y,w,h){fills.push({color:this.fillStyle,x,y,w,h})},strokeRect(){},beginPath(){},arc(){},stroke(){},moveTo(x,y){paths.push(['move',x,y])},lineTo(x,y){paths.push(['line',x,y])},save(){},rect(){},clip(){},restore(){},translate(){},rotate(){},scale(){},setLineDash(){},quadraticCurveTo(){},bezierCurveTo(){},closePath(){},fill(){}
  };
  const elements=new Map();
  function element(selector){if(!elements.has(selector))elements.set(selector,{innerHTML:'',textContent:'',value:format,classList:{add(){},remove(){}},addEventListener(){},setAttribute(name,value){this[name]=value}});return elements.get(selector)}
  const document={documentElement:{lang:''},body:{append(node){node.connected=true;attached++}},querySelector:element,querySelectorAll:()=>[],addEventListener(){},createElement(type){if(type==='canvas'){const canvas={width:0,height:0,getContext:()=>ctx,toBlob(cb,mime){canvas.mime=mime;cb(nullBlob?null:{})}};canvases.push(canvas);return canvas}if(type==='a')return{href:'',download:'',connected:false,remove(){this.connected=false},click(){downloads.push({name:this.download,href:this.href,connected:this.connected})}};throw Error('unexpected element')}};
  let urlCount=0;class TestURL extends URL {static createObjectURL(){return `blob:test-${++urlCount}`}static revokeObjectURL(value){revocations.push(value)}}
  const storage={getItem:()=>null,setItem(){},removeItem(){}};
  let imageAttempts=0;const Image=class {constructor(){const first=imageAttempts++===0;this.complete=!(delayedFailure&&first);this.naturalWidth=brandUnavailable||imageAttempts<=brandFailures?0:1024;this.handlers={};images.push(this)}addEventListener(type,callback){this.handlers[type]=callback}};
  const context=vm.createContext({personalityFor,PERSONALITY_COLORS,Image,document,localStorage:storage,sessionStorage:storage,location:{pathname:'/',hash:'',origin:'https://example.test'},history:{replaceState(){}},navigator:{onLine:true},window:{scrollTo(){}},URL:TestURL,URLSearchParams,Date,Intl,JSON,Math,Set,Object,crypto:{randomUUID:()=>String(Math.random())},setTimeout:()=>0,clearTimeout(){}});
  if(product==='bingo'){
    context.drawBingoArt=drawBingoArt;
    context.renderBingoPreview=(preview,options)=>renderBingoPreview(preview,{...options,fetchImpl:fetchAsset});
    elements.set('.bingo-format-frame',null); // No browser layout in this harness.
    Object.defineProperty(element('#b-preview'),'innerHTML',{set:installBingoDOM(document,elements)});
  }
  const exposed=product==='wrapped'?`toast=(m)=>messages.push(m);globalThis.__test={set:(v,c)=>{data=cleanDraft(v);chapter=c;},run:exportImage,lines:canvasLines,markup:exportLinkMarkup,dispatch,save,language:(v)=>{language=v;render();}};`:`
    message=(m)=>messages.push(m);
    globalThis.__test={
      set(v,lang='en'){state=v;language=lang;selectedFormat=$('#b-format').value;updatePreview(false)},
      format(v){$('#b-format').value=v;chooseFormat(v)},
      run:download,lines:wrapCanvas,markup:exportLinkMarkup
    };`;
  context.messages=messages;vm.runInContext(source+'\n'+exposed,context);
  return {api:context.__test,context,ctx,painted,downloads,canvases,messages,paths,elements,revocations,logos,images,fills};
}
const sizes={story:[1080,1920],portrait:[1080,1350],square:[1080,1080],wide:[1600,900]};
const bingoSizes={story:sizes.story,feed:sizes.portrait,square:sizes.square,wide:sizes.wide};

// The theme gallery still uses the separate canvas artist. Its text fitting
// and palette checks belong to that renderer, not the download path.
function thumbnail(state,format='story'){
  const h=canvasHarness(bingo,'bingo',{format});
  const [width,height]=bingoSizes[format];
  drawBingoArt(h.ctx,state,{width,height,brandImage:{src:brandPath}});
  return h;
}
const answers={name:'Maya',favorites:[{name:'Player Alpha',tour:'ATP'},{name:'Player Beta',tour:'WTA'}],mostFollowed:'Followed Player',favoriteTournament:'The Open',grandSlam:'Wimbledon',surface:'grass',dreamTournament:'Dream Event',memorableMatch:'Memorable Final',emotionalMoment:'Amazing moment',rivalry:'A and B',surprise:'Surprise run',disappointment:'Disappointing loss',wonHeart:'Loved player',patience:'Tested patience',watchedEstimate:'42',word:'Joy',fanStyle:'loyal'};
test('chapter, answer, and language changes invalidate stale exported links',()=>{
 const h=canvasHarness(wrapped,'wrapped');h.api.set(answers,1);h.api.run();assert.match(h.api.markup(),/blob:test-1/);
 h.api.dispatch('next-story',{});assert.equal(h.api.markup(),'');assert.equal(h.elements.get('#download-fallback').innerHTML,'');
 h.api.run();assert.match(h.api.markup(),/blob:test-2/);h.api.save();assert.equal(h.api.markup(),'');
 h.api.run();assert.match(h.api.markup(),/blob:test-3/);h.api.language('pt');assert.equal(h.api.markup(),'');
 assert.equal(h.downloads.length,3);assert.equal(h.revocations.length,0,'already initiated downloads are not revoked immediately');
});
test('long followed lists create complete downloadable summary pages in every format',async()=>{
 for(const format of Object.keys(sizes)){
  const h=canvasHarness(wrapped,'wrapped',{format});const names=Array.from({length:100},(_,i)=>`${String(i).padStart(3,'0')}${'W'.repeat(177)}`);h.api.set({...answers,followedPlayers:names},0);h.api.run(true);
  for(let i=0;i<110;i++)await Promise.resolve();
  assert.equal(h.canvases.length,17,`${format}: ${h.messages.join(' ')}`);
  assert.match(h.api.markup(),/Download page 17\/17/);
  const painted=h.painted.map(x=>x.text).join('');for(const name of names)assert.ok(painted.includes(name),`${format}: ${name.slice(0,3)}`);
  assert.ok(h.canvases.every(c=>c.height<=16000));
 }
});
test('every followed-player chapter is exportable in every format',()=>{
 const names=Array.from({length:100},(_,i)=>`${String(i).padStart(3,'0')}${'W'.repeat(177)}`);
 for(const format of Object.keys(sizes))for(let page=0;page<13;page++){
  const h=canvasHarness(wrapped,'wrapped',{format});h.api.set({...answers,followedPlayers:names},page+1);h.api.run(false);
  assert.equal(h.downloads.length,1,`${format}, page ${page+1}: ${h.messages.join(' ')}`);
  const painted=h.painted.map(x=>x.text).join('');for(const name of names.slice(page*8,page*8+8))assert.ok(painted.includes(name),`${format}, ${name.slice(0,3)}`);
  const [width,height]=sizes[format];const nameLines=h.painted.filter(x=>/W{5}/.test(x.text));assert.ok(nameLines.length);
  for(const line of nameLines){assert.ok(line.y>=height*.32 && line.y<=height*.61,`${format}: nome fora da área de texto`);assert.ok(line.width<=width*.8+0.01,`${format}: linha extrapola a largura`);}
 }
});
test('all seven fan styles fit in the personality chapter and summary in every format',()=>{
  const choices=['loyal','historian','chaos','slam','tactical','nextgen','dreamer'];
  for(const format of Object.keys(sizes))for(const summary of [false,true]){
    const h=canvasHarness(wrapped,'wrapped',{format});h.api.set({...answers,fanStyles:choices},7);h.api.run(summary);
    assert.equal(h.downloads.length,1,`${format} ${summary?'summary':'personality'}: ${h.messages.join(' ')}`);
    const rendered=h.painted.map(p=>p.text).join(' ');
    for(const fragment of ['Loyal Believer','Walking Tennis Encyclopedia','Chaos Enjoyer','Grand Slam Enthusiast','Tennis Analyst','Next Gen Believer','Courtside Dreamer'])assert.ok(rendered.includes(fragment),`${format}: ${fragment}`);
  }
});
for(const [format,dim] of Object.entries(sizes))test(`Wrapped chapter and summary export ${format} PNG with expected dimensions and content`,()=>{
  for(const summary of [false,true]){const h=canvasHarness(wrapped,'wrapped',{format});h.api.set(answers,summary?0:2);h.api.run(summary);assert.deepEqual([h.canvases[0].width,h.canvases[0].height],dim);assert.equal(h.canvases[0].mime,'image/png');assert.equal(h.downloads.length,1);assert.match(h.downloads[0].name,new RegExp(`${format}\\.png$`));const text=h.painted.map(x=>x.text).join(' ');assert.match(text,/Player Alpha/);assert.match(text,/Player Beta/);if(summary){for(const word of ['Maya','Followed Player','Wimbledon','Dream Event','Memorable Final','Amazing moment','Surprise run','Joy'])assert.ok(text.includes(word),word);}}
});
for(const [format,[width,height]] of Object.entries(bingoSizes))test(`Bingo exports the preview as a 2× ${format} PNG with predictions and a mark`,async()=>{
  const h=canvasHarness(bingo,'bingo',{format});
  const cells=Array.from({length:9},(_,i)=>({id:String(i),text:`Prediction ${i+1}`,category:'custom',kind:'objective',marked:i===0}));
  const card={size:3,title:'My card',author:'Maya',theme:'grass',cells};
  h.api.set(card);
  const stage=h.elements.get('#b-preview .bingo-export-stage');
  const before=stage.outerHTML;
  assert.ok(before.includes(`data-format="${format}"`));
  assert.ok(before.includes(`width:${width}px;height:${height}px`));
  assert.match(before,/aria-pressed="true"/);
  assert.doesNotMatch(before,removedGrassNote);
  await h.api.run();
  assert.equal(stage.outerHTML,before,'the card remains editable after export');
  assert.equal(h.downloads.length,1,h.messages.join(' '));
  assert.equal(h.downloads[0].name,`match-time-tennis-bingo-2027-${format}.png`);
  const [canvas]=h.canvases;
  assert.deepEqual([canvas.width,canvas.height],[width*2,height*2]);
  assert.equal(canvas.mime,'image/png');
  const capture=h.logos.findLast(({src})=>src.startsWith('data:image/svg+xml'));
  assert.deepEqual(capture.args,[0,0,width*2,height*2]);
  assert.deepEqual(canvas.brandScale,[2,2]);
  const marks=h.logos.filter(({src})=>src==='https://example.test'+brandPath);
  assert.equal(marks.length,2);
  assert.equal(canvas.clips.length,2);
  for(const [i,mark] of marks.entries()){
    const y=height*(i?0.8:0.2);
    const [left,top,markWidth,markHeight]=mark.args;
    assert.deepEqual(canvas.clips[i],[320,y,44,25]);
    assert.equal(markWidth,44*1.22);
    assert.equal(markHeight,markWidth);
    assert.equal(left+markWidth/2,342);
    assert.ok(Math.abs(top+markHeight/2-(y+12.5))<1e-6);
  }
  const svg=bingoSVG(h);
  assert.doesNotMatch(svg,/brand-mark\.png/);
  assert.ok(svg.includes(`width="${width*2}" height="${height*2}"`));
  assert.ok(svg.includes(before.replace(/ (?:aria-pressed|data-action|data-index|draggable)="[^"]*"/g,'')),
    'the serialized preview differs only by the editor attributes');
  assert.match(svg,/class="bingo-preview theme-grass"/);
  assert.match(svg,/class="bingo-card-title">My card</);
  assert.match(svg,/class="bingo-card-byline">YOUR SEASON\. YOUR CALL\.</);
  assert.doesNotMatch(svg,/>Maya</);
  assert.match(svg,/class="bingo-cell is-done[^"]*"[^>]*><span>Prediction 1<\/span><\/button>/);
  assert.match(svg,/\.theme-grass \.bingo-cell\.is-done:after\{content:/);
  assert.doesNotMatch(svg,removedGrassNote);
  const buttons=Array.from(svg.matchAll(/<button ([^>]*)><span>([^<]+)<\/span><\/button>/g));
  assert.deepEqual(buttons.map(m=>m[2]),cells.map(c=>c.text));
  assert.equal(buttons.filter(m=>m[1].includes('is-done')).length,1);
  for(const [,attrs] of buttons)assert.doesNotMatch(attrs,/aria-pressed|data-action|data-index|draggable/);

  const art=thumbnail(card,format);
  const text=art.painted.map(x=>x.text).join(' ');
  assert.doesNotMatch(text,removedGrassNote);
  assert.match(text,/My card/);assert.doesNotMatch(text,/Maya/);
  for(let i=1;i<=9;i++)assert.ok(text.replace(/\s/g,'').includes(`Prediction${i}`));
  assert.ok(art.painted.some(p=>p.text==='✓'||p.text==='♥')||art.paths.length>0,'artwork includes the indicator');
});
test('a format change cancels stale Bingo downloads without resetting Portuguese card details',async()=>{
  const h=canvasHarness(bingo,'bingo');
  const card={size:3,title:'Minha temporada',author:'Maya',theme:'grass',decorations:false,phrase:'Na grama!',
    cells:Array.from({length:9},(_,i)=>({text:'Previsão '+i,marked:i===1}))};
  const saved=structuredClone(card);
  h.api.set(card,'pt');
  await h.api.run();
  assert.match(h.api.markup(),/blob:test-1/);
  const pending=h.api.run();
  h.api.format('feed');
  assert.equal(h.api.markup(),'');
  assert.deepEqual(h.revocations,['blob:test-1']);
  const preview=h.elements.get('#b-preview .bingo-export-stage').outerHTML;
  assert.match(preview,/data-format="feed"/);
  assert.doesNotMatch(preview,removedGrassNote);
  await pending;
  assert.equal(h.downloads.length,1,'the pending Stories file was not offered');
  await h.api.run();
  assert.match(h.downloads[1].name,/-feed\.png$/);
  const svg=bingoSVG(h);
  for(const content of [preview,svg]){
    assert.match(content,/lang="pt-BR"/);
    assert.match(content,/theme-grass" data-decor="off"/);
    for(const text of [card.title,card.phrase,...card.cells.map(c=>c.text)])assert.ok(content.includes(text));
    assert.doesNotMatch(content,/Maya/);
    assert.doesNotMatch(content,removedGrassNote);
  }
  assert.deepEqual(card,saved);
});
test('a newer Bingo download supersedes an unfinished export and retains Unicode text',async()=>{
  const h=canvasHarness(bingo,'bingo');
  const card={size:3,title:'Champions 🎾',author:'',theme:'club',cells:Array.from({length:9},()=>({text:'Świątek & Gauff',marked:false}))};
  h.api.set(card);
  const previous=h.api.run();
  h.api.format('wide');
  await Promise.all([previous,h.api.run()]);
  assert.deepEqual(h.downloads.map(item=>item.name),['match-time-tennis-bingo-2027-wide.png']);
  const svg=bingoSVG(h);
  assert.ok(svg.includes('Champions 🎾'));
  assert.ok(svg.includes('data-format="wide"'));
  assert.ok(svg.includes('<span>Świątek &amp; Gauff</span></button>'));
});
test('oversized Wrapped content fails clearly instead of exporting clipped text',()=>{
  const h=canvasHarness(wrapped,'wrapped',{format:'wide'});h.api.set({...answers,favorites:Array.from({length:5},()=>({name:'W'.repeat(80),tour:'ATP'}))},0);h.api.run(true);assert.equal(h.downloads.length,0);assert.match(h.messages[0],/too long/);
});
test('both exporters report a failed PNG encoder',async()=>{
  const w=canvasHarness(wrapped,'wrapped',{nullBlob:true});w.api.set(answers,0);w.api.run();assert.equal(w.downloads.length,0);assert.ok(w.messages.length);
  const b=canvasHarness(bingo,'bingo',{nullBlob:true});b.api.set({size:3,title:'Test',author:'',theme:'grass',cells:Array.from({length:9},()=>({text:'A',marked:false}))});await b.api.run();assert.equal(b.downloads.length,0);assert.match(b.messages[0],/could not create the PNG/);
});
test('line breaking retains complete Unicode code points in both exporters',()=>{
  for(const [source,product] of [[wrapped,'wrapped'],[bingo,'bingo']]){const h=canvasHarness(source,product);const ctx={measureText:s=>({width:Array.from(s).length*10})};const original='🎾'.repeat(20);const lines=h.api.lines(ctx,original,30);assert.equal(lines.join(''),original);for(const line of lines)assert.doesNotMatch(line,/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);}
});

test('exports retain accessible manual links and revoke only the previous image',async()=>{
  for(const [source,product] of [[wrapped,'wrapped'],[bingo,'bingo']]){const h=canvasHarness(source,product);if(product==='wrapped')h.api.set(answers,0);else h.api.set({size:3,title:'Test',author:'',theme:'grass',cells:Array.from({length:9},()=>({text:'A',marked:false}))});await h.api.run();assert.equal(h.downloads[0].connected,true);assert.match(h.api.markup(),/Download image/);assert.match(h.api.markup(),/Open image/);assert.match(h.elements.get('#download-fallback').innerHTML,/blob:test-1/);assert.deepEqual(h.revocations,[]);await h.api.run();assert.deepEqual(h.revocations,['blob:test-1']);assert.match(h.api.markup(),/blob:test-2/);}
});

test('marked Bingo thumbnail squares reserve a separate band at every size and format',()=>{
  for(const format of Object.keys(bingoSizes))for(const size of [3,4,5]){
    const render=marked=>thumbnail({size,title:'Test',author:'',theme:'grass',cells:Array.from({length:size*size},(_,i)=>({id:String(i),text:i===0?'Unique marker text':'x',marked:i===0&&marked}))},format);
    const plain=render(false),marked=render(true);const text=h=>h.painted.find(p=>p.text.includes('Unique'));
    assert.ok(text(plain)&&text(marked),format+' '+size);assert.ok(text(marked).y>text(plain).y,format+' '+size+': marked text is offset from the indicator');
  }
});
test('Bingo thumbnail artwork rejects an oversized marked prediction',()=>{
  const cells=Array.from({length:25},(_,i)=>({id:String(i),text:i?'x':'W'.repeat(140),marked:i===0}));
  assert.throws(()=>thumbnail({size:5,title:'Test',author:'',theme:'grass',cells},'wide'),/too long/);
});
test('Bingo thumbnail artwork keeps ordinary words intact by reducing font size before splitting',()=>{
  for(const marked of [false,true]){
    const cells=Array.from({length:9},(_,i)=>({id:String(i),text:i?'x':'Win a tournament',marked:i===0&&marked}));
    const h=thumbnail({size:3,title:'Test',author:'',theme:'grass',cells});
    assert.ok(h.painted.some(p=>p.text.split(/\s+/).includes('tournament')),'the word is rendered whole');
  }
});
test('Bingo thumbnail artwork still fits a long unbroken token',()=>{
  const text='W'.repeat(18),cells=Array.from({length:25},(_,i)=>({id:String(i),text:i?'x':text,marked:i===0}));
  const h=thumbnail({size:5,title:'Test',author:'',theme:'grass',cells},'wide');
  assert.equal(h.painted.filter(p=>/^W+$/.test(p.text)).map(p=>p.text).join(''),text);
});
test('both exports require the original Match Time mark before producing artwork',async()=>{
  const card={size:3,title:'Test',author:'',theme:'grass',cells:Array.from({length:9},()=>({text:'A',marked:false}))};
  for(const [source,product] of [[wrapped,'wrapped'],[bingo,'bingo']])for(const brandUnavailable of [false,true]){
    const h=canvasHarness(source,product,{brandUnavailable});
    if(product==='wrapped')h.api.set(answers,0);else h.api.set(card);
    await h.api.run();
    if(brandUnavailable){assert.equal(h.downloads.length,0);assert.ok(h.messages.length);continue}
    assert.equal(h.downloads.length,1);
    assert.equal(h.images[0].src,brandPath);
    if(product==='bingo'){
      const svg=bingoSVG(h);
      assert.equal(h.logos.filter(({src})=>src==='https://example.test'+brandPath).length,2);
      assert.match(svg,/class="app-brand-icon"/);
    }
    const art=product==='bingo'?thumbnail(card):h;
    assert.ok(art.logos.length>=1);
    for(const logo of art.logos){
      assert.equal(logo.src,brandPath);
      assert.deepEqual(logo.args.slice(0,4),[80,260,840,480]);
    }
  }
});

test('a transient app icon failure can be retried without losing the export',async()=>{for(const [source,product] of [[wrapped,'wrapped'],[bingo,'bingo']]){const h=canvasHarness(source,product,{brandFailures:1});if(product==='wrapped')h.api.set(answers,0);else h.api.set({size:3,title:'Test',author:'',theme:'grass',cells:Array.from({length:9},()=>({text:'A',marked:false}))});await h.api.run();assert.equal(h.downloads.length,0);assert.ok(h.messages.length);await h.api.run();assert.equal(h.downloads.length,1);assert.ok(h.logos.length>=1)}});

test('a delayed app icon load error permits the next export attempt',async()=>{for(const [source,product] of [[wrapped,'wrapped'],[bingo,'bingo']]){const h=canvasHarness(source,product,{delayedFailure:true});if(product==='wrapped')h.api.set(answers,0);else h.api.set({size:3,title:'Test',author:'',theme:'grass',cells:Array.from({length:9},()=>({text:'A',marked:false}))});await h.api.run();assert.equal(h.downloads.length,0);h.images[0].handlers.error();assert.ok(h.messages.length);await h.api.run();assert.equal(h.downloads.length,1);assert.equal(h.images.length,2)}});


test('Bingo thumbnail artwork keeps the individual theme palettes',()=>{
  const run=theme=>thumbnail({size:3,title:'Test',author:'',theme,cells:Array.from({length:9},(_,i)=>({id:String(i),text:'Club match',marked:i===0}))});
  const club=run('club'),grass=run('grass'),vintage=run('vintage');
  assert.ok(club.fills.some(x=>x.color==='#12392d'));assert.ok(club.fills.some(x=>x.color==='#8c394a'));assert.match(club.painted.filter(x=>x.color==='#f8f0d7').map(x=>x.text).join(' '),/CLUB\s+MATCH/);
  assert.ok(grass.fills.some(x=>x.color==='#26163f'));assert.ok(grass.fills.some(x=>x.color==='#f5f0e5'));assert.ok(grass.fills.some(x=>x.color==='#a6d49b'));assert.doesNotMatch(grass.painted.map(x=>x.text).join(' '),removedGrassNote);
  assert.ok(vintage.fills.some(x=>x.color==='#f4eedc'));assert.match(vintage.painted.map(x=>x.text).join(' '),/Club\s+match/);
});
test('Bingo downloads and thumbnails include the social signature across all themes and sizes',async()=>{
  for(const format of ['story','feed','square','wide'])for(const size of [3,4,5])for(const theme of ['club','clay','grass','hard','diary','ticket','love','editorial','scoreboard']){
    const h=canvasHarness(bingo,'bingo',{format});const cells=Array.from({length:size*size},(_,i)=>({id:String(i),text:'Win',marked:false}));h.api.set({size,title:'Test',author:'',theme,cells});await h.api.run();
    assert.equal(h.downloads.length,1,`${format} ${size} ${theme}`);
    const svg=bingoSVG(h);
    assert.equal(h.logos.filter(({src})=>src==='https://example.test'+brandPath).length,2);
    assert.ok(svg.includes(`class="bingo-preview theme-${theme}"`));
    assert.ok(svg.includes(`data-size="${size}"`));
    assert.ok(svg.includes(`data-format="${format}"`));
    assert.equal((svg.match(/<span>Win<\/span><\/button>/g)||[]).length,size*size);
    assert.match(svg,/class="bingo-card-download"[^>]+>[\s\S]*?<span>DOWNLOAD MATCH TIME<\/span>/);
    assert.match(svg,/class="bingo-card-social"[^>]+>@appmatchtime<\/a>/);
    const art=thumbnail({size,title:'Test',author:'',theme,cells},format);
    const text=art.painted.map(x=>x.text);assert.ok(text.includes('DOWNLOAD MATCH TIME'));assert.ok(text.includes('@appmatchtime'));
    const download=art.painted.find(x=>x.text==='DOWNLOAD MATCH TIME'),social=art.painted.find(x=>x.text==='@appmatchtime');assert.ok(download.x+download.width<social.x-social.width,`${format} ${size} ${theme}: overlapping signature`);
  }
});
