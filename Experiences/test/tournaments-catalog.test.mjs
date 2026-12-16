import test from 'node:test';
import assert from 'node:assert/strict';
import {events as list, providerEvents, resolveTournaments} from '../tournament-catalog.mjs';

test('2026 tournament catalogue contains each required tour level and special event',()=>{
  assert.equal(new Set(list.map(x=>x.id)).size,list.length);
  assert.equal(new Set(list.map(x=>x.name.toLocaleLowerCase())).size,list.length);
  for(const [category,count] of Object.entries({'Grand Slam':4,'ATP Masters 1000':9,'ATP 500':16,'WTA 1000':10,'WTA 500':17}))assert.equal(list.filter(x=>x.categories.includes(category)).length,count,category);
  for(const id of ['davis-cup','bjk-cup','six-kings-slam','atp-finals','wta-finals','next-gen','united-cup','laver-cup'])assert.ok(list.some(x=>x.id===id),id);
  assert.ok(list.find(x=>x.id==='six-kings-slam').categories.includes('Exhibition'));
  assert.deepEqual(list.find(x=>x.id==='canada').categories,['ATP Masters 1000','WTA 1000']);
  assert.ok(list.find(x=>x.id==='canada').aliases.includes('Toronto'));
});

// 2026 ATP calendar: https://www.atptour.com/en/news/what-is-the-2026-atp-tour-calendar
// WTA results through Nov 1: https://wtafiles.wtatennis.com/pdf/matchnotes/2026/808_preview.pdf (pp. 20–21)
// The final week also included Hong Kong (WTA 1074) and Chennai (WTA 1148).
test('all named 2026 ATP and WTA 250 events are searchable without duplicating joint events',()=>{
  const tours={
    'ATP 250':[
      'brisbane','hong-kong','adelaide','auckland','montpellier','buenos-aires','delray-beach',
      'santiago','bucharest','houston','marrakech','geneva','stuttgart-atp','hertogenbosch',
      'mallorca','eastbourne','bastad','gstaad','umag','kitzbuhel','estoril','los-cabos',
      'winston-salem','chengdu','hangzhou','almaty','brussels','lyon','stockholm'
    ],
    'WTA 250':[
      'auckland','hobart','ostrava','cluj-napoca','austin','bogota','rouen','rabat','hertogenbosch',
      'nottingham','eastbourne','athens','iasi','prague','hamburg','memphis','sao-paulo','seoul',
      'osaka','guangzhou','hong-kong','chennai'
    ]
  };
  for(const [tour,ids] of Object.entries(tours)){
    const entries=list.filter(e=>e.categories.includes(tour));
    assert.deepEqual(entries.map(e=>e.id).sort(),ids.sort(),tour);
    for(const e of entries)assert.ok(e.aliases.length>0,e.name);
  }
  for(const id of ['brisbane','adelaide'])assert.deepEqual(list.find(e=>e.id===id).categories,['ATP 250','WTA 500']);
  assert.deepEqual(list.find(e=>e.id==='hamburg').categories,['ATP 500','WTA 250']);
});

test('provider labels and accented city aliases remain distinct across circuits and finals hosts',()=>{
  const rows=[
    [2068,265,'Stuttgart'],[1977,266,'Stuttgart'],[2205,266,'Livesport Prague Open'],
    [12991,266,'Sao Paulo'],[1854,265,'Sao Paulo'],[2067,265,'Bastad'],
    [2050,266,'Hertogenbosch'],[2051,265,'Hertogenbosch'],[11335,266,'Iasi'],
    [1666,266,'Osaka'],[1223,265,'Tokyo'],[3076,266,'Tokyo'],
    [3195,266,'Finals - Riyadh'],[1898,266,'WTA Indian Wells'],[1903,265,'ATP Indian Wells']
  ].map(([tournament_key,event_type_key,tournament_name])=>({tournament_key,event_type_key,tournament_name}));
  const items=providerEvents(rows);
  function ids(q){return resolveTournaments(q,items).candidates.map(c=>Number(c.key)).sort((a,b)=>a-b)}
  assert.deepEqual(ids('BOSS Open'),[2068]);
  assert.deepEqual(ids('Porsche Tennis Grand Prix'),[1977]);
  assert.deepEqual(ids('Prague'),[2205]);
  assert.deepEqual(ids('São Paulo'),[12991]);
  assert.deepEqual(ids('Båstad'),[2067]);
  assert.deepEqual(ids('Iași'),[11335]);
  assert.deepEqual(ids('Libema Open'),[2050,2051]);
  assert.deepEqual(ids('Osaka'),[1666]);
  assert.deepEqual(ids('Japan Open'),[1223]);
  assert.deepEqual(ids('WTA Finals Indian Wells'),[3195]);
  assert.deepEqual(ids('Indian Wells'),[1898,1903]);
  assert.ok(!list.find(e=>e.id==='wta-finals').aliases.some(a=>a.includes('Riyadh')));
  assert.deepEqual(ids('Riyadh'),[]);
});
