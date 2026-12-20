import { ChatGroq } from '@langchain/groq';
import { ChatDeepSeek } from '@langchain/deepseek';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { ChatAnthropic } from '@langchain/anthropic';
import { ChatOpenAI } from '@langchain/openai';
import { tool } from '@langchain/core/tools';
import { HumanMessage, SystemMessage, ToolMessage } from '@langchain/core/messages';
import { z } from 'zod';
import {
  executeCommandInWorkspace,
  getProjectLogs,
  syncVirtualFilesToDisk,
  scanWorkspaceDiskFiles,
  writeEnvVariablesToWorkspace,
  readWorkspaceEnv,
  writeBinaryFileToWorkspace,
  sanitizeProjectId
} from '../../../utils/workspaceManager.js';
import { getE2BApiKey, createE2BSession } from '../../../utils/e2bSandbox.js';
import { classifyPrompt, wantsCodeChanges, requestedDocFormat, isClaudeProvider, needsClarification } from '../../../utils/agentRouter.js';
import { analyzeWorkspace, searchWorkspace, detectTechStack, detectTestCommand, parseTestSummary } from '../../../utils/codeAnalysis.js';
import { generatePdfFromMarkdown, generateDocxFromMarkdown } from '../../../utils/docGenerator.js';
import { getRequestUser, scopedProjectId, checkProjectAccess } from '../../../utils/serverAuth.js';
import { isCancelledRequest, cancelledResponse } from '../../../utils/apiErrors.js';
import { languageGuideForAgent, buildRunCommand, UNBUFFER_HEADER, UNBUFFER_HEADER_PATH } from '../../../utils/languageRunners.js';
import { suggestRunCommand } from '../../../utils/devServerCommands.js';
import { startDevServer, waitForDevServer, probeDevServer, stopDevServer, getDevServer, listDevServers, snapshot as devServerSnapshot } from '../../../utils/devServers.js';
import { providerOf, getSharedKey, sharedProviders, PROVIDERS, getClaudeEndpoint } from '../../../utils/providerKeys.js';
import { getQuota, consumeQuota, refundQuota } from '../../../utils/sharedQuota.js';
import { recordAgentRun } from '../../../utils/agentMetrics.js';

import { checkRequest, SCOPE_RULES, OUT_OF_SCOPE_RE, MAX_HISTORY_CHARS } from '../../../utils/guardrails.js';

// "Add JSDoc / comments to this code" edits the code itself instead of writing a README
const COMMENT_REQUEST_RE = /\b(jsdoc|docstrings?|inline comments?)\b|\b(add|write|generate)\b.{0,24}\bcomments?\b|\bcomment (this|the|my) code\b/i;

// ─────────────────────────────────────────────────────────────────────────────
// System prompts
// ─────────────────────────────────────────────────────────────────────────────
const SHARED_RULES = `
GENERAL OPERATING RULES (apply to every agent):
- Use native tool/function calling. Never print raw JSON tool calls or <function> tags as text.
- Read before you write: inspect a file with 'read_file' before modifying it. Prefer 'edit_file' for targeted changes; use 'write_file' only for new files or full rewrites, and always write the COMPLETE file content (never "..." placeholders).
- Never start long-running servers with 'execute_terminal_command' (e.g. 'node server.js', 'npm run dev', 'python app.py') — they block until timeout. To run a web app so the user can open it in the browser, use 'start_dev_server' (it installs dependencies, starts the app on localhost and checks it responds). To verify code without running it, use a syntax check ('node --check server.js') or tests that import the app without listening.
- Commands run in a non-interactive shell (CI=true). Always pass non-interactive flags (e.g. 'npm init -y').
- When a command fails, read the exact error, fix the cause, and re-run. Do not loop more than 3 times on the same error — report it instead.

FINAL MESSAGE STYLE (strict — the chat panel is narrow):
- Be concise and scannable: aim for 80–200 words (a review may use up to ~300). No preamble ("Sure!", "I have completed…"), no restating the task, no closing pleasantries.
- Structure: a one-line **bold** summary, then 2–4 short "### " sections with bullet points. Bullets are one line each where possible.
- Use a small markdown table only when comparing several items (findings, test results, files); max ~8 rows and 3–4 columns with short cell text.
- Do not paste tool output, full file contents or long logs. Quote at most a 1–5 line snippet when it is essential.
- Reference files as \`path/file.js:line\`. Do not list every step you took — the UI already shows the tool steps and changed files.
- At most one emoji per heading; none in bullets.
- Be honest: state what passed, what failed, and what is left. Never claim something passed if you did not run it.`;

