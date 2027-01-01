import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";

import { BetSettlementStore } from "../src/betSettlementStore.js";

test("social leaderboard is derived from settled server bets", async () => {
  const dir = await mkdtemp(join(tmpdir(), "match-point-leaderboard-"));
  try {
    const store = new BetSettlementStore(join(dir, "bets.json"));

    await store.syncProfile({
      userRecordName: "user-a",
      displayName: "Ana",
      avatarSymbol: "bolt.fill",
      points: 99_999
    });
    await store.register({
      betID: "bet-1",
      userRecordName: "user-a",
      displayName: "Ana",
      avatarSymbol: "bolt.fill",
      matchKey: "match-1",
      selection: "Player A",
      kind: "winner",
      stake: 50,
      payout: 90,
      integrityHash: "hash-1",
      createdAt: "2026-07-12T14:00:00Z"
    });
    await store.register({
      betID: "bet-2",
      userRecordName: "user-a",
      displayName: "Ana",
      avatarSymbol: "bolt.fill",
      matchKey: "match-2",
      selection: "Player B",
      kind: "winner",
      stake: 30,
      payout: 60,
      integrityHash: "hash-2",
      createdAt: "2026-07-12T15:00:00Z"
    });

    await store.settle({
      betID: "bet-1",
      status: "won",
      integrityHash: "hash-1",
      serverSettlementID: "settled-1",
      actor: "admin"
    });
    await store.settle({
      betID: "bet-2",
      status: "lost",
      integrityHash: "hash-2",
      serverSettlementID: "settled-2",
      actor: "admin"
    });

    const leaderboard = await store.leaderboard({ currentUserRecordName: "user-a" });
    assert.equal(leaderboard.length, 1);
    assert.equal(leaderboard[0].displayName, "Ana");
    assert.equal(leaderboard[0].points, 1060);
    assert.equal(leaderboard[0].wins, 1);
    assert.equal(leaderboard[0].losses, 1);
    assert.equal(leaderboard[0].currentStreak, 0);
    assert.equal(leaderboard[0].isCurrentUser, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("concurrent registrations, immutable bets and repeated settlements do not lose or duplicate scoring", async () => {
  const dir = await mkdtemp(join(tmpdir(), "match-point-leaderboard-race-"));
  try {
    const store = new BetSettlementStore(join(dir, "bets.json"));
    const bet = (i) => ({betID: "bet-" + i, userRecordName:"fan", matchKey:"match-"+i,
      selection:"Synthetic", kind:"winner", stake:10, payout:20, integrityHash:"hash-"+i});
    await Promise.all(Array.from({length:20}, (_,i)=>store.register(bet(i))));
    assert.equal((await store.stats()).bets,20);
    const first = await store.register(bet(0));
    await assert.rejects(store.register({...bet(0), payout:999}), { statusCode:409 });
    await assert.rejects(store.register({...bet(0), userRecordName:"impostor"}), { statusCode:409 });
    const settlement = {betID:first.betID,status:"won",integrityHash:first.integrityHash,serverSettlementID:"unique",actor:"admin"};
    const settled = await store.settle(settlement);
    const replays = await Promise.all(Array.from({length:10}, (_,i)=>store.settle({...settlement,serverSettlementID:"replay-"+i})));
    assert.ok(replays.every(r=>r.serverSettlementID===settled.serverSettlementID));
    await assert.rejects(store.settle({...settlement,status:"lost"}), {statusCode:409});
    await assert.rejects(store.settle({...settlement,betID:"bet-1",integrityHash:"hash-1"}), {statusCode:409});
    assert.equal((await store.leaderboard())[0].points,1020);
    assert.equal((await store.stats()).auditEvents,21);
    assert.equal((await store.leaderboard({season:new Date(first.firstSeenAt).getUTCFullYear()}))[0].points,1020);
    assert.equal((await store.leaderboard({season:new Date(first.firstSeenAt).getUTCFullYear()-1}))[0].points,1000);
    await assert.rejects(store.register({...bet(0),betID:"__proto__"}),{statusCode:400});
    await assert.rejects(store.register({...bet(99),payout:-100}),{statusCode:400});
    // A rejected write does not permanently poison the process queue.
    await store.register(bet(99));
    assert.equal((await store.stats()).bets,21);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
