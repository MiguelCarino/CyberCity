// node --test tests/*.test.js   (no browser): the help screen and Pause button (ui.js), the translations
// (i18n.js), and that the help's words are the page's.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const { read, target } = require('./helpers/load.js');

/* ui.js in front of a city that does as it is told, the way control.js does. */
function ui() {
  const el = {}, said = [];
  let doc;
  const make = id => (el[id] = target({ id, hidden: false, textContent: '', attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; }, focus() { doc.activeElement = this; } }));
  ['ccHelp', 'ccHelpBtn', 'ccPause', 'ccResume', 'ccFull', 'ccHelpX'].forEach(make);
  el.ccHelp.hidden = true;
  doc = target({ body: target(), activeElement: null, fullscreenElement: null, getElementById: id => el[id],
    documentElement: { requestFullscreen() { said.push('fullscreen'); } } });
  const win = target();
  const city = { paused: false };
  win.addEventListener('cybercity:pause', e => {
    city.paused = e.detail.paused;
    win.fire('cybercity:paused', { detail: { paused: city.paused } });
  });
  win.addEventListener('cybercity:modal', e => said.push('modal ' + e.detail.open));
  vm.compileFunction(read('ui.js'), ['window', 'document', 'CustomEvent'])(win, doc,
    function (type, init) { this.type = type; this.detail = init.detail; });
  return { el, doc, win, city, said, key: key => doc.fire('keydown', { key }) };
}

test('help pauses the city and closing it lets the city go on', () => {
  const p = ui();
  p.doc.activeElement = p.el.ccHelpBtn;
  p.el.ccHelpBtn.fire('click');
  assert.deepStrictEqual([p.el.ccHelp.hidden, p.city.paused, p.doc.activeElement.id], [false, true, 'ccResume']);
  p.el.ccHelpX.fire('click');
  assert.deepStrictEqual([p.el.ccHelp.hidden, p.city.paused, p.doc.activeElement.id], [true, false, 'ccHelpBtn']);
  assert.deepStrictEqual(p.said, ['modal true', 'modal false']);
});

test('a city you had paused stays paused, unless you press Resume', () => {
  const p = ui();
  p.el.ccPause.fire('click');
  assert.ok(p.city.paused);
  p.win.fire('cybercity:help');
  p.key('Escape');
  assert.ok(p.el.ccHelp.hidden && p.city.paused);
  p.win.fire('cybercity:help');
  p.el.ccResume.fire('click');
  assert.ok(p.el.ccHelp.hidden && !p.city.paused);
});

test('the Pause button says what it will do', () => {
  const p = ui(), btn = p.el.ccPause;
  assert.deepStrictEqual([btn.textContent, btn.attrs['aria-pressed']], ['Pause', 'false']);
  btn.fire('click');
  assert.deepStrictEqual([btn.textContent, btn.attrs['aria-pressed']], ['Resume', 'true']);
  p.win.t = s => (s === 'Resume' ? 'Reanudar' : s);
  p.win.fire('carino:langchange');
  assert.strictEqual(btn.textContent, 'Reanudar');
});

test('keys in the help close it and never reach the city', () => {
  for (const k of ['Escape', '?', 'h', 'H', 'p', 'f']) {
    const p = ui();
    p.win.fire('cybercity:help');
    assert.ok(p.key(k).stopped, k);
    assert.ok(p.el.ccHelp.hidden, k);
    assert.strictEqual(p.said.includes('fullscreen'), k === 'f');
  }
  const p = ui();
  assert.ok(!p.key('Escape').stopped, 'closed: the city hears its keys');
  p.win.fire('cybercity:help');
  assert.ok(p.key('n').stopped && !p.el.ccHelp.hidden);
});

test('a click beside the box closes it, one inside does not', () => {
  const p = ui();
  p.win.fire('cybercity:help');
  p.el.ccHelp.fire('click', { target: p.el.ccResume });
  assert.ok(!p.el.ccHelp.hidden);
  p.el.ccHelp.fire('click');
  assert.ok(p.el.ccHelp.hidden);
});

/* i18n.js with a page of `words` and a language. */
function i18n(lang, words) {
  const els = (words || []).map(textContent => ({ textContent, dataset: {} }));
  const doc = target({ documentElement: {}, querySelectorAll: () => els });
  const win = target({ CarinoLang: lang && { current: lang } });
  const api = vm.compileFunction(read('i18n.js') + '\nreturn { I18N, t };', ['window', 'document'])(win, doc);
  return Object.assign(api, { els, doc, win });
}

test('every word on the page is in every language', () => {
  const { I18N } = i18n();
  const words = [...read('index.html').matchAll(/\bdata-i18n>([^<]+)</g)].map(m => m[1].trim().replace(/\s+/g, ' '));
  assert.ok(words.length > 15);
  assert.deepStrictEqual(Object.keys(I18N), ['es', 'pt-BR', 'ja', 'ru']);
  for (const lang in I18N) for (const w of [...words, 'Pause', 'Resume', 'Close'])
    assert.ok((I18N[lang][w] || '').trim(), `${lang}: "${w}"`);
});

test('switching language and back gives the English again', () => {
  const p = i18n('es', ['Help', 'Walk', 'CyberCity']);
  const say = lang => { p.win.CarinoLang = { current: lang }; p.win.fire('carino:langchange'); return p.els.map(e => e.textContent); };
  assert.deepStrictEqual(say('es'), ['Ayuda', 'Caminar', 'CyberCity']);
  assert.strictEqual(p.doc.documentElement.lang, 'es');
  assert.notStrictEqual(say('ja')[0], 'Ayuda');
  assert.deepStrictEqual(say('en'), ['Help', 'Walk', 'CyberCity']);
  assert.strictEqual(i18n(null).t('Help'), 'Help', 'no language chosen');
});
