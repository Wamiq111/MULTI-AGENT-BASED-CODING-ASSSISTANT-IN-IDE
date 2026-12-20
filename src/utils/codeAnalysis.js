/**
 * Static analysis, tech-stack detection and test-runner helpers used by the
 * Review, Testing and Documentation agents. Pure functions over the virtual file map.
 */

const CODE_EXT = /\.(m?[jt]sx?|cjs|py|java|go|rs|cpp|cc|c|h|hpp|cs|php|rb|html?|css|scss|vue|svelte|sql|sh)$/i;
const TEST_FILE = /(\.|_|\/)(test|spec)s?\.[a-z]+$|^test_.*\.py$|\/test_[^/]*\.py$|\/__tests__\//i;

export function isCodeFile(p) {
  return CODE_EXT.test(p || '');
}

export function isTestFile(p) {
  return TEST_FILE.test(p || '');
}

// ── Static analysis rules (heuristic, line based) ─────────────────────────
const RULES = [
  { id: 'eval', severity: 'critical', category: 'security', lang: /./, re: /\beval\s*\(|\bnew Function\s*\(/, msg: 'Dynamic code execution (eval/new Function) enables code injection.' },
  { id: 'hardcoded-secret', severity: 'critical', category: 'security', lang: /./, re: /(api[_-]?key|secret|password|passwd|token|private[_-]?key)\s*[:=]\s*['"`][^'"`\s]{12,}['"`]/i, msg: 'Possible hard-coded secret/credential. Move it to environment variables.' },
  { id: 'sql-injection', severity: 'critical', category: 'security', lang: /./, re: /(select|insert|update|delete)\s.+(\+\s*\w+|\$\{[^}]+\})|(execute|query)\s*\(\s*f?["'`].*(\{|\+|%s)/i, msg: 'SQL built via string concatenation/interpolation. Use parameterized queries.' },
  { id: 'inner-html', severity: 'high', category: 'security', lang: /\.(m?[jt]sx?|html?)$/, re: /\.innerHTML\s*=(?!\s*['"`]\s*['"`])|document\.write\s*\(|dangerouslySetInnerHTML/, msg: 'Unsanitized HTML injection sink (XSS risk). Prefer textContent or sanitize input.' },
  { id: 'shell-true', severity: 'high', category: 'security', lang: /\.py$/, re: /subprocess\.\w+\(.*shell\s*=\s*True|os\.system\s*\(/, msg: 'Shell command execution with shell=True / os.system (command injection risk).' },
  { id: 'pickle', severity: 'high', category: 'security', lang: /\.py$/, re: /pickle\.loads?\s*\(|yaml\.load\s*\((?!.*Loader)/, msg: 'Unsafe deserialization (pickle / yaml.load).' },
  { id: 'child-exec', severity: 'medium', category: 'security', lang: /\.(m?[jt]sx?|cjs)$/, re: /child_process.*exec\s*\(|\bexec\s*\(\s*`[^`]*\$\{/, msg: 'Shell exec with interpolated input (command injection risk). Prefer execFile/spawn with args.' },
  { id: 'empty-catch', severity: 'medium', category: 'reliability', lang: /\.(m?[jt]sx?|cjs|java|cs)$/, re: /catch\s*(\([^)]*\))?\s*\{\s*\}/, msg: 'Empty catch block silently swallows errors.' },
  { id: 'bare-except', severity: 'medium', category: 'reliability', lang: /\.py$/, re: /^\s*except\s*:/, msg: 'Bare except catches everything including KeyboardInterrupt/SystemExit.' },
  { id: 'loose-equality', severity: 'low', category: 'correctness', lang: /\.(m?[jt]sx?|cjs)$/, re: /[^=!<>]==[^=]|!=[^=]/, msg: 'Loose equality (==/!=) performs type coercion. Prefer ===/!==.' },
  { id: 'var', severity: 'low', category: 'maintainability', lang: /\.(m?[jt]sx?|cjs)$/, re: /^\s*var\s+\w+/, msg: '`var` is function-scoped; prefer const/let.' },
  { id: 'console', severity: 'info', category: 'maintainability', lang: /\.(m?[jt]sx?|cjs)$/, re: /console\.(log|debug)\s*\(/, msg: 'Debug console output left in code.' },
  { id: 'todo', severity: 'info', category: 'maintainability', lang: /./, re: /\b(TODO|FIXME|HACK|XXX)\b/, msg: 'Unresolved TODO/FIXME marker.' },
  { id: 'http-url', severity: 'low', category: 'security', lang: /./, re: /['"`]http:\/\/(?!localhost|127\.0\.0\.1)/, msg: 'Insecure http:// URL; prefer https://.' },
  { id: 'cors-wildcard', severity: 'medium', category: 'security', lang: /./, re: /Access-Control-Allow-Origin['"]?\s*[:,]\s*['"]\*|cors\(\s*\)/, msg: 'Wildcard CORS allows any origin.' }
];

const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

function functionMetrics(lines, filePath) {
  const isPy = /\.py$/.test(filePath);
  const starts = [];
  lines.forEach((line, i) => {
    if (isPy ? /^\s*(async\s+)?def\s+\w+/.test(line)
      : /(function\s+\w+\s*\(|^\s*(export\s+)?(async\s+)?function\b|=\s*(async\s*)?\([^)]*\)\s*=>\s*\{|^\s*(async\s+)?\w+\s*\([^)]*\)\s*\{)/.test(line)) {
      starts.push(i);
    }
  });
  const longFunctions = [];
  starts.forEach((s, idx) => {
    const end = idx + 1 < starts.length ? starts[idx + 1] : lines.length;
    const len = end - s;
    if (len > 80) longFunctions.push({ line: s + 1, length: len });
  });
  let maxDepth = 0;
  let depth = 0;
  if (!isPy) {
    for (const line of lines) {
      for (const ch of line) {
        if (ch === '{') depth++;
        else if (ch === '}') depth = Math.max(0, depth - 1);
        if (depth > maxDepth) maxDepth = depth;
      }
    }
  } else {
    for (const line of lines) {
      if (!line.trim()) continue;
      const indent = (line.match(/^\s*/)[0].replace(/\t/g, '    ').length) / 4;
      if (indent > maxDepth) maxDepth = Math.floor(indent);
    }
  }
  return { functionCount: starts.length, longFunctions, maxNestingDepth: maxDepth };
}

export function analyzeFile(filePath, content) {
  const lines = (content || '').split(/\r?\n/);
  const findings = [];
  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (!trimmed || /^(\/\/|#|\*|\/\*)/.test(trimmed) && !/TODO|FIXME/.test(trimmed)) return;
    for (const rule of RULES) {
      if (!rule.lang.test(filePath)) continue;
      if (rule.re.test(line)) {
        findings.push({ rule: rule.id, severity: rule.severity, category: rule.category, line: i + 1, message: rule.msg, code: trimmed.slice(0, 140) });
      }
    }
    if (line.length > 180 && !/\.(html?|css|svg|json|md)$/.test(filePath)) {
      findings.push({ rule: 'long-line', severity: 'info', category: 'maintainability', line: i + 1, message: `Line is ${line.length} chars long.`, code: trimmed.slice(0, 80) + '…' });
    }
  });
  const metrics = { lines: lines.length, ...functionMetrics(lines, filePath) };
  metrics.longFunctions.forEach(f => findings.push({ rule: 'long-function', severity: 'medium', category: 'maintainability', line: f.line, message: `Function is ~${f.length} lines long; split into smaller units.` }));
  if (metrics.maxNestingDepth > 6) findings.push({ rule: 'deep-nesting', severity: 'medium', category: 'maintainability', line: 0, message: `Max nesting depth ${metrics.maxNestingDepth}; consider early returns / extraction.` });
  if (metrics.lines > 600) findings.push({ rule: 'large-file', severity: 'low', category: 'maintainability', line: 0, message: `File has ${metrics.lines} lines; consider splitting into modules.` });

  // Collapse noisy rules (keep first 5 occurrences of each)
  const perRule = {};
  const kept = findings.filter(f => (perRule[f.rule] = (perRule[f.rule] || 0) + 1) <= 5);
  kept.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.line - b.line);
  return { file: filePath, metrics, findings: kept, totalFindings: findings.length };
}

export function analyzeWorkspace(fileMap, paths) {
  const targets = (paths && paths.length ? paths : Object.keys(fileMap))
    .map(p => (p.startsWith('/') ? p : `/${p}`))
    .filter(p => typeof fileMap[p] === 'string' && isCodeFile(p) && !/node_modules|\.min\./.test(p));
  const reports = targets.map(p => analyzeFile(p, fileMap[p]));
  const summary = { filesAnalyzed: reports.length, critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  reports.forEach(r => r.findings.forEach(f => { summary[f.severity]++; }));
  const testFiles = Object.keys(fileMap).filter(isTestFile);
  summary.testFiles = testFiles.length;
  summary.score = Math.max(0, 100 - summary.critical * 15 - summary.high * 8 - summary.medium * 3 - summary.low * 1);
  return { summary, reports };
}

export function searchWorkspace(fileMap, pattern, { isRegex = false, maxResults = 60 } = {}) {
  let re;
  try {
    re = isRegex ? new RegExp(pattern, 'i') : new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  } catch (e) {
    return `Invalid regex: ${e.message}`;
  }
  const out = [];
  for (const [p, content] of Object.entries(fileMap)) {
    if (typeof content !== 'string') continue;
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length && out.length < maxResults; i++) {
      if (re.test(lines[i])) out.push(`${p}:${i + 1}: ${lines[i].trim().slice(0, 160)}`);
    }
    if (out.length >= maxResults) break;
  }
  return out.length ? out.join('\n') : 'No matches found.';
}

// ── Tech stack detection ───────────────────────────────────────────────────
const DEP_CATEGORIES = [
  [/^(react|react-dom|next|vue|nuxt|svelte|@sveltejs\/kit|@angular\/core|solid-js|preact|astro)$/, 'Frontend Framework'],
  [/^(express|fastify|koa|@nestjs\/core|hapi|@hapi\/hapi|hono)$/, 'Backend Framework'],
  [/^(@supabase\/supabase-js|pg|mysql2|mongoose|mongodb|prisma|@prisma\/client|sequelize|typeorm|sqlite3|better-sqlite3|redis|ioredis|drizzle-orm|firebase)$/, 'Database & Data'],
  [/^(vitest|jest|mocha|chai|supertest|@testing-library\/.+|cypress|playwright|@playwright\/test)$/, 'Testing'],
  [/^(tailwindcss|sass|styled-components|@emotion\/react|bootstrap|@mui\/material|lucide-react)$/, 'Styling & UI'],
  [/^(langchain|@langchain\/.+|openai|@anthropic-ai\/sdk|@google\/generative-ai|ai)$/, 'AI & LLM'],
  [/^(vite|webpack|esbuild|rollup|typescript|eslint|prettier|babel|@babel\/core|turbo)$/, 'Build & Tooling'],
  [/^(jsonwebtoken|bcrypt|bcryptjs|passport|next-auth|helmet|cors|dotenv|zod|joi)$/, 'Security, Auth & Validation']
];

const PY_CATEGORIES = [
  [/^(flask|django|fastapi|starlette|tornado)$/i, 'Backend Framework'],
  [/^(sqlalchemy|psycopg2(-binary)?|pymongo|supabase|redis|peewee)$/i, 'Database & Data'],
  [/^(pytest|unittest2|coverage|hypothesis|pytest-cov)$/i, 'Testing'],
  [/^(numpy|pandas|scikit-learn|torch|tensorflow|matplotlib)$/i, 'Data Science & ML'],
  [/^(openai|anthropic|langchain.*|google-generativeai)$/i, 'AI & LLM']
];

export function detectTechStack(fileMap) {
  const files = Object.keys(fileMap);
  const extCount = {};
  let totalLines = 0;
  for (const f of files) {
    const m = f.match(/\.([a-z0-9]+)$/i);
    if (m) extCount[m[1].toLowerCase()] = (extCount[m[1].toLowerCase()] || 0) + 1;
    if (typeof fileMap[f] === 'string') totalLines += fileMap[f].split('\n').length;
  }
  const LANG = { js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JavaScript (JSX)', ts: 'TypeScript', tsx: 'TypeScript (TSX)', py: 'Python', html: 'HTML5', css: 'CSS3', scss: 'SCSS', cpp: 'C++', c: 'C', java: 'Java', go: 'Go', rs: 'Rust', php: 'PHP', rb: 'Ruby', sql: 'SQL', sh: 'Shell', cs: 'C#' };
  const languages = Object.entries(extCount).filter(([e]) => LANG[e]).sort((a, b) => b[1] - a[1]).map(([e, n]) => `${LANG[e]} (${n} file${n > 1 ? 's' : ''})`);

  const categories = {};
  const add = (cat, item) => { (categories[cat] = categories[cat] || []).includes(item) || categories[cat].push(item); };
  let pkg = null;
  const pkgRaw = fileMap['/package.json'];
  if (pkgRaw) {
    try { pkg = JSON.parse(pkgRaw); } catch { /* invalid json */ }
  }
  if (pkg) {
    const deps = { ...(pkg.dependencies || {}) };
    const devDeps = { ...(pkg.devDependencies || {}) };
    for (const [name, ver] of Object.entries({ ...deps, ...devDeps })) {
      const cat = DEP_CATEGORIES.find(([re]) => re.test(name));
      add(cat ? cat[1] : (devDeps[name] ? 'Dev Dependencies' : 'Other Libraries'), `${name}@${String(ver).replace(/^[\^~]/, '')}`);
    }
  }
  const req = fileMap['/requirements.txt'];
  if (req) {
    for (const line of req.split(/\r?\n/)) {
      const name = line.trim().split(/[=<>~! [;]/)[0];
      if (!name || name.startsWith('#')) continue;
      const cat = PY_CATEGORIES.find(([re]) => re.test(name));
      add(cat ? cat[1] : 'Python Libraries', line.trim());
    }
  }
  // CDN / script detection in HTML
  for (const f of files.filter(x => /\.html?$/.test(x))) {
    const html = fileMap[f] || '';
    if (/supabase-js/.test(html)) add('Database & Data', 'Supabase JS (CDN)');
    if (/chart\.js|chart\.umd/i.test(html)) add('Styling & UI', 'Chart.js (CDN)');
    if (/tailwindcss/.test(html)) add('Styling & UI', 'Tailwind CSS (CDN)');
    if (/fonts\.googleapis/.test(html)) add('Styling & UI', 'Google Fonts');
    if (/bootstrap/.test(html)) add('Styling & UI', 'Bootstrap (CDN)');
  }
  const configs = files.filter(f => /\/(package\.json|tsconfig\.json|vite\.config\.\w+|next\.config\.\w+|vitest\.config\.\w+|jest\.config\.\w+|Dockerfile|docker-compose\.ya?ml|requirements\.txt|pyproject\.toml|\.eslintrc.*|eslint\.config\.\w+|tailwind\.config\.\w+|CMakeLists\.txt|Makefile)$/.test(f));
  const entryPoints = files.filter(f => /^\/(index\.html|server\.js|app\.js|main\.(js|ts|py|cpp|go)|app\.py|index\.(js|ts))$/.test(f));
  const testFiles = files.filter(isTestFile);
  const folders = [...new Set(files.map(f => f.split('/').slice(0, -1).join('/') || '/'))].sort();

  return {
    projectName: pkg?.name || null,
    description: pkg?.description || null,
    scripts: pkg?.scripts || {},
    languages,
    categories,
    configs,
    entryPoints,
    testFiles,
    fileCount: files.length,
    totalLines,
    folders
  };
}

// ── Test runner detection & result parsing ──────────────────────────────────
export function detectTestCommand(fileMap, { coverage = false } = {}) {
  let pkg = null;
  try { pkg = fileMap['/package.json'] ? JSON.parse(fileMap['/package.json']) : null; } catch { /* ignore */ }
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  const testScript = pkg?.scripts?.test;
  const hasRealScript = testScript && !/no test specified/.test(testScript);
  const files = Object.keys(fileMap);
  const jsTests = files.filter(f => isTestFile(f) && /\.(m?[jt]sx?|cjs)$/.test(f));
  const pyTests = files.filter(f => /\.py$/.test(f) && isTestFile(f));

  if (deps.vitest) return { framework: 'vitest', command: `npx vitest run${coverage ? ' --coverage' : ''}`, needsInstall: [] };
  if (deps.jest) return { framework: 'jest', command: `npx jest --ci${coverage ? ' --coverage' : ''}`, needsInstall: [] };
  if (deps.mocha) return { framework: 'mocha', command: 'npx mocha', needsInstall: [] };
  if (hasRealScript) return { framework: 'npm-script', command: 'npm test', needsInstall: [] };
  if (pyTests.length) return { framework: 'pytest', command: `python -m pytest -v${coverage ? ' --cov' : ''}`, needsInstall: ['pip:pytest' + (coverage ? ' pytest-cov' : '')] };
  if (jsTests.length) {
    const usesVitestApi = jsTests.some(f => /from ['"]vitest['"]/.test(fileMap[f] || ''));
    if (usesVitestApi) return { framework: 'vitest', command: `npx vitest run${coverage ? ' --coverage' : ''}`, needsInstall: ['vitest'] };
    const usesJestGlobals = jsTests.some(f => /\b(describe|it|test|expect)\s*\(/.test(fileMap[f] || '') && !/node:test/.test(fileMap[f] || ''));
    if (usesJestGlobals) return { framework: 'jest', command: `npx jest --ci${coverage ? ' --coverage' : ''}`, needsInstall: ['jest'] };
    return { framework: 'node:test', command: 'node --test', needsInstall: [] };
  }
  return { framework: null, command: null, needsInstall: [] };
}

// ANSI color codes (ESC[...m) emitted by test runners
const ANSI_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

export function parseTestSummary(output) {
  const out = (output || '').replace(ANSI_RE, '');
  const num = (re) => { const m = out.match(re); return m ? parseInt(m[1], 10) : 0; };
  let passed = 0, failed = 0, skipped = 0;
  let found = false;

  // Vitest: "Tests  3 failed | 12 passed (15)"
  const vitest = out.match(/Tests\s+([^\n]*\(\d+\))/);
  if (vitest) {
    found = true;
    passed = num(/Tests\s+[^\n]*?(\d+) passed/);
    failed = num(/Tests\s+[^\n]*?(\d+) failed/);
    skipped = num(/Tests\s+[^\n]*?(\d+) skipped/);
  } else if (/Tests:\s+/.test(out)) { // Jest: "Tests:       1 failed, 4 passed, 5 total"
    found = true;
    passed = num(/Tests:[^\n]*?(\d+) passed/);
    failed = num(/Tests:[^\n]*?(\d+) failed/);
    skipped = num(/Tests:[^\n]*?(\d+) skipped/);
  } else if (/=+ .*(passed|failed|error).* in [\d.]+s/.test(out)) { // pytest
    found = true;
    passed = num(/(\d+) passed/);
    failed = num(/(\d+) failed/) + num(/(\d+) errors?/);
    skipped = num(/(\d+) skipped/);
  } else if (/\d+ passing/.test(out)) { // mocha
    found = true;
    passed = num(/(\d+) passing/);
    failed = num(/(\d+) failing/);
    skipped = num(/(\d+) pending/);
  } else if (/^# pass \d+/m.test(out) || /ℹ pass \d+/.test(out)) { // node:test
    found = true;
    passed = num(/(?:#|ℹ) pass (\d+)/);
    failed = num(/(?:#|ℹ) fail (\d+)/);
    skipped = num(/(?:#|ℹ) skipped (\d+)/);
  }
  const coverage = out.match(/All files\s*\|\s*([\d.]+)/) || out.match(/TOTAL\s+\d+\s+\d+\s+(\d+)%/);
  return {
    detected: found,
    passed,
    failed,
    skipped,
    total: passed + failed + skipped,
    coverage: coverage ? `${coverage[1]}%` : null
  };
}
