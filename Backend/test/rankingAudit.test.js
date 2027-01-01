import test from 'node:test';
import assert from 'node:assert/strict';
import { auditRankingComparison } from '../src/rankingAudit.js';
const p = (key, name, place, points) => ({ player_key: key, player: name, place, points, league: 'WTA' });
const base = {tour:'WTA', officialPublicationDate:'2026-12-28', providerObservedAt:'2027-01-01T18:25:46Z'};
const officialRows = [
  {name:'EXAMPLE, ÁNA', rank:1, points:100, providerPlayerKey:'a'},
  {name:'Example, Bea', rank:2, points:70},
  {name:'Example, Cara', rank:2, points:70}
];
test('same rank/points pair with a missing tied player cannot pass or invent an identity', () => {
  const a = auditRankingComparison({...base, officialRows, providerRows:[p('a','Ana Example',1,100), p('b','Bea Example',2,70)]});
  assert.equal(a.samePublication, null);
  assert.equal(a.mappedMatches,1);
  assert.equal(a.uniqueNameMatches,1);
  assert.deepEqual(a.pairDifferences,[{rank:2,points:70,officialCount:2,providerCount:1}]);
  assert.equal(a.unresolved[0].name,'Example, Cara');
  assert.equal(a.fullyVerified,false);
});
test('identity-level points mismatch is reported even with an equal-size feed', () => {
  const a = auditRankingComparison({...base, officialRows, providerRows:[p('a','Ana Example',1,99),p('b','Bea Example',2,70),p('c','Cara Example',2,70)]});
  assert.equal(a.differences[0].officialPoints,100);
  assert.equal(a.differences[0].providerPoints,99);
  assert.equal(a.fullyVerified,false);
});
test('same-publication verification requires confirmed mapped keys, not just name candidates', () => {
  const feed=[p('a','Ana Example',1,100),p('b','Bea Example',2,70),p('c','Cara Example',2,70)];
  assert.equal(auditRankingComparison({...base, officialRows, providerRows:feed, providerPublicationDate:'2026-12-28'}).fullyVerified,false);
  const mapped=officialRows.map((r,i)=>({...r,providerPlayerKey:feed[i].player_key}));
  assert.equal(auditRankingComparison({...base,officialRows:mapped,providerRows:feed,providerPublicationDate:'2026-12-28'}).fullyVerified,true);
  assert.equal(auditRankingComparison({...base,officialRows:mapped,providerRows:feed,providerPublicationDate:'2026-12-21'}).fullyVerified,false);
});
test('ambiguous names and duplicate identifiers are not silently matched', () => {
  const d=auditRankingComparison({...base,officialRows:[{name:'Ana Example',rank:1,points:100}],providerRows:[p('a','Ana Example',1,100),p('b','Ana Example',2,90)]});
  assert.equal(d.unresolved.length,1);
  assert.throws(()=>auditRankingComparison({...base,officialRows,providerRows:[p('a','Ana',1,100),p('a','Bea',2,90)]}),/Duplicate/);
});

test('points breakdown reconciles counted contributions and explicit adjustments, not every result', async () => {
  const {reconcilePointsBreakdown}=await import('../src/rankingAudit.js');
  const p={publicationDate:'2026-12-28',totalPoints:1350,items:[
    {editionKey:'a',points:1000,counted:true,expiryDate:'2027-03-01'},
    {editionKey:'b',points:500,counted:true,expiryDate:'2027-04-05'},
    {editionKey:'c',points:250,counted:false}
  ],adjustments:[{key:'adjustment',points:-150}]};
  const r=reconcilePointsBreakdown(p);
  assert.equal(r.matches,true);
  assert.equal(r.countedPoints,1500);
  assert.equal(r.expiringCountedItems.length,2);
  assert.equal(reconcilePointsBreakdown({...p,totalPoints:1400}).matches,false);
  assert.throws(()=>reconcilePointsBreakdown({...p,items:[{...p.items[0],expiryDate:'2026-12-28'}]}),/expired/);
  assert.throws(()=>reconcilePointsBreakdown({...p,items:[p.items[0],p.items[0]]}),/Ambiguous/);
  assert.throws(()=>reconcilePointsBreakdown({...p,items:[{editionKey:'a',points:1000,expiryDate:'2027-03-01'}]}),/Ambiguous/);
});
