# IDE Coding Assistant: Tech Stack & Architecture Overview

This document provides a comprehensive breakdown of the technologies powering the AI Coding Assistant IDE, as well as an explanation of agent security and conflict resolution mechanisms.

## 1. Technology Stack

### Frontend & Core Framework
- **Next.js (App/Pages Router based on setup):** The primary React framework handling both the frontend UI and server-side operations. Provides secure API routing and SSR capabilities.
- **React (v19):** Powers the modular component architecture (e.g., `AgentPanel`, `SettingsModal`, `EditorPanel`, `FileExplorer`).
- **Monaco Editor (`@monaco-editor/react`):** Embedded, advanced code editor providing VS Code-like syntax highlighting, intellisense, and theming.
- **Lucide React:** Used for consistent, lightweight SVG iconography across the IDE interface.
- **Vanilla CSS / Inline Styling:** Custom CSS is heavily favored to provide dynamic glassmorphic elements, glow effects, and complex layout orchestration tailored for an IDE environment.

### Backend & Database
- **Supabase (`@supabase/supabase-js`):** Used as the primary backend-as-a-service. Handles user state serialization, persistent storage configuration, and potential auth/data connections for cloud sync.

### Artificial Intelligence & Orchestration
- **LangChain Core (`@langchain/core`):** The underlying framework unifying API interactions, tools, and message chains.
- **LangGraph (`@langchain/langgraph`):** Orchestrates the stateful execution of the agents using `createReactAgent` to manage multi-step reasoning and tool-calling loops.
- **Zod:** Enforces strict typescript-like schema validation for API outputs, ensuring the Master Orchestrator reliably returns valid enums (e.g., routing decisions).
- **Multi-LLM Integrations:**
  - `@langchain/groq`: Uses Llama-3 (versatile/fast) for real-time inference.
  - `@langchain/mistralai`: Uses Mistral Large as a core powerhouse for structured output and complex logic.
  - `@langchain/deepseek`: Leverages Deepseek Coder for highly specialized code-generation capabilities.

---

## 2. Agent Security Management

Security is an integral part of how the active intelligence operates within the user's workspace. It is managed across several layers:

### A. Workspace Isolation & Sandboxed Terminal Perimeter
Agents operate within dedicated, project-isolated workspace directories (`.workspaces/<projectId>`). They have access to full-stack development tools:
1. `list_files`, `read_file`, `create_file`, `write_file`
2. `execute_terminal_command`: Executes terminal commands within the project's sandboxed directory with automated timeouts.
3. `install_package`: Installs dependencies (`npm` / `pip`) and synchronizes package configurations.
4. `read_terminal_logs`: Analyzes stdout/stderr logs and runtime stack traces.
5. `run_and_verify`: Executes entry scripts or test runners to confirm clean compilations (Exit 0).
Path traversal outside the project directory is prevented via strict directory resolution.

### B. Credential Locality & Delegation
API keys (Groq, Mistral, Deepseek) are dynamically securely fetched either from the user's encrypted `localStorage` (via the `SettingsModal`) or securely injected via Next.js backend `.env.local` variables (`process.env.NEXT_PUBLIC_*`). This ensures no sensitive keys are hard-coded into the orchestration logic.

### C. System Prompt Guardrails
Each agent mode (Coding, Review, Testing) is rigidly containerized using `SystemMessage` directives. They are strictly told how to behave, what output formatting is allowed (e.g., forbidding markdown injection during tool execution), and boundaries on their autonomy.

---

## 3. Agent Conflict Management

Because the system supports multiple distinct personas (Master Orchestrator, Architect, Coding, Testing, Debugging), conflict management is crucial. 

### A. Sequential Task Delegation (No Race Conditions)
Agents do not run asynchronously alongside each other targeting the same objective. We use a **Hub-and-Spoke Orchestration Model**:
1. The **Master Orchestrator** is the only agent that receives the raw user prompt.
2. It uses `withStructuredOutput` and Zod to classify the intent definitively.
3. Once classified, the Master Orchestrator terminates its logic loop and spins up the **Specialized Agent**.
4. The specialized agent executes synchronously. It has a monopoly over the workspace tools during its turn.

### B. Deterministic State Progression (LangGraph)
By leveraging LangGraph's state mechanics (`createReactAgent`), the agent execution isn't a chaotic loop of API calls. It follows a strict step-by-step DAG (Directed Acyclic Graph):
* `Think -> Tool Call -> Tool Result -> Think -> Output`
If an agent modifies a file using `write_file` and realizes a conflict occurred or it needs to read the file again, it must explicitly call `read_file` as its next discrete step, ensuring the LLM is always structurally aware of the exact current state of the file before continuing.

### C. Autonomous Multi-File Engine & Library Management
The system empowers agents to develop complete, multi-file web applications autonomously:
1. **Mandatory Modular File Separation**: The Coding Agent creates separate, dedicated files for each component, page, style, and script (e.g. `/index.html` portal, `/tools/*.html` tool pages, `/css/styles.css` shared design system, `/js/tools/*.js` modular logic, `/server.js` backend).
2. **Autonomous Library Installation**: When third-party packages are required (e.g. Express, Cors, Dotenv, Chart.js, Flask, Pytest), the agent autonomously executes `install_package` without requiring user permission, managing both `npm` and `py -m pip` dependencies.
3. **Recursive Directory Tree Construction**: Virtual and disk workspace managers automatically detect nested paths (e.g. `/tools/...`), scaffold directory hierarchy nodes, and register them in the File Explorer tree.

---

## 4. Live Multi-Page Preview & Terminal Diagnostic System

### A. HTTP Workspace Preview Server (`/api/preview/[...slug]`)
Rather than relying on static inline iframe `srcDoc` (which breaks relative links), the IDE features a real dynamic HTTP preview route:
- Serves workspace files directly from `.workspaces/<projectId>` with correct MIME types (`text/html`, `text/css`, `application/javascript`, images).
- Resolves cross-page relative navigation (`<a href="tools/calculator.html">`), allowing full multi-page websites to be tested directly within the IDE.
- Injects a live console log bridge and error forwarding mechanism back to the IDE terminal.
- Dispatches `preview_navigated` events so the browser address bar in the IDE stays synchronized with in-preview navigation.
- Hot-reloads in real time (debounced 450ms) as files are edited in Monaco Editor or created by AI agents.

### B. Terminal & Diagnostic Log Inspector
- Integrated terminal with top drag resize (130px - 650px).
- Full-screen Diagnostic Log Inspector modal featuring category filtering (`All`, `Commands $`, `Errors & Bugs`, `AI Agent Actions`), live search, and one-click log export.
- Instant "Fix Bug with AI Debugger" button that hands terminal error stack traces directly to the Autonomous Debugging Agent for automated resolution.
