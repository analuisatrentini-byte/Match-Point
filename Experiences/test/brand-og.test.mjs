import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {renderOpenGraph} from '../og-image.mjs';

test('share preview composites the official ball and motion trail over the background',()=>{
  for(const kind of ['wrapped','bingo']){
    const image=renderOpenGraph(kind,{}),parts=[];
    for(let i=8;i<image.length;){const n=image.readUInt32BE(i),tag=image.toString('ascii',i+4,i+8);if(tag==='IDAT')parts.push(image.subarray(i+8,i+8+n));i+=12+n;}
    const pixels=inflateSync(Buffer.concat(parts)),stride=1200*3+1,colors=[];
    for(let y=29;y<89;y++)for(let x=65;x<170;x++){const p=y*stride+1+x*3;colors.push([pixels[p],pixels[p+1],pixels[p+2]])}
    assert.ok(colors.some(([r,g,b])=>g>180&&r>100&&b<100),'icon retains bright green tennis ball');
    const pixel=(x,y)=>Array.from(pixels.subarray(y*stride+1+x*3,y*stride+1+x*3+3));
    assert.deepEqual(pixel(65,29),pixel(64,29),'transparent pixels leave the background visible');
    const trail=[];for(let y=29;y<89;y++)for(let x=68;x<110;x++)trail.push(pixel(x,y));
    assert.ok(trail.some(([r,g,b])=>g>180&&r>100&&b<100),'motion trail remains visible');
  }
});
