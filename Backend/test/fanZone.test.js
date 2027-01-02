import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {AuthStore} from "../src/authStore.js";
import {FanZoneStore, authorizeFanOperator, validateContest, validateChoices, earnedAwards} from "../src/fanZone.js";

// All contests, users and outcomes here are synthetic security fixtures. Never
// provided to the app or deployed as real tennis data.
const questions=Array.from({length:25},(_,i)=>({id:"q"+i,label:"Synthetic question "+i,difficulty:["SAFE","BOLD","WILD"][i%3],points:1+i%3}));
const bingo={id:"synthetic-bingo",season:2099,kind:"bingo",tour:"WTA",edition:"season",startsOn:"2099-01-02",timeZone:"America/Sao_Paulo",scheduleSource:"synthetic fixture",rules:{questions,lineBonus:5,fullBonus:10}};
const prediction={id:"synthetic-slam",season:2099,kind:"predictions",tour:"ATP",edition:"slam",startsOn:"2099-01-02",timeZone:"Australia/Melbourne",scheduleSource:"synthetic fixture",rules:{questions:[{id:"winner",label:"Synthetic winner",options:["p1","p2"],points:50}]}};
const board=questions.slice(0,24).map(q=>q.id);board.splice(12,0,null);
const status=(n)=>e=>e.statusCode===n;
function adapter(db) {
  // PGlite is a single-connection engine, so connection acquisition is
  // serialized. PostgreSQL pool uses actual row locks across connections.
  let tail=Promise.resolve();
  return {
    query:(q,p)=>db.query(q,p),
    async connect() {
      let release; const turn=tail;tail=new Promise(r=>release=r); await turn;
      return {query:(q,p)=>db.query(q,p),release};
    }
  };
}

test("operator credentials and contest definitions are strict",()=>{
  assert.throws(()=>authorizeFanOperator("Bearer bad","x".repeat(48)),status(401));
  assert.throws(()=>authorizeFanOperator("Bearer a","a"),status(401));
  assert.doesNotThrow(()=>authorizeFanOperator("Bearer "+"x".repeat(48),"x".repeat(48)));
  for(const patch of [{startsOn:"2099-02-31"},{timeZone:"Invalid/Zone"},{season:2098},{rules:{...bingo.rules,questions:[...questions,questions[0]]}},{points:100}]) {
    assert.throws(()=>validateContest({...bingo,...patch}),status(400));
  }
  assert.throws(()=>validateChoices(bingo,{version:0,choices:board,userId:"victim"}),status(400));
  assert.throws(()=>validateChoices(bingo,{version:0,choices:board.map((v,i)=>i===0?"q1":v)}),status(400));
  assert.throws(()=>validateChoices(bingo,{version:0,choices:board.map((v,i)=>i===12?"q24":v)}),status(400));
  assert.throws(()=>validateChoices(prediction,{version:0,choices:{winner:"unknown"}}),status(400));
});

test("Bingo scores only verified events and all 12 lines including free center",()=>{
  const outcomes=new Map(questions.map(q=>[q.id,"yes"]));
  const awards=earnedAwards(bingo,board,outcomes);
  assert.equal(awards.length,37);
  assert.equal(awards.reduce((n,a)=>n+a[1],0),24*2+12*5+10);
  assert.equal(earnedAwards(bingo,board,new Map()).length,0);
  const incomplete=new Map(outcomes);incomplete.set("q0","no");
  assert.ok(!earnedAwards(bingo,board,incomplete).some(a=>a[0]==="full-card"));
});

