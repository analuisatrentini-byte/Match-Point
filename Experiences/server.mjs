import http from 'node:http';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { renderOpenGraph, wrappedProfile } from './og-image.mjs';
import { rankedPlayerCatalog } from './player-catalog.mjs';
import { searchMatches } from './match-catalog.mjs';
import { createCatalogRuntime } from './catalog-runtime.mjs';
import { fileCatalogStore, postgresCatalogStore } from './catalog-store.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MAX_BODY = 64 * 1024;
const ID = /^[A-Za-z0-9_-]{22}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const BINGO_MODES = new Set(['mixed','atp','wta','player','slam','custom']);
// Keep the previous identifiers valid: published and locked cards may use them.
const THEMES = new Set(['club','clay','grass','hard','diary','ticket','love','editorial','scoreboard','vintage','slam','minimal']);
const CATEGORIES = new Set(['slam','atp','wta','player','culture','personal','custom']);
const KINDS = new Set(['objective','subjective','personal']);
const WRAPPED_FIELDS = new Set(['name','mostFollowed','favoriteTournament','grandSlam','memorableMatch','disappointment','surprise','wonHeart','patience','rivalry','surface','dreamTournament','emotionalMoment','word','fanStyle','memorableMatchSource','emotionalInvestment','tennisAesthetic']);

