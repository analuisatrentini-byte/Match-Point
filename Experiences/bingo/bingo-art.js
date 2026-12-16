/* Artwork renderer for the Match Time Bingo theme thumbnails.
   All ornaments are drawn locally; the trademark is the supplied original PNG. */
const palettes = {
  club: ['#12392d','#f8f0d7','#d5bc82'],
  vintage: ['#f4eedc','#183b2d','#7c3442'],
  clay: ['#f5e9d6','#6c3125','#bc593d'],
  grass: ['#26163f','#f7f2e8','#91c78a'],
  hard: ['#074ec7','#e7ff63','#b7fa4a'],
  diary: ['#f6e5cf','#49342c','#bc645a'],
  ticket: ['#f4e9cf','#392c26','#ae4836'],
  love: ['#ffe8e3','#942f3a','#d74057'],
  editorial: ['#f9f8f2','#151515','#303030'],
  scoreboard: ['#101a18','#e9f2d2','#cafa5d']
};
const identities = {
  club: ['THE TENNIS CLUB','MEMBER EDITION'], vintage: ['THE TENNIS CLUB','MEMBER EDITION'], clay: ['CLAY SEASON','TERRE BATTUE'],
  grass: ['THE GRASS COURT DIARIES','A CLASSIC TENNIS DAYDREAM'], hard: ['HARD COURT ENERGY','GAME ON / 2027'],
  diary: ['MY TENNIS DIARY','A SEASON IN NOTES'], ticket: ['THE SEASON TICKET','ADMIT ONE / 2027'],
  love: ['TENNIS, WITH LOVE','A LOVE LETTER TO THE GAME'], editorial: ['THE EDITORIAL EDITION','THE TENNIS ISSUE'],
  scoreboard: ['MATCH POINT SCOREBOARD','SEASON 2027 / LIVE']
};
function fit(ctx, text, width, size, style, family, min=8) {
  for(let n=size;n>=min;n--) { ctx.font=`${style} ${n}px ${family}`; if(ctx.measureText(text).width<=width) return n; }
  return null;
}
function linesFor(ctx,text,width,breakWords=false) {
  const words=String(text).trim().split(/\s+/); let lines=[],line='';
  for(const word of words){const next=line?`${line} ${word}`:word;if(ctx.measureText(next).width<=width){line=next;continue;}if(line){lines.push(line);line='';}if(ctx.measureText(word).width<=width){line=word;continue;}if(!breakWords)return null;for(const char of word){if(line&&ctx.measureText(line+char).width>width){lines.push(line);line=char;}else line+=char;}}
  if(line)lines.push(line);return lines;
}
function cellText(ctx,text,x,y,w,h,theme,marked,language) {
  const family=theme==='scoreboard'?'monospace':theme==='editorial'||theme==='vintage'||theme==='grass'?'Georgia, serif':'sans-serif';
  const available=h*(marked?.65:.76), center=y+h*(marked?.58:.5);
  for(const breakWords of [false,true])for(let size=Math.round(w*.16);size>=8;size--){ctx.font=`700 ${size}px ${family}`;const lines=linesFor(ctx,text,w*.84,breakWords);if(lines&&lines.length*size*1.12<=available && lines.every(l=>ctx.measureText(l).width<=w*.84)){ctx.textAlign='center';ctx.textBaseline='middle';lines.forEach((line,i)=>ctx.fillText(line,x+w/2,center+(i-(lines.length-1)/2)*size*1.12));return;}}
  throw new Error(language==='pt'?'Uma previsão é longa demais para esta imagem. Encurte o texto e tente novamente.':'A prediction is too long for this image. Shorten it and try again.');
}
function mark(ctx,x,y,w,theme,ink,accent){
  ctx.save();ctx.strokeStyle=accent;ctx.fillStyle=accent;ctx.lineWidth=Math.max(2,w*.035);
  if(theme==='scoreboard'){ctx.font=`bold ${Math.round(w*.105)}px monospace`;ctx.textAlign='right';ctx.textBaseline='top';ctx.fillText('●',x+w*.93,y+w*.045);}
  else if(theme==='ticket'||theme==='club'||theme==='vintage'||theme==='clay'){ctx.translate(x+w*.79,y+w*.17);ctx.rotate(-.16);ctx.beginPath();ctx.arc(0,0,w*.095,0,Math.PI*2);ctx.stroke();ctx.lineWidth=Math.max(1,w*.017);ctx.beginPath();ctx.moveTo(-w*.05,0);ctx.lineTo(-w*.012,w*.036);ctx.lineTo(w*.05,-w*.035);ctx.stroke();}
  else if(theme==='love'||theme==='grass'){ctx.translate(x+w*.84,y+w*.12);if(theme==='love'){ctx.beginPath();ctx.moveTo(0,w*.06);ctx.bezierCurveTo(-w*.16,-w*.04,-w*.08,-w*.13,0,-w*.06);ctx.bezierCurveTo(w*.08,-w*.13,w*.16,-w*.04,0,w*.06);ctx.fill();}else{for(let i=0;i<5;i++){const a=i*Math.PI*2/5;ctx.beginPath();ctx.arc(Math.cos(a)*w*.045,Math.sin(a)*w*.045,w*.028,0,Math.PI*2);ctx.fill();}}}
  else {ctx.beginPath();ctx.moveTo(x+w*.76,y+w*.13);ctx.lineTo(x+w*.81,y+w*.18);ctx.lineTo(x+w*.92,y+w*.07);ctx.stroke();}
  ctx.restore();
}
/* Small original line illustrations are optional and never cover user text. */
function ornament(ctx,theme,b,accent){
  ctx.save();ctx.translate(b*.885,b*.157);ctx.strokeStyle=accent;ctx.fillStyle=accent;ctx.lineWidth=Math.max(1,b*.0025);
  if(theme==='club'||theme==='vintage'){
    // Club crest with a pair of crossed vintage racquets.
    ctx.beginPath();ctx.moveTo(-b*.043,-b*.037);ctx.lineTo(b*.043,-b*.037);ctx.lineTo(b*.038,b*.015);ctx.quadraticCurveTo(0,b*.055,-b*.038,b*.015);ctx.closePath();ctx.stroke();
    for(const flip of [-1,1]){ctx.save();ctx.scale(flip,1);ctx.translate(-b*.012,-b*.009);ctx.rotate(-.55);ctx.beginPath();ctx.arc(0,0,b*.014,0,Math.PI*2);ctx.stroke();ctx.beginPath();ctx.moveTo(0,b*.014);ctx.lineTo(0,b*.04);ctx.stroke();ctx.restore();}
  } else if(theme==='grass'){
    // Strawberry and leaves for the British season.
    ctx.beginPath();ctx.moveTo(-b*.028,-b*.012);ctx.quadraticCurveTo(-b*.034,b*.013,0,b*.038);ctx.quadraticCurveTo(b*.034,b*.013,b*.028,-b*.012);ctx.closePath();ctx.stroke();
    ctx.beginPath();ctx.moveTo(-b*.033,-b*.014);ctx.lineTo(-b*.015,-b*.03);ctx.lineTo(0,-b*.02);ctx.lineTo(b*.015,-b*.03);ctx.lineTo(b*.033,-b*.014);ctx.stroke();
    for(const [x,y] of [[-.012,0],[.012,0],[0,.016]]){ctx.beginPath();ctx.arc(x*b,y*b,b*.0018,0,Math.PI*2);ctx.fill();}
  } else if(theme==='love'){
    // Ribbon bow.
    ctx.beginPath();ctx.moveTo(0,0);ctx.bezierCurveTo(-b*.045,-b*.05,-b*.055,b*.045,0,0);ctx.bezierCurveTo(b*.045,-b*.05,b*.055,b*.045,0,0);ctx.moveTo(0,0);ctx.lineTo(-b*.025,b*.04);ctx.moveTo(0,0);ctx.lineTo(b*.025,b*.04);ctx.stroke();ctx.beginPath();ctx.arc(0,0,b*.005,0,Math.PI*2);ctx.fill();
  }
  ctx.restore();
}
export function drawBingoArt(ctx,state,{width:w,height:h,brandImage,language='en'}={}) {
  if(!ctx||!brandImage||!w||!h)throw new Error('Não foi possível carregar a marca para a exportação.');
  const aliases={slam:'love',minimal:'editorial'};
  const theme=aliases[state.theme] || (palettes[state.theme]?state.theme:'club'), [bg,ink,accent]=palettes[theme], [label,season]=identities[theme];
  const margin=Math.min(w,h)*.045, board=Math.min(w-margin*2,(h-margin*4)/1.32), bx=(w-board)/2,by=(h-board*1.32)/2;
  ctx.save();ctx.fillStyle=theme==='grass'?'#160c29':theme==='hard'?'#071632':theme==='scoreboard'?'#07100d':'#20142b';ctx.fillRect(0,0,w,h);
  ctx.translate(bx,by);ctx.beginPath();ctx.rect(0,0,board,board*1.32);ctx.clip();ctx.fillStyle=bg;ctx.fillRect(0,0,board,board*1.32);
  const ornaments=state.decorations!==false;
  if(ornaments){
    ctx.save();ctx.globalAlpha=.12;ctx.strokeStyle=accent;ctx.lineWidth=Math.max(1,board*.003);
    if(theme==='clay'||theme==='hard'){
      for(let i=-2;i<9;i++){ctx.beginPath();ctx.moveTo(board*(i*.2),0);ctx.lineTo(board*(i*.2+.6),board*.24);ctx.stroke();}
    } else if(theme==='grass'){
      // Quiet court geometry over an inky purple court-programme background.
      ctx.lineWidth=Math.max(1,board*.0012);ctx.strokeRect(board*.09,board*.07,board*.82,board*1.17);
      ctx.beginPath();ctx.moveTo(board*.5,board*.07);ctx.lineTo(board*.5,board*1.24);ctx.moveTo(board*.09,board*.38);ctx.lineTo(board*.91,board*.38);ctx.moveTo(board*.09,board*.83);ctx.lineTo(board*.91,board*.83);ctx.stroke();ctx.strokeRect(board*.22,board*.38,board*.56,board*.45);
    } else if(theme==='scoreboard'){
      for(let y=0;y<board*1.32;y+=board*.012){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(board,y);ctx.stroke();}
    } else if(theme==='diary'){
      ctx.fillStyle=accent;ctx.globalAlpha=.24;ctx.translate(board*.52,board*.018);ctx.rotate(-.045);ctx.fillRect(-board*.13,0,board*.26,board*.025);
    }
    ctx.restore();
  }
  ctx.strokeStyle=ink;ctx.lineWidth=Math.max(1,board*.002);ctx.strokeRect(board*.022,board*.022,board*.956,board*1.276);
  if(['club','vintage','clay','editorial'].includes(theme))ctx.strokeRect(board*.032,board*.032,board*.936,board*1.256);
  if(theme==='club'){ctx.fillStyle='#8c394a';ctx.fillRect(board*.05,board*.098,board*.9,board*.007);}
  if(theme==='vintage'){ctx.fillStyle='#243a4d';ctx.fillRect(board*.05,board*.098,board*.9,board*.003);}
  if(theme==='grass'){ctx.strokeStyle='#c7b585';ctx.lineWidth=Math.max(2,board*.004);ctx.strokeRect(board*.029,board*.029,board*.942,board*1.262);ctx.strokeStyle='#91c78a';ctx.lineWidth=Math.max(2,board*.006);ctx.fillStyle='#315540';ctx.fillRect(board*.04,board*.093,board*.92,board*.012);ctx.strokeRect(board*.037,board*.037,board*.926,board*1.246);}
  if(theme==='ticket'){ctx.setLineDash([board*.012,board*.01]);ctx.beginPath();ctx.moveTo(board*.04,board*.238);ctx.lineTo(board*.96,board*.238);ctx.stroke();ctx.setLineDash([]);}
  if(theme==='ticket'&&ornaments){ctx.save();ctx.fillStyle='#20142b';for(let y=board*.08;y<board*1.3;y+=board*.065){ctx.beginPath();ctx.arc(0,y,board*.012,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.arc(board,y,board*.012,0,Math.PI*2);ctx.fill();}ctx.restore();}
  if(theme==='hard'){ctx.fillStyle=accent;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(board*.37,0);ctx.lineTo(board*.29,board*.018);ctx.lineTo(0,board*.018);ctx.fill();}
  ctx.fillStyle=ink;ctx.textBaseline='alphabetic';ctx.textAlign='left';ctx.drawImage(brandImage,80,260,840,480,board*.05,board*.042,board*.095,board*.054);
  ctx.font=`800 ${Math.round(board*.022)}px sans-serif`;ctx.fillText('MATCH TIME',board*.16,board*.077);
  ctx.textAlign='right';ctx.fillText(season,board*.95,board*.077);
  const family=theme==='scoreboard'?'monospace':['hard','ticket'].includes(theme)?'sans-serif':'Georgia, serif';
  ctx.textAlign='left';ctx.font=`${theme==='hard'||theme==='scoreboard'?'900':'italic'} ${Math.round(board*.025)}px ${family}`;ctx.fillStyle=theme==='grass'?'#d7c99f':accent;ctx.fillText(label,board*.05,board*.126);
  const hasMotif=ornaments&&['club','vintage','grass','love'].includes(theme);
  if(hasMotif)ornament(ctx,theme,board,accent);
  const title=state.title||'My tennis bingo',displayTitle=['hard','ticket','scoreboard','clay'].includes(theme)?title.toUpperCase():title;const titleSize=fit(ctx,displayTitle,board*(hasMotif?.73:.9),Math.round(board*.068),['hard','ticket','scoreboard'].includes(theme)?'900':'italic',family);
  if(!titleSize)throw new Error(language==='pt'?'Título longo demais para exportar. Encurte e tente novamente.':'Title is too long to export. Shorten it and try again.');
  ctx.font=`${['hard','ticket','scoreboard'].includes(theme)?'900':'italic'} ${titleSize}px ${family}`;ctx.fillStyle=theme==='scoreboard'?accent:ink;ctx.fillText(displayTitle,board*.05,board*.192);
  const subtitle=[state.author||'',state.phrase||''].filter(Boolean).join('  /  ')||'YOUR SEASON. YOUR CALL.';
  let sub=fit(ctx,subtitle,board*.9,Math.round(board*.02),'700','sans-serif',8);if(!sub)throw new Error(language==='pt'?'Nome ou frase longos demais para exportar. Encurte e tente novamente.':'Name or phrase is too long to export. Shorten it and try again.');
  ctx.font=`700 ${sub}px sans-serif`;ctx.fillText(subtitle,board*.05,board*.224);
  const n=state.size,gx=board*(['club','vintage','ticket','diary'].includes(theme)?.07:.05),gy=board*.257,grid=board*(['club','vintage','ticket','diary'].includes(theme)?.86:.9),c=grid/n;
  const cellBg={club:'#e8eddd',vintage:bg,clay:'#f5e3cb',grass:'#f5f0e5',hard:'#093c9d',diary:'#fff8e9',ticket:bg,love:'#fff3ee',editorial:bg,scoreboard:'#172820'};
  const doneBg={club:'#8c394a',vintage:'#ceddc9',clay:'#e8c3a5',grass:'#a6d49b',hard:'#c9ff5e',diary:'#f8d7c9',ticket:'#e3c9ae',love:'#f5c7ca',editorial:'#151515',scoreboard:'#cafa5d'};
  state.cells.forEach((cell,i)=>{const x=gx+(i%n)*c,y=gy+Math.floor(i/n)*c;
    ctx.fillStyle=cell.marked?doneBg[theme]:(theme==='grass'&&i%2?'#fffaf0':theme==='club'&&i%2?'#d8e2cf':cellBg[theme]);ctx.fillRect(x,y,c,c);
    ctx.strokeStyle=theme==='grass'?'#94ae87':ink;ctx.globalAlpha=theme==='diary'?.45:1;ctx.lineWidth=Math.max(1,board*(theme==='editorial'?.001:.002));
    if(theme==='diary'||theme==='grass'){ctx.strokeStyle=theme==='grass'?'#94ae87':ink;ctx.strokeRect(x+c*.025,y+c*.025,c*.95,c*.95);}else if(theme==='hard'){ctx.beginPath();ctx.moveTo(x+c*.08,y);ctx.lineTo(x+c,y);ctx.lineTo(x+c,y+c*.92);ctx.lineTo(x+c*.92,y+c);ctx.lineTo(x,y+c);ctx.lineTo(x,y+c*.08);ctx.closePath();ctx.stroke();}else{if(theme==='club'||theme==='vintage')ctx.strokeStyle='#243a4d';ctx.strokeRect(x,y,c,c);}ctx.globalAlpha=1;
    if(cell.marked)mark(ctx,x,y,c,theme,ink,theme==='club'?'#f8f0d7':['hard','scoreboard'].includes(theme)?'#123381':theme==='editorial'?'#ffffff':accent);
    ctx.fillStyle=theme==='grass'?(cell.marked?'#1e1730':'#283a31'):theme==='club'?(cell.marked?'#f8f0d7':'#102a2b'):theme==='hard'?(cell.marked?'#123381':'#ffffff'):theme==='editorial'&&cell.marked?'#ffffff':theme==='scoreboard'&&cell.marked?'#122315':ink;cellText(ctx,theme==='club'?(cell.text||'+').toUpperCase():cell.text||'+',x,y,c,c,theme,cell.marked,language);
  });
  // Center the one-line grass signature between the grid and the inner frame.
  const logoHeight=board*.046;
  const foot=theme==='grass'?(gy+grid+board*1.283-logoHeight)/2:board*1.205;
  ctx.fillStyle=ink;ctx.drawImage(brandImage,80,260,840,480,board*.05,foot,board*.08,logoHeight);
  ctx.font=`800 ${Math.round(board*.027)}px sans-serif`;ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillText('DOWNLOAD MATCH TIME',board*.15,foot+board*.023);
  ctx.textAlign='right';ctx.fillText('@appmatchtime',board*.95,foot+board*.023);
  ctx.restore();
}