test("isolated PostgreSQL: authenticated ownership, deadline, version conflicts, settlement replays and seasonal totals",async()=>{
  const db=await PGlite.create();
  try {
    const schema=await readFile(new URL("../schema.sql",import.meta.url),"utf8");
    await db.exec(schema); await db.exec(schema);
    const pool=adapter(db), mail=new Map(), auth=new AuthStore({pool,mailer:{async sendVerificationCode(message){mail.set(message.email,message.code);}}}), fan=new FanZoneStore(pool);
    const a=await auth.signUpWithEmail({email:"synthetic-a@example.invalid",username:"synthetic-a",password:"test-password"});
    const b=await auth.signUpWithEmail({email:"synthetic-b@example.invalid",username:"synthetic-b",password:"test-password"});
    await assert.rejects(()=>auth.requireUser("fake"),status(401));
    assert.equal((await auth.requireUser(a.token)).id,a.user.id);
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM auth_sessions WHERE token=$1",[a.token])).rows[0].n,0);
    assert.equal((await fan.publish(prediction)).locksAt,"2099-01-01T13:00:00.000Z");
    assert.equal((await fan.publish(bingo)).locksAt,"2099-01-02T03:00:00.000Z");
    await fan.publish(prediction);
    await assert.rejects(()=>fan.publish({...prediction,rules:{questions:[{...prediction.rules.questions[0],points:999}]}}),status(409));
    await assert.rejects(()=>fan.recordOutcome(prediction.id,{questionId:"winner",outcome:"p1",evidence:"synthetic source"}),status(409));
    await assert.rejects(()=>fan.submit(a.user.id,prediction.id,{version:0,choices:{winner:"p1"}}),status(403));
    const unverified=await auth.requireUser(a.token);
    assert.equal(unverified.competitiveEligible,false);
    await auth.requestEmailVerification(unverified);
    await assert.rejects(()=>auth.requestEmailVerification(unverified),status(429));
    const wrong=mail.get(unverified.email)==="00000000"?"FFFFFFFF":"00000000";
    await assert.rejects(()=>auth.confirmEmailVerification(unverified,{code:wrong}),status(400));
    assert.equal((await db.query("SELECT attempts FROM auth_email_verification WHERE user_id=$1",[a.user.id])).rows[0].attempts,1);
    assert.equal((await auth.confirmEmailVerification(unverified,{code:mail.get(unverified.email)})).verified,true);
    assert.equal((await auth.requireUser(a.token)).competitiveEligible,true);
    const second=await auth.requireUser(b.token);
    await auth.requestEmailVerification(second);
    await auth.confirmEmailVerification(second,{code:mail.get(second.email)});
    const first=await fan.submit(a.user.id,prediction.id,{version:0,choices:{winner:"p1"}});
    assert.equal(first.version,1);
    assert.equal(await fan.ownSubmission(b.user.id,prediction.id),null);
    assert.equal((await fan.submit(a.user.id,prediction.id,{version:0,choices:{winner:"p1"}})).version,1);
    const edit=await fan.submit(a.user.id,prediction.id,{version:1,choices:{winner:"p2"}});
    assert.equal(edit.version,2);
    await assert.rejects(()=>fan.submit(a.user.id,prediction.id,{version:0,choices:{winner:"p1"}}),status(409));
    await fan.submit(b.user.id,prediction.id,{version:0,choices:{winner:"p2"}});
    await fan.submit(a.user.id,bingo.id,{version:0,choices:board});
    // Alter only the isolated fixture's deadline to exercise lock enforcement.
    await db.query("UPDATE fan_contests SET locks_at=clock_timestamp()-interval '1 second'");
    await assert.rejects(()=>fan.submit(a.user.id,prediction.id,{version:2,choices:{winner:"p1"}}),status(409));
    await assert.rejects(()=>fan.submit(b.user.id,bingo.id,{version:0,choices:board}),status(409));
    const result={questionId:"winner",outcome:"p2",evidence:"synthetic verified result"};
    const concurrent=await Promise.all([fan.recordOutcome(prediction.id,result),fan.recordOutcome(prediction.id,result)]);
    assert.equal(concurrent.reduce((n,r)=>n+r.awardsAdded,0),2);
    assert.equal(concurrent.filter(r=>r.replayed).length,1);
    await assert.rejects(()=>fan.recordOutcome(prediction.id,{...result,outcome:"p1"}),status(409));
    for(const q of questions.slice(0,24)) await fan.recordOutcome(bingo.id,{questionId:q.id,outcome:"yes",evidence:"synthetic result"});
    assert.equal((await fan.recordOutcome(bingo.id,{questionId:"q0",outcome:"yes",evidence:"synthetic result"})).awardsAdded,0);
    const leaderboard=await fan.leaderboard(2099,a.user.id);
    assert.equal(leaderboard.length,2);
    assert.equal(leaderboard[0].points,168); // 50 + 48 + 60 + 10
    assert.equal(leaderboard[0].isCurrentUser,true);
    assert.equal(leaderboard[1].points,50);
    assert.equal((await fan.leaderboard(2098,a.user.id)).length,0);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM fan_awards")).rows[0].n,39);
    assert.deepEqual(await fan.recap(2099,a.user.id),{season:2099,points:168,rank:1,awards:38,entries:2,authoritative:true});
    const correction={correctionId:"correct-one",questionId:"q0",expectedOutcome:"yes",outcome:"no",evidence:"synthetic correction",reason:"synthetic test"};
    const corrected=await Promise.all([fan.correctOutcome(bingo.id,correction),fan.correctOutcome(bingo.id,correction)]);
    assert.equal(corrected.reduce((n,r)=>n+r.awardsAdjusted,0),5); // square, row, column, diagonal and full bonus
    assert.equal(corrected.filter(r=>r.replayed).length,1);
    const changed=await fan.ownSubmission(a.user.id,bingo.id);
    assert.equal(changed.points,92); // 118 - 1 - 3*5 - 10
    assert.equal(changed.outcomes.q0,"no");
    assert.equal(changed.locked,true);
    assert.equal((await fan.recap(2099,a.user.id)).points,142);
    await assert.rejects(()=>fan.correctOutcome(bingo.id,{...correction,reason:"different"}),status(409));
    await fan.correctOutcome(bingo.id,{...correction,correctionId:"correct-two",expectedOutcome:"no",outcome:"yes"});
    assert.equal((await fan.recap(2099,a.user.id)).points,168);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM fan_awards")).rows[0].n,39); // originals retained
    assert.equal((await db.query("SELECT count(*)::int AS n FROM fan_award_adjustments")).rows[0].n,10);
    assert.equal((await db.query("SELECT previous_evidence FROM fan_outcome_corrections WHERE correction_id=$1",["correct-one"])).rows[0].previous_evidence,"synthetic result");
    await db.query("UPDATE auth_sessions SET expires_at=clock_timestamp()-interval '1 second' WHERE user_id=$1",[a.user.id]);
    await assert.rejects(()=>auth.requireUser(a.token),status(401));
    // Account deletion cascades personal submissions and scores.
    await auth.deleteAccountForSession(b.token);
    assert.equal((await fan.leaderboard(2099,a.user.id)).length,1);
  } finally {await db.close();}
});

