import { createHash, timingSafeEqual } from "node:crypto";

const error = (statusCode, message) => Object.assign(new Error(message), {statusCode});
const check = (condition, message) => { if (!condition) throw error(400, message); };
const key = (v) => typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,79}$/.test(v);
const points = (v) => Number.isInteger(v) && v >= 0 && v <= 10000;
const object = v => v && typeof v === "object" && !Array.isArray(v);
function fields(v, names) { check(object(v) && Object.keys(v).every(k => names.includes(k)), "Unexpected fields"); }
function bounded(v, max) { return typeof v === "string" && v.trim().length > 0 && v.length <= max && !/[\x00-\x1f\x7f]/.test(v); }
const stable = v => Array.isArray(v) ? v.map(stable) : object(v) ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])) : v;
const same = (a,b) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));

export async function transaction(pool, operation) {
  if (!pool || typeof pool.connect !== "function") throw error(503, "Persistent transaction store unavailable");
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const result = await operation(db);
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await db.query("ROLLBACK").catch(()=>{});
    throw e;
  } finally { db.release(); }
}

function seasonValue(v) { check(Number.isInteger(v) && v >= 1900 && v <= 2200, "Invalid season"); return v; }

export function validateContest(v) {
  fields(v, ["id","season","kind","tour","edition","startsOn","timeZone","scheduleSource","rules"]);
  check(key(v.id) && key(v.edition) && ["predictions","bingo"].includes(v.kind) && ["ATP","WTA"].includes(v.tour), "Invalid contest");
  seasonValue(v.season);
  check(typeof v.startsOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.startsOn) && Number(v.startsOn.slice(0,4))===v.season, "Invalid edition date");
  const date = new Date(v.startsOn+"T00:00:00Z");
  check(Number.isFinite(+date) && date.toISOString().slice(0,10)===v.startsOn, "Invalid edition date");
  check(typeof v.timeZone === "string" && /^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)+$/.test(v.timeZone), "IANA time zone required");
  try { new Intl.DateTimeFormat("en", {timeZone:v.timeZone}); } catch { throw error(400,"Invalid time zone"); }
  check(bounded(v.scheduleSource,400), "Verified schedule reference required");
  const r = v.rules;
  fields(r, v.kind==="bingo" ? ["questions","lineBonus","fullBonus"] : ["questions"]);
  check(Array.isArray(r.questions) && r.questions.length >= (v.kind==="bingo"?24:1) && r.questions.length <= 250, "Invalid number of questions");
  const ids = new Set();
  for (const q of r.questions) {
    fields(q,v.kind==="bingo"?["id","label","difficulty","points"]:["id","label","options","points"]);
    check(key(q.id) && !ids.has(q.id) && bounded(q.label,200) && points(q.points) && q.points>0,"Invalid question");
    ids.add(q.id);
    if (v.kind==="bingo") check(["SAFE","BOLD","WILD"].includes(q.difficulty),"Invalid difficulty");
    else {
      check(Array.isArray(q.options) && q.options.length>=2 && q.options.length<=256 && new Set(q.options).size===q.options.length && q.options.every(key),"Invalid prediction options");
    }
  }
  if (v.kind==="bingo") check(points(r.lineBonus) && points(r.fullBonus),"Invalid bonuses");
  return v;
}

export function validateChoices(contest, body) {
  fields(body, ["version","choices"]);
  check(Number.isInteger(body.version) && body.version>=0 && body.version<2147483647,"Invalid version");
  const rules = contest.rules;
  const questions = new Map(rules.questions.map(q=>[q.id,q]));
  if (contest.kind==="bingo") {
    const c = body.choices;
    check(Array.isArray(c) && c.length===25 && c[12]===null,"A 5×5 card must have the free center");
    const chosen = c.filter((_,i)=>i!==12);
    check(new Set(chosen).size===24 && chosen.every(i=>questions.has(i)),"Choose 24 different authorized questions");
    return c;
  }
  check(object(body.choices) && Object.keys(body.choices).length===questions.size,"All prediction questions are required");
  for (const [id, value] of Object.entries(body.choices)) check(questions.get(id)?.options.includes(value),"Unknown prediction choice");
  return Object.fromEntries(Object.entries(body.choices).sort(([a],[b])=>a.localeCompare(b)));
}

