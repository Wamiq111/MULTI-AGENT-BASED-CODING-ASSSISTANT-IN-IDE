/**
 * Shared, dependency-free agent router used by both the client (instant UI feedback)
 * and the /api/agent server route (authoritative routing).
 *
 * Uses word-boundary regexes so that e.g. "ui" no longer matches "build" / "quality".
 * Intent-type agents (docs, testing, review, debugging) are checked BEFORE domain agents
 * (auth, database, frontend) so "write unit tests for the login page" goes to Testing,
 * not Auth.
 */

const has = (text, patterns) => patterns.some((re) => re.test(text));

const RULES = [
  {
    agent: 'documentation',
    patterns: [
      /\breadme\b/, /\bdocument(ation|s)?\b/, /\bdocs\b/, /\btech[\s-]?stack\b/,
      /\bpdf\b/, /\bword\s+(doc|document|file)\b/, /\.docx?\b/, /\bdocx\b/,
      /\bsummary of (the )?project\b/, /\bproject report\b/,
      /\bjsdoc\b/, /\bdocstrings?\b/, /\b(add|write|generate)\b.{0,24}\bcomments?\b/, /\bcomment (this|the|my) code\b/, /\binline comments?\b/
    ]
  },
  {
    agent: 'testing',
    patterns: [
      /\btests?\b/, /\btesting\b/, /\bunit[\s-]?tests?\b/, /\bintegration tests?\b/, /\be2e\b/,
      /\bjest\b/, /\bvitest\b/, /\bmocha\b/, /\bpytest\b/, /\bcoverage\b/, /\bspecs?\b/, /\btest suite\b/
    ]
  },
  {
    agent: 'review',
    patterns: [
      /\breview\b/, /\bcode quality\b/, /\bquality of (the )?code\b/, /\bimprove (the )?(code|quality)\b/,
      /\brefactor(ing)?\b/, /\bclean ?up (the )?code\b/, /\bcomplexity\b/, /\baudit\b/,
      /\bsecurity (check|review|issues?|vulnerabilit(y|ies))\b/, /\bvulnerabilit(y|ies)\b/,
      /\bbest practices\b/, /\binspect (the )?code\b/, /\bcode smells?\b/, /\blint(ing)?\b/
    ]
  },
  {
    agent: 'debugging',
    patterns: [
      /\bdebug(ging)?\b/, /\bfix (the |this |a |my )?(bug|error|issue|crash)s?\b/, /\bbugs?\b/,
      /\berror:/, /\bexception\b/, /\btraceback\b/, /\bstack ?trace\b/, /\bnot working\b/,
      /\bbroken\b/, /\bcrash(es|ed|ing)?\b/, /\bfails? to\b/, /\bundefined is not\b/,
      /\bcannot find module\b/, /\bsyntaxerror\b/, /\btypeerror\b/, /\breferenceerror\b/,
      /\b(returns?|returning|gives?|giving|getting|prints?|printing|is|are|was) (undefined|null|nan)\b/,
      /\b(find|locate|spot|detect|look for|check for|identify) (the |any |an |all )?(errors?|bugs?|mistakes?|issues?|problems?)\b/, /\bsyntax errors?\b/,
      /\bwhy (is|are|does|do|isn'?t|doesn'?t|won'?t|am i getting)\b.*\b(my|this|the|it)\b/
    ]
  },
  {
    agent: 'auth',
    patterns: [
      /\blog ?in\b/, /\bsign ?up\b/, /\bsign ?in\b/, /\bauth(entication|enticate)?\b/,
      /\buser accounts?\b/, /\bregist(er|ration)\b/, /\broute guards?\b/, /\bprotected (page|route)s?\b/
    ]
  },
  {
    agent: 'database',
    patterns: [
      /\bdatabase\b/, /\bsupabase\b/, /\bpostgres(ql)?\b/, /\bsql\b/, /\bsqlite\b/, /\bmongo(db)?\b/,
      /\bschema\b/, /\bcrud\b/, /\bmigrations?\b/, /\bpersist(ence)?\b/, /\b(save|store) data\b/, /\bbyod\b/
    ]
  },
  {
    agent: 'frontend',
    patterns: [
      /\bui\b/, /\bux\b/, /\bcss\b/, /\bstyl(e|es|ing)\b/, /\bdesign system\b/, /\bglassmorphism\b/,
      /\bdark mode\b/, /\btheme\b/, /\bresponsive\b/, /\banimations?\b/, /\bbeautify\b/, /\blook and feel\b/
    ]
  },
  {
    agent: 'architect',
    patterns: [/\barchitect(ure)?\b/, /\bdocker\b/, /\bscaffold\b/, /\bsystem design\b/, /\bfolder structure\b/]
  },
  {
    agent: 'terminal',
    patterns: [
      /\bterminal\b/, /\binstall\b/, /\bnpm\b/, /\bnpx\b/, /\bpip\b/, /\byarn\b/, /\bpnpm\b/,
      /\bcommand\b/, /\bexecute\b/, /\brun (the )?(script|server|app|build)\b/, /\bbuild the project\b/
    ]
  }
];

// A request to build a login/sign-up *screen* is UI work for the Coding agent, not an authentication-logic task
const AUTH_UI_RE = /\b(log ?in|sign ?up|sign ?in|registration)\s+(component|page|form|screen|button|modal|ui|layout|view)s?\b/;

/**
 * Asks a clarifying question when the request is too vague to route (e.g. "fix it", "do something")
 * and there is no open file to give it context. Returns the question text, or null when the request is clear.
 */
export function needsClarification(prompt, { activeFile = '', hasFiles = false } = {}) {
  const text = String(prompt || '').trim().toLowerCase().replace(/[.!?]+$/, '');
  if (!text) return 'Please type what you would like the agents to do, for example “Build a login page” or “Fix the error in app.js”.';
  const words = text.split(/\s+/);
  const vagueVerb = /^(fix|improve|change|update|help|do|make|debug|check|solve|repair|handle|finish|continue|try)$/;
  const vagueObject = /^(it|this|that|something|anything|everything|stuff|things?|me|please|now|again)$/;
  const isVague = words.length <= 3 && vagueVerb.test(words[0]) && words.slice(1).every(w => vagueObject.test(w));
  if (!isVague || activeFile) return null;
  return hasFiles
    ? 'Which file or issue do you mean? Open the file in the editor, or tell me its name (and paste the error message if there is one), and I will pick the right agent.'
    : 'Which file or issue do you mean? Your workspace is empty, so please describe what you want to build, for example “Build a to-do app with Node.js and Express”.';
}

export function classifyPrompt(prompt) {
  const lower = (prompt || '').toLowerCase();
  // An explicit "@agent" mention always wins, e.g. "@review check app.js"
  const mention = lower.match(/@(coding|debugging|debug|terminal|testing|test|review|documentation|docs|architect|auth|database|frontend)\b/);
  if (mention) {
    const alias = { debug: 'debugging', test: 'testing', docs: 'documentation' };
    return alias[mention[1]] || mention[1];
  }
  for (const rule of RULES) {
    if (has(lower, rule.patterns)) return rule.agent === 'auth' && AUTH_UI_RE.test(lower) ? 'coding' : rule.agent;
  }
  return 'coding';
}

/** True when the user wants the agent to change code, not just report on it. */
export function wantsCodeChanges(prompt) {
  const lower = (prompt || '').toLowerCase();
  return /\b(improve|refactor|fix|apply|rewrite|clean ?up|optimi[sz]e|update|change|enhance|make (it|the code) better|resolve|implement)\b/.test(lower);
}

/** Which document format the user asked for ('pdf' | 'docx' | null). */
export function requestedDocFormat(prompt) {
  const lower = (prompt || '').toLowerCase();
  if (/\b(word|docx|\.docx|ms word|microsoft word)\b/.test(lower)) return 'docx';
  if (/\b(pdf|\.pdf)\b/.test(lower)) return 'pdf';
  if (/\b(document|documentation|report)\b/.test(lower) && !/\breadme\b/.test(lower)) return 'pdf';
  return null;
}

export function isClaudeProvider(provider) {
  return (provider || '').toLowerCase().startsWith('claude');
}