class HttpError extends Error { constructor(status, message) { super(message); this.status=status; } }
const fail = (status, message) => { throw new HttpError(status, message); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function boundedText(value, max, label, allowEmpty=true) {
  if(typeof value !== 'string' || value.length > max || (!allowEmpty && !value.trim()) || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) fail(400, `Invalid ${label}`);
  return value;
}
function onlyKeys(value, keys) {
  if(!object(value) || Object.keys(value).some(key => !keys.has(key))) fail(400, 'Unexpected data fields');
}
function validateBingo(input) {
  onlyKeys(input,new Set(['schema','title','author','size','mode','player','theme','phrase','decorations','cells','history']));
  if(input.schema!==1 || ![3,4,5].includes(input.size) || !BINGO_MODES.has(input.mode) || !THEMES.has(input.theme)) fail(400,'Invalid bingo settings');
  boundedText(input.title,60,'title',false); boundedText(input.author,40,'author'); if(input.player!==undefined) boundedText(input.player,60,'player');
  if(input.phrase!==undefined) boundedText(input.phrase,120,'phrase');
  if(input.decorations!==undefined && typeof input.decorations!=='boolean') fail(400,'Invalid decorations');
  if(!Array.isArray(input.cells) || input.cells.length!==input.size**2) fail(400,'Invalid cell count');
  const ids=new Set();
  for(const c of input.cells) {
    onlyKeys(c,new Set(['id','text','category','kind','marked']));
    boundedText(c.id,64,'cell id',false); boundedText(c.text,140,'cell text',false);
    if(ids.has(c.id) || !CATEGORIES.has(c.category) || !KINDS.has(c.kind) || typeof c.marked!=='boolean') fail(400,'Invalid cell');
    ids.add(c.id);
  }
  if(!Array.isArray(input.history) || input.history.length>100) fail(400,'Invalid history');
  for(const e of input.history) {
    onlyKeys(e,new Set(['at','action','detail']));
    boundedText(e.at,40,'history date',false); boundedText(e.action,40,'history action',false); boundedText(e.detail,160,'history detail');
    if(!Number.isFinite(Date.parse(e.at))) fail(400,'Invalid history date');
  }
}
function validateWrapped(input) {
  onlyKeys(input,new Set(['version','favorites','watchedEstimate','fanStyles','grandSlams','surfaces','favoriteTournaments','followedPlayers','matchRituals',...WRAPPED_FIELDS]));
  if(input.version!==1 || !Array.isArray(input.favorites) || input.favorites.length>5) fail(400,'Invalid wrapped');
  for(const p of input.favorites) {
    onlyKeys(p,new Set(['name','tour'])); boundedText(p.name,100,'favorite name',false);
    if(!['ATP','WTA','Other'].includes(p.tour)) fail(400,'Invalid favorite tour');
  }
  for(const k of WRAPPED_FIELDS) if(input[k]!==undefined) boundedText(input[k],300,k);
  for(const [key,limit] of [['grandSlams',4],['surfaces',4],['favoriteTournaments',5],['followedPlayers',100]]) {
    const values=input[key]; if(values===undefined) continue;
    if(!Array.isArray(values) || values.length>limit) fail(400,`Invalid ${key}`);
    const seen=new Set(); for(const value of values) { boundedText(value,180,key,false); const normalized=value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(); if(seen.has(normalized)) fail(400,`Duplicate ${key}`); seen.add(normalized); }
  }
  if(input.matchRituals!==undefined && (!Array.isArray(input.matchRituals) || input.matchRituals.length>2 || new Set(input.matchRituals).size!==input.matchRituals.length || input.matchRituals.some(x=>!['draw','lucky','freeze','quiet','everyPoint','lateNight','liveScore','schedule'].includes(x)))) fail(400,'Invalid match rituals');
  if(input.memorableMatchSource!==undefined && !['','catalog','custom'].includes(input.memorableMatchSource)) fail(400,'Invalid match source');
  if(input.emotionalInvestment!==undefined && !['','calm','stressed','attached','crisis','recovery'].includes(input.emotionalInvestment)) fail(400,'Invalid emotional investment');
  if(input.tennisAesthetic!==undefined && !['','wimbledon','roland','australian','newYork','club','minimal'].includes(input.tennisAesthetic)) fail(400,'Invalid tennis aesthetic');
  if(input.fanStyles!==undefined && (!Array.isArray(input.fanStyles) || input.fanStyles.length>7 || new Set(input.fanStyles).size!==input.fanStyles.length || input.fanStyles.some(x=>!['loyal','historian','chaos','slam','tactical','nextgen','dreamer'].includes(x)))) fail(400,'Invalid fan styles');
  if(input.watchedEstimate!==undefined && input.watchedEstimate!==null && !(typeof input.watchedEstimate==='string' && (input.watchedEstimate==='' || /^\d{1,4}$/.test(input.watchedEstimate)))) fail(400,'Invalid estimate');
}
function validate(kind,data) {
  if(kind==='bingo') validateBingo(data);
  else if(kind==='wrapped') validateWrapped(data);
  else fail(400,'Invalid kind');
}
const hash = token => createHash('sha256').update(token).digest('hex');
function authorized(token, stored) {
  if(!TOKEN.test(token)) return false;
  const a=Buffer.from(hash(token),'hex'), b=Buffer.from(stored,'hex');
  return a.length===b.length && timingSafeEqual(a,b);
}
function lockedDefinitions(data) {
  return JSON.stringify([data.schema,data.title,data.author,data.size,data.mode,data.player,data.theme,data.phrase??'',data.decorations??true,
    data.cells.map(cell=>[cell.id,cell.text,cell.category,cell.kind])]);
}
function keepsHistory(oldHistory,newHistory) {
  if(oldHistory.length===0) return true;
  const key=e=>JSON.stringify([e.at,e.action,e.detail]);
  // The UI retains at most the latest 100 entries. Prefix truncation is only
  // valid when the new history reaches that cap, and must retain at least one
  // previously saved entry; earlier confirmations cannot be rewritten.
  for(let drop=0;drop<oldHistory.length;drop++) {
    if(drop>0 && newHistory.length!==100) break;
    const retained=oldHistory.length-drop;
    if(newHistory.length>=retained && oldHistory.slice(drop).every((event,i)=>key(event)===key(newHistory[i]))) return true;
  }
  // More than 100 actions can happen offline between two saves. In that
  // legitimate case the bounded local history no longer contains the server
  // anchor: accept a full chronological window only if it starts no earlier
  // than the last committed event. The audit trail is a user-authored manual
  // record, not a cryptographically verified history.
  if(newHistory.length===100 && Date.parse(newHistory[0].at)>=Date.parse(oldHistory.at(-1).at) &&
     Date.parse(newHistory.at(-1).at)>Date.parse(oldHistory.at(-1).at) &&
     newHistory.every((e,i)=>i===0 || Date.parse(e.at)>=Date.parse(newHistory[i-1].at))) return true;
  return false;
}
function checkUpdate(record, token, data, expectedVersion, lock) {
  if(!record) fail(404,'Card not found');
  if(!authorized(token,record.tokenHash)) fail(403,'Edit permission required');
  if(record.kind!=='bingo') fail(405,'Wrapped links are immutable');
  if(!Number.isInteger(expectedVersion) || expectedVersion!==record.version) fail(409,'Card changed; reload before saving');
  if(lock!==undefined && typeof lock!=='boolean') fail(400,'Invalid lock');
  if(record.locked && lock===false) fail(409,'A published card cannot be unlocked');
  validateBingo(data);
  if(!keepsHistory(record.data.history,data.history)) fail(409,'Saved history cannot be rewritten');
  if(record.locked && lockedDefinitions(record.data)!==lockedDefinitions(data)) fail(409,'Predictions are locked');
  return {...record,data,locked:record.locked || lock===true,version:record.version+1};
}

// The file adapter is explicitly selected and persists across restarts. Its
// rename + serialized writes avoid lost updates on a single local process.
export async function createFileStore(filename) {
  if(!filename) throw new Error('MATCH_POINT_DATA_FILE must name a durable file');
  let rows={};
  try { rows=JSON.parse(await fs.readFile(filename,'utf8')); if(!object(rows)) throw new Error('Invalid store'); }
  catch(e) { if(e.code!=='ENOENT') throw e; }
  await fs.mkdir(path.dirname(path.resolve(filename)),{recursive:true});
  let tail=Promise.resolve();
  const serial=fn=>{const run=tail.then(fn);tail=run.catch(()=>{});return run;};
  async function write(next) {
    const temp=`${filename}.${randomBytes(8).toString('hex')}.tmp`;
    try { await fs.writeFile(temp,JSON.stringify(next),{mode:0o600,flag:'wx'}); await fs.rename(temp,filename); }
    catch(e) { await fs.rm(temp,{force:true}).catch(()=>{}); throw e; }
    rows=next;
  }
  return {
    catalogStore:fileCatalogStore(filename+'.catalog'),
    async get(id) { await tail; return rows[id] ? structuredClone(rows[id]) : null; },
    create(record) { return serial(async()=>{if(rows[record.id]) fail(409,'ID collision'); await write({...rows,[record.id]:record});}); },
    update(id,token,data,version,lock) { return serial(async()=>{const next=checkUpdate(rows[id],token,data,version,lock); await write({...rows,[id]:next}); return structuredClone(next);}); },
    delete(id,token) { return serial(async()=>{
      const record=rows[id]; if(!record) fail(404,'Card not found');
      if(!authorized(token,record.tokenHash)) fail(403,'Edit permission required');
      const next={...rows}; delete next[id]; await write(next);
    }); },
    async close() { await tail; }
  };
}

export async function createPostgresStore(connectionString) {
  // Reuse the established pg dependency; no credentials enter browser code.
  let pg;
  try { pg=createRequire(import.meta.url)('pg'); }
  catch(error) {
    if(error.code!=='MODULE_NOT_FOUND') throw error;
    pg=createRequire(path.join(ROOT,'../Backend/package.json'))('pg');
  }
  const { Pool }=pg;
  const pool=new Pool({connectionString, max:8});
  // Schema changes are an explicit migration (schema.sql), never startup DDL.
  try { await pool.query('SELECT id FROM matchpoint_experience_cards LIMIT 0'); }
  catch(error) { await pool.end(); throw error; }
  const fromRow=r=>r?{id:r.id,kind:r.kind,data:r.data,tokenHash:r.token_hash,locked:r.locked,version:r.version}:null;
  return {
    catalogStore:postgresCatalogStore(pool),
    async get(id) { const r=await pool.query('SELECT id,kind,data,token_hash,locked,version FROM matchpoint_experience_cards WHERE id=$1',[id]);return fromRow(r.rows[0]); },
    async create(r) { await pool.query('INSERT INTO matchpoint_experience_cards (id,kind,data,token_hash,locked,version) VALUES ($1,$2,$3,$4,$5,$6)',[r.id,r.kind,JSON.stringify(r.data),r.tokenHash,r.locked,r.version]); },
    async update(id,token,data,version,lock) {
      const old=await this.get(id), next=checkUpdate(old,token,data,version,lock);
      const result=await pool.query('UPDATE matchpoint_experience_cards SET data=$1, locked=$2, version=version+1, updated_at=NOW() WHERE id=$3 AND version=$4 RETURNING id,kind,data,token_hash,locked,version',[JSON.stringify(data),next.locked,id,version]);
      if(!result.rows.length) fail(409,'Card changed; reload before saving');
      return fromRow(result.rows[0]);
    },
    async delete(id,token) {
      const old=await this.get(id); if(!old) fail(404,'Card not found');
      if(!authorized(token,old.tokenHash)) fail(403,'Edit permission required');
      const result=await pool.query('DELETE FROM matchpoint_experience_cards WHERE id=$1 AND token_hash=$2 RETURNING id',[id,old.tokenHash]);
      if(!result.rows.length) fail(404,'Card not found');
    },
    close() { return pool.end(); }
  };
}

const clean = r=>({kind:r.kind,data:r.data,locked:r.locked,version:r.version});
const escapeHTML = value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function json(res,status,value, extra={}) { res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...extra});res.end(JSON.stringify(value)); }
async function readJSON(req) {
  let length=0, chunks=[];
  for await(const chunk of req) { length+=chunk.length; if(length>MAX_BODY) fail(413,'Request too large'); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail(400,'Invalid JSON'); }
}
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.ico':'image/x-icon'};

