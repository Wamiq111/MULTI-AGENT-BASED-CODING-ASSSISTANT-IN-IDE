/**
 * How to compile and run each language — shared by the terminal "Run" button and the
 * agents' compile_and_run_code tool.
 *
 * Linux (E2B cloud sandbox, Debian 12): missing toolchains are installed on first use with
 * `sudo apt-get` (one-time per sandbox). Windows (local fallback): uses whatever is on PATH.
 *
 * C / C++ are compiled with `-include .ide/unbuffer.h`, which disables stdout buffering so
 * prompts like `cout << "Enter a number: "` appear before the program waits for input
 * (important when output goes through a pipe rather than a TTY).
 */

export const UNBUFFER_HEADER_PATH = '.ide/unbuffer.h';
export const UNBUFFER_HEADER = `/* Injected by the IDE at compile time (-include). Makes stdout unbuffered so that
   prompts are shown before the program reads input. Safe to ignore. */
#include <stdio.h>
#ifdef __cplusplus
extern "C" {
#endif
__attribute__((constructor)) static void ide_unbuffer_stdout(void) { setvbuf(stdout, NULL, _IONBF, 0); }
#ifdef __cplusplus
}
#endif
`;

export const NEED_SCRIPT_PATH = '.ide/need.sh';
/** Usage: sh .ide/need.sh <tool> <apt packages…> — installs the packages if <tool> is missing. */
export const NEED_SCRIPT = `#!/bin/sh
tool="$1"; shift
command -v "$tool" >/dev/null 2>&1 && exit 0
echo "Installing $* (one-time, about 10-60s)..."
[ -f /tmp/.ide_apt_updated ] || { sudo apt-get update -qq >/dev/null 2>&1 && touch /tmp/.ide_apt_updated; }
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@" >/dev/null 2>&1 || { echo "Could not install $*" >&2; exit 127; }
echo "$tool installed."
`;

const q = (s) => `"${String(s).replace(/"/g, '\\"')}"`;
const base = (p) => p.split('/').pop().replace(/\.[^.]+$/, '') || 'main';

/**
 * Each runner: exts, label, tool (binary that must exist), apt (Debian packages to install),
 * linux(file) / win(file) → command. `bin` = output binary path.
 */
export const RUNNERS = {
  c: {
    exts: ['c'], label: 'C', tool: 'gcc', apt: 'gcc',
    linux: (f) => `mkdir -p .ide/bin && gcc -std=c17 -O1 -include ${UNBUFFER_HEADER_PATH} ${q(f)} -o .ide/bin/${base(f)} -lm && ./.ide/bin/${base(f)}`,
    win: (f) => `(if not exist .ide\\bin mkdir .ide\\bin) && gcc -std=c17 -O1 -include ${UNBUFFER_HEADER_PATH} ${q(f)} -o .ide\\bin\\${base(f)}.exe -lm && .ide\\bin\\${base(f)}.exe`
  },
  cpp: {
    exts: ['cpp', 'cc', 'cxx', 'c++'], label: 'C++', tool: 'g++', apt: 'g++',
    linux: (f) => `mkdir -p .ide/bin && g++ -std=c++20 -O1 -include ${UNBUFFER_HEADER_PATH} ${q(f)} -o .ide/bin/${base(f)} && ./.ide/bin/${base(f)}`,
    win: (f) => `(if not exist .ide\\bin mkdir .ide\\bin) && g++ -std=c++20 -O1 -include ${UNBUFFER_HEADER_PATH} ${q(f)} -o .ide\\bin\\${base(f)}.exe && .ide\\bin\\${base(f)}.exe`
  },
  python: {
    exts: ['py'], label: 'Python', tool: 'python3', apt: 'python3',
    linux: (f) => `python3 -u ${q(f)}`,
    win: (f) => `py -u ${q(f)}`
  },
  javascript: {
    exts: ['js', 'mjs', 'cjs'], label: 'JavaScript (Node.js)', tool: 'node', apt: 'nodejs',
    linux: (f) => `node ${q(f)}`,
    win: (f) => `node ${q(f)}`
  },
  typescript: {
    exts: ['ts', 'mts', 'cts'], label: 'TypeScript', tool: 'npx', apt: null,
    linux: (f) => `npx -y tsx ${q(f)}`,
    win: (f) => `npx -y tsx ${q(f)}`
  },
  java: {
    exts: ['java'], label: 'Java', tool: 'java', apt: 'openjdk-17-jdk-headless',
    // Single-file source launch (Java 11+): compiles in memory and runs main()
    linux: (f) => `java ${q(f)}`,
    win: (f) => `java ${q(f)}`
  },
  go: {
    exts: ['go'], label: 'Go', tool: 'go', apt: 'golang-go',
    linux: (f) => `go run ${q(f)}`,
    win: (f) => `go run ${q(f)}`
  },
  rust: {
    exts: ['rs'], label: 'Rust', tool: 'rustc', apt: 'rustc',
    linux: (f) => `mkdir -p .ide/bin && rustc -O ${q(f)} -o .ide/bin/${base(f)} && ./.ide/bin/${base(f)}`,
    win: (f) => `(if not exist .ide\\bin mkdir .ide\\bin) && rustc -O ${q(f)} -o .ide\\bin\\${base(f)}.exe && .ide\\bin\\${base(f)}.exe`
  },
  csharp: {
    exts: ['cs'], label: 'C#', tool: 'mcs', apt: 'mono-mcs mono-runtime',
    linux: (f) => `mkdir -p .ide/bin && mcs -out:.ide/bin/${base(f)}.exe ${q(f)} && mono .ide/bin/${base(f)}.exe`,
    win: (f) => `(if not exist .ide\\bin mkdir .ide\\bin) && csc /nologo /out:.ide\\bin\\${base(f)}.exe ${q(f)} && .ide\\bin\\${base(f)}.exe`
  },
  php: { exts: ['php'], label: 'PHP', tool: 'php', apt: 'php-cli', linux: (f) => `php ${q(f)}`, win: (f) => `php ${q(f)}` },
  ruby: { exts: ['rb'], label: 'Ruby', tool: 'ruby', apt: 'ruby', linux: (f) => `ruby ${q(f)}`, win: (f) => `ruby ${q(f)}` },
  perl: { exts: ['pl'], label: 'Perl', tool: 'perl', apt: 'perl', linux: (f) => `perl ${q(f)}`, win: (f) => `perl ${q(f)}` },
  lua: { exts: ['lua'], label: 'Lua', tool: 'lua5.4', apt: 'lua5.4', linux: (f) => `lua5.4 ${q(f)}`, win: (f) => `lua ${q(f)}` },
  r: { exts: ['r'], label: 'R', tool: 'Rscript', apt: 'r-base-core', linux: (f) => `Rscript ${q(f)}`, win: (f) => `Rscript ${q(f)}` },
  bash: { exts: ['sh', 'bash'], label: 'Bash', tool: 'bash', apt: 'bash', linux: (f) => `bash ${q(f)}`, win: (f) => `bash ${q(f)}` },
  kotlin: {
    exts: ['kt'], label: 'Kotlin', tool: 'kotlinc', apt: 'kotlin',
    linux: (f) => `mkdir -p .ide/bin && kotlinc ${q(f)} -include-runtime -d .ide/bin/${base(f)}.jar && java -jar .ide/bin/${base(f)}.jar`,
    win: (f) => `kotlinc ${q(f)} -include-runtime -d ${base(f)}.jar && java -jar ${base(f)}.jar`
  }
};

