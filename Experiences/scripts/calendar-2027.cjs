// Development only. Render on macOS with @napi-rs/canvas 0.1.80 available via NODE_PATH.
// Source editions and date conventions are documented on the download page.
const {createCanvas,loadImage}=require('@napi-rs/canvas');
const fs=require('node:fs'),path=require('node:path');
const dir=path.resolve(__dirname,'../calendario');
const first=[
 ['01 JAN','United Cup','EQUIPES'],['17 JAN','Australian Open','GRAND SLAM'],['15 FEV','Rio Open','ATP 500'],
 ['03 MAR','Indian Wells','MASTERS 1000'],['17 MAR','Miami Open','MASTERS 1000'],['04 ABR','Monte-Carlo','MASTERS 1000'],
 ['21 ABR','Madri','MASTERS 1000'],['05 MAI','Roma','MASTERS 1000'],['23 MAI','Roland-Garros','GRAND SLAM'],['28 JUN','Wimbledon','GRAND SLAM']
];
const second=[
 ['12 JUL','Båstad','ATP 250'],['26 JUL','Washington','ATP 500'],['01 AGO','Toronto','MASTERS 1000'],
 ['12 AGO','Cincinnati','MASTERS 1000'],['29 AGO','US Open','GRAND SLAM'],['24 SET','Laver Cup','EQUIPES'],
 ['29 SET','Tóquio','ATP 500'],['06 OUT','Xangai','MASTERS 1000'],['01 NOV','Paris Masters','MASTERS 1000'],['14 NOV','ATP Finals','FINAIS']
];
// WTA's PDF labels weeks, not the day play begins.
const women=[
 ['08 FEV','Doha','WTA 1000'],['15 FEV','Dubai','WTA 1000'],['01 MAR','Indian Wells','WTA 1000'],
 ['15 MAR','Miami Open','WTA 1000'],['19 ABR','Madri','WTA 1000'],['03 MAI','Roma','WTA 1000'],
 ['02 AGO','Montreal','WTA 1000'],['09 AGO','Cincinnati','WTA 1000'],['27 SET','Pequim','WTA 1000'],['11 OUT','Wuhan','WTA 1000'],['08 NOV','WTA Finals','CHARLOTTE']
];
const january=[
 first[0],['04 JAN','Brisbane','ATP + WTA'],['04 JAN','Hong Kong','ATP 250'],['04 JAN','Auckland','WTA 250'],['11 JAN','Adelaide','ATP + WTA'],['11 JAN','Auckland','ATP 250'],['11 JAN','Hobart','WTA 250'],first[1]
];
const editions=[
 ['instagram-jan-jun',1080,1080,'ATP  /  JAN — JUN',first],
 ['instagram-jul-dec',1080,1080,'ATP  /  JUL — DEZ',second],
 ['instagram-wta',1080,1080,'WTA  /  1000 + FINAIS',women],
 ['x-calendario-2027',1600,900,'ATP  /  JAN — JUN',first],
 ['instagram-feed',1080,1350,'JAN  /  ATP + WTA',january],
 ['instagram-stories',1080,1920,'JAN  /  ATP + WTA',january],
 ['x-timeline',1600,900,'JAN  /  ATP + WTA',january]
];
function render(icon,[slug,w,h,kicker,rows]) {
 const canvas=createCanvas(w,h),c=canvas.getContext('2d');
 const wide=w>h,story=h>1500,portrait=h>w;
 const pad=wide?72:62,top=story?234:wide?62:44;
 const white='#fcf8ff',mint='#c3ff54',lavender='#c0adff';
 const field=c.createLinearGradient(0,0,w,h);
 field.addColorStop(0,'#220e4a');field.addColorStop(.61,'#130f2a');field.addColorStop(1,'#09252a');
 c.fillStyle=field;c.fillRect(0,0,w,h);
 function line(x,y,xx,yy,color,t=2){
  c.strokeStyle=color;c.lineWidth=t;c.beginPath();c.moveTo(x,y);c.lineTo(xx,yy);c.stroke();
 }
 function label(t,x,y,size,color,weight=600,align='left',max=w-pad-x,family='Helvetica Neue'){
  c.fillStyle=color;c.textAlign=align;c.textBaseline='middle';
  do{c.font=weight+' '+size+'px "'+family+'"';size--;}while(c.measureText(t).width>max&&size>=24);
  if(c.measureText(t).width>max+.1)throw Error('Overflow '+slug+' '+t);
  c.fillText(t,x,y);
 }
 // Original transparent motion mark. Drawing width follows the intrinsic aspect ratio.
 const logoW=130,logoH=logoW*icon.height/icon.width;
 c.drawImage(icon,pad-10,top+26-logoH/2,logoW,logoH);
 label('MATCH TIME',pad+124,top+26,34,white,800);
 label('TEMPORADA  /  2027',w-pad,top+26,28,lavender,700,'right',400);
 const titleY=top+(portrait?172:125);
 label('Calendário',pad,titleY,portrait?118:94,white,700);
 label(kicker,w-pad,titleY+7,wide?47:portrait?35:32,mint,700,'right',wide?720:390);
 const note=rows===january?'Datas ATP e semanas de referência WTA':rows===women?'Semana de referência no calendário da WTA':'Datas do calendário ATP  •  Eventos selecionados';
 label(note,pad,titleY+(portrait?103:74),wide?34:portrait?35:30,lavender,500);
 const start=titleY+(portrait?175:132),end=h-(story?310:portrait?152:wide?135:104);
 const per=wide?rows.length/2:rows.length;
 const pitch=(end-start)/per,gap=72,colW=wide?(w-pad*2-gap)/2:w-pad*2;
 for(const [i,[date,event,category]] of rows.entries()){
  const x=pad+Math.floor(i/per)*(colW+gap), y=start+(i%per)*pitch,mid=y+pitch/2;
  line(x,y,x+colW,y,'#ffffff33');
  const focus=category==='GRAND SLAM'||event.endsWith('Finals');
  label(date,x,mid,portrait?44:wide?33:34,mint,700,'left',wide?143:portrait?195:174);
  const offset=wide?158:portrait?216:190,tail=wide?198:portrait?268:240;
  label(event,x+offset,mid,portrait?56:wide?40:42,white,focus?800:500,'left',colW-offset-tail-9);
  label(category,x+colW,mid,portrait?32:wide?24:28,focus?mint:lavender,700,'right',tail);
  if(i%per===per-1)line(x,end,x+colW,end,'#ffffff40');
 }
 const footY=end+(story?92:portrait?72:wide?67:51);
 label('Datas sujeitas a alterações',pad,footY,portrait?34:28,white,400);
 label('@appmatchtime',w-pad,footY,portrait?39:32,mint,700,'right',420);
 fs.writeFileSync(path.join(dir,slug+'.png'),canvas.toBuffer('image/png'));
}
loadImage(path.join(__dirname,'../shared/brand-mark.png')).then(icon=>editions.forEach(spec=>render(icon,spec)));
