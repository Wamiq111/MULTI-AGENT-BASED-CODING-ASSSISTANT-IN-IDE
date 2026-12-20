# LangChain Multi-Agent Orchestration Layer

The Orchestration Layer serves as the intelligent coordinator and execution engine for the Multi-Agent system. Instead of relying on a single monolithic prompt, the architecture separates concerns into specialized agents equipped with both filesystem tools and real terminal execution tools.

## How it Works

When a user submits a prompt, the flow is as follows:

1. **The Router**: The master orchestrator receives the prompt and uses fast deterministic classification to map the request to the most suitable domain expert:
   - `coding`: Full-stack engineering, backend servers, frontend UI, APIs, and end-to-end implementation.
   - `debugging`: Autonomous error diagnostics, terminal stack trace analysis, and bug fixing with verification.
   - `terminal`: Dedicated terminal & DevOps execution, build scripts, migrations, and environment diagnostics.
   - `testing`: Writing test suites (vitest/jest), installing test runners, running tests on terminal, and fixing test failures.
   - `architect`: Full-stack system design, scaffolding directory structures, package.json configurations, and schemas.
   - `review`: Code quality, security vulnerability audits, and complexity analysis.
   - `documentation`: Generating and updating production-grade README.md files with full tech stack breakdowns.

2. **The Execution Loop**: The specialized agent executes in an iterative loop (up to 10 multi-step iterations) equipped with tools:
   - **Filesystem Tools**: `read_file`, `write_file`, `create_file`, `list_files`.
   - **Terminal & Full-Stack Tools**:
     - `execute_terminal_command`: Runs shell commands (e.g., `npm install`, `node server.js`, `npm test`, `git status`) directly in the project workspace, returning stdout, stderr, and exit codes.
     - `install_package`: Installs npm or Python packages, updating `package.json` and capturing installation logs.
     - `read_terminal_logs`: Inspects recent terminal history, stdout/stderr, and stack traces to understand runtime errors.
     - `run_and_verify`: Executes entry files or test commands to verify that code compiles cleanly and has zero errors.

3. **Autonomous Bug-Fixing Loop**:
   - The agent executes a command or test.
   - If an error occurs (Exit code != 0), the agent reads the exact stderr and stack trace via terminal logs.
   - It pinpoints the offending file and line numbers, updates the code with `write_file`, and re-runs on terminal to confirm the fix works.

4. **IDE & Terminal Synchronization**:
   - Commands executed by agents stream in real-time into the IDE's interactive Terminal window.
   - Any files created or modified by packages or scripts (e.g., `package.json`, generated assets) automatically synchronize back to the IDE's virtual filesystem.
