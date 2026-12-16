import { createHash } from 'node:crypto';
import { createCatalogRuntime, validKey } from './catalog-runtime.mjs';
import { rankedPlayerCatalog } from './player-catalog.mjs';
import { fixtures } from './fixture-catalog.mjs';
import { events, fold, labels, normalized, resolveTournaments, tokens, tournamentIndex } from './tournament-catalog.mjs';

const defaultRuntime=createCatalogRuntime();
const aliases=events.flatMap(event=>labels(event).map(name=>({event,name})))
  .filter(x=>x.name.length>=3).sort((a,b)=>b.name.length-a.name.length);
const namesMatch=(name,term)=>{
  const words=tokens(name), query=tokens(term);
  return query.length>0&&query.every(word=>words.some(actual=>actual.startsWith(word)));
};
function playerCandidates(query,players) {
  const ranked=players.filter(p=>validKey(p.key));
  const q=normalized(query);
  if(aliases.some(a=>a.name===q))return {found:[]};
  const alias=aliases.find(a=>(' '+q+' ').includes(' '+a.name+' '));
  const remainder=alias?(' '+q+' ').replace(' '+alias.name+' ',' ').trim():q;
  const split=value=>value.split(/\s+(?:vs|versus|x)\s+/i).map(x=>x.trim()).filter(Boolean);
  // Try real player names before removing a city that may be a surname.
  for(const term of new Set([q,remainder])) {
    const parts=split(term);
    const groups=parts.map(part=>ranked.filter(p=>namesMatch(p.name,part)));
    if(groups.length<=2&&groups.every(g=>g.length)) {
      return {found:groups.flat(),groups:groups.length===2?groups:null,alias:term===q?null:alias};
    }
  }
  const words=new Set(tokens(remainder));
  const found=ranked.filter(p=>{
    const last=tokens(p.name).at(-1);
    return last?.length>=3&&words.has(last);
  });
  const playerWords=found.flatMap(p=>tokens(p.name));
  const context=tokens(remainder).filter(word=>!['vs','versus','x'].includes(word)&&!playerWords.some(w=>w===word||(word.length===1&&w.startsWith(word))));
  const surnames=[...new Set(found.map(p=>tokens(p.name).at(-1)))];
  const opponents=surnames.length===2?surnames.map(last=>found.filter(p=>tokens(p.name).at(-1)===last)):null;
  return {found,alias,context,groups:opponents};
}
function pairMatches(match,groups) {
  const matchesGroup=(group,i)=>group.some(p=>match.playerKeys[i].length?
    match.playerKeys[i].includes(String(p.key)):namesMatch(match.players[i],tokens(p.name).at(-1)));
  return matchesGroup(groups[0],0)&&matchesGroup(groups[1],1)||matchesGroup(groups[0],1)&&matchesGroup(groups[1],0);
}
function contextualMatch(match,event,byKey) {
  if(match.tournamentKey&&byKey.has(match.tournamentKey))return byKey.get(match.tournamentKey)===event.name;
  const name=normalized(match.tournamentName).replace(/^(atp|wta) /,'');
  return name===normalized(event.name)||labels(event).some(label=>label===name&&
    !aliases.some(x=>x.event!==event&&(' '+x.name+' ').includes(' '+name+' ')));
}
function hash(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('base64url').slice(0,16);
}
function invalidCursor() {
  throw Object.assign(Error('Invalid or expired catalog cursor'),{invalidCursor:true});
}

