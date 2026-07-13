#!/usr/bin/env node

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEIGHTS = Object.freeze({ fit: 0.30, intent: 0.25, authority: 0.15, reachability: 0.15, freshness: 0.15 });
const INPUT_SCORE_FIELDS = Object.freeze(['fit', 'intent', 'authority', 'reachability']);
const SIGNALS = new Set(['pain', 'buying-intent', 'migration', 'tool-switching', 'hiring', 'budget', 'evaluation', 'request-for-recommendation', 'workflow-gap', 'other']);
const BLOCKED_KEYS = new Set(['email', 'personal_email', 'private_email', 'phone', 'phone_number', 'mobile']);

function parseArgs(argv) {
  const result = { minScore: 0 };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--input') result.input = argv[++i];
    else if (token === '--out') result.out = argv[++i];
    else if (token === '--min-score') result.minScore = Number(argv[++i]);
    else if (token === '--validate-only') result.validateOnly = true;
    else if (token === '--help' || token === '-h') result.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return result;
}

function usage() {
  return `Customer Signal Scout report builder\n\nUsage:\n  node build-report.mjs --input prospects.json --out report-dir [--min-score 60]\n  node build-report.mjs --input prospects.json --validate-only\n`;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function scanBlockedData(value, trail = 'root') {
  if (Array.isArray(value)) {
    value.forEach((item, index) => scanBlockedData(item, `${trail}[${index}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      assert(!BLOCKED_KEYS.has(key.toLowerCase()), `${trail}.${key}: direct email/phone fields are not allowed`);
      scanBlockedData(item, `${trail}.${key}`);
    }
    return;
  }
  if (typeof value === 'string') {
    assert(!/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(value), `${trail}: email addresses are not allowed; use a public professional profile URL`);
  }
}

function validateScore(value, field, index) {
  assert(Number.isFinite(value) && value >= 0 && value <= 100, `prospects[${index}].scores.${field} must be 0-100`);
}

function validateEvidence(item, prefix) {
  assert(item && typeof item === 'object' && !Array.isArray(item), `${prefix} must be an object`);
  assert(isHttpUrl(item.url), `${prefix}.url must be an HTTP(S) URL`);
  assert(typeof item.platform === 'string' && item.platform.trim(), `${prefix}.platform is required`);
  assert(typeof item.excerpt === 'string' && item.excerpt.trim(), `${prefix}.excerpt is required`);
  assert(!Number.isNaN(Date.parse(item.date)), `${prefix}.date must be a valid date`);
}

function validateInput(data) {
  assert(data && typeof data === 'object', 'Input must be a JSON object');
  scanBlockedData(data);
  assert(data.startup && typeof data.startup.name === 'string' && data.startup.name.trim(), 'startup.name is required');
  assert(typeof data.startup.one_liner === 'string' && data.startup.one_liner.trim(), 'startup.one_liner is required');
  if (data.startup.url != null) assert(isHttpUrl(data.startup.url), 'startup.url must be an HTTP(S) URL');
  assert(Array.isArray(data.prospects) && data.prospects.length > 0, 'prospects must be a non-empty array');

  data.prospects.forEach((prospect, index) => {
    const prefix = `prospects[${index}]`;
    assert(typeof prospect.name === 'string' && prospect.name.trim(), `${prefix}.name is required`);
    assert(typeof prospect.organization === 'string' && prospect.organization.trim(), `${prefix}.organization is required`);
    assert(typeof prospect.why_fit === 'string' && prospect.why_fit.trim(), `${prefix}.why_fit is required`);
    assert(typeof prospect.why_now === 'string' && prospect.why_now.trim(), `${prefix}.why_now is required`);
    assert(SIGNALS.has(prospect.signal_type), `${prefix}.signal_type is unsupported`);
    validateEvidence(prospect.source, `${prefix}.source`);
    if (prospect.evidence != null) {
      assert(Array.isArray(prospect.evidence), `${prefix}.evidence must be an array`);
      prospect.evidence.forEach((item, evidenceIndex) => validateEvidence(item, `${prefix}.evidence[${evidenceIndex}]`));
    }
    assert(prospect.scores && typeof prospect.scores === 'object', `${prefix}.scores is required`);
    const extraScoreFields = Object.keys(prospect.scores).filter((field) => !INPUT_SCORE_FIELDS.includes(field));
    assert(extraScoreFields.length === 0, `${prefix}.scores contains unsupported fields: ${extraScoreFields.join(', ')}`);
    for (const field of INPUT_SCORE_FIELDS) validateScore(prospect.scores[field], field, index);
    if (prospect.public_contact) {
      assert(typeof prospect.public_contact.channel === 'string' && prospect.public_contact.channel.trim(), `${prefix}.public_contact.channel is required`);
      assert(isHttpUrl(prospect.public_contact.url), `${prefix}.public_contact.url must be an HTTP(S) public profile URL`);
    }
  });
}

function canonicalUrl(value) {
  const url = new URL(value);
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|ref$|source$|s$|t$)/i.test(key)) url.searchParams.delete(key);
  }
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, '');
  return url.toString().replace(/\/$/, '');
}

function normalizeIdentity(value) {
  return String(value ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
}

function ageInDays(date, now) {
  return Math.max(0, Math.floor((now.getTime() - new Date(date).getTime()) / 86_400_000));
}

function freshnessScore(days) {
  if (days <= 7) return 100;
  if (days <= 30) return 90;
  if (days <= 60) return 75;
  if (days <= 90) return 60;
  if (days <= 180) return 30;
  return 10;
}

function scoreProspect(prospect, now, freshnessDays) {
  const age_days = ageInDays(prospect.source.date, now);
  const scores = Object.fromEntries(INPUT_SCORE_FIELDS.map((field) => [field, prospect.scores[field]]));
  scores.freshness = freshnessScore(age_days);
  const overall_score = Math.round(Object.entries(WEIGHTS).reduce((sum, [field, weight]) => sum + scores[field] * weight, 0));
  const evidenceCount = 1 + (Array.isArray(prospect.evidence) ? prospect.evidence.length : 0);
  const confidence = Math.min(100, Math.round(overall_score * 0.72 + Math.min(evidenceCount, 4) * 7));
  return { ...prospect, scores, overall_score, confidence, age_days, stale: age_days > freshnessDays };
}

function dedupeProspects(prospects) {
  const byKey = new Map();
  for (const prospect of prospects) {
    const identity = `${normalizeIdentity(prospect.organization)}|${normalizeIdentity(prospect.name)}`;
    const sourceKey = canonicalUrl(prospect.source.url);
    const key = identity || sourceKey;
    const existing = byKey.get(key) ?? [...byKey.values()].find((candidate) => canonicalUrl(candidate.source.url) === sourceKey);
    if (!existing) {
      byKey.set(key, { ...prospect, evidence: [...(prospect.evidence ?? [])] });
      continue;
    }
    const winner = prospect.overall_score > existing.overall_score ? prospect : existing;
    const primaryUrl = canonicalUrl(winner.source.url);
    const allEvidence = [existing.source, ...(existing.evidence ?? []), prospect.source, ...(prospect.evidence ?? [])];
    const seen = new Set([primaryUrl]);
    const evidence = allEvidence.filter((item) => {
      const itemKey = canonicalUrl(item.url);
      if (seen.has(itemKey)) return false;
      seen.add(itemKey);
      return true;
    });
    if (winner === prospect) Object.assign(existing, prospect);
    existing.evidence = evidence;
  }
  return [...byKey.values()];
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}

function csvCell(value) {
  let text = String(value ?? '').replace(/\r?\n/g, ' ');
  if (/^[\s\u0000-\u001f\uFEFF]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function buildCsv(prospects) {
  const fields = ['name', 'organization', 'role', 'location', 'overall_score', 'confidence', 'signal_type', 'age_days', 'stale', 'source_platform', 'source_date', 'source_url', 'public_contact_channel', 'public_contact_url', 'why_fit', 'why_now'];
  const rows = prospects.map((p) => ({
    ...p,
    source_platform: p.source.platform,
    source_date: p.source.date,
    source_url: p.source.url,
    public_contact_channel: p.public_contact?.channel ?? '',
    public_contact_url: p.public_contact?.url ?? '',
  }));
  return [fields.join(','), ...rows.map((row) => fields.map((field) => csvCell(row[field])).join(','))].join('\n') + '\n';
}

function openerVariants(prospect, startup) {
  const firstName = prospect.name.split(/[\s@]/).filter(Boolean)[0] || prospect.name;
  const context = prospect.source.excerpt.replace(/\s+/g, ' ').trim().slice(0, 150);
  const product = startup.name;
  return [
    `Hi ${firstName} — I saw your note about “${context}”. I’m building ${product} around that exact workflow. Would you be open to a short conversation so I can understand what an ideal solution would need?`,
    `Hi ${firstName} — your recent ${prospect.signal_type.replaceAll('-', ' ')} signal stood out. ${product} is designed for teams dealing with this problem. If useful, I can share a concise walkthrough and you can tell me where it misses the mark.`,
    `Hi ${firstName} — I’m validating ${product} with a small group of early users. Your public post suggests the problem is timely for ${prospect.organization}. No pitch required: would a 15-minute product-feedback session be useful?`,
  ];
}

function buildOutreach(prospects, startup) {
  return `# ${startup.name} outreach queue\n\nGenerated from public professional signals. Verify each source before contacting anyone. Do not send automatically.\n\n` + prospects.map((prospect, index) => {
    const variants = openerVariants(prospect, startup);
    return `## ${index + 1}. ${prospect.name} — ${prospect.organization} (${prospect.overall_score}/100)\n\nSource: ${prospect.source.url}\n\n- **Curiosity:** ${variants[0]}\n- **Walkthrough:** ${variants[1]}\n- **Founder invitation:** ${variants[2]}\n`;
  }).join('\n');
}

function scoreBand(score) {
  if (score >= 85) return 'priority';
  if (score >= 70) return 'strong';
  if (score >= 55) return 'watch';
  return 'low';
}

function summarize(prospects, inputCount, startup, freshnessDays) {
  const countBy = (field) => Object.fromEntries([...new Set(prospects.map((p) => field(p)))].sort().map((key) => [key, prospects.filter((p) => field(p) === key).length]));
  return {
    startup: startup.name,
    generated_at: new Date().toISOString(),
    input_count: inputCount,
    deduplicated_count: prospects.length,
    duplicates_removed: inputCount - prospects.length,
    stale_count: prospects.filter((p) => p.stale).length,
    freshness_window_days: freshnessDays,
    average_score: Math.round(prospects.reduce((sum, p) => sum + p.overall_score, 0) / prospects.length),
    score_bands: countBy((p) => scoreBand(p.overall_score)),
    signal_types: countBy((p) => p.signal_type),
    source_platforms: countBy((p) => p.source.platform),
  };
}

function buildHtml(startup, prospects, summary) {
  const cards = prospects.map((p, index) => {
    const evidence = [p.source, ...(p.evidence ?? [])];
    return `<article class="card" data-score="${p.overall_score}" data-signal="${escapeHtml(p.signal_type)}" data-source="${escapeHtml(p.source.platform)}" data-stale="${p.stale}" data-search="${escapeHtml(`${p.name} ${p.organization} ${p.role ?? ''} ${p.why_fit} ${p.why_now} ${p.source.excerpt}`.toLowerCase())}">
      <div class="rank">${String(index + 1).padStart(2, '0')}</div>
      <div class="card-main">
        <div class="card-head"><div><h2>${escapeHtml(p.name)}</h2><p class="org">${escapeHtml(p.role ?? 'Public contributor')} · ${escapeHtml(p.organization)}</p></div><div class="score ${scoreBand(p.overall_score)}"><strong>${p.overall_score}</strong><span>/100</span></div></div>
        <div class="chips"><span>${escapeHtml(p.signal_type.replaceAll('-', ' '))}</span><span>${escapeHtml(p.source.platform)}</span><span>${p.age_days}d old</span>${p.stale ? '<span class="stale">stale signal</span>' : ''}</div>
        <blockquote>${escapeHtml(p.source.excerpt)}</blockquote>
        <div class="reason-grid"><div><b>Why it fits</b><p>${escapeHtml(p.why_fit)}</p></div><div><b>Why now</b><p>${escapeHtml(p.why_now)}</p></div></div>
        <div class="bars">${Object.entries(p.scores).map(([key, value]) => `<label><span>${escapeHtml(key)}</span><i><em style="width:${value}%"></em></i><b>${value}</b></label>`).join('')}</div>
        <div class="actions"><a href="${escapeHtml(p.source.url)}" target="_blank" rel="noopener noreferrer">View evidence ↗</a>${p.public_contact ? `<a href="${escapeHtml(p.public_contact.url)}" target="_blank" rel="noopener noreferrer">Contact via ${escapeHtml(p.public_contact.channel)} ↗</a>` : ''}<span>${evidence.length} source${evidence.length === 1 ? '' : 's'} · ${p.confidence}% confidence</span></div>
      </div>
    </article>`;
  }).join('\n');

  const signalOptions = [...new Set(prospects.map((p) => p.signal_type))].sort().map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value.replaceAll('-', ' '))}</option>`).join('');
  const sourceOptions = [...new Set(prospects.map((p) => p.source.platform))].sort().map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join('');
  const safeSummary = JSON.stringify(summary).replaceAll('<', '\\u003c');

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(startup.name)} · Customer Signal Report</title><style>
  :root{--bg:#07110f;--panel:#0d1b18;--line:#1e3731;--text:#f4f7f5;--muted:#94aaa3;--mint:#72f0b2;--amber:#ffd166;--red:#ff7b72}*{box-sizing:border-box}body{margin:0;background:radial-gradient(circle at 15% -10%,#154c3d 0,transparent 35%),var(--bg);color:var(--text);font:15px/1.55 Inter,ui-sans-serif,system-ui,sans-serif}main{width:min(1180px,calc(100% - 32px));margin:auto;padding:56px 0 80px}.eyebrow{text-transform:uppercase;letter-spacing:.18em;color:var(--mint);font-weight:800;font-size:12px}h1{font-size:clamp(38px,7vw,76px);line-height:.95;letter-spacing:-.055em;margin:14px 0 18px;max-width:850px}.sub{color:var(--muted);font-size:18px;max-width:720px}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:34px 0}.metric,.toolbar,.card{background:linear-gradient(145deg,rgba(18,39,34,.96),rgba(10,24,21,.96));border:1px solid var(--line);border-radius:18px}.metric{padding:20px}.metric b{display:block;font-size:30px}.metric span{color:var(--muted)}.toolbar{position:sticky;top:12px;z-index:4;padding:12px;display:grid;grid-template-columns:2fr repeat(3,1fr);gap:10px;box-shadow:0 15px 45px #0008}.toolbar input,.toolbar select{width:100%;background:#081512;color:var(--text);border:1px solid var(--line);border-radius:10px;padding:12px}.results{margin-top:18px;display:grid;gap:14px}.card{display:grid;grid-template-columns:64px 1fr;overflow:hidden}.card[hidden]{display:none}.rank{border-right:1px solid var(--line);padding:26px 16px;color:#55736a;font-weight:800}.card-main{padding:24px}.card-head{display:flex;justify-content:space-between;gap:20px}.card h2{margin:0;font-size:25px}.org{margin:3px 0;color:var(--muted)}.score{min-width:84px;text-align:right}.score strong{font-size:34px}.score span{color:var(--muted)}.score.priority{color:var(--mint)}.score.strong{color:#9dd9ff}.score.watch{color:var(--amber)}.chips{display:flex;flex-wrap:wrap;gap:7px;margin:15px 0}.chips span{padding:5px 9px;border-radius:99px;background:#132b25;color:#b9d6cc;font-size:12px;text-transform:capitalize}.chips .stale{background:#44271f;color:#ffc0ad}blockquote{margin:0;padding:16px;border-left:3px solid var(--mint);background:#091713;color:#c9d7d2}.reason-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin:20px 0}.reason-grid b{color:var(--mint)}.reason-grid p{margin:5px 0;color:#bfcec9}.bars{display:grid;grid-template-columns:1fr 1fr;gap:8px 24px}.bars label{display:grid;grid-template-columns:88px 1fr 28px;align-items:center;gap:9px;color:var(--muted);font-size:12px;text-transform:capitalize}.bars i{height:6px;border-radius:9px;background:#20352f;overflow:hidden}.bars em{display:block;height:100%;background:var(--mint)}.actions{display:flex;align-items:center;flex-wrap:wrap;gap:12px;margin-top:22px}.actions a{color:#08110f;background:var(--mint);padding:8px 11px;border-radius:9px;text-decoration:none;font-weight:800}.actions a+a{background:#183b32;color:#baf7dc}.actions span{margin-left:auto;color:var(--muted);font-size:12px}.empty{padding:60px;text-align:center;color:var(--muted)}footer{margin-top:34px;color:var(--muted);font-size:12px}@media(max-width:760px){main{width:min(100% - 20px,1180px);padding-top:34px}.metrics{grid-template-columns:1fr 1fr}.toolbar{position:static;grid-template-columns:1fr 1fr}.toolbar input{grid-column:1/-1}.card{grid-template-columns:1fr}.rank{display:none}.card-head,.reason-grid{display:block}.score{text-align:left}.bars{grid-template-columns:1fr}.actions span{margin-left:0}}
  </style></head><body><main><header><div class="eyebrow">Customer Signal Scout · Evidence report</div><h1>${escapeHtml(startup.name)} early-customer signals</h1><p class="sub">${escapeHtml(startup.one_liner)} · Ranked from current public evidence, not purchased contact lists.</p></header>
  <section class="metrics"><div class="metric"><b>${summary.deduplicated_count}</b><span>qualified prospects</span></div><div class="metric"><b>${summary.average_score}</b><span>average score</span></div><div class="metric"><b>${Object.keys(summary.source_platforms).length}</b><span>source families</span></div><div class="metric"><b>${summary.stale_count}</b><span>stale signals flagged</span></div></section>
  <section class="toolbar"><input id="search" type="search" placeholder="Search people, companies, evidence…" aria-label="Search prospects"><select id="signal"><option value="">All signals</option>${signalOptions}</select><select id="source"><option value="">All sources</option>${sourceOptions}</select><select id="score"><option value="0">Any score</option><option value="85">85+ priority</option><option value="70">70+ strong</option><option value="55">55+ watch</option></select></section>
  <section id="results" class="results">${cards}</section><div id="empty" class="empty" hidden>No prospects match these filters.</div><footer>Generated ${escapeHtml(summary.generated_at)} · Verify original evidence before outreach · No messages were sent.</footer></main>
  <script>const summary=${safeSummary};const cards=[...document.querySelectorAll('.card')];const inputs=['search','signal','source','score'].map(id=>document.getElementById(id));function filter(){const q=inputs[0].value.toLowerCase().trim(),signal=inputs[1].value,source=inputs[2].value,min=Number(inputs[3].value);let shown=0;for(const card of cards){const ok=(!q||card.dataset.search.includes(q))&&(!signal||card.dataset.signal===signal)&&(!source||card.dataset.source===source)&&Number(card.dataset.score)>=min;card.hidden=!ok;if(ok)shown++}document.getElementById('empty').hidden=shown!==0}inputs.forEach(input=>input.addEventListener('input',filter));document.addEventListener('keydown',event=>{if(event.key==='/'&&document.activeElement.tagName!=='INPUT'){event.preventDefault();inputs[0].focus()}});</script></body></html>`;
}