const ALIASES = {
  'c++': 'cpp', cxx: 'cpp', py: 'python', python3: 'python', js: 'javascript', node: 'javascript', nodejs: 'javascript',
  ts: 'typescript', golang: 'go', rs: 'rust', 'c#': 'csharp', cs: 'csharp', rb: 'ruby', sh: 'bash', shell: 'bash', kt: 'kotlin'
};

export function detectLanguage(filePath, hint) {
  const h = String(hint || '').toLowerCase().trim();
  if (h && (RUNNERS[h] || ALIASES[h])) return RUNNERS[h] ? h : ALIASES[h];
  const ext = String(filePath || '').split('.').pop().toLowerCase();
  return Object.keys(RUNNERS).find(k => RUNNERS[k].exts.includes(ext)) || null;
}

/** Shell prefix that installs a missing toolchain once (Linux sandbox only). */
function ensureToolchain(runner) {
  if (!runner.apt || !runner.tool || runner.tool === 'npx') return '';
  return `sh ${NEED_SCRIPT_PATH} ${runner.tool} ${runner.apt} && `;
}

/**
 * @param {{ filePath: string, language?: string, platform?: 'linux'|'win32', autoInstall?: boolean, stdinFile?: string }} opts
 * @returns {{ command: string, language: string, label: string } | null}
 */
export function buildRunCommand({ filePath, language, platform = 'linux', autoInstall = true, stdinFile = null }) {
  const lang = detectLanguage(filePath, language);
  if (!lang) return null;
  const runner = RUNNERS[lang];
  const file = String(filePath).replace(/^[/\\]+/, '');
  let command = platform === 'win32' ? runner.win(file) : runner.linux(file);
  if (stdinFile) command = `${command} < ${q(stdinFile)}`;
  if (platform !== 'win32' && autoInstall) command = ensureToolchain(runner) + command;
  return { command, language: lang, label: runner.label };
}

/** Command for a project manifest / entry (package.json, requirements.txt …). */
export function projectRunCommand(filePath, files = {}, platform = 'linux') {
  const name = String(filePath || '').split('/').pop();
  if (name === 'package.json' || name === 'package-lock.json') {
    let pkg = null;
    try { pkg = JSON.parse(files['/package.json'] || files['package.json'] || '{}'); } catch { /* ignore */ }
    if (pkg?.scripts?.start) return 'npm install && npm start';
    if (pkg?.scripts?.dev) return 'npm install && npm run dev';
    if (pkg?.main) return `npm install && node "${pkg.main}"`;
    return 'npm install && npm test';
  }
  if (name === 'requirements.txt') return platform === 'win32' ? 'py -m pip install -r requirements.txt' : 'pip install -r requirements.txt';
  if (name === 'Makefile') return 'make';
  return null;
}

/** Short guide injected into the agents' prompt. */
export function languageGuideForAgent() {
  const list = Object.values(RUNNERS).map(r => r.label).join(', ');
  return `SUPPORTED LANGUAGES (compile & run with 'compile_and_run_code'): ${list}.
- The cloud sandbox is Debian 12 with passwordless sudo. Missing compilers are installed automatically on first run (you can also run 'sudo apt-get install -y <pkg>').
- Programs that read input (cin, scanf, input(), Scanner, readline, bufio) must be given test input via the 'stdin' parameter, e.g. stdin="5\\n7\\n".
- Prefer one self-contained source file per program, with a clear main entry point; print prompts so users can run it interactively in the IDE terminal.`;
}
