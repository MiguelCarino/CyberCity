// node --test tests/*.test.js   (no browser): build.js, run on a COPY in the temp folder, never here.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');
const { ROOT, read } = require('./helpers/load.js');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cybercity-build-'));
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));
for (const f of ['build.js', 'index.html', 'src', 'w']) fs.cpSync(path.join(ROOT, f), path.join(TMP, f), { recursive: true });
fs.writeFileSync(path.join(TMP, 'w/gone.js'), '// a world that was removed\n');
const run = () => spawnSync(process.execPath, ['build.js'], { cwd: TMP, encoding: 'utf8' });
const built = run();
const out = rel => fs.readFileSync(path.join(TMP, rel), 'utf8');
const bundle = html => /\(function \(\) \{\n'use strict';\nvar W = [\s\S]*?(?=\s*\/\/ @license-end|\s*<\/script>)/.exec(html)[0];
const WORLDS = fs.readdirSync(path.join(ROOT, 'w')).sort();

test('it builds, and the published code is what src/ builds', () => {
  assert.strictEqual(built.status, 0, built.stderr);
  assert.ok(bundle(out('index.html')) === bundle(read('index.html')), 'index.html is out of date: run node build.js');
  for (const f of WORLDS) assert.ok(out('w/' + f) === read('w/' + f), `w/${f} is out of date: run node build.js`);
});

test('a world that is gone from src/ is gone from w/', () => {
  assert.deepStrictEqual(fs.readdirSync(path.join(TMP, 'w')).sort(), WORLDS);
});

test('the page loads every world, each by the hash of what is in it', () => {
  const tags = [...read('index.html').matchAll(/<script src="w\/([\w-]+\.js)\?v=([0-9a-f]{10})"><\/script>/g)];
  assert.deepStrictEqual(tags.map(m => m[1]).sort(), WORLDS);
  for (const [, f, v] of tags)
    assert.strictEqual(v, crypto.createHash('sha1').update(read('w/' + f)).digest('hex').slice(0, 10), f);
});

test('building twice changes nothing', () => {
  const once = out('index.html');
  assert.strictEqual(run().status, 0);
  assert.ok(out('index.html') === once);
});

test('files the page asks for are there', () => {
  for (const [, url] of read('index.html').matchAll(/\b(?:src|href)="((?!https?:|#|data:|mailto:)[^"?]+)/g))
    assert.ok(fs.existsSync(path.join(ROOT, url)), url);
});

/* strip() and decomment() out of build.js, which has no exports: it is a script that builds when loaded. */
const src = read('build.js');
const piece = src.slice(src.indexOf('function strip('), src.indexOf('const CHUNKS'));
const { strip, decomment } = vm.compileFunction(piece + '\nreturn { strip, decomment };')();

test('comments go, and what only looks like one stays', () => {
  const keep = [`var a = 'http://x//y';`, `var b = "/* no */";`, 'var c = `// ${a} /* */`;', `var d = /\\/\\*[/*]\\//g;`,
    `var e = a / b / c;`, `var f = 'it\\'s // here';`, `var g = (a) / 2;`, `function h(s) { return /'/.test(s); }`];
  for (const line of keep) assert.strictEqual(decomment(line), line);
  assert.strictEqual(decomment('a(); // gone\nb();'), 'a();\nb();');
  assert.strictEqual(decomment('var x = 1 /* gone */ + 2;'), 'var x = 1   + 2;');
  assert.strictEqual(vm.runInNewContext(decomment('(function () { return /* two\nlines */ 5; })()')), undefined,
    'a comment with a line break in it is a line break');
});

test('the lines that let Node load a module are taken out', () => {
  const s = strip(`(function (CC) {\n  CC.X = 1;\n  if (typeof module !== 'undefined') module.exports = CC.X;\n})` +
    `(typeof CC !== 'undefined' ? CC : require('./core.js'));\n`);
  assert.ok(!/require|module/.test(s), s);
  const CC = {};
  vm.compileFunction(s, ['CC'])(CC);
  assert.strictEqual(CC.X, 1);
});

// BUG: index.html was edited by hand after these were added (05f4073, 3192f56, 0de498a and the key words),
// and build.js's template was not: the next `node build.js` drops them without a word.
test('a rebuild keeps the licence notice, the key words and data-license', { todo: 'build.js: its page template is behind index.html' }, () => {
  const html = out('index.html');
  for (const need of ['data-carino-words', 'data-carino-licence', 'rel="jslicense"', 'data-license="AGPL-3.0"'])
    assert.ok(html.includes(need), `${need} is lost`);
});

// BUG: the shim allows one inline script and names the shared ones; the page has had a second inline
// script and carino-theme.js since the Colourful theme, so it stops before its first case.
test('tools/domshim.cjs can read the shipped page', { todo: 'tools/domshim.cjs:85-93 rejects the theme scripts' }, () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/domshim.cjs'), '--only=none'], { encoding: 'utf8', timeout: 60000 });
  assert.doesNotMatch(r.stderr, /Error: domshim/);
});