// Cursor positions refer to a fingerprint of the ordered, server-resolved
// candidates and of the current result page. No URL or provider key is accepted.
export async function searchMatches(query,{fetchImpl=fetch,runtime=defaultRuntime,playerSource,
  discover=playerSource===undefined,cursor='',pageSize=3000}={}) {
  const q=fold(query);
  if(q.length<3||q.length>80||!normalized(q))return {matches:[],partial:false};
  let sourceError;
  // A full tournament label already determines the lookup. Waiting for both
  // rankings here exhausted the same request budget as the tournament draws
  // and reported unrelated player outages on otherwise complete searches.
  const exactEvent=aliases.some(a=>a.name===normalized(q));
  const catalog=exactEvent?{players:[],partial:false}:await (playerSource?playerSource():rankedPlayerCatalog({runtime,fetchImpl}))
    .catch(error=>{sourceError=error;return {players:[],partial:true};});
  const {found,groups,alias,context}=playerCandidates(q,catalog.players);
  const sources=[catalog],byKey=new Map();
  let candidates=found,missing=false;
  let index;
  async function loadIndex() {
    if(!index) {
      index=await tournamentIndex(runtime,fetchImpl);
      sources.push(index);
      const names=new Map(events.map(e=>[e.id,e.name]));
      for(const row of index.items)if(row.eventId)byKey.set(row.key,names.get(row.eventId));
    }
    return index.items;
  }
  if(!found.length&&!groups&&(discover||alias||aliases.some(x=>x.name.includes(normalized(q))))) {
    const resolved=resolveTournaments(alias?.name||q,await loadIndex(),{discover});
    candidates=resolved.candidates;
    missing=resolved.missing;
  }
  if(!candidates.length) {
    if(sourceError||(!catalog.players.length&&catalog.partial))throw sourceError||Error('Player catalog unavailable');
    const state=runtime.state(sources);
    return {matches:[],scopeLimited:true,...state,...(missing?{partial:true,retryable:false}:{})};
  }
  const all=[...new Map(candidates.map(c=>[String(c.key),c])).values()];
  const width=all[0].type==='tournament'?16:4;
  const signature=hash([q,pageSize,all.map(c=>[c.type,c.key])]);
  const [key,startValue,offsetValue,pageHash,extra]=cursor.split('.');
  const start=cursor?Number(startValue):0,offset=cursor?Number(offsetValue):0;
  if(cursor&&(extra!==undefined||signature!==key||!Number.isSafeInteger(start)||start<0||start>=all.length||
      start%width!==0||!Number.isSafeInteger(offset)||offset<0||offset%pageSize!==0||!pageHash))invalidCursor();
  const page=all.slice(start,start+width);
  const results=await Promise.allSettled(page.map(p=>fixtures(p,runtime,fetchImpl)));
  if(results.every(x=>x.status==='rejected'))throw results[0].reason;
  sources.push(...results.map(x=>x.value));
  let matches=results.flatMap(x=>x.value?.items||[]);
  if(!index&&(alias||matches.some(x=>x.tournamentKey&&['paris','french open','finals riyadh','london','tokyo'].includes(normalized(x.tournamentName))))) {
    try {await loadIndex();}catch {sources.push(null);}
  }
  if(alias&&found.length)matches=matches.filter(match=>contextualMatch(match,alias.event,byKey));
  if(context?.length&&(alias||found.length))matches=matches.filter(match=>namesMatch(match.name,context.join(' ')));
  if(groups)matches=matches.filter(match=>pairMatches(match,groups));
  const unique=new Map();
  for(const match of matches) {
    let {name,id,tournamentName,tournamentKey}=match;
    const canonical=byKey.get(tournamentKey);
    if(canonical&&tournamentName)name=name.replace(' — '+tournamentName,' — '+canonical);
    if(name.length>180){missing=true;continue;}
    unique.set((id||'')+':'+fold(name),{name,...(id?{id}:{})});
  }
  const entries=[...unique.values()];
  if(offset&&(pageHash!==hash(entries)||offset>=entries.length))invalidCursor();
  const next=offset+pageSize;
  const nextCursor=next<entries.length?[signature,start,next,hash(entries)].join('.'):
    start+width<all.length?[signature,start+width,0,'next'].join('.'):'';
  const state=runtime.state(sources);
  // The public endpoint communicates pagination separately from degraded
  // coverage. Preserve the old capped helper's partial indicator for callers.
  const capped=pageSize===3000&&!!nextCursor;
  return {matches:entries.slice(offset,next),scopeLimited:true,...state,
    partial:state.partial||missing||capped,
    ...(nextCursor?{nextCursor}:{}),
    ...(!state.partial&&!state.stale&&(missing||capped)?{retryable:false}:{})};
}
