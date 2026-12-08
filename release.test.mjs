// Proves the rules of release.mjs on throwaway copies of the site. Run: node --test release.test.mjs
// The first test makes two made-up releases in a row. Every stream gets its own values, so a rule that
// reads the wrong stream writes a string that the list below does not hold. The second test plants one
// defect per copy and expects the check to name it. The third gives release.mjs a malformed versions.json
// and expects a refusal that leaves every page as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PAGES = readdirSync(ROOT).filter((f) => f.endsWith('.html'));
const REAL = JSON.parse(readFileSync(join(ROOT, 'versions.json'), 'utf8'));
function copy(t) {
  const dir = mkdtempSync(join(tmpdir(), 'eidolon-site-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const f of [...PAGES, 'versions.json', 'release.mjs']) cpSync(join(ROOT, f), join(dir, f));
  return dir;
}
const run = (dir, ...args) => spawnSync(process.execPath, [join(dir, 'release.mjs'), ...args], { encoding: 'utf8' });
const read = (dir, f) => readFileSync(join(dir, f), 'utf8');
const all = (dir) => PAGES.map((f) => read(dir, f)).join('\n');
const versions = (dir, change) => { const v = JSON.parse(read(dir, 'versions.json')); change(v); writeFileSync(join(dir, 'versions.json'), JSON.stringify(v)); };
function edit(dir, file, from, to) {
  const before = read(dir, file), after = before.replaceAll(from, to);
  assert.notEqual(after, before, `the plant found its place in ${file}`);
  writeFileSync(join(dir, file), after);
}
const say = (dir, sentence) => edit(dir, 'safety.html', '<p class="lead">', `<p>${sentence}</p><p class="lead">`);
const rows = (html) => (html.match(/<tr>.*<\/tr>/g) || []).join('\n');
const exhibits = (html) => (html.match(/<figure class="exhibit[\s\S]*?<\/figure>/g) || []).join('\n');
// The drawings hold runs of digits and dots that mean nothing here, so the searches below skip them.
const text = (html) => html.replace(/<svg[\s\S]*?<\/svg>/g, '');

// Release n: every value differs from the real release, from the other made-up one and from the other streams.
// The counts have seven digits, so no real suite count is one of them.
function release(dir, n) {
  versions(dir, (v) => {
    Object.assign(v.hearth, { tag: `v${n}.1.0`, date: `203${n}-01-02`, zip: `Hearth-v${n}.1.0.zip`, sha256: `${n}a`.repeat(32), tests: `${n}000001 pass` });
    Object.assign(v.eidolon, { tag: `v${n}.2.0`, date: `203${n}-03-04`, tests: `${n}000002 pass` });
    Object.assign(v.setup, { tag: `v${n}.3.0`, date: `203${n}-05-06`, tests: `${n}000003 pass` });
    Object.assign(v.npm, { version: `${n}.1.5`, date: `203${n}-07-08` });
    v.gaps = `v${n}.4.0`;
  });
  assert.equal(run(dir).status, 0);
}
// What release n must leave on the pages: one string for each rule, with the values of the stream it belongs to.
const bound = (n) => [
  `<p class="dateline">v${n}.2.0, March 203${n}</p>`,
  `Eidolon v${n}.2.0, a skill for Claude Code`,
  `Eidolon, the skill, is at v${n}.2.0. Setup, the second skill, is at v${n}.3.0. Hearth, the installer that ships both, is at v${n}.1.0.`,
  `<p class="version">v${n}.1.0</p>`,
  `<p class="date">Hearth v${n}.1.0, tagged on 2 January 203${n}. Eidolon is at v${n}.2.0 and Setup is at v${n}.3.0. Claude Code only.</p>`,
  `releases/download/v${n}.1.0/Hearth-v${n}.1.0.zip`,
  `.\\Hearth-v${n}.1.0\\welcome.ps1`,
  `bash Hearth-v${n}.1.0/macos/Welcome.command`,
  `<code>Hearth-v${n}.1.0.zip</code>`,
  `<code class="hash">${`${n}a`.repeat(32)}</code>`,
  `.Hash -ne '${`${n}A`.repeat(32)}'`,
  `echo "${`${n}a`.repeat(32)}  Hearth.zip"`,
  `Hearth/releases/tag/v${n}.1.0">release page</a>`,
  `--branch v${n}.1.0 --depth 1 https://github.com/eidolonofficial/Hearth.git`,
  `--branch v${n}.2.0 --depth 1 https://github.com/eidolonofficial/eidolon.git`,
  `It clones the v${n}.1.0 tag of Hearth`,
  `Hearth/blob/v${n}.1.0/LICENSE`,
  `eidolon/blob/v${n}.2.0/hooks/README.md`,
  `Download Hearth v${n}.1.0`,
  `released <a href="release.html">2 January 203${n}</a>`,
  `on npm, version ${n}.1.5 since 8 July 203${n}`,
  `eidolon-hearth</a> ${n}.1.5, published on 8 July 203${n} from the Hearth v${n}.1.0 tag`,
  `At v${n}.2.0 the hook and script suites report ${n}000002 pass.`,
  `At v${n}.3.0 the Setup suite reports ${n}000003 pass.`,
  `At v${n}.1.0 the Hearth suites report ${n}000001 pass.`,
  `<b>${n}000002</b> tests pass</a> at the eidolon tag`,
  `do not cover, as of v${n}.4.0.`,
];

test('a new release moves every bound string to its own stream and leaves the exhibits and the ledger rows alone', (t) => {
  const dir = copy(t);
  const before = all(dir);
  // Anything release 8 writes. Its counts have seven digits, so a real count of 81, 82 or 83 is not one of these.
  const eight = /v8\.\d\.0|\b8\.1\.5\b|[A-Z][a-z]+ 2038|(?:8a){32}|(?:8A){32}|\b800000[123] pass|<b>800000[123]<\/b>/;
  assert.doesNotMatch(text(before), eight, 'the made-up values must not be on the real pages');
  release(dir, 8);
  for (const s of bound(8)) assert.ok(all(dir).includes(s), `release 8 wrote: ${s}`);
  release(dir, 9);
  const after = all(dir);
  assert.doesNotMatch(text(after), eight, 'a rule did not find the text it wrote one release earlier');
  for (const s of bound(9)) assert.ok(after.includes(s), `release 9 wrote: ${s}`);
  for (const page of PAGES) assert.ok(read(dir, page).includes(bound(9)[0]), `${page} carries the dateline`);
  const count = (html, hash) => html.toLowerCase().split(hash).length - 1;
  const places = count(before, REAL.hearth.sha256);
  assert.ok(places > 0 && count(after, '9a'.repeat(32)) === places, 'every place that showed the zip hash shows the new one');
  assert.equal(exhibits(after), exhibits(before));
  assert.equal(rows(after), rows(before));
  assert.equal(run(dir).status, 0);
  assert.equal(all(dir), after, 'a second run changes nothing');
});

// One planted defect each: [what, how to plant it, what the check must say].
const history = REAL.history[0];
const refusals = [
  ['the zip hash in an exhibit', (dir) => edit(dir, 'index.html', /(?<="prompt_sha256":")[0-9a-f]{64}/g, REAL.hearth.sha256), /index\.html: the zip SHA-256 stands outside/],
  ['a damaged zip hash at a marked place', (dir) => edit(dir, 'index.html', `.Hash -ne '${REAL.hearth.sha256.toUpperCase()}'`, `.Hash -ne '${REAL.hearth.sha256.toUpperCase().slice(1)}'`), /index\.html: release strings differ/],
  ['an unknown version before a full stop', (dir) => say(dir, 'The next release is v0.9.9.'), /safety\.html: unknown version v0\.9\.9 /],
  ['an unknown two-part version', (dir) => say(dir, 'Eidolon v0.2 adds a swarm executor.'), /safety\.html: unknown version v0\.2 /],
  ['an unknown version line', (dir) => say(dir, 'The v0.2.x line adds a swarm executor.'), /safety\.html: unknown version v0\.2\.x /],
  ['an unknown bare version', (dir) => say(dir, 'The package moves to 0.9.9 soon.'), /safety\.html: unknown version 0\.9\.9 /],
  ['a Claude Code version that versions.json does not list', (dir) => say(dir, 'Claude Code 2.1.999 changes this.'), /safety\.html: unknown version 2\.1\.999 /],
  ['a history row with another commit', (dir) => edit(dir, 'index.html', `<code>${history.commit}</code>`, '<code>0000000</code>'),
    /index\.html: the ledger lacks the row for [\w-]+ v[0-9.]+,/, /index\.html: the ledger holds a row that versions\.json does not: .*0000000/],
  ['a ledger without the Setup row', (dir) => edit(dir, 'release.html', /\s*<tr><th scope="row"><a href="[^"]*">eidolon-setup [^\n]*/g, ''), /release\.html: the ledger lacks the row for eidolon-setup v/],
  // A tag that no release will reach: v0.3.0 stood here until it became the current tag and so had its rows.
  ['a current tag without its ledger row', (dir) => { versions(dir, (v) => { v.setup.tag = 'v99.0.0'; }); run(dir); }, /index\.html: the ledger lacks the row for eidolon-setup v99\.0\.0/, /release\.html: the ledger lacks the row for eidolon-setup v99\.0\.0/],
  ['no ledger on any page', (dir) => { for (const f of ['index.html', 'release.html']) edit(dir, f, 'Tag commit', 'Commit'); }, /no page holds a ledger/],
  ['a rule that matches no page', (dir) => edit(dir, 'index.html', 'Download Hearth v', 'Get Hearth v'), /no page matches the rule \/Download Hearth v/],
  ['a gap list that nobody compared at the current tag', (dir) => { versions(dir, (v) => { v.gaps = 'v0.0.1'; }); run(dir); }, /the known gaps were compared with hooks\/README\.md at v0\.0\.1/],
];
test('the check passes the site as it stands and refuses each planted defect', async (t) => {
  const clean = run(copy(t), '--check');
  assert.equal(clean.status, 0, clean.stdout);
  for (const [what, plant, ...says] of refusals) {
    await t.test(what, (t) => {
      const dir = copy(t);
      plant(dir);
      const result = run(dir, '--check');
      assert.equal(result.status, 1, result.stdout);
      for (const pattern of says) assert.match(result.stdout, pattern);
    });
  }
});

// A typo in versions.json: [what, the typo, the field the refusal must name].
const typos = [
  ['a tests string with a full stop', (v) => { v.eidolon.tests = '326 pass. 0 fail'; }, /eidolon\.tests must lead with a count/],
  ['a tests string without a leading count', (v) => { v.eidolon.tests = 'all pass'; }, /eidolon\.tests must lead with a count/],
  ['a zip hash one digit short', (v) => { v.hearth.sha256 = v.hearth.sha256.slice(1); }, /hearth\.sha256 must be 64/],
  ['an upper-case zip hash', (v) => { v.hearth.sha256 = v.hearth.sha256.toUpperCase(); }, /hearth\.sha256 must be 64/],
  ['a tag with a suffix', (v) => { v.hearth.tag += '-rc1'; }, /hearth\.tag must look like v1\.2\.3/],
  ['a zip name for another tag', (v) => { v.hearth.zip = 'Hearth-v9.9.9.zip'; }, /hearth\.zip must be/],
  ['a date that is no date', (v) => { v.npm.date = '2026-02-30'; }, /npm\.date must be a real date/],
  ['a history row without its commit', (v) => { delete v.history[0].commit; }, /history\[0\]\.commit must be/],
  ['a history of bare tags, as the file once held', (v) => { v.history = [null, 'v0.1.0']; }, /history\[0\]\.tag must look like/, /history\[1\]\.commit must be/],
  ['no history', (v) => { delete v.history; }, /history must be a list of rows/],
  ['a history row that repeats a current tag', (v) => { v.history.push({ repo: 'eidolon', tag: v.eidolon.tag, commit: v.eidolon.commit, tests: v.eidolon.tests }); }, /history must hold each older tag once/],
  ['no list of Claude Code versions', (v) => { delete v.claudeCode; }, /claudeCode must be a list/],
];
test('a malformed versions.json is refused in both modes before any page changes', async (t) => {
  for (const [what, typo, ...names] of typos) {
    await t.test(what, (t) => {
      const dir = copy(t);
      const before = all(dir);
      versions(dir, typo);
      for (const mode of [[], ['--check']]) {
        const result = run(dir, ...mode);
        assert.equal(result.status, 1, result.stdout + result.stderr);
        assert.match(result.stdout, /^FAIL  versions\.json: /);
        for (const name of names) assert.match(result.stdout, name);
      }
      assert.equal(all(dir), before, 'no page changed');
    });
  }
});
