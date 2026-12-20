# Security and SQL Injection Guidelines

## What is a SQL Injection (SQLi) Attack?
SQL Injection is a cybersecurity vulnerability that occurs when an application improperly sanitizes user input before inserting it into a database query. A malicious user can input crafted SQL statements (like `'; DROP TABLE users; --`), which trick the application into executing unintended commands. 
This can lead to unauthorized data access, modification, deletion, or even full database compromise.

## How to Protect Our System (Supabase Architecture)

Since we are using **Supabase** via the JavaScript client (`@supabase/supabase-js`), we are well protected against traditional SQL injection. Here are the core principles behind our security:

### 1. Parameterized Queries (PostgREST)
When using the Supabase client (e.g., `supabase.from('users').select('*').eq('id', userInput)`), the request goes through the PostgREST API. PostgREST handles the input by turning it into a **parameterized statement** in PostgreSQL. User input is strictly treated as data (values) and never parsed as executable SQL code. This fundamentally neutralizes injection attacks via the API.

### 2. Row Level Security (RLS)
As a defense-in-depth measure, PostgreSQL's Row Level Security (RLS) guarantees that even if an attacker attempts to send direct REST queries, they can only access rows they are explicitly permitted to see. 
- **Rule:** Always enable RLS on every table.
- **Rule:** Write strict policies utilizing `auth.uid()` to ensure users can only read, update, or delete their own data.

### 3. Avoiding Raw SQL Concatenation
If you ever create edge functions or use a direct database connection pool (e.g., in a standalone Node backend):
- **NEVER** use string concatenation for SQL queries (e.g., `query = "SELECT * FROM users WHERE email = '" + email + "'"`).
- **ALWAYS** use prepared statements provided by the database driver (e.g., `db.query('SELECT * FROM users WHERE email = $1', [email])`).

## Protecting LLMs from Prompt & SQL Injection

When Large Language Models (LLMs) interact with a database (e.g., natural language to SQL translation), a novel attack vector emerges where malicious prompts trick the AI into generating harmful SQL commands.

To secure LLMs:

1. **Principle of Least Privilege:**
   The database credentials provided to the LLM agent should have strictly constrained permissions. Create a dedicated read-only database role, or a role that can only access specific non-sensitive views, rather than granting full admin access.

2. **Never Execute LLM-Generated SQL Automatically:**
   If the application translates user prompts to SQL using an LLM, **do not execute the resulting query immediately**. 
   - Option A: Require human-in-the-loop review before execution.
   - Option B: Use the LLM to generate API calls or parameterized query structures instead of raw SQL strings.

3. **Input Sanitization and Prompt Fencing:**
   Provide strict instructions within the system prompt telling the LLM to reject any requests targeting system tables, drops, updates, or sensitive data. While LLMs are non-deterministic, strong systemic prompt constraints make attacks much harder.

4. **Rate Limiting and Query Timeouts:**
   An attacker might try to generate extremely complex malicious queries to cause a Denial of Service (DoS). Setting strict query timeouts and API rate limits protects the database's availability.
