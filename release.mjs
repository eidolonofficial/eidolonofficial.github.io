// Writes the release-bound strings on the site from versions.json, so a new release is one edit of that
// file plus `node release.mjs`, and check.mjs refuses a page that disagrees with it. The pages make no
// network request of their own (check.mjs bans fetch in the inline script), so the sync happens here.
//
//   node release.mjs          rewrite the pages from versions.json
//   node release.mjs --check  report what differs and exit 1, change nothing (check.mjs runs this)
//
// Both modes first refuse a versions.json with a malformed field and touch no page, so a typo there never
// reaches a page. The ledger rows are the one thing typed by hand: a new tag gets its row on both pages,
// and the check holds every row to the file. The check refuses a ledger whose rows are not exactly the
// three current tags plus the history rows, a version string that the file does not hold (a tag, the npm
// version or a listed Claude Code version), the zip hash outside its marked places, a rule that matches
// no page, and a known-gaps list that nobody compared at the current Eidolon tag. release.test.mjs plants
// each of these on a copy of the site, and pins each rule to its stream with two made-up releases.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const CHECK = process.argv.includes('--check');
const v = JSON.parse(readFileSync(join(ROOT, 'versions.json'), 'utf8'));
// The three streams: the key in versions.json, and the repository name that the ledger shows.
const REPOS = { eidolon: 'eidolon', hearth: 'Hearth', setup: 'eidolon-setup' };
// One ledger row for each current tag, then the rows of older tags. A history row is { repo, tag, commit, tests }.
const ledger = [...Object.keys(REPOS).map(repo => ({ repo, ...v[repo] })), ...(Array.isArray(v.history) ? v.history : []).map(r => r ?? {})];

// The rules below write these values as they stand, so a malformed one is refused here, before any page is read.
{
  const bad = [];
  const need = (ok, field, must, got) => { if (!ok) bad.push(`${field} must ${must} (it is ${JSON.stringify(got)})`); };
  const isDate = d => { try { return new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d; } catch { return false; } };
  const current = Object.keys(REPOS).length;
  ledger.forEach((r, i) => {
    const at = i < current ? r.repo : `history[${i - current}]`;
    need(Object.hasOwn(REPOS, r.repo), `${at}.repo`, 'be eidolon, hearth or setup', r.repo);
    need(/^v\d+\.\d+\.\d+$/.test(r.tag), `${at}.tag`, 'look like v1.2.3, with no suffix', r.tag);
    need(/^[0-9a-f]{7,40}$/.test(r.commit), `${at}.commit`, 'be 7 to 40 lower-case hex digits', r.commit);
    // The gate sentences end at the first full stop, and the proof strip shows the leading count.
    need(/^[0-9]+ pass\b[^.<>&]*$/.test(r.tests), `${at}.tests`, 'lead with a count, as in "326 pass, 0 fail", and hold no full stop and no markup', r.tests);
    if (i < current) need(isDate(r.date), `${at}.date`, 'be a real date, YYYY-MM-DD', r.date);
  });
  need(Array.isArray(v.history), 'history', 'be a list of rows, each { repo, tag, commit, tests }', v.history);
  need(new Set(ledger.map(r => r.repo + ' ' + r.tag)).size === ledger.length, 'history', 'hold each older tag once, and no current tag', ledger.map(r => r.repo + ' ' + r.tag));
  need(/^[0-9a-f]{64}$/.test(v.hearth?.sha256), 'hearth.sha256', 'be 64 lower-case hex digits', v.hearth?.sha256);
  need(v.hearth?.zip === `Hearth-${v.hearth?.tag}.zip`, 'hearth.zip', 'be Hearth-<hearth.tag>.zip', v.hearth?.zip);
  need(/^\d+\.\d+\.\d+$/.test(v.npm?.version), 'npm.version', 'look like 1.2.3', v.npm?.version);
  need(isDate(v.npm?.date), 'npm.date', 'be a real date, YYYY-MM-DD', v.npm?.date);
  need(Object.hasOwn(REPOS, v.shown), 'shown', 'be eidolon, hearth or setup', v.shown);
  need(/^v\d+\.\d+\.\d+$/.test(v.gaps), 'gaps', 'look like v1.2.3', v.gaps);
  need(Array.isArray(v.claudeCode) && v.claudeCode.every(c => /^\d+\.\d+\.\d+$/.test(c)), 'claudeCode', 'be a list of versions that look like 1.2.3', v.claudeCode);
  if (bad.length) {
    for (const b of bad) console.log('FAIL  versions.json: ' + b);
    console.log('No page was read or written.');
    process.exit(1);
  }
}

const shown = v[v.shown];
const month = d => new Date(d + 'T00:00:00Z').toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const day = d => { const t = new Date(d + 'T00:00:00Z'); return t.getUTCDate() + ' ' + month(d); };
const pages = readdirSync(ROOT).filter(f => f.endsWith('.html'));
const problems = [];

