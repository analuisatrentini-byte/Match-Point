export const PERSONALITY_COLORS = {
  obsessive:['#bce886','#24123c'], loyal:['#f3aa93','#321c35'], historian:['#e8d4b1','#25143a'],
  chaos:['#f6d44f','#261231'], slam:['#d6c1ef','#281944'], tactical:['#b8cdf1','#172a48'],
  nextgen:['#d1b8f4','#29134c'], dreamer:['#f3bfd1','#411b37'], fan:['#ece4d8','#25143a'],
  courtsideRomantic:['#f0c8d5','#351b38'], emotionalSupport:['#f2b1a4','#392033'], encyclopedia:['#e7d4ab','#29203a'],
  grandSlamSocialite:['#dfc6ef','#27153f'], mainCharacter:['#f1cd77','#342039'], midnight:['#b8c5e8','#171d39']
};

const SURVEY_KEYS = ['emotionalInvestment','matchRituals','tennisAesthetic'];

// The original single-style IDs remain stable for saved 2026 drafts. Once a
// fan answers the new questions, a small deterministic score blends every
// answer into one profile instead of letting the first checkbox dominate.
export function personalityFor(data = {}) {
  if (data.watchedEstimate !== '' && Number(data.watchedEstimate) >= 120) return 'obsessive';
  const hasSurvey = SURVEY_KEYS.some(key => Array.isArray(data[key]) ? data[key].length : Boolean(data[key]));
  const styles = Array.isArray(data.fanStyles) ? data.fanStyles : (data.fanStyle ? [data.fanStyle] : []);
  if (!hasSurvey) return styles.find(x => ['loyal','historian','chaos','slam','tactical','nextgen','dreamer'].includes(x)) || 'fan';

  const scores = Object.fromEntries(['courtsideRomantic','emotionalSupport','encyclopedia','grandSlamSocialite','chaos','loyal','tactical','mainCharacter','midnight'].map(key => [key,0]));
  const add = (key, n=1) => { scores[key] += n; };
  for (const style of styles) ({
    loyal:()=>add('loyal',3), historian:()=>add('encyclopedia',3), chaos:()=>add('chaos',3),
    slam:()=>add('grandSlamSocialite',3), tactical:()=>add('tactical',3), nextgen:()=>add('loyal',1), dreamer:()=>{add('courtsideRomantic',2);add('mainCharacter',1);}
  }[style] || (()=>{}))();
  ({calm:()=>add('tactical',2), stressed:()=>{add('emotionalSupport',1);add('midnight',1);}, attached:()=>{add('emotionalSupport',2);add('courtsideRomantic',1);}, crisis:()=>{add('emotionalSupport',3);add('chaos',1);}, recovery:()=>{add('emotionalSupport',2);add('midnight',2);}}[data.emotionalInvestment] || (()=>{}))();
  const ritualScores={draw:['encyclopedia',2],lucky:['courtsideRomantic',1,'loyal',1],freeze:['emotionalSupport',2],quiet:['midnight',1],everyPoint:['encyclopedia',1,'midnight',1],lateNight:['midnight',3],liveScore:['tactical',2],schedule:['grandSlamSocialite',1,'mainCharacter',1]};
  for (const ritual of (Array.isArray(data.matchRituals)?data.matchRituals:[])) { const row=ritualScores[ritual]; if(row)for(let i=0;i<row.length;i+=2)add(row[i],row[i+1]); }
  ({wimbledon:()=>{add('courtsideRomantic',2);add('grandSlamSocialite',1);},roland:()=>add('courtsideRomantic',2),australian:()=>add('mainCharacter',1),newYork:()=>add('midnight',2),club:()=>add('grandSlamSocialite',2),minimal:()=>add('tactical',1)}[data.tennisAesthetic] || (()=>{}))();
  return Object.entries(scores).sort((a,b)=>b[1]-a[1])[0]?.[1] > 0 ? Object.entries(scores).sort((a,b)=>b[1]-a[1])[0][0] : 'fan';
}
