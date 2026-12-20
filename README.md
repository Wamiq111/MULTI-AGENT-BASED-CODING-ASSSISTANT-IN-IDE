# Multi Agent Based Coding Assistant in IDE

A browser IDE in which specialized AI agents build, debug, test, review and document code, with an interactive terminal that compiles and runs programs in many languages.

## Features

| Area | What it does |
|---|---|
| Agents | Coding, Debugging, Testing, Review, Documentation, Terminal, Architect, Auth, Database, UI & Design |
| Editor | Monaco editor, tabs, search, live web preview |
| Terminal | Interactive shell: type input into running programs, Ctrl+C to stop, history |
| Languages | C, C++, Python, JavaScript, TypeScript, Java, Go, Rust, C#, PHP, Ruby, Perl, Lua, R, Bash, Kotlin |
| Documents | `README.md` with any model; PDF / Word with Claude |
| Progress | Every file with created / modified times, plus a dated activity timeline |
| Keys | Shared server keys with a daily per-user quota, or bring your own key |
| Sign-in | Gmail accounts only (configurable) |

## Tech stack

Next.js 16, React 19, Monaco, xterm.js, LangChain (Groq, OpenAI, Anthropic, Google, DeepSeek), Supabase (auth and data), E2B cloud sandbox, pdf-lib, docx.

## Setup

```bash
npm install
npm run dev        # http://localhost:3000  (development: slower, compiles pages on demand)
npm run prod       # production build: much faster page loads, recommended for daily use
```

Create `.env.local`:

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase project (public) |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only: admin panel and session checks |
| `E2B_API_KEY` | Cloud sandbox for the interactive terminal and compilers |
| `GROQ_API_KEY`, `DEEPSEEK_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` | Optional shared model keys (server only) |
| `SHARED_QUOTA_DAILY_REQUESTS` | Agent requests per user per day on shared keys (default 30) |
| `NEXT_PUBLIC_ALLOWED_EMAIL_DOMAINS` | Sign-in domains (default `gmail.com,googlemail.com`) |
| `ALLOW_LOCAL_EXECUTION` | `true` to allow host command execution in production (not recommended) |

Never prefix a secret with `NEXT_PUBLIC_`: that publishes it to the browser.

Run `supabase_schema.sql` in the Supabase SQL editor. Its last section blocks non-Gmail sign-ups at the database level.

## API keys and quota

- **Shared quota:** requests without a personal key use the server's key and count against the user's daily limit.
- **Bring your own key:** added in the *API keys* dialog, stored in that browser for that account only, used only for that user's requests, with no shared limit.
- Counters are stored in `.workspaces/.shared-quota.json`. A multi-server deployment needs them moved to a database.

## Terminal

With `E2B_API_KEY` set, each project gets its own Linux sandbox with a real shell. Missing compilers are installed on first use. Without it, a local line-based terminal runs in `.workspaces/<project>` using the tools installed on the host; it is meant for development only.

## Running full-stack apps on localhost

Agents can build a full-stack app in any stack (Next.js, React/Vite, Node/Express, Flask, FastAPI, Django, static sites) and run it so you can open it in the browser.

- Ask an agent, e.g. *"Build a Next.js notes app with an API and run it"*. It writes the files, calls `start_dev_server`, fixes crashes from the logs, and replies with an **Open app** link (`http://localhost:4100`).
- Or press **Run app** in the terminal bar to start whatever the project contains. **Restart app** picks up new code, **Stop** ends it.
- Apps run on **this machine** (not in the cloud sandbox), on ports 4100–4999. Dependencies are installed automatically (`npm install` / `pip install -r requirements.txt`) and apps must read their port from the `PORT` environment variable. Two processes (frontend + backend) are supported.
- Requires Node.js (and Python for Python apps) on the machine that runs the IDE. Disabled in production unless `ALLOW_LOCAL_EXECUTION=true`.

## Security notes

- API routes verify the Supabase session; terminal, agent and database calls check project ownership; the admin API requires the admin role.
- The live preview route is public to anyone who knows a project ID. Hidden files such as `.env` are never served.