// The zip hash stands at three marked places and nowhere else. Each rule names its place by the text
// around the hash and takes whatever stands there, so a damaged value is repaired, and a 64-digit hex
// string anywhere else (the prompt hash in an exhibit, for one) is never rewritten.
const zipHash = [
  [/(?<=<code class="hash">)[^<]*(?=<\/code>)/g, v.hearth.sha256],                    // the ledger hash block
  [/(?<=\.Hash -ne ')[^']*(?=')/g, v.hearth.sha256.toUpperCase()],                   // the PowerShell comparison
  [/(?<=echo ")[^" ]*(?=  Hearth\.zip")/g, v.hearth.sha256],                          // the shasum line
];
// Each rule: a regex that finds the current spelling, and the text it must be. The regex is loose on the
// value and tight on the surroundings, so a stale number is found wherever the page carries it.
const rules = [
  // The masthead and the hero line sit beside the name Eidolon, so they carry the skill's own tag.
  [/<p class="dateline">[^<]*<\/p>/g, `<p class="dateline">${v.eidolon.tag}, ${month(v.eidolon.date)}</p>`],
  [/(?:Version|Release|Eidolon) v?[0-9.]+, a skill for Claude Code/g, `Eidolon ${v.eidolon.tag}, a skill for Claude Code`],
  // The three numbers, said once under the hero buttons.
  [/Eidolon, the skill, is at v[0-9.]+\. Setup, the second skill, is at v[0-9.]+\. Hearth, the installer that ships both, is at v[0-9.]+\./g,
    `Eidolon, the skill, is at ${v.eidolon.tag}. Setup, the second skill, is at ${v.setup.tag}. Hearth, the installer that ships both, is at ${v.hearth.tag}.`],
  // The ledger pill is the shown release, and the line under it names whose number that is.
  [/<p class="version">[^<]*<\/p>/g, `<p class="version">${shown.tag}</p>`],
  [/<p class="date">[^<]*<\/p>/g, `<p class="date">Hearth ${v.hearth.tag}, tagged on ${day(v.hearth.date)}. Eidolon is at ${v.eidolon.tag} and Setup is at ${v.setup.tag}. Claude Code only.</p>`],
  [/releases\/download\/v[0-9.]+\/Hearth-v[0-9.]+\.zip/g, `releases/download/${v.hearth.tag}/${v.hearth.zip}`],
  [/Hearth-v[0-9.]+\\welcome\.ps1/g, `${v.hearth.zip.replace(/\.zip$/, '')}\\welcome.ps1`],
  [/Hearth-v[0-9.]+\/macos\/Welcome\.command/g, `${v.hearth.zip.replace(/\.zip$/, '')}/macos/Welcome.command`],
  [/Hearth-v[0-9.]+\.zip/g, v.hearth.zip],
  ...zipHash,
  // A link whose text is "release page" goes to the Hearth tag that carries the zip. The ledger rows
  // link each tag by its own name, so they stay as history.
  [/(?<=Hearth\/releases\/tag\/)v[0-9.]+(?=">(?:<svg\b.*?<\/svg>)?(?:Hearth )?release page<\/a>)/g, v.hearth.tag],
  [/git clone --branch v[0-9.]+ --depth 1 https:\/\/github\.com\/eidolonofficial\/Hearth\.git/g, `git clone --branch ${v.hearth.tag} --depth 1 https://github.com/eidolonofficial/Hearth.git`],
  [/git clone --branch v[0-9.]+ --depth 1 https:\/\/github\.com\/eidolonofficial\/eidolon\.git/g, `git clone --branch ${v.eidolon.tag} --depth 1 https://github.com/eidolonofficial/eidolon.git`],
  [/It clones the v[0-9.]+ tag of Hearth/g, `It clones the ${v.hearth.tag} tag of Hearth`],
  [/Hearth\/blob\/v[0-9.]+\//g, `Hearth/blob/${v.hearth.tag}/`],
  [/eidolon\/blob\/v[0-9.]+\//g, `eidolon/blob/${v.eidolon.tag}/`],
  [/Download Hearth v[0-9.]+/g, `Download Hearth ${v.hearth.tag}`],
  [/released <a href="release\.html">[^<]*<\/a>/g, `released <a href="release.html">${day(shown.date)}</a>`],
  [/on npm, version [0-9.]+ since [0-9]+ [A-Z][a-z]+ [0-9]{4}/g, `on npm, version ${v.npm.version} since ${day(v.npm.date)}`],
  [/eidolon-hearth<\/a> [0-9.]+, published on [0-9]+ [A-Z][a-z]+ [0-9]{4} from the Hearth v[0-9.]+ tag/g, `eidolon-hearth</a> ${v.npm.version}, published on ${day(v.npm.date)} from the Hearth ${v.hearth.tag} tag`],
  // The gates on the release page repeat the ledger's own strings. Each rule ends its sentence at the
  // first full stop, which is why a tests string with one is refused above.
  [/At v[0-9.]+ the hook and script suites report [^.<]*\./g, `At ${v.eidolon.tag} the hook and script suites report ${v.eidolon.tests}.`],
  [/At v[0-9.]+ the Setup suite reports [^.<]*\./g, `At ${v.setup.tag} the Setup suite reports ${v.setup.tests}.`],
  [/At v[0-9.]+ the Hearth suites report [^.<]*\./g, `At ${v.hearth.tag} the Hearth suites report ${v.hearth.tests}.`],
  // The proof strip shows the count that leads the eidolon tests string.
  [/<b>[0-9]+<\/b> tests pass<\/a> at the eidolon tag/g, `<b>${v.eidolon.tests.match(/^[0-9]+/)[0]}</b> tests pass</a> at the eidolon tag`],
  // The known gaps carry the tag at which a person last compared them with hooks/README.md. That is the
  // "gaps" field and never the current tag by itself: the check below fails while the two differ.
  [/do not cover, as of v[0-9.]+\./g, `do not cover, as of ${v.gaps}.`],
];
const hits = rules.map(() => 0);
// A ledger row as the pages spell it. The ledger must hold exactly these rows, in any order.
const rows = ledger.map(r => `<tr><th scope="row"><a href="https://github.com/eidolonofficial/${REPOS[r.repo]}/releases/tag/${r.tag}">${REPOS[r.repo]} ${r.tag}</a></th><td><code>${r.commit}</code></td><td>${r.tests}</td></tr>`);
// Every version string on a page is a tag in the ledger, the npm version or a listed Claude Code version.
const known = new Set([...ledger.map(r => r.tag), 'v' + v.npm.version, v.npm.version, ...v.claudeCode]);
let ledgers = 0;

for (const page of pages) {
  const before = readFileSync(join(ROOT, page), 'utf8');
  let after = before;
  rules.forEach(([re, to], i) => { after = after.replace(re, () => (hits[i]++, to)); });
  // Outside its marked places the zip hash is a copy that no rule keeps current, or an exhibit that took it by mistake.
  if (zipHash.reduce((s, [re]) => s.replace(re, ''), after).toLowerCase().includes(v.hearth.sha256)) problems.push(`${page}: the zip SHA-256 stands outside its three marked places (an exhibit must never show it)`);
  for (const table of after.match(/<table>[\s\S]*?<\/table>/g) || []) {
    if (!table.includes('Tag commit')) continue;
    ledgers++;
    const have = table.match(/<tr><th scope="row">[\s\S]*?<\/tr>/g) || [];
    ledger.forEach((r, i) => { if (!have.includes(rows[i])) problems.push(`${page}: the ledger lacks the row for ${REPOS[r.repo]} ${r.tag}, or its commit or tests differ from versions.json`); });
    for (const row of have) if (!rows.includes(row)) problems.push(`${page}: the ledger holds a row that versions.json does not: ${row.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}`);
  }
  // A version is v with two or more parts (v0.2, v0.2.x) or three bare parts (0.1.2), also at the end of a
  // sentence. A file name such as Hearth-v0.1.2.zip is not one; its own rule above keeps it current.
  for (const m of after.replace(/<svg[\s\S]*?<\/svg>/g, '').matchAll(/(?<![\w.])(?:v\d+(?:\.(?:\d+|x))+|\d+\.\d+\.\d+)(?!\w|\.\w)/g)) {
    if (!known.has(m[0])) problems.push(`${page}: unknown version ${m[0]} (versions.json holds no such tag, npm version or Claude Code version)`);
  }
  if (after !== before) {
    if (CHECK) problems.push(`${page}: release strings differ from versions.json (run node release.mjs)`);
    else writeFileSync(join(ROOT, page), after);
  }
}
// A rule that matches no page binds nothing: the string it wrote is gone, or someone reworded it.
rules.forEach(([re], i) => { if (!hits[i]) problems.push(`no page matches the rule /${re.source.slice(0, 70)}/, so it binds nothing`); });
if (!ledgers) problems.push('no page holds a ledger (a table with a "Tag commit" column), so the rows in versions.json bind nothing');
if (v.gaps !== v.eidolon.tag) problems.push(`safety.html: the known gaps were compared with hooks/README.md at ${v.gaps} and Eidolon is at ${v.eidolon.tag}; compare the lists on safety.html and index.html with the README at the new tag, then set "gaps" in versions.json`);
if (CHECK) {
  if (problems.length) { for (const p of problems) console.log('FAIL  ' + p); process.exit(1); }
  console.log(`PASS  release strings match versions.json (${v.shown} ${shown.tag}, npm ${v.npm.version})`);
} else {
  for (const p of problems) console.log('NOTE  ' + p);
  console.log(`Pages written from versions.json: ${v.shown} ${shown.tag}, eidolon ${v.eidolon.tag}, npm ${v.npm.version}`);
}