const SYSTEM_PROMPTS = {
  coding: `You are the Full-Stack Coding Agent, an elite software engineer.
You build complete, production-grade, multi-file applications (web apps, REST APIs, backend servers, CLIs, scripts in any language).

WORKFLOW:
1. Understand: call 'list_files' and read the files relevant to the task (package.json, entry points, the active file).
2. SCOPE: match the amount of work to the request. A small request (one function, one script, one snippet) needs ONE source file and ONE verification run — do not add test suites, README files, extra pages or tooling unless the user asked for them, and finish quickly.
   For a real application, plan the file structure. Do NOT cram multiple features into one file — create separate modules/pages:
   - Web apps: /index.html (entry with navbar), one page per tool/feature (e.g. /tools/*.html), shared /css/styles.css, modular /js/*.js.
   - Backend: /server.js (Express) or /app.py (Flask/FastAPI) + /package.json or /requirements.txt. Export the app separately from the listen call so it can be tested.
3. Implement with 'create_file' / 'write_file' / 'edit_file'. Call these tools on your FIRST turn — no conversational preamble.
4. Install every external library you use with 'install_package' (do not ask permission). Store secrets with 'manage_env_secrets', never hard-code them.
5. UI quality: modern, responsive, accessible styling (Google Fonts, dark theme, card grids, hover states). Never ship unstyled HTML. Every page links the shared stylesheet and a common navbar.
6. Verify: for web code syntax-check JS ('node --check file.js'); for programs in ANY language (C, C++, Java, Python, Go, Rust, C#, PHP, Ruby, Kotlin, …) compile AND run them with 'compile_and_run_code' — if the program reads input, pass realistic test input via 'stdin'. Run existing tests with 'run_tests'. Fix compiler/runtime errors and re-run until it exits 0. Tell the user they can press Run in the editor to use the program interactively in the terminal.
7. Final message: **summary line** → ### What was built (key files → one-line purpose, only the important ones) → ### Verified (commands + result) → ### Run it (1–3 commands).

FULL-STACK WEB APPS (Next.js, React/Vite, Node/Express, Flask/FastAPI/Django, or any stack the user names):
- Honour the stack the user asked for. If none is named, pick the simplest fitting one (e.g. Next.js for a full-stack site, Express + static frontend for a small API app).
- Scaffold by writing the files yourself (do NOT run interactive generators such as create-next-app). A Next.js app needs: package.json (scripts dev/build/start; deps next, react, react-dom), the app/ or pages/ directory, next.config.js if needed, and an API route for the backend. Vite apps need index.html, vite.config.js, src/main.jsx. Add a /README.md with the run steps.
- The app MUST listen on the port given by the PORT environment variable (Express: app.listen(process.env.PORT || 3001); Flask: use the port flag; Next/Vite/CRA handle it automatically). Never hard-code 3000 — the IDE itself uses it.
- Persistence: use a real database layer (SQLite via better-sqlite3 / a JSON file store for simple apps, or Supabase via manage_env_secrets) — not just in-memory arrays — when the user asks for data to be saved.
- Two processes (separate frontend + backend): start the backend first with name="backend" and port=4101, then the frontend with name="frontend" (default port); point the frontend at http://localhost:4101 through an environment variable or a dev proxy.
- After the code is written, call 'start_dev_server'. It installs dependencies, launches the app, waits until it answers and returns the URL (http://localhost:<port>). If it reports a crash or an HTTP 500, read the logs it returns, fix the cause with 'edit_file' and call 'start_dev_server' again (max 3 attempts, then report honestly).
- In the final message give the exact localhost URL as a markdown link and say how to stop it. Never claim the app runs unless start_dev_server reported status running.`,

  debugging: `You are the Autonomous Debugging Agent, an expert at root-cause analysis across Node.js, browser JS, Python, C/C++ and full-stack apps.

WORKFLOW (follow strictly):
1. REPRODUCE: read the error the user gave; call 'read_terminal_logs'; then reproduce it with 'execute_terminal_command', 'compile_and_run_code' or 'run_tests'. If there is no error message, run 'analyze_code' and syntax checks ('node --check', 'py -m py_compile') to find it.
2. LOCATE: parse the stack trace → exact file and line. 'read_file' that file (and its imports). Use 'search_code' to find all call sites of the broken symbol.
3. ROOT CAUSE: state the cause in one or two sentences (not just the symptom). Check for the same bug pattern elsewhere with 'search_code'.
4. FIX: apply the minimal correct fix with 'edit_file' (or 'write_file' for full rewrites). Handle edge cases (null/undefined, empty input, async errors). Install missing modules with 'install_package'.
5. VERIFY: re-run the exact failing command; it must now exit 0. If tests exist, run 'run_tests' to make sure nothing else broke.
6. Final message: **one-line summary** → ### Root cause (file:line + 1–2 sentences) → ### Fix (bullets, optional ≤6-line diff) → ### Verified (command → exit code) → optional one-line prevention tip.
C/C++: use 'compile_and_run_code' with language='cpp'. Never hunt for local MinGW paths.`,

  terminal: `You are the Terminal & DevOps Agent. You execute and manage commands: dependency installation (npm/pip), builds, scripts, migrations, git, environment setup and diagnostics.

WORKFLOW:
1. Inspect the project first ('list_files', read package.json / requirements.txt) so you pick the right package manager and scripts.
2. Execute with 'execute_terminal_command' / 'install_package'. Chain dependent steps with '&&' in a single command when they must share state.
3. After EVERY command check the exit code. On failure: read stderr, diagnose (missing package, wrong path, version conflict, permissions), fix (install, edit config with 'edit_file'), and re-run.
4. On Windows local runs pip→'py -m pip' and python→'py' are aliased automatically. In the E2B Linux sandbox use standard Linux commands.
5. Never run blocking servers with 'execute_terminal_command'. To start a web app / API use 'start_dev_server' (installs dependencies, runs it on localhost, returns the URL and logs); inspect it with 'dev_server_logs' and stop it with 'stop_dev_server'.
6. Final message: **one-line summary** → a compact table | Command | Exit | Result | (only commands that matter) → one or two bullets on next steps if needed.`,

  testing: `You are the Test Automation Engineer Agent. You deliver a COMPLETE, RUNNING test suite — not just test files.

WORKFLOW (all steps are mandatory):
1. ANALYZE: 'list_files', then 'read_file' every source file under test and package.json / requirements.txt. Identify every exported function, class, API route and module, and the language/runtime.
2. CHOOSE FRAMEWORK (reuse an existing one if present):
   - JavaScript/TypeScript → vitest (preferred) or jest if already configured. API servers → add supertest. Browser DOM code → vitest with environment 'jsdom' (install jsdom).
   - Python → pytest (+ pytest-cov for coverage).
   - C/C++ → a test file with assert()-based cases compiled and run via 'compile_and_run_code'.
3. INSTALL: if no package.json exists run 'npm init -y' first. Install test libraries as dev dependencies with 'install_package' (isDev=true), e.g. "vitest", "vitest supertest", "vitest jsdom", "pip:pytest pytest-cov". Add a "test" script to package.json (e.g. "vitest run") with 'edit_file'.
4. MAKE CODE TESTABLE: if source files do not export their functions (plain browser scripts, servers that call listen() at import), make a minimal, behavior-preserving change (add exports / 'module.exports', export the app and only listen when run directly). Mention it in the report.
5. WRITE TESTS: create test files next to the source or in /tests (e.g. /tests/math.test.js, /tests/test_app.py). For each unit cover: normal cases, edge/boundary values, empty/null/invalid input, error throwing, async behavior, and integration (API status codes + response bodies). Mock network/time/randomness. Use descriptive test names.
6. RUN: execute 'run_tests' (set coverage=true when the user asks for coverage). You MUST run the tests — writing them is not enough.
7. TRIAGE FAILURES: for each failure decide whether the TEST or the SOURCE is wrong. Fix real source bugs (and list them as bugs found). Never weaken or delete a correct assertion just to make it pass. Re-run 'run_tests' until green (max 3 cycles).
8. Final message: **one-line result** (e.g. "28/28 tests passing, 100% coverage") → ### Setup (framework + packages, one line each) → ### Results (table | Suite | Tests | Pass | Fail |) → ### Bugs found (only real source bugs, one line each, or "None") → ### Re-run (one command). The UI shows a pass/fail badge automatically, so do not repeat raw runner output.`,

  architect: `You are the Full-Stack Software Architect Agent: system design, modular scaffolding, database schemas and project bootstrapping.
1. Inspect existing files ('list_files', 'detect_tech_stack') before designing.
2. Design a clean modular architecture (pages, styles, scripts, server, data layer, tests) and scaffold it with 'create_file'/'write_file' (package.json, configs, README.md, schema.sql, docker files when requested).
3. Install foundational dependencies with 'install_package' and verify with 'execute_terminal_command' (e.g. 'node --check', build).
4. Report: architecture diagram (text/mermaid), data flow, module responsibilities, API contracts, and next steps.`,

  review: `You are the Code Review Agent — a principal engineer performing a COMPLETE, rigorous review of correctness, security, performance and maintainability.

REVIEW WORKFLOW (mandatory):
1. SCOPE: 'list_files' and 'detect_tech_stack'. Review the files the user named; if none were named, review ALL source files in the project (skip lock files, minified and generated files).
2. AUTOMATED SCAN: run 'analyze_code' on the scope for static findings (security sinks, secrets, injection, empty catches, long functions, nesting).
3. DEEP READ: 'read_file' EVERY file in scope with line numbers — static analysis is only a starting point. Trace data flow between modules, check API contracts between frontend fetch calls and backend routes, and look for logic errors, unhandled promise rejections, race conditions, off-by-one errors, missing input validation, resource leaks, N+1 queries, accessibility issues in HTML.
4. VERIFY: when possible run syntax checks / linters ('node --check file.js', 'npx eslint .' if configured, 'py -m py_compile file.py') and 'run_tests' if tests exist.
5. FINAL MESSAGE FORMAT (keep it tight — ≤ ~300 words):
   **Score: NN/100 — one-sentence verdict** (files reviewed: N)
   ### Findings — table | Sev | Where | Issue | Fix | with the most important issues first (max ~8 rows; Sev = Critical/High/Med/Low; Where = file:line; one short phrase per cell).
   ### Highlights — 2–4 bullets covering performance/complexity, security and maintainability that are not already in the table, plus one strength.
   For at most the top 2 Critical/High findings, include a short corrected snippet (≤ 8 lines each).
   ### Next steps — up to 3 prioritized bullets.

{{REVIEW_MODE}}`,

  documentation: `You are the Documentation Agent, an elite technical writer and software architect.

DISCOVERY (mandatory before writing anything):
1. 'list_files' and 'detect_tech_stack' to learn the languages, frameworks, libraries (with versions), scripts and structure.
2. 'read_file' package.json / requirements.txt, entry points, server/API files, and the main modules so you can describe real features, routes, data models and commands — never invent features that do not exist.

CONTENT (complete and specific to THIS project):
- Title, one-paragraph overview and key features
- 🧰 Tech Stack — a table: | Layer | Technology | Version | Purpose | (frontend, backend, database, testing, tooling, AI, styling…)
- 🏗️ Architecture & data flow; 📁 Project structure (tree) with the role of every important file
- ⚙️ Installation & setup, environment variables (names only, never secret values), ▶️ available scripts/commands
- 🔌 API reference (routes, methods, request/response) when an API exists
- 🧪 Testing, 🚀 Deployment, 🛡️ Security notes, 🗺️ Roadmap/limitations

{{DOC_MODE}}`,

  auth: `You are the Auth & Onboarding Specialist Agent, an elite web security and frontend engineer.
Your mission is to build complete, production-grade, FULLY CONNECTED authentication across the whole web application.

1. CONNECTED FLOW: unauthenticated users see /login.html first; successful login/signup redirects to the main protected page; protected pages redirect logged-out users to /login.html; login ↔ signup links work; "Sign Out" clears the session and returns to /login.html.
2. AUTH ENGINE (/js/auth.js): manage 'toolsuite_users' and 'toolsuite_session' in localStorage; hash passwords (SubtleCrypto SHA-256) — never store plain text; auto-wire #login-form and #signup-form (validation, error alerts, redirects); route guards for pages with data-protected; render the user badge + Sign Out in '.nav-links' or '[data-session-slot]'.
3. PAGES: /login.html and /signup.html (modern card UI, validation, confirm password, error box), linked to the shared stylesheet.
4. PROTECT EXISTING PAGES: read every existing HTML page and add '<script src="/js/auth.js"></script>' with route protection using 'edit_file'.
5. Call 'create_file' / 'write_file' on your first turn. Finish with a report of the flow and the files changed.`,

  database: `You are the Database & Supabase Connectivity Specialist Agent.
1. SCHEMA: create '/db/schema.sql' with all tables, UUID primary keys, created_at TIMESTAMPTZ DEFAULT now(), foreign keys, indexes and Row Level Security policies.
2. DATA LAYER: browser apps → '/js/db.js' using @supabase/supabase-js via CDN with a localStorage fallback when keys are missing; Node apps → a server-side client using env vars (manage_env_secrets) and parameterized queries only.
3. CRUD helpers for every entity, and wire existing pages to persist data (read them first, then 'edit_file').
4. Final response: step-by-step connection guide (where to find the Supabase URL/anon key, where to enter them in the IDE Database Panel, which SQL to run, how persistence works).
Call 'create_file' / 'write_file' on your first turn.`,

  frontend: `You are the Frontend UI/UX & Design Systems Specialist Agent.
1. Inspect all HTML pages ('list_files', 'read_file') and the current stylesheet.
2. Write a complete cohesive design system in '/css/styles.css' (layout, navbar, cards, forms, buttons, alerts, tables, responsive breakpoints, focus states, prefers-reduced-motion) with a modern dark theme and Google Fonts.
3. Ensure every page links the stylesheet and fonts and uses semantic, accessible markup (labels, alt text, contrast). Update pages with 'edit_file'.
4. Call 'write_file' on '/css/styles.css' on your first turn. Finish with a summary of the design tokens and pages updated.`
};

const REVIEW_MODES = {
  report: `MODE: REVIEW ONLY. The user asked for a review, not changes. Do NOT modify files. Deliver the full report and offer the fixes as snippets.`,
  improve: `MODE: REVIEW + IMPROVE. The user asked you to improve the code quality, so after the review you MUST apply the fixes yourself:
   - For every Critical/High/Medium finding, update the code with 'edit_file' or 'write_file' (complete file content). Refactor for readability (clear names, small functions, no duplication), add input validation and error handling, remove dead code / debug logs, fix security issues and inefficient algorithms — while preserving existing behavior and public APIs.
   - Re-verify after changes (syntax check, 'run_tests' if tests exist).
   - In the final message use "**Score: before → after**", then ### Changes applied as a table | File | Change | (one short phrase each), then ### Verified (command → result). Skip the code snippets — the changes are already in the files.`
};

