import { setTimeout as sleep } from 'node:timers/promises';

const BACKEND = 'https://match-point-rr8b.onrender.com/tennis';
export const validKey = key => /^[A-Za-z0-9_-]{1,64}$/.test(String(key ?? ''));
export const SIX_HOURS = 6 * 60 * 60 * 1000;
const retryDelay = 5000;
function unavailable(status, retryAfterMs, retryable = true) {
  return Object.assign(Error('Catalog source unavailable'), {status, retryAfterMs, retryable});
}
function waitHint(header, now) {
  if (!header) return 0;
  const delay = /^\d+$/.test(header) ? Number(header)*1000 : Date.parse(header)-now;
  return Number.isFinite(delay) ? Math.max(delay, 0) : 0;
}

// One scheduler per web server, shared by rankings, tournaments and every
// fixture window. Queueing, retrying and background refresh use the same budget.
export function createCatalogRuntime({store, concurrency=3, perMinute=48, now=()=>Date.now(),
  pause=sleep, queueTimeout=12_000, requestTimeout=11_000, storageTimeout=2_000, warn=console.warn}={}) {
  const cache=new Map(), reads=new Map(), updates=new Map(), starts=[], queue=[];
  let active=0, blockedUntil=0, lastWarning=-Infinity,storageRetryAt=0;
  const remaining=()=>Math.max(blockedUntil-now(), 0);

  async function scheduled(fn) {
    if (remaining()) throw unavailable(429,remaining());
    if (active>=concurrency) {
      if (queue.length>=48) throw unavailable(503,retryDelay);
      await new Promise((resolve,reject)=>{
        const waiter=()=>{clearTimeout(timer);resolve();};
        const timer=setTimeout(()=>{
          queue.splice(queue.indexOf(waiter),1);
          reject(unavailable(503,retryDelay));
        },queueTimeout);
        queue.push(waiter);
      });
    } else active++;
    try {
      while (starts.length && now()-starts[0]>=60000) starts.shift();
      if (starts.length>=perMinute) blockedUntil=Math.max(blockedUntil,starts[0]+60000);
      if (remaining()) throw unavailable(429,remaining());
      starts.push(now());
      return await fn();
    } finally {
      if (queue.length) queue.shift()();
      else active--;
    }
  }

  async function request(params, fetchImpl, {broad=false}={}) {
    const url=new URL(BACKEND);
    url.search=new URLSearchParams(params);
    for (let attempt=0;;attempt++) {
      try {
        return await scheduled(async()=>{
          const response=await fetchImpl(url,{signal:AbortSignal.timeout(requestTimeout),headers:{accept:'application/json'}});
          const header=name=>response.headers?.get?.(name);
          const delay=waitHint(header('retry-after'),now());
          const reason=header('x-match-point-upstream-error');
          if (response.status===429 || delay>0 || ['429','1006'].includes(reason))
            blockedUntil=Math.max(blockedUntil,now()+(delay||60000));
          if (!response.ok) {
            await response.body?.cancel?.().catch(()=>{});
            throw unavailable(response.status,remaining(),response.status>=500 || [408,429].includes(response.status));
          }
          const body=await response.json();
          // A season without fixtures is returned as {"success":1} on this plan.
          const empty=params.method==='get_fixtures'&&String(body?.success)==='1'&&Object.keys(body).length===1;
          const rows=empty?[]:body?.result;
          const code=item=>String(item?.cod??item?.code??'');
          const codes=[code(body),code(body?.error),String(body?.error??''),code(rows)];
          if(Array.isArray(rows))for(const row of rows)if(row?.cod||row?.code)codes.push(code(row));
          if (codes.includes('1006')||codes.includes('429')) {
            blockedUntil=Math.max(blockedUntil,now()+(delay||60000));
            const payment=codes.includes('1006');
            throw unavailable(payment?403:429,remaining(),!payment);
          }
          if (!Array.isArray(rows) || (body.error && body.error!=='0') || ['0','false'].includes(String(body.success)) ||
              rows.some(row=>row?.cod && row?.msg)) throw unavailable(502,0,false);
          const flagged=value=>[true,1,'1','true'].includes(value);
          const stale=header('x-match-point-cache')?.toUpperCase()==='STALE';
          if(!stale&&['1006','429','provider-error','invalid-response','empty'].includes(reason))throw unavailable(502,remaining(),false);
          const partial=response.status===206||(!stale&&reason==='partial')||
            [body,body.meta,body.pagination].some(meta=>meta&&(
              [meta.partial,meta.has_more,meta.hasMore,meta.truncated].some(flagged)||
              [false,0,'0','false'].includes(meta.complete)||Number(meta.total)>rows.length||
              meta.next_page&&!['0','false'].includes(meta.next_page)));
          return {rows, partial, stale};
        });
      } catch(error) {
        const split=broad && ([413,502,504].includes(error.status)||error.name==='TimeoutError');
        if (attempt || remaining() || error.retryable===false || error.retryAfterMs || split) throw error;
        await pause(220+Math.floor(Math.random()*180));
      }
    }
  }

  function remember(key,value) {
    cache.delete(key);
    if(cache.size>=500) cache.delete(cache.keys().next().value);
    cache.set(key,value);
    return value;
  }
  async function persist(operation, fallback) {
    if(!store||now()<storageRetryAt)return fallback;
    let timer;
    try {
      return await Promise.race([operation(),new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error('Catalog storage timeout')),storageTimeout);
      })]);
    }
    catch {
      storageRetryAt=now()+retryDelay;
      if(now()-lastWarning>=60000) {
        lastWarning=now();
        warn('Catalog storage unavailable. Check connectivity and catalog-cache.sql.');
      }
      return fallback;
    } finally {clearTimeout(timer);}
  }

  // A refresh must never replace a known-good snapshot with a failed lookup.
  // The original timestamp stays intact, including when the upstream served STALE.
  async function refresh(key, previous, loader, protect) {
    const at=now();
    function fallback(delay=retryDelay) {
      return remember(key,{...previous,stale:true,retryAt:now()+Math.max(retryDelay,delay||0)});
    }
    try {
      const loaded=await loader(previous);
      const entry={at,items:loaded.items,partial:!!loaded.partial,stale:!!loaded.stale};
      if(loaded.invalidated?.length)entry.invalidated=loaded.invalidated;
      if(previous && ((!previous.partial&&entry.partial) || entry.stale ||
          (!protect&&previous.items.length && !entry.items.length) ||
          protect?.(previous.items,entry.items,entry.invalidated))) return fallback();
      const saved=await persist(()=>store.put(key,entry),entry) || entry;
      if(saved.at<at) return remember(key,{...saved,stale:true,retryAt:now()+retryDelay});
      return remember(key,saved);
    } catch(error) {
      if(!previous) throw error;
      return fallback(error.retryAfterMs);
    }
  }
  async function lookup(key,loader,{ttl=SIX_HOURS,protect}) {
    const previous=cache.get(key) || await persist(()=>store.get(key),null);
    if(previous) {
      remember(key,previous);
      const age=now()-previous.at;
      const expiry=previous.partial||previous.stale ? retryDelay : previous.items.length ? ttl : Math.min(ttl,900000);
      if(age>=0 && age<expiry && !previous.retryAt) return previous;
      if((previous.retryAt||0)>now() || remaining()) return {...previous,stale:true};
    }
    if(!updates.has(key)) {
      const task=refresh(key,previous,loader,protect).finally(()=>updates.delete(key));
      updates.set(key,task);
    }
    if(previous) return {...previous,stale:true,refreshing:true};
    return updates.get(key);
  }

  function read(id,loader,options={}) {
    const key='v2:2026:'+id;
    if(!reads.has(key)) {
      const read=lookup(key,loader,options).finally(()=>reads.delete(key));
      reads.set(key,read);
    }
    return reads.get(key);
  }
  function state(entries) {
    const partial=entries.some(x=>!x||x.partial);
    const stale=entries.some(x=>x?.stale);
    const refreshing=entries.some(x=>x?.refreshing);
    const retryAfterMs=Math.max(remaining(),...entries.map(x=>(x?.retryAt||0)-now()),refreshing?1200:retryDelay);
    return {partial,stale,...(refreshing?{refreshing}:{}),...(stale||partial||refreshing?{retryAfterMs}:{})};
  }
  return {read,request,state,remaining,settled:()=>Promise.allSettled([...updates.values()])};
}
