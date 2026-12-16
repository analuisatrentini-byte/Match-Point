import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanDraft, personalityFor, PERSONALITY_COLORS } from '../wrapped/wrapped.js';

test('multiple fan types preserve order and legacy drafts while choosing a stable main personality',()=>{
  const d=cleanDraft({fanStyles:['chaos','loyal','chaos','invalid'],fanStyle:'historian'});
  assert.deepEqual(d.fanStyles,['chaos','loyal']);
  assert.equal(d.fanStyle,'chaos');
  assert.equal(personalityFor(d),'chaos');
  assert.equal(personalityFor({...d,watchedEstimate:'120'}),'obsessive');
  assert.deepEqual(cleanDraft({fanStyle:'loyal'}).fanStyles,['loyal']);
  assert.deepEqual(cleanDraft({fanStyle:'loyal',fanStyles:[]}).fanStyles,[]);
});

test('personalities follow the stated priorities without inventing an estimate',()=>{
  assert.equal(personalityFor(cleanDraft({fanStyle:'chaos',watchedEstimate:'119'})), 'chaos');
  assert.equal(personalityFor(cleanDraft({fanStyle:'chaos',watchedEstimate:'120'})), 'obsessive');
  assert.equal(personalityFor(cleanDraft({})), 'fan');
  assert.equal(personalityFor(cleanDraft({fanStyle:'nextgen'})), 'nextgen');
});

test('every personality has a distinct visual palette',()=>{
  const choices=['loyal','historian','chaos','slam','tactical','nextgen','dreamer','obsessive','fan'];
  assert.equal(new Set(choices.map(key=>PERSONALITY_COLORS[key].join(','))).size,choices.length);
});

test('user inputs stay bounded and preserve intentional zero and ordered favourites',()=>{
  const d=cleanDraft({watchedEstimate:'0',name:'a'.repeat(500),favorites:[{name:'One',tour:'ATP'},{name:'Two',tour:'WTA'},null,{name:'Three',tour:'Other'},{name:'Four',tour:'ATP'},{name:'Five',tour:'ATP'},{name:'Six',tour:'ATP'}]});
  assert.equal(d.watchedEstimate,'0'); assert.equal(d.name.length,80);
  assert.deepEqual(d.favorites.map(x=>x.name),['One','Two','Three','Four']);
  assert.equal(cleanDraft({watchedEstimate:'-1'}).watchedEstimate,'');
});

test('legacy single values migrate while explicit arrays preserve their order and empty choices',()=>{
  const legacy=cleanDraft({grandSlam:'Wimbledon',surface:'grass',favoriteTournament:'Rome',mostFollowed:'Iga Swiatek'});
  assert.deepEqual(legacy.grandSlams,['Wimbledon']); assert.deepEqual(legacy.surfaces,['grass']);
  assert.deepEqual(legacy.favoriteTournaments,['Rome']); assert.deepEqual(legacy.followedPlayers,['Iga Swiatek']);
  const edited=cleanDraft({...legacy,grandSlams:[],followedPlayers:['Iga Swiatek','Coco Gauff','Iga Swiatek']});
  assert.deepEqual(edited.grandSlams,[]); assert.deepEqual(edited.followedPlayers,['Iga Swiatek','Coco Gauff']);
  assert.deepEqual(cleanDraft(JSON.parse(JSON.stringify(edited))).followedPlayers,edited.followedPlayers);
});