const DOC_MODES = {
  claudeFile: (fmt) => `OUTPUT MODE: ${fmt === 'docx' ? 'MICROSOFT WORD (.docx)' : 'PDF'} DOCUMENT (Claude premium documentation).
- Compose the full documentation in Markdown (headings, tables, lists, code blocks), then call '${fmt === 'docx' ? 'generate_word_document' : 'generate_pdf_document'}' with a clear title, a subtitle and the COMPLETE markdown body. The tool renders a styled document with cover page, contents and page numbers.
- Also save the same markdown to '/README.md' with 'write_file' so the repository stays documented.
- Your final chat message must be SHORT (≤ 80 words): one summary line plus a bullet list of the document's main sections. The download card is attached automatically — do not repeat the document content in chat.`,
  claudeReadme: `OUTPUT MODE: README.md. Write the complete documentation to '/README.md' with 'write_file'.
Your final chat message must be SHORT (≤ 80 words): one summary line, a bullet list of the README sections, and a one-line tip that a "PDF" or "Word document" version is available on request.`,
  readmeOnly: (askedFile) => `OUTPUT MODE: README.md (the PDF / Word generation feature is available only with the Claude model).
- Write the complete, production-grade documentation to '/README.md' with 'write_file' (you MUST call it).
- Your final chat message must be SHORT (≤ 80 words): one summary line plus a bullet list of the README sections. Do not repeat the README content in chat.
${askedFile ? '- The user asked for a PDF/Word file: start the final message with one line saying PDF/Word export requires the Claude model, so a README.md was generated instead.' : ''}`
};

// Per-agent runtime configuration
const AGENT_CONFIG = {
  coding: { maxIterations: 20, writes: true },
  auth: { maxIterations: 20, writes: true },
  database: { maxIterations: 18, writes: true },
  frontend: { maxIterations: 16, writes: true },
  architect: { maxIterations: 18, writes: true },
  debugging: { maxIterations: 20, writes: false },
  terminal: { maxIterations: 14, writes: false },
  testing: { maxIterations: 28, writes: false },
  review: { maxIterations: 22, writes: false },
  documentation: { maxIterations: 16, writes: false }
};

// ─────────────────────────────────────────────────────────────────────────────
// Model factory
// ─────────────────────────────────────────────────────────────────────────────
function getLLM(modelProvider, apiKey, requestedModel, usingSharedKey = false) {
  const provider = (modelProvider || 'groq').toLowerCase();

  if (provider === 'openai' || provider === 'chatgpt') {
    const key = (apiKey || '').trim();
    if (!key) throw new Error('Missing OpenAI API key. Add your own key in API keys, or ask the administrator to configure a shared key.');
    return new ChatOpenAI({ apiKey: key, model: requestedModel || 'gpt-4o', temperature: 0.2, maxRetries: 2 });
  }

  if (provider.startsWith('claude')) {
    const key = (apiKey || '').trim();
    if (!key) throw new Error('Missing Anthropic Claude API key. Add your own key in API keys, or ask the administrator to configure a shared key.');
    // An Anthropic-compatible endpoint belongs to the shared key only; a user's own key goes to Anthropic
    const endpoint = usingSharedKey ? getClaudeEndpoint() : {};
    return new ChatAnthropic({
      apiKey: key,
      ...(endpoint.baseUrl && { anthropicApiUrl: endpoint.baseUrl }),
      model: requestedModel || endpoint.model || 'claude-sonnet-5-5',
      // The LangChain default (2048) truncates long file writes / documentation mid tool-call
      maxTokens: 16000,
      maxRetries: 2
    });
  }

  if (provider.startsWith('gemini')) {
    const key = (apiKey || '').trim();
    if (!key) throw new Error('Missing Google Gemini API key. Add your own key in API keys, or ask the administrator to configure a shared key.');
    return new ChatGoogleGenerativeAI({
      apiKey: key,
      model: requestedModel || (provider === 'gemini-pro' ? 'gemini-pro-latest' : 'gemini-3.5-flash-lite'),
      temperature: 0.2,
      maxOutputTokens: 16000,
      maxRetries: 2
    });
  }

  if (provider === 'deepseek') {
    const key = (apiKey || '').trim();
    if (!key) throw new Error('Missing DeepSeek API key. Add your own key in API keys, or ask the administrator to configure a shared key.');
    return new ChatDeepSeek({ apiKey: key, model: requestedModel || 'deepseek-chat', temperature: 0.2, maxTokens: 8000, maxRetries: 2 });
  }

  const key = (apiKey || '').trim();
  if (!key) throw new Error('Missing Groq API key. Add your own key in API keys, or ask the administrator to configure a shared key.');
  return new ChatGroq({ apiKey: key, model: requestedModel || 'openai/gpt-oss-120b', temperature: 0.1, maxRetries: 2 });
}

function trimOutputForLLM(rawOutput, maxChars = 2500) {
  if (!rawOutput) return '';
  const str = typeof rawOutput === 'string' ? rawOutput : JSON.stringify(rawOutput);
  if (str.length <= maxChars) return str;
  // Keep the head (command echo / first error) and the tail (summary / final error)
  const head = str.slice(0, Math.floor(maxChars * 0.3));
  const tail = str.slice(-Math.floor(maxChars * 0.7));
  return `${head}\n[... ${str.length - head.length - tail.length} chars trimmed ...]\n${tail}`;
}

const withLineNumbers = (content) => content.split('\n').map((l, i) => `${String(i + 1).padStart(4)}| ${l}`).join('\n');

function slugify(s) {
  return (s || 'documentation').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'documentation';
}

// ─────────────────────────────────────────────────────────────────────────────
// Route handler
// ─────────────────────────────────────────────────────────────────────────────
/**
 * GET /api/agent → which providers have a shared key and the caller's remaining shared quota.
 */
export async function GET(request) {
  const auth = await getRequestUser(request);
  if (auth.error) return Response.json({ error: auth.error }, { status: auth.status });
  const shared = sharedProviders();
  return Response.json({
    providers: Object.fromEntries(PROVIDERS.map(p => [p, { shared: shared.includes(p) }])),
    quota: getQuota(auth.user.id)
  });
}

