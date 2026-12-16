import test from 'node:test';
import assert from 'node:assert/strict';
import {buildBingoSVG,bingoSVGDataURL,bingoOutputDimensions} from '../bingo/export-renderer.js';

test('Bingo export embeds the live card DOM and stylesheet at a device independent pixel ratio',()=>{
  const markup='<div class="bingo-preview theme-grass"><div class="bingo-grid"><button class="bingo-cell is-done">A marked prediction</button></div></div>';
  const svg=buildBingoSVG('.theme-grass{background:#26163f}',`<div class="bingo-export-stage">${markup}</div>`,2160,3840,1080,1920);
  assert.match(svg,/width="2160" height="3840" viewBox="0 0 2160 3840"/);
  assert.match(svg,/<foreignObject x="0" y="0" width="2160" height="3840">/);
  assert.ok(svg.includes('width:1080px;height:1920px;transform-origin:0 0;transform:scale(2)'));
  assert.match(svg,/<!\[CDATA\[\.theme-grass\{background:#26163f\}\]\]>/);
  assert.match(svg,/class="bingo-preview theme-grass"/);
  assert.match(svg,/class="bingo-cell is-done">A marked prediction/);

});

test('Bingo export safely splits CDATA terminators in embedded styles',()=>{
  const svg=buildBingoSVG('.a{content:"]]>"}','<div>card</div>',100,200);
  assert.match(svg,/\]\]\]\]><!\[CDATA\[>/);
  assert.match(svg,/width="100" height="200" viewBox="0 0 100 200"/);
});

test('Bingo export uses an inline SVG data URL so Chromium can rasterize the snapshot',()=>{
  const svg=buildBingoSVG('.theme-clay{background:#f5e9d6}','<div class="bingo-preview theme-clay">Cartela</div>',2160,3840,1080,1920);
  const url=bingoSVGDataURL(svg);
  assert.ok(url.startsWith('data:image/svg+xml;charset=utf-8,'));
  assert.ok(url.includes('%3Csvg'));
  assert.equal(decodeURIComponent(url.slice(url.indexOf(',')+1)),svg);
});

test('Bingo PNG output keeps the social format dimensions at 2x resolution',()=>{
  const formats={story:[1080,1920],feed:[1080,1350],square:[1080,1080],wide:[1600,900]};
  for(const [format,[width,height]] of Object.entries(formats))
    assert.deepEqual(bingoOutputDimensions(width,height),{width:width*2,height:height*2},format);
  assert.deepEqual(bingoOutputDimensions(1080,1920,1),{width:1080,height:1920},'explicit scale');
});
