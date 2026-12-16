import { createCatalogRuntime, validKey } from './catalog-runtime.mjs';

const defaultRuntime=createCatalogRuntime();

// Cache tours independently so an outage on one circuit never evicts the other.
export async function rankedPlayerCatalog({runtime=defaultRuntime,fetchImpl=fetch}={}) {
  const attempts=await Promise.allSettled(['ATP','WTA'].map(tour=>
    runtime.read('ranking:'+tour,async()=>{
      const {rows,partial,stale}=await runtime.request({method:'get_standings',event_type:tour},fetchImpl);
      const players=new Map();
      let invalid=false;
      for(const row of rows) {
        const name=row?.player_name??row?.playerName??row?.player;
        if(typeof name!=='string'||!name.trim()||name.length>80) {invalid=true;continue;}
        const key=String(row.player_key??row.playerKey??'');
        players.set(validKey(key)?key:'name:'+name,{name,tour,...(validKey(key)?{key}:{})});
      }
      if(!players.size)throw Error('Empty ranking');
      return {items:[...players.values()],partial:partial||invalid,stale};
    },{protect:(prior,next)=>next.length<prior.length*0.8})
  ));
  const entries=attempts.map(x=>x.value);
  const players=entries.flatMap(x=>x?.items||[]);
  if(!players.length)throw attempts.find(x=>x.reason)?.reason||Error('Ranking catalog unavailable');
  return {players,...runtime.state(entries)};
}