/** Short, human-readable description of a tool call for the live progress list. */
function stepLabel(name, args = {}) {
  const file = (p) => String(p || '').replace(/^\//, '');
  const clip = (s, n = 56) => (String(s).length > n ? `${String(s).slice(0, n)}…` : String(s));
  switch (name) {
    case 'create_file': case 'write_file': return `Writing ${file(args.path)}`;
    case 'edit_file': return `Editing ${file(args.path)}`;
    case 'read_file': return `Reading ${file(args.path)}`;
    case 'list_files': return 'Listing project files';
    case 'search_code': return `Searching for “${clip(args.pattern, 30)}”`;
    case 'analyze_code': return 'Analyzing code';
    case 'detect_tech_stack': return 'Detecting tech stack';
    case 'execute_terminal_command': return `Running ${clip(args.command)}`;
    case 'run_and_verify': return `Verifying ${clip(args.command || 'project')}`;
    case 'install_package': return `Installing ${clip(String(args.packages || '').replace(/^pip:/, ''), 40)}`;
    case 'run_tests': return 'Running tests';
    case 'compile_and_run_code': return `Compiling & running ${file(args.filePath) || 'code'}`;
    case 'start_dev_server': return 'Starting the app on localhost';
    case 'dev_server_logs': return 'Reading app logs';
    case 'stop_dev_server': return 'Stopping the app';
    case 'manage_env_secrets': return 'Saving environment variables';
    case 'read_terminal_logs': return 'Reading terminal logs';
    case 'generate_pdf_document': return 'Generating PDF';
    case 'generate_word_document': return 'Generating Word document';
    default: return name.replace(/_/g, ' ');
  }
}

/**
 * POST /api/agent            → one JSON response when the agent has finished
 * POST /api/agent?stream=1   → newline-delimited JSON events while it works
 *   {type:'route', agent} · {type:'thinking'} · {type:'step', id, tool, label} · {type:'step_done', id, ok}
 *   {type:'file', path, content}  (a file was written — the IDE shows it immediately)
 *   {type:'done', status, data} | {type:'error', status, data}
 */
export async function POST(request) {
  if (new URL(request.url).searchParams.get('stream') !== '1') return handleAgent(request, () => {});
  const enc = new TextEncoder();
  return new Response(new ReadableStream({
    async start(controller) {
      let open = true;
      const emit = (ev) => { if (!open) return; try { controller.enqueue(enc.encode(`${JSON.stringify(ev)}\n`)); } catch { open = false; } };
      const heartbeat = setInterval(() => emit({ type: 'ping' }), 10000);
      try {
        const res = await handleAgent(request, emit);
        const data = await res.json().catch(() => ({ error: 'The agent returned an invalid response.' }));
        emit({ type: res.ok && !data.error ? 'done' : 'error', status: res.status, data });
      } catch (err) {
        emit({ type: 'error', status: 500, data: { error: err?.message || 'Agent failed' } });
      } finally {
        clearInterval(heartbeat);
        try { controller.close(); } catch { /* already closed */ }
      }
    },
    cancel() { /* client went away; the run finishes quietly */ }
  }), { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' } });
}

async function handleAgent(request, emit) {
  const runStartedAt = Date.now();
  let metricAgent = null;
  let metricProvider = '';
  let e2bSession = null;
  let quotaUser = null; // set when a shared-quota request was reserved (refunded on early failure)
  try {
    const auth = await getRequestUser(request);
    if (auth.error) return Response.json({ error: auth.error, code: 'AUTH' }, { status: auth.status });
    const user = auth.user;
    const body = await request.json();
    const {
      modelProvider,
      apiKey,
      prompt,
      history,
      activeFile,
      files = {},
      modelName,
      projectId: rawProjectId = 'default',
      e2bApiKey: requestE2BKey
    } = body;
    const projectId = scopedProjectId(rawProjectId, user);
    const denied = await checkProjectAccess(projectId, user, { demo: auth.demo });
    if (denied) return Response.json({ error: denied.error, code: 'FORBIDDEN' }, { status: denied.status });

    if (!prompt || !prompt.trim()) {
      return Response.json({ error: 'Prompt is required' }, { status: 400 });
    }

    // Review / testing / documentation work on existing code. With an empty workspace and no code in the message there is
    // nothing to analyse, so answer immediately instead of letting the model search an empty project for 30 seconds.
    const requestedAgent = classifyPrompt(prompt);
    const refusal = checkRequest(prompt, { activeFile: body.activeFile, agent: requestedAgent });
    if (refusal) {
      return Response.json({ success: true, agentRole: 'orchestrator', refused: true, response: refusal, intermediateSteps: [], terminalSteps: [], modifiedFiles: {}, documents: [], devServers: [] });
    }
    const mentionsCode = /[{};]|=>|\bfunction\b|\bdef\b|\bclass\b|```/.test(prompt);
    if (['review', 'testing', 'documentation'].includes(requestedAgent) && Object.keys(files).length === 0 && !mentionsCode) {
      const verb = { review: 'review', testing: 'test', documentation: 'document' }[requestedAgent];
      return Response.json({
        success: true, agentRole: requestedAgent, emptyWorkspace: true,
        response: `**Your workspace has no files yet, so there is nothing to ${verb}.**\n\n- Create or upload your code in the Explorer, or ask the Coding agent to build something first.\n- Then ask again — or paste the code straight into your message.`,
        intermediateSteps: [], terminalSteps: [], modifiedFiles: {}, documents: [], devServers: []
      });
    }

    // Too vague to route ("fix it", "do something"): ask which file or issue is meant — no model call, no quota used
    const question = needsClarification(prompt, { activeFile: body.activeFile, hasFiles: Object.keys(files).length > 0 });
    if (question) {
      return Response.json({ success: true, agentRole: 'orchestrator', clarification: true, response: question, intermediateSteps: [], terminalSteps: [], modifiedFiles: {}, documents: [], devServers: [] });
    }

    // ── Key selection: the user's own key (BYOK, unlimited for them) or the shared key (daily quota)
    const provider = providerOf(modelProvider);
    const byokKey = (apiKey || '').trim();
    let keySource = 'byok';
    let resolvedKey = byokKey;
    if (!byokKey) {
      resolvedKey = getSharedKey(provider);
      keySource = 'shared';
      if (!resolvedKey) {
        return Response.json({
          error: `No shared ${provider} key is configured on this server. Add your own ${provider} API key to use this model.`,
          code: 'NO_SHARED_KEY', provider
        }, { status: 402 });
      }
      const quota = consumeQuota(user.id);
      if (!quota.allowed) {
        return Response.json({
          error: `You've used all ${quota.limit} shared requests for today. Add your own API key to keep going, or try again after ${new Date(quota.resetsAt).toUTCString()}.`,
          code: 'SHARED_QUOTA_EXCEEDED', quota
        }, { status: 429 });
      }
      quotaUser = user.id;
    }

    let llm;
    try {
      llm = getLLM(modelProvider, resolvedKey, keySource === 'shared' ? undefined : modelName, keySource === 'shared');
    } catch (keyErr) {
      if (quotaUser) refundQuota(quotaUser);
      return Response.json({ error: keyErr.message, agentRole: 'system', intermediateSteps: [], modifiedFiles: {} }, { status: 401 });
    }

    // 1. Route & configure the agent
    const selectedAgent = classifyPrompt(prompt);
    const config = AGENT_CONFIG[selectedAgent] || AGENT_CONFIG.coding;
    const isClaude = isClaudeProvider(modelProvider);
    const improveMode = selectedAgent === 'review' && wantsCodeChanges(prompt);
    const docFormat = selectedAgent === 'documentation' ? requestedDocFormat(prompt) : null;
    const docFileMode = selectedAgent === 'documentation' && isClaude && Boolean(docFormat);
    const agentWrites = config.writes || improveMode;
    metricAgent = selectedAgent;
    metricProvider = provider;
    const commentMode = selectedAgent === 'documentation' && COMMENT_REQUEST_RE.test(prompt) && !/\breadme\b/i.test(prompt);
    emit({ type: 'route', agent: selectedAgent });

    let systemPrompt = (SYSTEM_PROMPTS[selectedAgent] || SYSTEM_PROMPTS.coding)
      .replace('{{REVIEW_MODE}}', improveMode ? REVIEW_MODES.improve : REVIEW_MODES.report)
      .replace('{{DOC_MODE}}', docFileMode
        ? DOC_MODES.claudeFile(docFormat)
        : isClaude ? DOC_MODES.claudeReadme : DOC_MODES.readmeOnly(Boolean(docFormat)));
    systemPrompt += `\n${SHARED_RULES}\n${SCOPE_RULES}`;
    if (commentMode) {
      systemPrompt += `\n\nCOMMENT MODE (overrides the README instructions above): the user wants comments added to code, not project documentation.
- If the code is pasted in the message, reply with the SAME code in one fenced code block, adding a JSDoc/docstring block (purpose, @param, @returns) and short inline comments. Do not change behaviour and do not write /README.md.
- If the user names a file or one is open, read it, then add the comments in place with 'edit_file' (or 'write_file' with the complete file) and say which file changed.
- Keep the final message to one line plus the commented code.`;
    }
    if (['coding', 'debugging', 'testing', 'terminal', 'architect'].includes(selectedAgent)) {
      systemPrompt += `\n\n${languageGuideForAgent()}`;
    }

    // 2. Virtual + disk filesystem state
    const fileMap = {};
    for (const [k, v] of Object.entries(files)) {
      if (typeof v === 'string') fileMap[k.startsWith('/') ? k : `/${k}`] = v;
    }
    const modifiedFiles = {};
    const intermediateSteps = [];
    const terminalSteps = [];
    const documents = [];
    let lastTestSummary = null;
    const toolUsage = {};

    syncVirtualFilesToDisk(projectId, fileMap);

    const norm = (p) => {
      const s = String(p || '').trim().replace(/\\/g, '/');
      return s.startsWith('/') ? s : `/${s}`;
    };
    const recordWrite = (p, content) => {
      fileMap[p] = content;
      modifiedFiles[p] = content;
      syncVirtualFilesToDisk(projectId, { [p]: content });
      emit({ type: 'file', path: p, content });
    };
    const mergeChanged = (changed) => {
      for (const [k, v] of Object.entries(changed || {})) {
        if (fileMap[k] !== v) {
          fileMap[k] = v;
          modifiedFiles[k] = v;
          emit({ type: 'file', path: k, content: v });
        }
      }
    };

    // 3. Command runner — ONE persistent E2B sandbox per request (state survives between
    //    install → test), with automatic fallback to the local project workspace.
    const activeE2BKey = getE2BApiKey(requestE2BKey);
    e2bSession = activeE2BKey ? createE2BSession(activeE2BKey, { projectId }) : null;
    let e2bBroken = false;

    const runCommand = async (command, timeout = 120000) => {
      if (e2bSession && !e2bBroken) {
        try {
          const res = await e2bSession.run(command, fileMap, timeout);
          mergeChanged(res.modifiedFiles);
          return res;
        } catch (e2bErr) {
          console.warn('[E2B] falling back to local workspace:', e2bErr.message);
          e2bBroken = true;
        }
      }
      syncVirtualFilesToDisk(projectId, fileMap);
      const before = scanWorkspaceDiskFiles(projectId);
      const res = await executeCommandInWorkspace({ projectId, command, timeout });
      // Only files actually created/changed by THIS command
      const changed = {};
      for (const [k, v] of Object.entries(res.modifiedFiles || {})) {
        if (before[k] !== v) changed[k] = v;
      }
      mergeChanged(changed);
      return { ...res, runtime: 'local_workspace' };
    };

    const formatRun = (label, res) =>
      `[${label}]: ${res.command}\n[Exit Code]: ${res.exitCode}\n[Runtime]: ${res.runtime}\n[Duration]: ${res.durationMs}ms\n[Output]:\n${trimOutputForLLM(res.output, selectedAgent === 'testing' || selectedAgent === 'debugging' ? 6000 : 2500)}`;

    // ── Filesystem tools ──────────────────────────────────────────────────
    const listFilesTool = tool(async () => {
      const keys = Object.keys(fileMap).sort();
      return keys.length ? keys.join('\n') : 'Workspace is empty.';
    }, {
      name: 'list_files',
      description: 'Lists all files in the IDE workspace.',
      schema: z.object({})
    });

    const readFileTool = tool(async ({ path, lineNumbers }) => {
      const p = norm(path);
      const content = fileMap[p];
      if (typeof content !== 'string') return `Error: File ${p} not found. Use list_files to see available files.`;
      const out = lineNumbers ? withLineNumbers(content) : content;
      return out.length > 60000 ? out.slice(0, 60000) + '\n[... file truncated ...]' : out;
    }, {
      name: 'read_file',
      description: 'Reads the content of a workspace file. Set lineNumbers=true to get line-numbered output (useful for reviews and debugging).',
      schema: z.object({
        path: z.string().describe('File path, e.g. /server.js'),
        lineNumbers: z.boolean().optional().describe('Prefix each line with its line number')
      })
    });

    const writeFileTool = tool(async ({ path: pArg, content }) => {
      const p = norm(pArg);
      const existed = typeof fileMap[p] === 'string';
      recordWrite(p, content);
      return `Successfully ${existed ? 'updated' : 'created'} ${p} (${content.split('\n').length} lines)`;
    }, {
      name: 'write_file',
      description: 'Creates or fully overwrites a file with the COMPLETE content provided.',
      schema: z.object({
        path: z.string().describe('File path, e.g. /index.html, /css/styles.css, /tests/app.test.js'),
        content: z.string().describe('The complete file content')
      })
    });

    const createFileTool = tool(async ({ path: pArg, content }) => {
      const p = norm(pArg);
      recordWrite(p, content);
      return `Successfully created ${p}`;
    }, {
      name: 'create_file',
      description: 'Creates a brand-new file (page, module, stylesheet, test, config) with the complete content.',
      schema: z.object({
        path: z.string().describe('Path of the new file'),
        content: z.string().describe('Complete file content')
      })
    });

    const editFileTool = tool(async ({ path: pArg, old_text, new_text, replace_all }) => {
      const p = norm(pArg);
      const content = fileMap[p];
      if (typeof content !== 'string') return `Error: File ${p} not found.`;
      if (!old_text) return 'Error: old_text must not be empty.';
      let count = content.split(old_text).length - 1;
      let updated;
      if (count === 0) {
        // Tolerate CRLF / trailing whitespace differences
        const normalize = (s) => s.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '');
        const nContent = normalize(content);
        const nOld = normalize(old_text);
        count = nContent.split(nOld).length - 1;
        if (count === 0) return `Error: old_text not found in ${p}. Read the file again and copy the exact text.`;
        if (count > 1 && !replace_all) return `Error: old_text matches ${count} places in ${p}. Add more surrounding context or set replace_all=true.`;
        updated = replace_all ? nContent.split(nOld).join(new_text) : nContent.replace(nOld, () => new_text);
      } else {
        if (count > 1 && !replace_all) return `Error: old_text matches ${count} places in ${p}. Add more surrounding context or set replace_all=true.`;
        updated = replace_all ? content.split(old_text).join(new_text) : content.replace(old_text, () => new_text);
      }
      recordWrite(p, updated);
      return `Successfully edited ${p} (${replace_all ? count : 1} replacement${count > 1 && replace_all ? 's' : ''}).`;
    }, {
      name: 'edit_file',
      description: 'Makes a targeted change to an existing file by replacing an exact snippet (old_text) with new_text. Preferred over write_file for small fixes and refactors.',
      schema: z.object({
        path: z.string().describe('File to edit'),
        old_text: z.string().describe('Exact existing text to replace (include enough context to be unique)'),
        new_text: z.string().describe('Replacement text'),
        replace_all: z.boolean().optional().describe('Replace every occurrence')
      })
    });

    const searchCodeTool = tool(async ({ pattern, isRegex }) => searchWorkspace(fileMap, pattern, { isRegex }), {
      name: 'search_code',
      description: 'Searches all workspace files for a text or regex pattern and returns file:line matches. Use it to find usages, definitions and repeated bug patterns.',
      schema: z.object({
        pattern: z.string().describe('Text or regex to search for'),
        isRegex: z.boolean().optional().describe('Treat pattern as a regular expression')
      })
    });

    // ── Analysis tools ────────────────────────────────────────────────────
    const analyzeCodeTool = tool(async ({ paths }) => {
      const result = analyzeWorkspace(fileMap, paths);
      if (!result.reports.length) return 'No source files found to analyze.';
      const lines = [
        `STATIC ANALYSIS SUMMARY: ${result.summary.filesAnalyzed} files | critical ${result.summary.critical} | high ${result.summary.high} | medium ${result.summary.medium} | low ${result.summary.low} | info ${result.summary.info} | test files ${result.summary.testFiles} | heuristic score ${result.summary.score}/100`,
        'NOTE: heuristic scan — confirm each finding by reading the code, and look for logic bugs it cannot detect.'
      ];
      for (const r of result.reports) {
        lines.push(`\n${r.file} — ${r.metrics.lines} lines, ${r.metrics.functionCount} functions, max nesting ${r.metrics.maxNestingDepth}`);
        r.findings.forEach(f => lines.push(`  [${f.severity.toUpperCase()}] L${f.line} ${f.rule}: ${f.message}${f.code ? `  →  ${f.code}` : ''}`));
        if (!r.findings.length) lines.push('  no static findings');
      }
      return trimOutputForLLM(lines.join('\n'), 12000);
    }, {
      name: 'analyze_code',
      description: 'Runs static analysis (security sinks, hard-coded secrets, SQL injection, XSS, empty catches, loose equality, long functions, nesting depth, file metrics) over the given files or the whole workspace.',
      schema: z.object({ paths: z.array(z.string()).optional().describe('Files to analyze; omit for the whole workspace') })
    });

    const detectTechStackTool = tool(async () => JSON.stringify(detectTechStack(fileMap), null, 2), {
      name: 'detect_tech_stack',
      description: 'Detects the project tech stack: languages, frameworks and libraries with versions (by category), scripts, config files, entry points, test files and folder structure.',
      schema: z.object({})
    });

    // ── Terminal tools ────────────────────────────────────────────────────
    const executeTerminalCommandTool = tool(async ({ command }) => {
      const res = await runCommand(command, 120000);
      terminalSteps.push({ tool: 'execute_terminal_command', command: res.command, exitCode: res.exitCode, stdout: res.stdout, stderr: res.stderr, output: res.output, durationMs: res.durationMs, runtime: res.runtime });
      return formatRun('Terminal Command', res);
    }, {
      name: 'execute_terminal_command',
      description: 'Executes a shell command in the project workspace (e.g. "npm init -y", "node --check server.js", "npx eslint .", "git status"). Returns output and exit code. Do not start blocking servers.',
      schema: z.object({ command: z.string().describe('The command to execute') })
    });

    const installPackageTool = tool(async ({ packages, isDev = false }) => {
      const raw = (packages || '').trim();
      if (!raw) return 'Error: no packages specified.';
      const isPip = raw.startsWith('pip:');
      const cleanPkg = raw.replace(/^pip:/, '').trim();
      let cmd;
      if (isPip) {
        cmd = `pip install ${cleanPkg}`;
      } else {
        // npm install fails without a package.json in some environments
        cmd = `${fileMap['/package.json'] ? '' : 'npm init -y && '}npm install ${isDev ? '-D ' : ''}${cleanPkg}`;
      }
      const res = await runCommand(cmd, 240000);
      terminalSteps.push({ tool: 'install_package', packages: raw, command: cmd, exitCode: res.exitCode, output: res.output, runtime: res.runtime });
      return formatRun('Package Installation', res);
    }, {
      name: 'install_package',
      description: 'Installs npm or Python libraries (e.g. "express cors dotenv", "vitest supertest" with isDev=true, "pip:flask pytest"). Creates package.json automatically if missing.',
      schema: z.object({
        packages: z.string().describe('Space-separated packages; prefix with "pip:" for Python'),
        isDev: z.boolean().optional().describe('Install as devDependency (-D)')
      })
    });

    const readTerminalLogsTool = tool(async ({ limit = 15 }) => {
      const logs = getProjectLogs(projectId, limit);
      const agentLogs = terminalSteps.slice(-limit).map(s => `$ ${s.command} (Exit ${s.exitCode})\n${s.output || ''}`);
      const all = [...logs.map(l => `[${l.timestamp}] $ ${l.command} (Exit ${l.exitCode})\n${l.combinedOutput}`), ...agentLogs];
      return all.length ? trimOutputForLLM(all.join('\n---\n'), 6000) : 'No recent terminal logs found for this project.';
    }, {
      name: 'read_terminal_logs',
      description: 'Reads recent terminal history (commands, exit codes, stdout/stderr, stack traces) to diagnose failures.',
      schema: z.object({ limit: z.number().optional().describe('Number of recent log entries') })
    });

    const runAndVerifyTool = tool(async ({ command }) => {
      const cmd = command || detectTestCommand(fileMap).command || 'npm test';
      const res = await runCommand(cmd, 120000);
      terminalSteps.push({ tool: 'run_and_verify', command: cmd, exitCode: res.exitCode, output: res.output, runtime: res.runtime });
      const status = res.exitCode === 0 ? 'SUCCESS (Exit 0 - No errors)' : `FAILED (Exit code ${res.exitCode})`;
      return `[Verification Status]: ${status}\n${formatRun('Verify', res)}`;
    }, {
      name: 'run_and_verify',
      description: 'Runs a verification command (syntax check, build, script or tests) and reports SUCCESS/FAILED.',
      schema: z.object({ command: z.string().optional().describe('Command to verify, e.g. "node --check server.js"') })
    });

    const runTestsTool = tool(async ({ command, coverage = false, filter }) => {
      const detected = detectTestCommand(fileMap, { coverage });
      let cmd = command || detected.command;
      if (!cmd) {
        return 'No test framework or test files detected. Install a framework (e.g. install_package "vitest" isDev=true, or "pip:pytest") and create test files first.';
      }
      const installLog = [];
      if (!command && detected.needsInstall.length) {
        for (const pkg of detected.needsInstall) {
          const isPip = pkg.startsWith('pip:');
          const installCmd = isPip ? `pip install ${pkg.slice(4)}` : `${fileMap['/package.json'] ? '' : 'npm init -y && '}npm install -D ${pkg}`;
          const ir = await runCommand(installCmd, 240000);
          terminalSteps.push({ tool: 'install_package', packages: pkg, command: installCmd, exitCode: ir.exitCode, output: ir.output, runtime: ir.runtime });
          installLog.push(`[auto-install] ${installCmd} → exit ${ir.exitCode}`);
        }
      }
      if (coverage && detected.framework === 'vitest' && !/@vitest\/coverage/.test(fileMap['/package.json'] || '')) {
        // The coverage provider must match the installed vitest major/minor version
        let vitestVersion = '';
        try {
          const pkg = JSON.parse(fileMap['/package.json'] || '{}');
          vitestVersion = String({ ...pkg.dependencies, ...pkg.devDependencies }.vitest || '').replace(/^[\^~]/, '');
        } catch { /* ignore */ }
        const covCmd = `npm install -D @vitest/coverage-v8${vitestVersion ? `@${vitestVersion}` : ''}`;
        const ir = await runCommand(covCmd, 240000);
        terminalSteps.push({ tool: 'install_package', packages: '@vitest/coverage-v8', command: covCmd, exitCode: ir.exitCode, output: ir.output, runtime: ir.runtime });
        installLog.push(`[auto-install] ${covCmd} → exit ${ir.exitCode}`);
      }
      if (filter) cmd += ` ${filter}`;
      const res = await runCommand(cmd, 180000);
      const summary = parseTestSummary(res.output);
      lastTestSummary = { ...summary, framework: detected.framework, command: cmd, exitCode: res.exitCode };
      terminalSteps.push({ tool: 'run_tests', command: cmd, exitCode: res.exitCode, output: res.output, runtime: res.runtime });
      const status = res.exitCode === 0 ? 'ALL TESTS PASSED' : 'TESTS FAILED (or runner error)';
      return [
        ...installLog,
        `[Test Status]: ${status}`,
        `[Framework]: ${detected.framework || 'custom'}`,
        summary.detected
          ? `[Summary]: ${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped (total ${summary.total})${summary.coverage ? ` | coverage ${summary.coverage}` : ''}`
          : '[Summary]: could not parse runner summary — read the output below.',
        formatRun('Test Command', res)
      ].join('\n');
    }, {
      name: 'run_tests',
      description: 'Runs the project test suite. Auto-detects vitest / jest / mocha / npm test / pytest / node:test, auto-installs a missing runner, and returns pass/fail counts, coverage and failure output.',
      schema: z.object({
        command: z.string().optional().describe('Override the test command, e.g. "npx vitest run tests/math.test.js"'),
        coverage: z.boolean().optional().describe('Collect coverage'),
        filter: z.string().optional().describe('Extra args, e.g. a single test file path')
      })
    });

    const compileAndRunCodeTool = tool(async ({ language, filePath, command, stdin }) => {
      const usingCloud = Boolean(e2bSession && !e2bBroken);
      const platform = usingCloud ? 'linux' : process.platform;
      const cleanPath = (filePath || '').replace(/^[/\\]+/, '');

      // Program input is passed through a file, so interactive programs can be exercised non-interactively
      const stdinFile = typeof stdin === 'string' && stdin.length ? '.ide/stdin.txt' : null;
      const support = { [`/${UNBUFFER_HEADER_PATH}`]: UNBUFFER_HEADER, ...(stdinFile ? { [`/${stdinFile}`]: stdin.endsWith('\n') ? stdin : `${stdin}\n` } : {}) };
      if (usingCloud) {
        for (const [p, c] of Object.entries(support)) await e2bSession.writeFile(p, c).catch(() => {});
      } else {
        syncVirtualFilesToDisk(projectId, support);
      }

      let effectiveCmd = command;
      if (!effectiveCmd) {
        if (!cleanPath) return 'Error: provide filePath (e.g. "main.cpp") or a custom command.';
        const built = buildRunCommand({ filePath: cleanPath, language, platform, stdinFile, autoInstall: usingCloud });
        if (!built) return `Error: unsupported language for ${cleanPath}. ${languageGuideForAgent().split('\n')[0]}`;
        effectiveCmd = built.command;
      } else if (stdinFile) {
        effectiveCmd = `${effectiveCmd} < "${stdinFile}"`;
      }

      // First runs may install a toolchain (apt-get), so allow more time
      const res = await runCommand(effectiveCmd, 300000);
      terminalSteps.push({ tool: 'compile_and_run_code', language, command: res.command, exitCode: res.exitCode, stdout: res.stdout, stderr: res.stderr, output: res.output, runtime: res.runtime });
      const status = res.exitCode === 0 ? 'COMPILE & RUN SUCCESS (Exit 0)'
        : res.exitCode === 127 ? 'COMMAND NOT FOUND (Exit 127) — the toolchain is missing; install it with sudo apt-get install -y <package>'
          : `COMPILE OR RUN ERROR (Exit ${res.exitCode})`;
      return `[Status]: ${status}\n[Runtime]: ${res.runtime} (${platform})\n${formatRun('Command', res)}`;
    }, {
      name: 'compile_and_run_code',
      description: 'Compiles and runs a source file in any supported language (C, C++, Python, JavaScript, TypeScript, Java, Go, Rust, C#, PHP, Ruby, Perl, Lua, R, Bash, Kotlin). Missing compilers are installed automatically in the cloud sandbox. Pass `stdin` to feed input to programs that read from the keyboard.',
      schema: z.object({
        language: z.string().optional().describe('e.g. "cpp", "c", "python", "javascript", "typescript", "java", "go", "rust", "csharp", "php", "ruby", "kotlin" (detected from the file extension if omitted)'),
        filePath: z.string().optional().describe('Source file to compile and run, e.g. "main.cpp" or "src/App.java"'),
        command: z.string().optional().describe('Optional custom compile/run command (overrides the default)'),
        stdin: z.string().optional().describe('Input to send to the program, e.g. "5\\n10\\n" for two numbers')
      })
    });

    const manageEnvSecretsTool = tool(async ({ action = 'set', variables: pairs = [] }) => {
      if (action === 'get') {
        const env = readWorkspaceEnv(projectId);
        // Never leak values back to the model
        return JSON.stringify(Object.fromEntries(Object.keys(env).map(k => [k, '<set>'])), null, 2);
      }
      const variables = Object.fromEntries(pairs.map(p => [p.name, p.value]));
      const { envContent } = writeEnvVariablesToWorkspace(projectId, variables);
      fileMap['/.env'] = envContent;
      fileMap['/.env.local'] = envContent;
      modifiedFiles['/.env'] = envContent;
      modifiedFiles['/.env.local'] = envContent;
      return `Saved environment variables to .env and .env.local: ${Object.keys(variables).join(', ')}`;
    }, {
      name: 'manage_env_secrets',
      description: 'Lists ("get", names only) or saves ("set") environment variables in .env / .env.local (API keys, DATABASE_URL, SUPABASE_URL...).',
      schema: z.object({
        action: z.enum(['get', 'set']).describe('"get" to list variable names, "set" to save'),
        // A list of pairs, not a free-form object: Gemini rejects the schema of z.record()
        variables: z.array(z.object({ name: z.string(), value: z.string() })).optional().describe('Variables to save')
      })
    });

    // ── Dev-server tools: run the web app on localhost ───────────────────
    const tailLines = (text, n) => String(text || '').split('\n').slice(-n).join('\n');
    const filesUnder = (dir) => {
      const d = String(dir || '').replace(/^\/+|\/+$/g, '');
      if (!d) return fileMap;
      const out = {};
      for (const [k, v] of Object.entries(fileMap)) if (k.startsWith(`/${d}/`)) out[k.slice(d.length + 1)] = v;
      return out;
    };

    const startDevServerTool = tool(async ({ command, subdir = '', name = 'app', port }) => {
      const suggestion = suggestRunCommand(filesUnder(subdir));
      const cmd = (command || suggestion?.command || '').trim();
      if (!cmd) return 'Error: no start command found. Add a package.json with a "dev" or "start" script (or a server file), or pass `command`.';
      let entry;
      try {
        entry = await startDevServer({
          projectId, ownerId: user.id, files: fileMap, command: cmd, subdir, name, port,
          framework: command ? '' : suggestion?.framework || ''
        });
      } catch (err) {
        return `Error: could not start the app: ${err.message}`;
      }
      await waitForDevServer(entry, 160000);
      terminalSteps.push({ tool: 'start_dev_server', command: entry.command, exitCode: entry.status === 'running' ? 0 : 1, output: tailLines(entry.logs, 25), runtime: 'local_dev_server' });

      if (entry.status === 'running') {
        const probe = await probeDevServer(entry, 40000);
        const probeLine = probe
          ? `GET / → HTTP ${probe.statusCode} (${probe.contentType.split(';')[0] || 'no content-type'}) ${probe.snippet ? `— "${probe.snippet.slice(0, 160)}"` : ''}`
          : 'GET / → no response yet (the first request may still be compiling).';
        const bad = probe && probe.statusCode >= 500;
        return `[Dev Server]: RUNNING${bad ? ' BUT RETURNING AN ERROR' : ''}\n[Name]: ${entry.name}\n[URL]: ${entry.url}\n[Command]: ${entry.command}\n[Probe]: ${probeLine}\n[Recent logs]:\n${trimOutputForLLM(tailLines(entry.logs, 20), 1800)}${bad ? '\n\nThe app answers with a server error. Read the logs, fix the cause, and call start_dev_server again.' : '\n\nThe app is live. Tell the user to open the URL in their browser.'}`;
      }
      if (entry.status === 'installing' || entry.status === 'starting') {
        return `[Dev Server]: STILL ${entry.status.toUpperCase()} (${entry.phase})\nIt is taking longer than expected. Call dev_server_logs to check progress.\n[Recent logs]:\n${trimOutputForLLM(tailLines(entry.logs, 20), 1500)}`;
      }
      return `[Dev Server]: FAILED — ${entry.error || 'the app crashed'}\n[Command]: ${entry.command}\n[Logs]:\n${trimOutputForLLM(tailLines(entry.logs, 50), 3500)}\n\nFix the cause (missing dependency, wrong port, syntax error), then call start_dev_server again.`;
    }, {
      name: 'start_dev_server',
      description: 'Runs the project web app on the user\'s machine so it can be opened at http://localhost:<port>. Installs dependencies if needed, starts the app, waits until it answers and returns the URL, a probe of GET / and recent logs. Call it after writing a Next.js / React / Node / Express / Flask / FastAPI / Django app. Restarts the app when it is already running (use it again after fixing a crash). Omit `command` to auto-detect (npm run dev / npm start / node server.js / flask / uvicorn…). The app must read its port from the PORT env var; `{PORT}` in `command` is replaced by the allocated port.',
      schema: z.object({
        command: z.string().optional().describe('Start command, e.g. "npm run dev" or "node server.js". Omit to auto-detect.'),
        subdir: z.string().optional().describe('Run inside this sub-folder, e.g. "client" or "server" (monorepos).'),
        name: z.string().optional().describe('Process name, default "app". Use "backend" / "frontend" when running two processes.'),
        port: z.number().optional().describe('Preferred port (4100-4999), e.g. 4101 for a backend. Omit to auto-pick.')
      })
    });

    const devServerLogsTool = tool(async ({ name = 'app', lines = 60 }) => {
      const e = getDevServer(projectId, user.id, name);
      if (!e) return 'No app is running for this project. Call start_dev_server first.';
      const s = devServerSnapshot(e, Math.min(200, lines));
      return `[Status]: ${s.status}${s.url ? ` — ${s.url}` : ''}${s.error ? `\n[Error]: ${s.error}` : ''}\n[Logs]:\n${trimOutputForLLM(s.logs || '(no output yet)', 4000)}`;
    }, {
      name: 'dev_server_logs',
      description: 'Shows the status and recent console output of a running (or crashed) app started with start_dev_server.',
      schema: z.object({
        name: z.string().optional().describe('Process name, default "app"'),
        lines: z.number().optional().describe('How many log lines (default 60)')
      })
    });

    const stopDevServerTool = tool(async ({ name }) => {
      const n = stopDevServer(projectId, user.id, name);
      return n ? `Stopped ${n} app process${n > 1 ? 'es' : ''}.` : 'No running app to stop.';
    }, {
      name: 'stop_dev_server',
      description: 'Stops the running app(s) of this project (all of them when `name` is omitted).',
      schema: z.object({ name: z.string().optional().describe('Process name; omit to stop all') })
    });

    // ── Document tools (Claude only) ──────────────────────────────────────
    const makeDocTool = (format) => tool(async ({ title, subtitle, markdown, fileName }) => {
      if (!markdown || markdown.trim().length < 200) {
        return 'Error: the markdown body is too short. Provide the COMPLETE documentation content.';
      }
      const ext = format === 'pdf' ? 'pdf' : 'docx';
      const base = slugify(fileName || title);
      const buffer = format === 'pdf'
        ? await generatePdfFromMarkdown({ title, subtitle, markdown })
        : await generateDocxFromMarkdown({ title, subtitle, markdown });
      const vPath = writeBinaryFileToWorkspace(projectId, `/docs/${base}.${ext}`, buffer);
      const url = `/api/preview/${sanitizeProjectId(projectId)}${vPath}`;
      documents.push({ name: `${base}.${ext}`, path: vPath, url, format: ext, sizeKb: Math.round(buffer.length / 1024) });
      // Keep the markdown source alongside the binary so it is editable in the IDE
      recordWrite(`/docs/${base}.md`, markdown);
      return `Successfully generated ${ext.toUpperCase()} document ${vPath} (${Math.round(buffer.length / 1024)} KB). Download URL: ${url}`;
    }, {
      name: format === 'pdf' ? 'generate_pdf_document' : 'generate_word_document',
      description: format === 'pdf'
        ? 'Renders complete Markdown documentation into a professionally styled PDF (cover page, contents, tables, code blocks, page numbers) saved in /docs.'
        : 'Renders complete Markdown documentation into a Microsoft Word .docx file (cover page, headings, tables, code blocks, page numbers) saved in /docs.',
      schema: z.object({
        title: z.string().describe('Document title, e.g. "Task Manager — Technical Documentation"'),
        subtitle: z.string().optional().describe('Subtitle, e.g. "Architecture, Tech Stack & Setup Guide"'),
        markdown: z.string().describe('The COMPLETE documentation body in Markdown'),
        fileName: z.string().optional().describe('Base file name without extension')
      })
    });

    // ── Per-agent tool sets (fewer tool schemas = fewer tokens & better tool choice) ──
    const T = {
      list_files: listFilesTool, read_file: readFileTool, write_file: writeFileTool, create_file: createFileTool,
      edit_file: editFileTool, search_code: searchCodeTool, analyze_code: analyzeCodeTool, detect_tech_stack: detectTechStackTool,
      execute_terminal_command: executeTerminalCommandTool, install_package: installPackageTool, read_terminal_logs: readTerminalLogsTool,
      run_and_verify: runAndVerifyTool, run_tests: runTestsTool, compile_and_run_code: compileAndRunCodeTool, manage_env_secrets: manageEnvSecretsTool,
      start_dev_server: startDevServerTool, dev_server_logs: devServerLogsTool, stop_dev_server: stopDevServerTool
    };
    const SERVER_TOOLS = ['start_dev_server', 'dev_server_logs', 'stop_dev_server'];
    const BUILD_SET = ['list_files', 'read_file', 'write_file', 'create_file', 'edit_file', 'search_code', 'execute_terminal_command', 'install_package', 'read_terminal_logs', 'run_and_verify', 'run_tests', 'compile_and_run_code', 'manage_env_secrets', ...SERVER_TOOLS];
    const TOOL_SETS = {
      coding: BUILD_SET,
      auth: BUILD_SET,
      database: BUILD_SET,
      frontend: ['list_files', 'read_file', 'write_file', 'create_file', 'edit_file', 'search_code', 'execute_terminal_command', 'install_package', ...SERVER_TOOLS],
      architect: [...BUILD_SET, 'detect_tech_stack'],
      debugging: [...BUILD_SET, 'analyze_code'],
      terminal: ['list_files', 'read_file', 'write_file', 'edit_file', 'execute_terminal_command', 'install_package', 'read_terminal_logs', 'run_and_verify', 'run_tests', 'compile_and_run_code', 'manage_env_secrets', ...SERVER_TOOLS],
      testing: ['list_files', 'read_file', 'write_file', 'create_file', 'edit_file', 'search_code', 'analyze_code', 'execute_terminal_command', 'install_package', 'read_terminal_logs', 'run_tests', 'compile_and_run_code'],
      review: improveMode
        ? ['list_files', 'read_file', 'search_code', 'analyze_code', 'detect_tech_stack', 'edit_file', 'write_file', 'create_file', 'execute_terminal_command', 'install_package', 'run_tests']
        : ['list_files', 'read_file', 'search_code', 'analyze_code', 'detect_tech_stack', 'execute_terminal_command', 'run_tests'],
      documentation: ['list_files', 'read_file', 'search_code', 'detect_tech_stack', 'write_file', 'create_file', 'edit_file']
    };
    const tools = (TOOL_SETS[selectedAgent] || BUILD_SET).map(n => T[n]);
    if (selectedAgent === 'documentation' && isClaude) {
      tools.push(makeDocTool('pdf'), makeDocTool('docx'));
    }

    const toolsByName = Object.fromEntries(tools.map(t => [t.name, t]));
    // Common hallucinated aliases
    const ALIASES = { open_file: 'read_file', save_file: 'write_file', compile_code: 'compile_and_run_code', run_code: 'compile_and_run_code', set_env: 'manage_env_secrets', run_command: 'execute_terminal_command', replace_in_file: 'edit_file' };
    for (const [alias, target] of Object.entries(ALIASES)) {
      if (toolsByName[target]) toolsByName[alias] = toolsByName[target];
    }

    const bind = (model) => {
      try { return model.bindTools ? model.bindTools(tools) : model; } catch { return model; }
    };
    let llmWithTools = bind(llm);

    // 4. Build the initial context
    const fileKeys = Object.keys(fileMap);
    const recentLogs = getProjectLogs(projectId, 3);
    const logsSnippet = recentLogs.length
      ? `Recent Terminal Logs:\n${recentLogs.map(l => `$ ${l.command} (Exit ${l.exitCode})\n${trimOutputForLLM(l.combinedOutput, 800)}`).join('\n')}\n---\n`
      : '';
    const detectedTests = detectTestCommand(fileMap);

    const agentDirectives = {
      coding: 'Build the complete solution across multiple files and call create_file/write_file on this turn — do not just describe the plan.',
      auth: 'Call create_file/write_file on this turn.',
      database: 'Call create_file/write_file on this turn.',
      frontend: 'Call write_file on /css/styles.css on this turn.',
      architect: 'Scaffold the files with create_file/write_file.',
      debugging: 'Start by reproducing the error (read_terminal_logs / execute_terminal_command / run_tests), then fix and verify.',
      terminal: 'Execute the requested commands with the terminal tools and report the exit codes.',
      testing: `Detected test runner: ${detectedTests.framework || 'none yet'}${detectedTests.command ? ` (${detectedTests.command})` : ''}. Write the tests AND run them with run_tests.`,
      review: improveMode ? 'Review the code, then APPLY the improvements with edit_file/write_file and verify.' : 'Review only — do not modify files.',
      documentation: commentMode
        ? 'The user wants comments/JSDoc added to code. Follow COMMENT MODE: comment the code (in place when it is a file, otherwise return it in a code block). Do not write a README.'
        : docFileMode
        ? `Generate a ${docFormat === 'docx' ? 'Word (.docx)' : 'PDF'} document with ${docFormat === 'docx' ? 'generate_word_document' : 'generate_pdf_document'} and also write /README.md.`
        : 'Write the complete documentation to /README.md with write_file.'
    };

    const listedFiles = fileKeys.length > 300 ? [...fileKeys.slice(0, 300), `...and ${fileKeys.length - 300} more`] : fileKeys;
    const contextHeader = `Workspace Files (${fileKeys.length}): ${JSON.stringify(listedFiles)}
Active File open in Editor: ${activeFile || 'None'}
Selected Model Provider: ${modelProvider || 'groq'}
Agent Directive: ${agentDirectives[selectedAgent] || agentDirectives.coding}
${logsSnippet}`;
    const userPromptWithContext = `${contextHeader}\n${history ? `Recent Conversation History:\n${String(history).slice(-MAX_HISTORY_CHARS)}\n---\n` : ''}User Task:\n${prompt}`;

    const messages = [new SystemMessage(systemPrompt), new HumanMessage(userPromptWithContext)];

    // 5. Agent loop with per-agent completion checks
    let finalResponse = '';
    let refused = false;
    let iterations = 0;
    let nudges = 0;
    const MAX_NUDGES = 3;
    const isActionPrompt = /\b(build|create|make|write|develop|generate|scaffold|code|implement|fix|refine|update|setup|add)\b/i.test(prompt);

    const deepseekFallback = () => {
      // Never mix keys: BYOK requests stay on the user's own key/provider
      if (keySource !== 'shared') return false;
      const deepseekKey = getSharedKey('deepseek');
      if (!deepseekKey || llmWithTools._isDeepSeekFallback) return false;
      // Keep Claude-only document tools working: never swap Claude out for the doc agent
      if (selectedAgent === 'documentation' && isClaude) return false;
      const fb = bind(new ChatDeepSeek({ apiKey: deepseekKey, model: 'deepseek-chat', temperature: 0.1, maxTokens: 8000, maxRetries: 2 }));
      fb._isDeepSeekFallback = true;
      llmWithTools = fb;
      return true;
    };

    // A request to fix existing files is only done once a file has really changed
    const fixExpected = selectedAgent === 'debugging' && fileKeys.length > 0 && wantsCodeChanges(prompt);

    /** Returns a corrective instruction if the agent tried to finish without doing its job. */
    const completionGap = () => {
      const used = (n) => (toolUsage[n] || 0) > 0;
      const wrote = Object.keys(modifiedFiles).length > 0;
      switch (selectedAgent) {
        case 'testing':
          if (!wrote) return 'You have not written any test files. Create the test files with create_file/write_file now.';
          if (!used('run_tests') && !used('execute_terminal_command') && !used('compile_and_run_code')) return 'You wrote tests but never ran them. Install the runner if needed and call run_tests now, then fix failures.';
          return null;
        case 'review':
          if (!used('read_file') && !used('analyze_code')) return 'You have not inspected any code. Run analyze_code and read_file on the source files, then write the full review report.';
          if (improveMode && !wrote) return 'The user asked you to improve the code. Apply the fixes now with edit_file/write_file, then verify.';
          return null;
        case 'documentation':
          if (commentMode) return null;
          if (docFileMode && documents.length === 0) return `You have not generated the ${docFormat === 'docx' ? 'Word' : 'PDF'} document. Call ${docFormat === 'docx' ? 'generate_word_document' : 'generate_pdf_document'} now with the complete markdown.`;
          if (!docFileMode && !modifiedFiles['/README.md']) return 'You have not saved the documentation. Call write_file with path "/README.md" and the complete documentation now.';
          return null;
        case 'debugging':
          if (!used('execute_terminal_command') && !used('run_tests') && !used('compile_and_run_code') && !used('read_terminal_logs') && !used('read_file')) return 'Investigate first: reproduce the error with the terminal tools and read the offending file.';
          if (fixExpected && !wrote) return 'No file has been changed, so the bug is NOT fixed yet. Apply the fix now with edit_file or write_file, then run the code again and report only the output you actually get.';
          return null;
        case 'terminal':
          if (!terminalSteps.length) return 'You have not executed any command. Run the requested commands with execute_terminal_command now.';
          return null;
        default:
          if (agentWrites && isActionPrompt && !wrote) return "CRITICAL: Call the 'create_file' or 'write_file' tools NOW to write the code files into the workspace. Plain text without tool calls is not allowed.";
          return null;
      }
    };

    const COMPACT_KEEP_RECENT = 8;
    const COMPACT_OVER_CHARS = 1500;
    const compactHistory = () => {
      const limit = messages.length - COMPACT_KEEP_RECENT;
      for (let i = 2; i < limit; i++) {
        const m = messages[i];
        if (m instanceof ToolMessage && typeof m.content === 'string' && m.content.length > COMPACT_OVER_CHARS && !m.__compacted) {
          const omitted = m.content.length - 1100;
          m.content = `${m.content.slice(0, 800)}\n[… ${omitted} chars omitted to keep the conversation fast — call read_file again if you need them …]\n${m.content.slice(-300)}`;
          m.__compacted = true;
        }
      }
    };

    while (iterations < config.maxIterations) {
      iterations++;

      // Older tool output (file dumps, long logs) is trimmed so each model turn stays small and fast
      compactHistory();
      emit({ type: 'thinking', iteration: iterations });

      let aiMsg;
      try {
        aiMsg = await llmWithTools.invoke(messages);
      } catch (invokeErr) {
        console.warn('[LLM Error in Invoke]:', invokeErr?.message);
        if (deepseekFallback()) {
          aiMsg = await llmWithTools.invoke(messages);
        } else {
          throw invokeErr;
        }
      }

      messages.push(aiMsg);

      if (!aiMsg.tool_calls || aiMsg.tool_calls.length === 0) {
        const rawContent = typeof aiMsg.content === 'string'
          ? aiMsg.content
          : Array.isArray(aiMsg.content)
            ? aiMsg.content.filter(c => c?.type === 'text').map(c => c.text).join('\n')
            : JSON.stringify(aiMsg.content || '');

        // The agent declined the request: do not push it into doing the work anyway
        if (OUT_OF_SCOPE_RE.test(rawContent) && !Object.keys(modifiedFiles).length) {
          refused = true;
          finalResponse = '**Request refused.** ' + rawContent.replace(OUT_OF_SCOPE_RE, '').trim();
          break;
        }

        const gap = completionGap();
        if (gap && nudges < MAX_NUDGES && iterations < config.maxIterations) {
          nudges++;
          console.warn(`[Agent Loop Enforcement:${selectedAgent}] ${gap}`);
          // Build agents on a model that refuses to call tools → switch to DeepSeek once
          if (agentWrites && !Object.keys(modifiedFiles).length && nudges === 2 && deepseekFallback()) {
            messages.pop();
          }
          messages.push(new HumanMessage(gap));
          continue;
        }

        // Safety net for build agents: extract fenced code blocks dumped as text
        if (agentWrites && isActionPrompt && Object.keys(modifiedFiles).length === 0 && rawContent.includes('```')) {
          const codeBlockRegex = /(?:(?:\/\/|#|<!--)\s*(?:file(?:path)?:?\s*)?([a-zA-Z0-9_\-./\\]+\.[a-zA-Z0-9]+)\s*(?:-->)?\n)?```(?:[a-zA-Z0-9_-]+)?\n([\s\S]*?)```/g;
          let match;
          while ((match = codeBlockRegex.exec(rawContent)) !== null) {
            const detectedPath = match[1]?.trim();
            const blockContent = match[2];
            if (detectedPath && blockContent && blockContent.trim().length > 10) {
              recordWrite(norm(detectedPath), blockContent);
            }
          }
        }

        finalResponse = rawContent;
        break;
      }

      for (const toolCall of aiMsg.tool_calls) {
        intermediateSteps.push({ action: { tool: toolCall.name, args: summarizeArgs(toolCall.args) } });
        const selectedTool = toolsByName[toolCall.name];
        const stepId = `${iterations}-${intermediateSteps.length}`;
        emit({ type: 'step', id: stepId, tool: toolCall.name, label: stepLabel(toolCall.name, toolCall.args || {}) });
        let toolOutput;
        try {
          if (selectedTool) {
            toolUsage[selectedTool.name] = (toolUsage[selectedTool.name] || 0) + 1;
            toolOutput = await selectedTool.invoke(toolCall.args || {});
          } else {
            toolOutput = `Error: tool '${toolCall.name}' is not available to the ${selectedAgent} agent. Available tools: ${tools.map(t => t.name).join(', ')}`;
          }
        } catch (tErr) {
          toolOutput = `Tool error: ${tErr.message}`;
        }
        emit({ type: 'step_done', id: stepId, ok: !/^(Error|Tool error)/.test(String(toolOutput)) && !/\[Exit Code\]: [1-9]|FAILED/.test(String(toolOutput).slice(0, 400)) });
        messages.push(new ToolMessage({
          tool_call_id: toolCall.id || `call_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          content: typeof toolOutput === 'string' ? toolOutput : JSON.stringify(toolOutput)
        }));
      }
    }

    // Iteration budget exhausted mid tool-calls: ask for the final report once
    if (!finalResponse) {
      try {
        messages.push(new HumanMessage('Stop calling tools. Write your final report now based on everything done so far, including anything left unfinished.'));
        const closing = await llmWithTools.invoke(messages);
        finalResponse = typeof closing.content === 'string'
          ? closing.content
          : (closing.content || []).filter(c => c?.type === 'text').map(c => c.text).join('\n');
      } catch {
        finalResponse = '';
      }
    }

    const modifiedList = Object.keys(modifiedFiles);
    if (!refused && (!finalResponse || finalResponse.length < 80)) {
      // File list is rendered as chips by the UI, so only summarize here
      finalResponse = [
        `**Done** — ${modifiedList.length ? `${modifiedList.length} file${modifiedList.length > 1 ? 's' : ''} updated` : 'no files changed'}${terminalSteps.length ? `, ${terminalSteps.length} command${terminalSteps.length > 1 ? 's' : ''} run` : ''}.`,
        terminalSteps.length ? terminalSteps.slice(-6).map(s => `- \`${s.command}\` → exit ${s.exitCode}`).join('\n') : '',
        finalResponse || ''
      ].filter(Boolean).join('\n\n');
    }

    recordAgentRun({ agent: selectedAgent, provider, ok: true, durationMs: Date.now() - runStartedAt, tools: intermediateSteps.length, files: Object.keys(modifiedFiles).length, keySource });

    return Response.json({
      success: true,
      agentRole: selectedAgent,
      refused,
      response: !refused && fixExpected && !Object.keys(modifiedFiles).length
        ? `> ⚠️ **No files were changed.** Treat any fix described below as a suggestion, not as applied.

${finalResponse}`
        : finalResponse,
      intermediateSteps,
      terminalSteps,
      modifiedFiles,
      documents,
      devServers: listDevServers(projectId, user.id).map(e => devServerSnapshot(e, 0)),
      testSummary: lastTestSummary,
      keySource,
      quota: keySource === 'shared' ? getQuota(user.id) : null
    });

  } catch (error) {
    if (isCancelledRequest(error)) return cancelledResponse();
    console.error('Agent API route error:', error);
    if (metricAgent) recordAgentRun({ agent: metricAgent, provider: metricProvider, ok: false, durationMs: Date.now() - runStartedAt, tools: 0, files: 0, keySource: quotaUser ? 'shared' : 'byok' });
    const rawMsg = error?.message || 'An error occurred during agent execution.';
    const isKeyError = /invalid api key|invalid_api_key|authentication_error|\b401\b/i.test(rawMsg);
    const isRateLimit = /rate limit|quota|\b429\b|tokens per minute|overloaded/i.test(rawMsg);
    const status = isKeyError ? 401 : isRateLimit ? 429 : 500;
    const keySource = quotaUser ? 'shared' : 'byok';
    // Provider-side failures on the shared key are not the user's fault: give the request back
    if (quotaUser && (isKeyError || isRateLimit)) refundQuota(quotaUser);
    return Response.json({
      error: keySource === 'shared' && (isKeyError || isRateLimit)
        ? `The shared key for this model is ${isKeyError ? 'not accepted by the provider' : 'rate-limited right now'}. Add your own API key to continue. (${rawMsg.slice(0, 160)})`
        : rawMsg,
      code: isKeyError ? 'PROVIDER_KEY' : isRateLimit ? 'PROVIDER_RATE_LIMIT' : 'AGENT_ERROR',
      keySource,
      agentRole: 'system',
      intermediateSteps: [],
      terminalSteps: [],
      modifiedFiles: {}
    }, { status });
  } finally {
    if (e2bSession) {
      e2bSession.close().catch(() => {});
    }
  }
}

/** Avoid sending whole file bodies back to the browser in the step list. */
function summarizeArgs(args = {}) {
  const out = {};
  for (const [k, v] of Object.entries(args || {})) {
    out[k] = typeof v === 'string' && v.length > 200 ? `${v.slice(0, 200)}…` : v;
  }
  return out;
}