const lines = [
  ...Array.from({length:5},(_,r)=>Array.from({length:5},(_,c)=>r*5+c)),
  ...Array.from({length:5},(_,c)=>Array.from({length:5},(_,r)=>r*5+c)),
  [0,6,12,18,24],[4,8,12,16,20]
];
export function earnedAwards(contest, choices, outcomes) {
  const awards = [];
  const add = (key, amount) => { if (amount>0) awards.push([key,amount]); };
  const byId = new Map(contest.rules.questions.map(q=>[q.id,q]));
  if (contest.kind==="predictions") {
    for (const [id, choice] of Object.entries(choices)) if (outcomes.get(id)===choice) add("question:"+id,byId.get(id).points);
  } else {
    const marked = choices.map((id,i)=>i===12 || outcomes.get(id)==="yes");
    choices.forEach((id,i)=>{if(i!==12 && marked[i]) add("question:"+id,byId.get(id).points);});
    lines.forEach((line,i)=>{if(line.every(p=>marked[p])) add("line:"+i,contest.rules.lineBonus);});
    if(marked.every(Boolean)) add("full-card",contest.rules.fullBonus);
  }
  return awards;
}

export class FanZoneStore {
  constructor(pool) { this.pool=pool; }
  async publish(raw) {
    const v=validateContest(raw);
    return transaction(this.pool,async db=>{
      // Deadline is the start of the main-draw date in its own time zone.
      // No device clock, client calculated deadline or provider guesses.
      const result=await db.query(`INSERT INTO fan_contests(id,season,kind,tour,edition,starts_on,time_zone,locks_at,rules,schedule_source)
      SELECT $1,$2,$3,$4,$5,$6::date,$7,($6::date::timestamp AT TIME ZONE $7),$8::jsonb,$9
      WHERE ($6::date::timestamp AT TIME ZONE $7)>clock_timestamp()
      ON CONFLICT DO NOTHING RETURNING *`,[v.id,v.season,v.kind,v.tour,v.edition,v.startsOn,v.timeZone,JSON.stringify(v.rules),v.scheduleSource]);
      if(result.rows[0]) return present(result.rows[0]);
      const row=(await db.query("SELECT * FROM fan_contests WHERE id=$1 FOR UPDATE",[v.id])).rows[0];
      if(row && row.season===v.season && row.kind===v.kind && row.tour===v.tour && row.edition===v.edition &&
        dateString(row.starts_on)===v.startsOn && row.time_zone===v.timeZone && same(row.rules,v.rules) && row.schedule_source===v.scheduleSource) return present(row);
      throw error(409,"Contest already exists, or deadline passed; rules cannot be overwritten");
    });
  }
  async contests(season) {
    const r=await this.pool.query("SELECT *,locks_at<=clock_timestamp() AS locked FROM fan_contests WHERE season=$1 ORDER BY starts_on,id",[seasonValue(season)]);
    return r.rows.map(present);
  }
  async ownSubmission(userId, id) {
    check(key(id),"Invalid contest ID");
    // One statement/snapshot, no cross-device mixture of revision/results.
    const r=await this.pool.query(`SELECT s.choices,s.version,s.updated_at,c.locks_at<=clock_timestamp() AS locked,
      COALESCE((SELECT jsonb_object_agg(question_id,outcome) FROM fan_outcomes WHERE contest_id=c.id AND c.locks_at<=clock_timestamp()),'{}'::jsonb) AS outcomes,
      COALESCE((SELECT SUM(points) FROM (
        SELECT points FROM fan_awards WHERE contest_id=c.id AND user_id=s.user_id
        UNION ALL SELECT delta FROM fan_award_adjustments WHERE contest_id=c.id AND user_id=s.user_id
      ) a),0)::int AS points
      FROM fan_submissions s JOIN fan_contests c ON c.id=s.contest_id WHERE c.id=$1 AND s.user_id=$2`,[id,userId]);
    return r.rows[0]??null;
  }
  async submit(userId,id,body) {
    check(key(id),"Invalid contest ID");
    return transaction(this.pool,async db=>{
      const c=(await db.query("SELECT * FROM fan_contests WHERE id=$1 FOR UPDATE",[id])).rows[0];
      if(!c) throw error(404,"Contest unavailable");
      const eligible=(await db.query("SELECT provider,email_verified_at FROM auth_users WHERE id=$1",[userId])).rows[0];
      if(!eligible || (eligible.provider!=="apple" && !eligible.email_verified_at)) throw error(403,"Verify your email before entering the competition");
      const choices=validateChoices(c,body);
      const old=(await db.query("SELECT * FROM fan_submissions WHERE contest_id=$1 AND user_id=$2",[id,userId])).rows[0];
      // Idempotent exact replay, including an interrupted request after lock.
      if(old && same(old.choices,choices) && (body.version===old.version || body.version===old.version-1)) return clean(old);
      if((old?.version??0)!==body.version) throw error(409,"Submission changed; reload before saving");
      const r=await db.query(`INSERT INTO fan_submissions(contest_id,user_id,choices,version)
        SELECT $1,$2,$3::jsonb,1 FROM fan_contests WHERE id=$1 AND locks_at>clock_timestamp()
        ON CONFLICT(contest_id,user_id) DO UPDATE SET choices=EXCLUDED.choices,version=fan_submissions.version+1,updated_at=clock_timestamp()
        WHERE fan_submissions.version=$4 AND (SELECT locks_at FROM fan_contests WHERE id=$1)>clock_timestamp()
        RETURNING *`,[id,userId,JSON.stringify(choices),body.version]);
      if(!r.rows[0]) throw error(409,"Contest locked");
      return clean(r.rows[0]);
    });
  }
  async recordOutcome(id,body) {
    check(key(id),"Invalid contest ID");
    fields(body,["questionId","outcome","evidence"]);
    check(key(body.questionId) && key(body.outcome) && bounded(body.evidence,400),"Verified result reference required");
    return transaction(this.pool,async db=>{
      const c=(await db.query("SELECT *, locks_at<=clock_timestamp() AS locked FROM fan_contests WHERE id=$1 FOR UPDATE",[id])).rows[0];
      if(!c) throw error(404,"Contest unavailable");
      if(!c.locked) throw error(409,"Cannot settle before the contest locks");
      const q=c.rules.questions.find(q=>q.id===body.questionId);
      check(q && (c.kind==="bingo"?["yes","no"].includes(body.outcome):q.options.includes(body.outcome)),"Unknown outcome");
      const before=(await db.query("SELECT * FROM fan_outcomes WHERE contest_id=$1 AND question_id=$2",[id,q.id])).rows[0];
      if(before && before.outcome!==body.outcome) throw error(409,"Conflicting outcome; audited correction required");
      await db.query("INSERT INTO fan_outcomes(contest_id,question_id,outcome,evidence) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING",[id,q.id,body.outcome,body.evidence]);
      const awardsAdded=before ? 0 : await reconcileAwards(db,c,"outcome:"+q.id);
      return {contestId:id,questionId:q.id,replayed:Boolean(before),awardsAdded};
    });
  }
  async correctOutcome(id,body) {
    check(key(id),"Invalid contest ID");
    fields(body,["correctionId","questionId","expectedOutcome","outcome","evidence","reason"]);
    check(key(body.correctionId)&&key(body.questionId)&&key(body.expectedOutcome)&&key(body.outcome)&&
      body.expectedOutcome!==body.outcome&&bounded(body.evidence,400)&&bounded(body.reason,400),"Invalid correction");
    return transaction(this.pool,async db=>{
      const c=(await db.query("SELECT *,locks_at<=clock_timestamp() AS locked FROM fan_contests WHERE id=$1 FOR UPDATE",[id])).rows[0];
      if(!c) throw error(404,"Contest unavailable");
      if(!c.locked) throw error(409,"Contest not locked");
      const q=c.rules.questions.find(q=>q.id===body.questionId);
      check(q&&(c.kind==="bingo"?["yes","no"].includes(body.outcome):q.options.includes(body.outcome)),"Unknown outcome");
      const replay=(await db.query("SELECT * FROM fan_outcome_corrections WHERE contest_id=$1 AND correction_id=$2",[id,body.correctionId])).rows[0];
      if(replay) {
        if(replay.question_id!==body.questionId||replay.previous_outcome!==body.expectedOutcome||replay.corrected_outcome!==body.outcome||replay.evidence!==body.evidence||replay.reason!==body.reason)throw error(409,"Correction ID already used");
        return {replayed:true,awardsAdjusted:0};
      }
      const before=(await db.query("SELECT outcome,evidence FROM fan_outcomes WHERE contest_id=$1 AND question_id=$2",[id,q.id])).rows[0];
      if(!before||before.outcome!==body.expectedOutcome)throw error(409,"Outcome changed; reload evidence before correcting");
      await db.query("INSERT INTO fan_outcome_corrections(contest_id,correction_id,question_id,previous_outcome,previous_evidence,corrected_outcome,evidence,reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",[id,body.correctionId,q.id,before.outcome,before.evidence,body.outcome,body.evidence,body.reason]);
      await db.query("UPDATE fan_outcomes SET outcome=$3,evidence=$4 WHERE contest_id=$1 AND question_id=$2",[id,q.id,body.outcome,body.evidence]);
      return {replayed:false,awardsAdjusted:await reconcileAwards(db,c,"correction:"+body.correctionId)};
    });
  }
  async recap(season,userId) {
    seasonValue(season);
    const r=await this.pool.query(`WITH effective AS (
       SELECT a.contest_id,a.user_id,a.award_key,SUM(a.points)::int AS points
       FROM (SELECT contest_id,user_id,award_key,points FROM fan_awards UNION ALL SELECT contest_id,user_id,award_key,delta FROM fan_award_adjustments) a
       JOIN fan_contests c ON c.id=a.contest_id WHERE c.season=$1 GROUP BY 1,2,3 HAVING SUM(a.points)>0
      ), totals AS (SELECT user_id,SUM(points)::bigint AS points,COUNT(*)::int AS awards FROM effective GROUP BY user_id),
      ranked AS (SELECT *,row_number() OVER(ORDER BY points DESC,awards DESC,user_id ASC)::int AS rank FROM totals)
      SELECT COALESCE((SELECT points FROM ranked WHERE user_id=$2),0) AS points,
        (SELECT rank FROM ranked WHERE user_id=$2) AS rank,
        COALESCE((SELECT awards FROM ranked WHERE user_id=$2),0) AS awards,
        (SELECT count(*)::int FROM fan_submissions s JOIN fan_contests c ON c.id=s.contest_id WHERE s.user_id=$2 AND c.season=$1) AS entries`,[season,userId]);
    const x=r.rows[0];
    return {season,points:Number(x.points),rank:x.rank,awards:x.awards,entries:x.entries,authoritative:true};
  }

