import { readFile } from 'node:fs/promises';
import { validKey } from './catalog-runtime.mjs';

export const fold=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
export const tokens=s=>fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
export const normalized=s=>tokens(s).join(' ');
export const events=JSON.parse(await readFile(new URL('./shared/tournaments-2026.json',import.meta.url),'utf8'));
export const labels=event=>[...new Set([event.name,...event.aliases].map(normalized))];
const main=['265','266','267','268','269'];
const other=['273','274','285','283','276','284','305','289','288','286'];
const officialNames={
  'australian-open':['australian open'], 'roland-garros':['french open','roland garros'],
  wimbledon:['wimbledon','the championships'], 'us-open':['us open'],
  queens:['london','queens','queen s club'], washington:['washington','washington dc'],
  // These three provider labels include the main draw up to the 2026 final.
  athens:['athens','athens open','athens greece','athens greece qualification'],
  memphis:['memphis','memphis classic','memphis usa','memphis usa qualification'],
  lyon:['lyon','lyon open','lyon france','lyon france qualification'],
  'atp-finals':['finals turin','atp finals'], 'wta-finals':['finals riyadh','finals indian wells','wta finals'],
  'next-gen':['next gen finals jeddah','next gen finals','next gen atp finals'],
  'united-cup':['united cup','united cup teams'], 'laver-cup':['laver cup'],
  'six-kings-slam':['six kings slam','six kings'], 'paris-masters':['paris masters','rolex paris masters']
};

const rules=events.map(event=>{
  const tours=event.categories.map(c=>c.split(' ')[0]);
  const sides=new Set(tours.filter(t=>t==='ATP'||t==='WTA'));
  if(event.id==='wta-finals')sides.add('WTA');
  if(['atp-finals','next-gen'].includes(event.id))sides.add('ATP');
  const names=officialNames[event.id]||labels(event);
  const special=tours.includes('Team')||tours.includes('Exhibition');
  return {event,sides,names,special};
});

function identify(key,name,type,surface) {
  if(name==='paris') {
    if(((key==='1725'&&type==='265')||(key==='1726'&&type==='267'))&&surface==='hard indoor')return 'paris-masters';
    return null;
  }
  const circuit=['265','267'].includes(type)?'ATP':['266','268'].includes(type)?'WTA':null;
  const found=rules.filter(({event,sides,names,special})=>{
    if(type&&!main.includes(type)&&!special)return false;
    if(type&&sides.size&&!sides.has(circuit))return false;
    if(event.id==='davis-cup')return /^davis cup( |$)/.test(name);
    if(event.id==='bjk-cup')return /^(billie jean king cup|fed cup)( |$)/.test(name);
    if(event.id==='queens'&&name==='london'&&surface&&surface!=='grass')return false;
    return names.includes(name);
  });
  return found.length===1?found[0].event.id:null;
}

// get_tournaments includes historical editions, team ties, juniors and ITF.
// Only fixture dates establish season coverage. A city alias is a search hint,
// never proof that every event held in that city is the same tournament.
export function providerEvents(rows) {
  const index=new Map();
  for(const row of rows) {
    if(!validKey(row?.tournament_key)||typeof row.tournament_name!=='string'||!row.tournament_name.trim()) continue;
    const key=String(row.tournament_key), type=String(row.event_type_key??'');
    if(type&&!main.includes(type)&&!other.includes(type))continue;
    const full=normalized(row.tournament_name);
    const name=full.replace(/^(atp|wta) (?!finals$)/,'');
    const eventId=identify(key,name,type,normalized(row.tournament_sourface??row.tournament_surface));
    // Do not mislabel ambiguous "Paris" records as either of the two big events.
    if(name==='paris'&&!eventId)continue;
    index.set(key,{key,name,type,eventId});
  }
  return [...index.values()];
}

export function resolveTournaments(query,items,{discover=false}={}) {
  const q=normalized(query);
  const exact=events.filter(event=>labels(event).includes(q));
  const selected=exact.length?exact:events.filter(event=>labels(event).some(n=>n.includes(q)));
  const candidates=[];
  for(const row of items) {
    const event=selected.find(event=>event.id===row.eventId);
    if(!event && !(discover&&!selected.length&&main.includes(row.type)&&
       q.split(' ').every(word=>row.name.split(' ').some(part=>part.startsWith(word))))) continue;
    candidates.push({type:'tournament',key:row.key,canonicalName:event?.name});
  }
  const missing=selected.some(event=>!candidates.some(c=>c.canonicalName===event.name));
  return {candidates,missing};
}

export async function tournamentIndex(runtime,fetchImpl) {
  return runtime.read('tournaments',async()=>{
    const {rows,partial,stale}=await runtime.request({method:'get_tournaments'},fetchImpl);
    const items=providerEvents(rows);
    if(!items.length)throw Error('Missing tournament catalogue');
    return {items,partial:partial||rows.some(row=>!validKey(row?.tournament_key)||!row.tournament_name?.trim?.()),stale};
  },{protect:(previous,next)=>next.length<previous.length*0.9});
}