export function createExperienceServer({store, publicBaseURL, root=ROOT, limit=120, rateWindowMs=60_000, trustProxyHops=0,
  catalogRuntime=createCatalogRuntime({store:store?.catalogStore}),catalogFetch=fetch,catalogWaitMs=7000}={}) {
  if(!store) throw new Error('A persistent card store is required');
  if(!publicBaseURL) throw new Error('PUBLIC_BASE_URL is required');
  if(!Number.isInteger(trustProxyHops) || trustProxyHops<0 || trustProxyHops>5) throw new Error('TRUST_PROXY_HOPS must be an integer between 0 and 5');
  root=realpathSync(root);
  const base=new URL(publicBaseURL); if(!['http:','https:'].includes(base.protocol) || base.username || base.password || base.pathname!=='/' || base.search || base.hash) throw new Error('Invalid PUBLIC_BASE_URL');
  const rates=new Map();
  const searches=new Map(), options={runtime:catalogRuntime,fetchImpl:catalogFetch};
  async function catalogResponse(res,kind,query='',cursor='') {
    const key=JSON.stringify([kind,query.trim().toLowerCase(),cursor]);
    let timer;
    try {
      if(!searches.has(key)) {
        if(searches.size>=64) throw Error('Catalog busy');
        const work=kind==='matches'?searchMatches(query,{...options,cursor,pageSize:250}):rankedPlayerCatalog(options);
        searches.set(key,work.finally(()=>searches.delete(key)));
      }
      const value=await Promise.race([searches.get(key),new Promise(resolve=>{timer=setTimeout(resolve,catalogWaitMs);})]);
      if(value)return json(res,200,value);
      // The shared request keeps running when the visitor polls or navigates away.
      return json(res,202,{[kind]:[],refreshing:true,retryAfterMs:2000},{'retry-after':'2'});
    } catch(error) {
      if(error.invalidCursor)return json(res,400,{error:'Expired catalog cursor',retryable:false});
      const retryAfterMs=Math.max(catalogRuntime.remaining(),error.retryAfterMs||0,2000);
      return json(res,error.status===429?429:503,{error:'Catalog temporarily unavailable',retryAfterMs,
        retryable:error.retryable!==false},{'retry-after':String(Math.ceil(retryAfterMs/1000))});
    } finally { clearTimeout(timer); }
  }
  const server=http.createServer(async(req,res)=>{
    try {
      const url=new URL(req.url,'http://localhost');
      // Static assets must remain loadable when visitors share a proxy address.
      // Keep limits on APIs, generated images and public card lookups, which
      // consume provider, database or CPU resources, as well as all writes.
      const dynamic=req.method!=='GET'&&req.method!=='HEAD' || /^\/(?:api|og|b|w)(?:\/|$)/.test(url.pathname);
      if(dynamic) {
        const now=Date.now(), peer=req.socket.remoteAddress ?? 'unknown';
        const forwarded=typeof req.headers['x-forwarded-for']==='string' ? req.headers['x-forwarded-for'].split(',').map(x=>x.trim()).filter(Boolean).slice(-5) : [];
        const chain=[...forwarded,peer], key=trustProxyHops ? chain[Math.max(0,chain.length-1-trustProxyHops)] : peer;
        if(rates.size>10000) for(const [k,v] of rates) if(now-v.start>=rateWindowMs) rates.delete(k);
        if(rates.size>=10000 && !rates.has(key)) rates.delete(rates.keys().next().value);
        const bucket=rates.get(key); if(!bucket || now-bucket.start>=rateWindowMs) rates.set(key,{start:now,count:1});
        else if(++bucket.count>limit) fail(429,'Too many requests');
      }
      if(req.headers.origin && req.headers.origin!==base.origin) fail(403,'Origin not allowed');
      res.setHeader('referrer-policy','strict-origin-when-cross-origin');
      res.setHeader('x-content-type-options','nosniff');
      if(req.method==='GET' && url.pathname==='/api/catalog/players') {
        return catalogResponse(res,'players');
      }
      if(req.method==='GET' && url.pathname==='/api/catalog/matches') {
        const query=url.searchParams.get('q')||'';if(query.length>80)fail(400,'Query too long');
        const cursor=url.searchParams.get('cursor')||'';
        if(cursor.length>100)fail(400,'Invalid cursor');
        return catalogResponse(res,'matches',query,cursor);
      }
      if(req.method==='POST' && url.pathname==='/api/cards') {
        if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) fail(415,'JSON required');
        const body=await readJSON(req); onlyKeys(body,new Set(['kind','data','lock'])); validate(body.kind,body.data);
        if(body.lock!==undefined && (body.kind!=='bingo' || typeof body.lock!=='boolean')) fail(400,'Invalid lock');
        const id=randomBytes(16).toString('base64url'), editToken=randomBytes(32).toString('base64url');
        const locked=body.lock===true;
        await store.create({id,kind:body.kind,data:body.data,tokenHash:hash(editToken),locked,version:1});
        return json(res,201,{id,editToken,url:new URL(`/${body.kind==='bingo'?'b':'w'}/${id}`,base).href,locked,version:1});
      }
      if((req.method==='GET'||req.method==='HEAD') && url.pathname==='/og/default.png') {
        const image=renderOpenGraph('wrapped',{});
        res.writeHead(200,{'content-type':'image/png','content-length':image.length,'cache-control':'public, max-age=3600'});return res.end(req.method==='HEAD'?undefined:image);
      }
      let match=url.pathname.match(/^\/api\/cards\/([^/]+)$/);
      if(match && ID.test(match[1])) {
        if(req.method==='GET') { const r=await store.get(match[1]); if(!r) fail(404,'Card not found'); return json(res,200,clean(r)); }
        if(req.method==='PUT') {
          if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) fail(415,'JSON required');
          const body=await readJSON(req); onlyKeys(body,new Set(['data','version','lock']));
          const token=(req.headers.authorization ?? '').match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1] ?? '';
          return json(res,200,clean(await store.update(match[1],token,body.data,body.version,body.lock)));
        }
        if(req.method==='DELETE') {
          const token=(req.headers.authorization ?? '').match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1] ?? '';
          await store.delete(match[1],token); res.writeHead(204,{'cache-control':'no-store'}); return res.end();
        }
        fail(405,'Method not allowed');
      }
      match=url.pathname.match(/^\/og\/([A-Za-z0-9_-]{22})\.png$/);
      if((req.method==='GET'||req.method==='HEAD') && match) {
        const r=await store.get(match[1]); if(!r) fail(404,'Card not found');
        const image=renderOpenGraph(r.kind,r.data);
        res.writeHead(200,{'content-type':'image/png','content-length':image.length,'cache-control':'public, max-age=60'});return res.end(req.method==='HEAD'?undefined:image);
      }
      match=url.pathname.match(/^\/(b|w)\/([A-Za-z0-9_-]{22})$/);
      if((req.method==='GET'||req.method==='HEAD') && match) {
        const r=await store.get(match[2]); if(!r || (match[1]==='b')!==(r.kind==='bingo')) fail(404,'Card not found');
        let html=await fs.readFile(path.join(root,r.kind==='bingo'?'bingo/index.html':'wrapped/index.html'),'utf8');
        const title=r.kind==='bingo'?'My Tennis Bingo 2027 | Match Time':`${wrappedProfile(r.data).label} — My 2026 Tennis Wrapped | Match Time`;
        const description=r.kind==='bingo'?'A personal tennis predictions card for the 2027 season.':'A personal journey through a year of tennis.';
        const imageURL=new URL(`/og/${r.id}.png?v=brand-20261215-v2`,base).href, pageURL=new URL(`/${match[1]}/${r.id}`,base).href;
        html=html.replace(/<meta\s+[^>]*(?:property=["']og:(?:title|description|image|url|type)["']|name=["']twitter:card["'])[^>]*>\s*/gi,'');
        const tags=`<meta property="og:type" content="website"><meta property="og:title" content="${escapeHTML(title)}"><meta property="og:description" content="${escapeHTML(description)}"><meta property="og:url" content="${escapeHTML(pageURL)}"><meta property="og:image" content="${escapeHTML(imageURL)}"><meta property="og:image:type" content="image/png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">`;
        html=html.replace(/<\/head>/i,`${tags}</head>`);
        res.writeHead(200,{'content-type':mime['.html'],'cache-control':'no-store'});return res.end(req.method==='HEAD'?undefined:html);
      }
      if(req.method!=='GET' && req.method!=='HEAD') fail(405,'Method not allowed');
      let pathname; try { pathname=decodeURIComponent(url.pathname); } catch { fail(400,'Invalid path'); }
      if(pathname==='/') { res.writeHead(302,{location:'/wrapped/','cache-control':'no-store'}); return res.end(); }
      if(pathname.includes('\0') || pathname.split('/').some(segment=>segment==='..'||segment.startsWith('.')) || (pathname.toLowerCase().endsWith('.mjs')&&pathname!=='/wrapped/personality.mjs') || pathname.startsWith('/test/')) fail(404,'Not found');
      if(pathname.endsWith('/')) pathname+='index.html';
      // JSON files may contain private storage; only explicitly published catalogues are public.
      if(path.extname(pathname).toLowerCase()==='.json' && pathname!=='/shared/tournaments-2026.json') fail(404,'Not found');
      const filename=path.resolve(root,'.'+pathname);
      if(!filename.startsWith(path.resolve(root)+path.sep) || !mime[path.extname(filename).toLowerCase()]) fail(404,'Not found');
      let bytes; try { const real=await fs.realpath(filename); if(!real.startsWith(path.resolve(root)+path.sep)) fail(404,'Not found'); bytes=await fs.readFile(real); } catch(e) { if(e instanceof HttpError) throw e; fail(404,'Not found'); }
      if(path.extname(filename).toLowerCase()==='.html') {
        const ogURL=escapeHTML(new URL('/og/default.png?v=brand-20261215-v2',base).href);
        let html=bytes.toString('utf8').replace(/content=(['"])\/og\/default\.png\1/gi,`content="${ogURL}"`);
        if(!/<meta\s+[^>]*property=["']og:image["']/i.test(html)) html=html.replace(/<\/head>/i,`<meta property="og:image" content="${ogURL}"><meta property="og:image:type" content="image/png"></head>`);
        bytes=Buffer.from(html);
      }
      res.writeHead(200,{'content-type':mime[path.extname(filename).toLowerCase()],'content-length':bytes.length,'cache-control':'no-cache'});
      return res.end(req.method==='HEAD'?undefined:bytes);
    } catch(error) {
      if(res.headersSent) return res.destroy();
      const status=error instanceof HttpError?error.status:500;
      if(status===500) console.error('Experience request failed:',error.message);
      json(res,status,{error:status===500?'Service unavailable':error.message},status===429?{'retry-after':String(Math.ceil(rateWindowMs/1000))}:{});
    }
  });
  return server;
}

async function main() {
  const production=process.env.NODE_ENV==='production';
  const port=Number(process.env.PORT ?? 4173);
  if(!Number.isInteger(port) || port<1 || port>65535) throw new Error('PORT must be an integer between 1 and 65535');
  const publicBaseURL=process.env.PUBLIC_BASE_URL ?? (production?null:`http://localhost:${port}`);
  if(production && (!process.env.DATABASE_URL || !publicBaseURL || new URL(publicBaseURL).protocol!=='https:')) throw new Error('Production requires DATABASE_URL and HTTPS PUBLIC_BASE_URL');
  const store=process.env.DATABASE_URL?await createPostgresStore(process.env.DATABASE_URL):await createFileStore(process.env.MATCH_POINT_DATA_FILE);
  // Only trust a forwarding chain when the operator has configured the
  // exact number of reverse proxies. Direct clients cannot self-assert an IP.
  const trustProxyHops=Number(process.env.TRUST_PROXY_HOPS ?? 0);
  const server=createExperienceServer({store,publicBaseURL,trustProxyHops});
  server.listen(port,()=>console.log(`Match Time experiences listening on port ${port}`));
  async function stop(){server.close(); await store.close();}
  process.once('SIGTERM',stop); process.once('SIGINT',stop);
}
if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) main().catch(error=>{console.error(error.message);process.exitCode=1;});