  async leaderboard(season, userId, limit=50) {
    seasonValue(season); check(Number.isInteger(limit)&&limit>=1&&limit<=100,"Invalid limit");
    const r=await this.pool.query(`WITH effective AS (
        SELECT a.contest_id,a.user_id,a.award_key,SUM(a.points) AS points
        FROM (SELECT contest_id,user_id,award_key,points FROM fan_awards UNION ALL SELECT contest_id,user_id,award_key,delta FROM fan_award_adjustments) a
        JOIN fan_contests c ON c.id=a.contest_id WHERE c.season=$1 GROUP BY 1,2,3 HAVING SUM(a.points)>0
      ) SELECT u.id,u.display_name,sum(a.points)::bigint AS points,count(*)::int AS awards
      FROM effective a JOIN auth_users u ON u.id=a.user_id
      GROUP BY u.id,u.display_name ORDER BY points DESC,awards DESC,u.id ASC LIMIT $2`,[season,limit]);
    return r.rows.map((x,i)=>({rank:i+1,displayName:x.display_name,points:Number(x.points),awards:x.awards,isCurrentUser:x.id===userId}));
  }
}
// Reconcile against the *effective* ledger, not just original credits.
 // One SQL batch per 5000 changes instead of one network round-trip per user.
async function reconcileAwards(db,c,eventKey) {
  const results=await db.query("SELECT question_id,outcome FROM fan_outcomes WHERE contest_id=$1",[c.id]);
  const outcomes=new Map(results.rows.map(r=>[r.question_id,r.outcome]));
  const submissions=await db.query("SELECT user_id,choices FROM fan_submissions WHERE contest_id=$1",[c.id]);
  const existing=await db.query(`SELECT user_id,award_key,SUM(points)::int AS points
    FROM (SELECT user_id,award_key,points FROM fan_awards WHERE contest_id=$1 UNION ALL
      SELECT user_id,award_key,delta FROM fan_award_adjustments WHERE contest_id=$1) a GROUP BY 1,2`,[c.id]);
  const byUser=new Map();
  for(const row of existing.rows){if(!byUser.has(row.user_id))byUser.set(row.user_id,new Map());byUser.get(row.user_id).set(row.award_key,row.points);}
  const initial=[],adjustments=[];
  for(const s of submissions.rows){
    const previous=byUser.get(s.user_id)??new Map(),desired=new Map(earnedAwards(c,s.choices,outcomes));
    for(const award of new Set([...previous.keys(),...desired.keys()])){
      const delta=(desired.get(award)??0)-(previous.get(award)??0);
      if(!delta)continue;
      (previous.has(award)?adjustments:initial).push([s.user_id,award,delta]);
    }
  }
  let count=0;
  for(let i=0;i<initial.length;i+=5000){
    const b=initial.slice(i,i+5000);
    const r=await db.query(`INSERT INTO fan_awards(contest_id,user_id,award_key,points)
      SELECT $1,a.uid,a.key,a.points FROM unnest($2::text[],$3::text[],$4::integer[]) a(uid,key,points)
      ON CONFLICT DO NOTHING RETURNING award_key`,[c.id,b.map(a=>a[0]),b.map(a=>a[1]),b.map(a=>a[2])]);count+=r.rows.length;
  }
  for(let i=0;i<adjustments.length;i+=5000){
    const b=adjustments.slice(i,i+5000);
    const r=await db.query(`INSERT INTO fan_award_adjustments(contest_id,user_id,event_key,award_key,delta)
      SELECT $1,a.uid,$2,a.key,a.delta FROM unnest($3::text[],$4::text[],$5::integer[]) a(uid,key,delta)
      ON CONFLICT DO NOTHING RETURNING award_key`,[c.id,eventKey,b.map(a=>a[0]),b.map(a=>a[1]),b.map(a=>a[2])]);count+=r.rows.length;
  }
  return count;
}
function dateString(v) {return typeof v==="string"?v.slice(0,10):new Date(v).toISOString().slice(0,10);}
function present(c) {return {id:c.id,season:c.season,kind:c.kind,tour:c.tour,edition:c.edition,startsOn:dateString(c.starts_on),timeZone:c.time_zone,locksAt:new Date(c.locks_at).toISOString(),locked:Boolean(c.locked),rules:c.rules,scheduleSource:c.schedule_source};}
function clean(s) {return {choices:s.choices,version:s.version,updated_at:s.updated_at};}
export function authorizeFanOperator(header, token=process.env.FAN_ZONE_ADMIN_TOKEN) {
  const supplied=typeof header==="string"&&header.startsWith("Bearer ")?header.slice(7):"";
  const digest = x=>createHash("sha256").update(x).digest();
  if(typeof token!=="string" || token.length<32 || !supplied || !timingSafeEqual(digest(supplied),digest(token))) throw error(401,"Operator authorization required");
}
