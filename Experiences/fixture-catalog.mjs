import { validKey, SIX_HOURS } from './catalog-runtime.mjs';

const zone='America/New_York';
const currentDate=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
const months=Array.from({length:12},(_,i)=>{
  const prefix='2026-'+String(i+1).padStart(2,'0')+'-';
  return [prefix+'01',prefix+new Date(Date.UTC(2026,i+1,0)).getUTCDate()];
});

function compact({rows,stale,partial},candidate,from,to) {
  const today=currentDate.format(new Date()), items=[],invalidated=[];
  const tournament=candidate.type==='tournament';
  let invalid=false;
  for(const row of rows) {
    const date=row?.event_date;
    if(!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||
       new Date(date).toISOString().slice(0,10)!==date) {invalid=true;continue;}
    if(date<from||date>to||date>today)continue;
    const players=[row.event_first_player,row.event_second_player];
    // In doubles, *_player_key identifies a team. The individual IDs on each
    // side are essential both for lookup and for distinguishing opponents.
    const playerKeys=['first','second'].map(side=>{
      const individuals=[row[side+'_player_dp1_key'],row[side+'_player_dp2_key']]
        .filter(x=>validKey(x)&&String(x)!=='0').map(String);
      const key=row[side+'_player_key'];
      return individuals.length?individuals:validKey(key)&&String(key)!=='0'?[String(key)]:[];
    });
    const tournamentKey=String(row.tournament_key??'');
    if((tournament&&tournamentKey&&tournamentKey!==String(candidate.key)) ||
       (!tournament&&playerKeys.every(side=>side.length)&&!playerKeys.some(side=>side.includes(String(candidate.key))))) {
      invalid=true;continue;
    }
    if(/^(cancelled|canceled|postponed|not started)$/i.test(String(row.event_status??'').trim())) {
      if(validKey(row.event_key))invalidated.push(String(row.event_key));
      continue;
    }
    if(players.some(p=>typeof p!=='string'||!p.trim())) {invalid=true;continue;}
    const tournamentName=typeof row.tournament_name==='string'?row.tournament_name.trim():'';
    const round=typeof row.tournament_round==='string'?row.tournament_round.trim():'';
    const title=players.join(' vs ')+(tournamentName?' — '+tournamentName:'');
    const suffix=' ('+date+')';
    let name=title+(round?' · '+round:'')+suffix;
    if(name.length>180) name=title+suffix;
    if(name.length>180) {invalid=true;continue;}
    items.push({name,players,playerKeys,tournamentKey:tournamentKey||(tournament?String(candidate.key):''),
      tournamentName,...(validKey(row.event_key)?{id:String(row.event_key)}:{})});
  }
  return {items,invalidated,partial:partial||invalid,stale,truncated:partial};
}

function protect(previous,next,invalidated=[]) {
  // A new fixture can mask an omission even when the total stays the same.
  const ids=new Set([...next.map(x=>x.id||x.name),...invalidated]);
  return previous.some(x=>!ids.has(x.id||x.name));
}

export function fixtures(candidate,runtime,fetchImpl) {
  const tournament=candidate.type==='tournament';
  const id=(tournament?'tournament:':'player:')+candidate.key;
  async function request(from,to,broad) {
    const params={method:'get_fixtures',[tournament?'tournament_key':'player_key']:candidate.key,
      ...(broad&&tournament?{tournament_season:'2026'}:{date_start:from,date_stop:to}),timezone:zone};
    return compact(await runtime.request(params,fetchImpl,{broad}),candidate,from,to);
  }
  return runtime.read(id,async()=>{
    let annual;
    try {
      annual=await request('2026-01-01','2026-12-31',true);
      if(!annual.truncated||annual.stale)return annual;
    } catch(error) {
      // Never multiply a provider outage, account error or rate limit by twelve.
      if(runtime.remaining()||error.retryable===false&&error.status!==413||
          ![413,502,504].includes(error.status)&&error.name!=='TimeoutError')throw error;
    }
    const entries=[];
    for(let i=0;i<months.length;i+=3) {
      const results=await Promise.allSettled(months.slice(i,i+3).map(([from,to])=>
        runtime.read(id+':'+from.slice(5,7),()=>request(from,to,false),{
          protect,ttl:to<currentDate.format(new Date())?7*24*3600000:SIX_HOURS
        })));
      entries.push(...results.map(r=>r.value));
      if(runtime.remaining())break;
    }
    if(!entries.some(Boolean)&&!annual)throw Error('Fixtures unavailable');
    const partial=entries.length!==12||entries.some(x=>!x||x.partial);
    const items=entries.flatMap(x=>x?.items||[]);
    // Retain any valid rows seen in the truncated response while a month is missing.
    if(annual) {
      const known=new Set(items.map(x=>x.id||x.name));
      const missing=annual.items.filter(x=>!known.has(x.id||x.name));
      items.push(...missing);
      if(missing.length)return {items,partial:true,stale:entries.some(x=>x?.stale)};
    }
    return {items,partial,invalidated:entries.flatMap(x=>x?.invalidated||[]),stale:entries.some(x=>x?.stale)};
  },{protect});
}
