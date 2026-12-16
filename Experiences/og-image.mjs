import { deflateSync, inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { personalityFor } from './wrapped/personality.mjs';

// Decode the transparent, original mark once, then reuse its pixels in
// every generated preview. This keeps the preview renderer dependency-free.
function readAppIcon() {
  const png=readFileSync(new URL('./shared/brand-mark.png',import.meta.url));
  const parts=[]; let width=0,height=0;
  for(let i=8;i<png.length;){const length=png.readUInt32BE(i),type=png.toString('ascii',i+4,i+8),data=png.subarray(i+8,i+8+length);if(type==='IHDR'){width=data.readUInt32BE(0);height=data.readUInt32BE(4);if(data[8]!==8||data[9]!==6||data[12]!==0)throw Error('Unsupported app icon format');}else if(type==='IDAT')parts.push(data);else if(type==='IEND')break;i+=12+length;}
  const packed=inflateSync(Buffer.concat(parts)),stride=width*4,rgba=Buffer.alloc(stride*height);
  const paeth=(a,b,c)=>{const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c};
  for(let y=0;y<height;y++){const filter=packed[y*(stride+1)],offset=y*stride,src=y*(stride+1)+1;for(let x=0;x<stride;x++){const a=x>=4?rgba[offset+x-4]:0,b=y?rgba[offset+x-stride]:0,c=y&&x>=4?rgba[offset+x-stride-4]:0;let value=packed[src+x];if(filter===1)value+=a;else if(filter===2)value+=b;else if(filter===3)value+=Math.floor((a+b)/2);else if(filter===4)value+=paeth(a,b,c);else if(filter!==0)throw Error('Unsupported app icon filter');rgba[offset+x]=value&255;}}
  return {width,height,rgba};
}
const appIcon=readAppIcon();

// A small, dependency-free raster renderer keeps OG images available without
// remote images, font downloads or exposing the creator's free-form text.
const glyphs = {
  A:'01110/10001/10001/11111/10001/10001/10001', B:'11110/10001/10001/11110/10001/10001/11110',
  C:'01111/10000/10000/10000/10000/10000/01111', D:'11110/10001/10001/10001/10001/10001/11110',
  E:'11111/10000/10000/11110/10000/10000/11111', F:'11111/10000/10000/11110/10000/10000/10000',
  G:'01111/10000/10000/10111/10001/10001/01111', H:'10001/10001/10001/11111/10001/10001/10001',
  I:'11111/00100/00100/00100/00100/00100/11111', J:'00111/00010/00010/00010/10010/10010/01100',
  K:'10001/10010/10100/11000/10100/10010/10001', L:'10000/10000/10000/10000/10000/10000/11111',
  M:'10001/11011/10101/10101/10001/10001/10001', N:'10001/11001/10101/10011/10001/10001/10001',
  O:'01110/10001/10001/10001/10001/10001/01110', P:'11110/10001/10001/11110/10000/10000/10000',
  Q:'01110/10001/10001/10001/10101/10010/01101', R:'11110/10001/10001/11110/10100/10010/10001',
  S:'01111/10000/10000/01110/00001/00001/11110', T:'11111/00100/00100/00100/00100/00100/00100',
  U:'10001/10001/10001/10001/10001/10001/01110', V:'10001/10001/10001/10001/10001/01010/00100',
  W:'10001/10001/10001/10101/10101/10101/01010', X:'10001/10001/01010/00100/01010/10001/10001',
  Y:'10001/10001/01010/00100/00100/00100/00100', Z:'11111/00001/00010/00100/01000/10000/11111',
  0:'01110/10001/10011/10101/11001/10001/01110', 1:'00100/01100/00100/00100/00100/00100/01110',
  2:'01110/10001/00001/00010/00100/01000/11111', 3:'11110/00001/00001/01110/00001/00001/11110',
  4:'00010/00110/01010/10010/11111/00010/00010', 5:'11111/10000/10000/11110/00001/00001/11110',
  6:'01110/10000/10000/11110/10001/10001/01110', 7:'11111/00001/00010/00100/01000/01000/01000',
  8:'01110/10001/10001/01110/10001/10001/01110', 9:'01110/10001/10001/01111/00001/00001/01110',
  '/':'00001/00010/00010/00100/01000/01000/10000', ' ':'00000/00000/00000/00000/00000/00000/00000'
};
const profiles={
  obsessive:{label:'The Midnight Match Warrior',lines:['MIDNIGHT','MATCH WARRIOR'],color:[27,34,67]},
  loyal:{label:'The Loyalist',lines:['THE','LOYALIST'],color:[24,74,57]},
  historian:{label:'The Tennis Historian',lines:['TENNIS','HISTORIAN'],color:[76,48,44]},
  chaos:{label:'The Chaos Enthusiast',lines:['CHAOS','ENTHUSIAST'],color:[98,42,70]},
  slam:{label:'The Grand Slam Romantic',lines:['GRAND SLAM','ROMANTIC'],color:[67,35,102]},
  tactical:{label:'The Tactical Observer',lines:['TACTICAL','OBSERVER'],color:[34,67,99]},
  nextgen:{label:'The Next Gen Believer',lines:['NEXT GEN','BELIEVER'],color:[51,76,46]},
  dreamer:{label:'The Courtside Dreamer',lines:['COURTSIDE','DREAMER'],color:[88,54,50]},
  courtsideRomantic:{label:'The Courtside Romantic',lines:['COURTSIDE','ROMANTIC'],color:[74,39,62]},
  emotionalSupport:{label:'The Emotional Support Fan',lines:['EMOTIONAL','SUPPORT FAN'],color:[80,43,55]},
  encyclopedia:{label:'The Tennis Encyclopedia',lines:['TENNIS','ENCYCLOPEDIA'],color:[70,56,39]},
  grandSlamSocialite:{label:'The Grand Slam Socialite',lines:['GRAND SLAM','SOCIALITE'],color:[60,40,83]},
  mainCharacter:{label:'The Tennis Main Character',lines:['MAIN','CHARACTER'],color:[92,58,30]},
  midnight:{label:'The Midnight Match Warrior',lines:['MIDNIGHT','MATCH WARRIOR'],color:[27,34,67]},
  fan:{label:'Tennis Fan',lines:['TENNIS','FAN'],color:[31,17,56]}
};
export function wrappedProfile(data) {
  const id=personalityFor(data||{});
  return profiles[id] ?? profiles.fan;
}
const table = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function chunk(name, payload) {
  const type = Buffer.from(name), length = Buffer.alloc(4), crc = Buffer.alloc(4);
  length.writeUInt32BE(payload.length);
  let c = 0xffffffff;
  for (const b of Buffer.concat([type, payload])) c = table[(c ^ b) & 255] ^ (c >>> 8);
  crc.writeUInt32BE((c ^ 0xffffffff) >>> 0);
  return Buffer.concat([length, type, payload, crc]);
}

export function renderOpenGraph(kind, data) {
  const width=1200, height=630, stride=width*3+1, pixels=Buffer.alloc(stride*height);
  const themes={clay:[101,46,45], grass:[15,77,57], hard:[36,48,122], vintage:[83,64,48], editorial:[48,30,67], slam:[74,34,103], minimal:[28,18,45]};
  const profile=wrappedProfile(data), bg=kind==='wrapped'?profile.color:(themes[data?.theme] ?? [31,17,56]), accent=[126,241,150], ink=[247,244,235];
  function rect(x,y,w,h,color) {
    x=Math.max(0,Math.floor(x)); y=Math.max(0,Math.floor(y));
    const maxX=Math.min(width,x+w), maxY=Math.min(height,y+h);
    for(let yy=y;yy<maxY;yy++) for(let xx=x;xx<maxX;xx++) {
      const i=yy*stride+1+xx*3; pixels[i]=color[0]; pixels[i+1]=color[1]; pixels[i+2]=color[2];
    }
  }
  function text(s,x,y,scale,color) {
    for(const ch of s.toUpperCase()) {
      const g=(glyphs[ch] ?? glyphs[' ']).split('/');
      g.forEach((row,iy)=>[...row].forEach((on,ix)=>{if(on==='1')rect(x+ix*scale,y+iy*scale,scale,scale,color);}));
      x+=6*scale;
    }
  }
  rect(0,0,width,height,bg);
  // Court/grid motif links each share image to the user's current progress.
  rect(835,0,3,height,accent); rect(835,205,365,3,accent); rect(835,420,365,3,accent);
  // Composite the complete original mark, retaining its motion trail and alpha.
  const logoWidth=105,logoHeight=60,logoX=65,logoY=29;
  for(let y=0;y<logoHeight;y++)for(let x=0;x<logoWidth;x++){
    const sx=80+Math.floor(x*840/logoWidth),sy=260+Math.floor(y*480/logoHeight);
    const source=(sy*appIcon.width+sx)*4,target=(logoY+y)*stride+1+(logoX+x)*3;
    const alpha=appIcon.rgba[source+3]/255;
    for(let channel=0;channel<3;channel++)pixels[target+channel]=Math.round(appIcon.rgba[source+channel]*alpha+pixels[target+channel]*(1-alpha));
  }
  text('MATCH TIME',185,45,5,accent);
  if(kind==='bingo') {
    text('TENNIS',65,150,14,ink); text('BINGO',65,268,14,ink); text('2027',68,428,8,accent);
    const cells=Array.isArray(data?.cells)?data.cells:[], marked=cells.filter(c=>c?.marked===true).length;
    text(`${marked}/${cells.length}`,890,265,8,ink);
  } else {
    text('YOUR YEAR',65,150,11,ink); text('IN TENNIS',65,252,11,ink); text('2026',68,428,8,accent);
    text(profile.lines[0],850,245,4,ink); text(profile.lines[1],850,295,4,ink);
    const favorites=Array.isArray(data?.favorites)?data.favorites.length:0;
    text(`${favorites} FAVORITES`,850,375,3,accent);
  }
  const header=Buffer.alloc(13); header.writeUInt32BE(width,0); header.writeUInt32BE(height,4); header[8]=8; header[9]=2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