export async function buildReport({ inputPath, outDir, minScore = 0, validateOnly = false, now = new Date() }) {
  assert(inputPath, '--input is required');
  const raw = await readFile(path.resolve(inputPath), 'utf8');
  const data = JSON.parse(raw);
  validateInput(data);
  const freshnessDays = Number(data.config?.freshness_days ?? 90);
  assert(Number.isInteger(freshnessDays) && freshnessDays > 0, 'config.freshness_days must be a positive integer');
  assert(Number.isFinite(minScore) && minScore >= 0 && minScore <= 100, '--min-score must be 0-100');

  const scored = data.prospects.map((p) => scoreProspect(p, now, freshnessDays));
  const prospects = dedupeProspects(scored).filter((p) => p.overall_score >= minScore).sort((a, b) => b.overall_score - a.overall_score);
  assert(prospects.length > 0, 'No prospects remain after scoring and filtering');
  const maxProspects = Number(data.config?.max_prospects ?? prospects.length);
  assert(Number.isInteger(maxProspects) && maxProspects > 0, 'config.max_prospects must be a positive integer');
  const selected = prospects.slice(0, maxProspects);
  assert(selected.length > 0, 'No prospects remain after applying config.max_prospects');
  const summary = summarize(selected, data.prospects.length, data.startup, freshnessDays);
  if (validateOnly) return { prospects: selected, summary };
  assert(outDir, '--out is required unless --validate-only is set');

  const output = path.resolve(outDir);
  await mkdir(output, { recursive: true });
  await Promise.all([
    writeFile(path.join(output, 'prospects.json'), JSON.stringify({ startup: data.startup, prospects: selected }, null, 2) + '\n'),
    writeFile(path.join(output, 'prospects.csv'), buildCsv(selected)),
    writeFile(path.join(output, 'outreach.md'), buildOutreach(selected, data.startup)),
    writeFile(path.join(output, 'summary.json'), JSON.stringify(summary, null, 2) + '\n'),
    writeFile(path.join(output, 'report.html'), buildHtml(data.startup, selected, summary)),
  ]);
  return { output, prospects: selected, summary };
}

const isMain = process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(path.resolve(process.argv[1]));
if (isMain) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      process.stdout.write(usage());
      process.exit(0);
    }
    const result = await buildReport({ inputPath: options.input, outDir: options.out, minScore: options.minScore, validateOnly: options.validateOnly });
    if (options.validateOnly) process.stdout.write(`Valid: ${result.summary.deduplicated_count} prospects, average score ${result.summary.average_score}\n`);
    else process.stdout.write(`Report ready: ${result.output}\nProspects: ${result.summary.deduplicated_count} · Average score: ${result.summary.average_score}\n`);
  } catch (error) {
    process.stderr.write(`Error: ${error.message}\n`);
    process.exit(1);
  }
}
