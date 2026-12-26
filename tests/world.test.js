// node --test tests/*.test.js   (no browser): which world is live (src/world.js) and what belongs to it.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { load, read } = require('./helpers/load.js');

const CC = load();
const W = CC.World;
test.beforeEach(() => W.force('cyber'));

test('a world answers to its id, its key number and the words people type', () => {
  const words = { cyber: ['cyber', 'city', 'CyberCity', 1, '1', 0], west: ['west', 'western', 'Frontier', 2, '2'],
    moon: ['moon', 'moonwalk', 'lunar', 'APOLLO', 3, '3'], japan: ['japan', 'edo', 'Kyoto', 'nihon', 4, '4'] };
  for (const id in words) for (const w of words[id]) assert.strictEqual(W.at(w).id, id, String(w));
  for (const bad of ['mars', '', '5', 5, -1, null, undefined, {}]) assert.strictEqual(W.at(bad), null, String(bad));
});

test('set() says whether the world changed, so the page only rebuilds when it did', () => {
  assert.strictEqual(W.set('west'), 1);
  assert.deepStrictEqual([W.id, W.name, W.index, W.is('west')], ['west', 'FRONTIER', 1, true]);
  assert.strictEqual(W.set('western'), 0, 'already there');
  assert.strictEqual(W.set('mars'), 0, 'no such place');
  assert.strictEqual(W.id, 'west');
  assert.strictEqual(W.force('west'), 1, 'force always answers for a real world');
  assert.strictEqual(W.force('mars'), 0);
});

test('cycle() goes through all of them and round again, both ways', () => {
  const walk = dir => W.LIST.map(() => { W.cycle(dir); return W.id; });
  assert.deepStrictEqual(walk(1), ['west', 'moon', 'japan', 'cyber']);
  assert.deepStrictEqual(walk(-1), ['japan', 'moon', 'west', 'cyber']);
});

test('an element belongs to one world, to several, or to all', () => {
  assert.ok(CC.inWorld({}, 'moon'));
  assert.ok(CC.inWorld({ world: 'moon' }, 'moon'));
  assert.ok(!CC.inWorld({ world: 'moon' }, 'cyber'));
  assert.ok(CC.inWorld({ world: ['west', 'moon'] }, 'moon'));
  assert.ok(!CC.inWorld({ world: ['west', 'moon'] }, 'japan'));
});

test('every element has a unique name, a draw(), and only real worlds', () => {
  const names = CC.ELEMENTS.map(e => e.name);
  assert.strictEqual(new Set(names).size, names.length);
  for (const e of CC.ELEMENTS) {
    assert.strictEqual(typeof e.draw, 'function', e.name);
    for (const id of [].concat(e.world || [])) assert.ok(W.LIST.some(w => w.id === id), `${e.name}: ${id}`);
  }
});

test('the README counts the elements right', () => {
  const m = /There are (\d+) of them[\s\S]*?the city gets (\d+), the frontier (\d+), the Moon (\d+) and\s+Edo (\d+)/.exec(read('README.md'));
  assert.ok(m, 'the sentence is still there');
  assert.deepStrictEqual(m.slice(1).map(Number),
    [CC.ELEMENTS.length, ...['cyber', 'west', 'moon', 'japan'].map(id => CC.ELEMENTS.filter(e => CC.inWorld(e, id)).length)]);
});
