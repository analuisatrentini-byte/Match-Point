import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('Portuguese calendar has seven downloadable PNGs in their native formats',async()=>{
 const root=new URL('../calendario/',import.meta.url);
 const html=await readFile(new URL('index.html',root),'utf8');
 const links=[...html.matchAll(/<a download href="([^"]+)"><img alt="" src="([^"]+)" width="(\d+)" height="(\d+)"/g)];
 assert.equal(new Set(links.map(m=>m[1])).size,7);
 for(const [,url,src,w,h] of links){
  assert.equal(url,src);
  const buf=await readFile(new URL(url,root));
  assert.equal(buf.toString('ascii',1,4),'PNG');
  const expected=url.startsWith('x-')?[1600,900]:[1080,url.includes('stories')?1920:url.includes('feed')?1350:1080];
  assert.deepEqual([Number(w),Number(h)],expected);
  assert.deepEqual([buf.readUInt32BE(16),buf.readUInt32BE(20)],expected);
 }
});