test("isolated PostgreSQL: durable throttling, expiration and 500-entry settlement/reconciliation",async()=>{
  const db=await PGlite.create();
  try {
    await db.exec(await readFile(new URL("../schema.sql",import.meta.url),"utf8"));
    const pool=adapter(db), mail=new Map(), auth=new AuthStore({pool,mailer:{async sendVerificationCode(m){mail.set(m.email,m.code);}}}), fan=new FanZoneStore(pool);
    const session=await auth.signUpWithEmail({email:"test-expiry@example.invalid",username:"test-expiry",password:"test-password"});
    const user=await auth.requireUser(session.token);
    await auth.requestEmailVerification(user);
    const code=mail.get(user.email);
    await db.query("UPDATE auth_email_verification SET expires_at=clock_timestamp()-interval '1 second' WHERE user_id=$1",[user.id]);
    await assert.rejects(()=>auth.confirmEmailVerification(user,{code}),status(400));
    await db.query("UPDATE auth_email_verification SET issued_at=clock_timestamp()-interval '61 seconds' WHERE user_id=$1",[user.id]);
    await auth.requestEmailVerification(user);
    const latest=mail.get(user.email);
    const wrong=latest==="00000000"?"FFFFFFFF":"00000000";
    for(let i=0;i<6;i++) await assert.rejects(()=>auth.confirmEmailVerification(user,{code:wrong}),status(400));
    await assert.rejects(()=>auth.confirmEmailVerification(user,{code:latest}),status(400));
    assert.equal((await db.query("SELECT attempts FROM auth_email_verification WHERE user_id=$1",[user.id])).rows[0].attempts,6);
    // Across independent store instances; the state lives in Postgres.
    const other=new AuthStore({pool});
    for(let i=0;i<10;i++) await assert.rejects(()=>other.loginWithEmail({identifier:user.username,password:"wrong-password"}),status(401));
    await assert.rejects(()=>auth.loginWithEmail({identifier:user.username,password:"test-password"}),status(429));

    await fan.publish(prediction);
    await db.query(`INSERT INTO auth_users(id,provider,email,username,display_name,email_verified_at)
      SELECT 'fixture-'||i,'email','fixture-'||i||'@example.invalid','fixture-'||i,'Fixture '||i,clock_timestamp()
      FROM generate_series(1,500) i`);
    await db.query(`INSERT INTO fan_submissions(contest_id,user_id,choices,version)
      SELECT $1,id,'{"winner":"p1"}'::jsonb,1 FROM auth_users WHERE id LIKE 'fixture-%'`,[prediction.id]);
    await db.query("UPDATE fan_contests SET locks_at=clock_timestamp()-interval '1 second'");
    const start=performance.now();
    const body={questionId:"winner",outcome:"p1",evidence:"synthetic load"};
    const r=await Promise.all([fan.recordOutcome(prediction.id,body),fan.recordOutcome(prediction.id,body)]);
    assert.equal(r.reduce((n,x)=>n+x.awardsAdded,0),500);
    assert.equal((await db.query("SELECT sum(points)::int AS n FROM fan_awards")).rows[0].n,25000);
    const correction={correctionId:"load-correction",questionId:"winner",expectedOutcome:"p1",outcome:"p2",evidence:"synthetic load correction",reason:"synthetic load"};
    const c=await Promise.all([fan.correctOutcome(prediction.id,correction),fan.correctOutcome(prediction.id,correction)]);
    assert.equal(c.reduce((n,x)=>n+x.awardsAdjusted,0),500);
    assert.equal((await fan.leaderboard(2099,"fixture-1")).length,0);
    assert.equal((await fan.recap(2099,"fixture-1")).points,0);
    console.log("Synthetic 500-entry settlement and correction elapsed ms:",Math.round(performance.now()-start));
  } finally {await db.close();}
});
