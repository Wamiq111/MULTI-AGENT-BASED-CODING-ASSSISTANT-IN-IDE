import pg from 'pg';
import { writeEnvVariablesToWorkspace } from '../../../utils/workspaceManager.js';
import { getRequestUser, scopedProjectId, checkProjectAccess } from '../../../utils/serverAuth.js';

export async function POST(request) {
  try {
    const auth = await getRequestUser(request);
    if (auth.error) return Response.json({ error: auth.error }, { status: auth.status });
    const body = await request.json();
    if (body.projectId) {
      body.projectId = scopedProjectId(body.projectId, auth.user);
      const denied = await checkProjectAccess(body.projectId, auth.user, { demo: auth.demo });
      if (denied) return Response.json({ error: denied.error }, { status: denied.status });
    }
    const {
      action = 'test_connection',
      connectionType = 'supabase', // 'supabase' | 'postgres'
      projectId,
      supabaseUrl,
      supabaseKey,
      connectionString,
      table,
      limit = 50,
      offset = 0,
      sql = ''
    } = body;

    // ── 1. ACTION: test_connection ──────────────────────────────────────────
    if (action === 'test_connection') {
      const startTime = Date.now();

      // Test via Direct PostgreSQL URI
      if (connectionType === 'postgres' || (connectionString && !supabaseUrl)) {
        if (!connectionString || !connectionString.trim()) {
          return Response.json({ error: 'PostgreSQL connection string is required.' }, { status: 400 });
        }

        const client = new pg.Client({
          connectionString: connectionString.trim(),
          ssl: { rejectUnauthorized: false },
          connectionTimeoutMillis: 6000
        });

        try {
          await client.connect();
          const testRes = await client.query('SELECT version(), current_database(), current_user;');
          const tablesCountRes = await client.query(
            "SELECT count(*)::int as count FROM information_schema.tables WHERE table_schema = 'public';"
          );
          await client.end();

          const latency = Date.now() - startTime;
          const row = testRes.rows[0] || {};

          // Auto-sync .env in workspace
          if (projectId) {
            try {
              writeEnvVariablesToWorkspace(projectId, {
                DATABASE_URL: connectionString.trim(),
                POSTGRES_URL: connectionString.trim()
              });
            } catch (envErr) {
              console.warn('Failed to auto-write .env:', envErr);
            }
          }

          return Response.json({
            success: true,
            type: 'postgres',
            database: row.current_database,
            user: row.current_user,
            version: row.version?.split(' on ')[0] || 'PostgreSQL',
            tablesCount: tablesCountRes.rows[0]?.count || 0,
            latencyMs: latency,
            envSynced: Boolean(projectId)
          });
        } catch (err) {
          try { await client.end(); } catch {}
          return Response.json({
            error: `PostgreSQL connection failed: ${err.message || 'Unable to connect to database host.'}`
          }, { status: 400 });
        }
      }

      // Test via Supabase URL & Key
      if (!supabaseUrl || !supabaseUrl.trim()) {
        return Response.json({ error: 'Supabase Project URL is required.' }, { status: 400 });
      }
      if (!supabaseKey || !supabaseKey.trim()) {
        return Response.json({ error: 'Supabase API Key (Publishable, Anon, or Secret) is required.' }, { status: 400 });
      }

      let cleanUrl = supabaseUrl.trim().replace(/\/+$/, '');
      if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
        cleanUrl = `https://${cleanUrl}`;
      }
      const cleanKey = supabaseKey.trim();

      // 1. Verify project reachability and key authenticity via Supabase Auth API
      let authVerified = false;
      let authHealthData = null;
      try {
        const authRes = await fetch(`${cleanUrl}/auth/v1/health`, {
          headers: { apikey: cleanKey }
        });
        if (authRes.ok) {
          authVerified = true;
          authHealthData = await authRes.json().catch(() => ({}));
        } else if (authRes.status === 401) {
          const authErr = await authRes.json().catch(() => ({}));
          return Response.json({
            error: authErr.message ? `Supabase Authentication Error: ${authErr.message}` : 'Invalid Supabase API Key. Please verify the key from Supabase Dashboard > Settings > API.'
          }, { status: 400 });
        } else if (authRes.status === 404) {
          return Response.json({
            error: `Project URL not found (${cleanUrl}). Please verify your Supabase Project URL in Project Settings > API.`
          }, { status: 400 });
        }
      } catch (fetchErr) {
        return Response.json({
          error: `Cannot reach Supabase host at "${cleanUrl}". Ensure the URL is typed correctly and your Supabase project is active (not paused).`
        }, { status: 400 });
      }

      // 2. Probe PostgREST OpenAPI schema (for table introspection)
      let tableNames = [];
      let schemaIntrospected = false;
      let keyType = cleanKey.startsWith('sb_publishable_')
        ? 'publishable'
        : (cleanKey.startsWith('sb_secret_') ? 'secret' : 'jwt');

      try {
        const openApiRes = await fetch(`${cleanUrl}/rest/v1/?apikey=${cleanKey}`, {
          headers: {
            apikey: cleanKey,
            Authorization: `Bearer ${cleanKey}`,
            Accept: 'application/openapi+json, application/json'
          }
        });

        if (openApiRes.ok) {
          const openApiData = await openApiRes.json().catch(() => ({}));
          tableNames = Object.keys(openApiData.definitions || {});
          schemaIntrospected = true;
          if (keyType === 'jwt') keyType = 'service_role';
        } else {
          const errData = await openApiRes.json().catch(() => ({}));
          if (errData.message && errData.message.includes('Secret API key required')) {
            keyType = 'publishable';
          }
        }
      } catch (err) {
        // PostgREST probe failed, but auth passed
      }

      if (!authVerified && !schemaIntrospected) {
        return Response.json({
          error: 'Unable to connect to Supabase. Please verify both your Project URL and API Key.'
        }, { status: 400 });
      }

      const latency = Date.now() - startTime;

      // Auto-sync .env in workspace
      if (projectId) {
        try {
          writeEnvVariablesToWorkspace(projectId, {
            SUPABASE_URL: cleanUrl,
            VITE_SUPABASE_URL: cleanUrl,
            NEXT_PUBLIC_SUPABASE_URL: cleanUrl,
            SUPABASE_ANON_KEY: cleanKey,
            SUPABASE_KEY: cleanKey,
            VITE_SUPABASE_ANON_KEY: cleanKey,
            NEXT_PUBLIC_SUPABASE_ANON_KEY: cleanKey,
            ...(connectionString ? { DATABASE_URL: connectionString.trim() } : {})
          });
        } catch (envErr) {
          console.warn('Failed to auto-write .env:', envErr);
        }
      }

      return Response.json({
        success: true,
        type: 'supabase',
        keyType,
        url: cleanUrl,
        tablesCount: tableNames.length,
        latencyMs: latency,
        version: authHealthData?.version ? `GoTrue ${authHealthData.version}` : 'PostgREST',
        schemaIntrospected,
        envSynced: Boolean(projectId),
        note: !schemaIntrospected && keyType === 'publishable'
          ? 'Connected with Supabase Publishable Key. To auto-inspect all table definitions and run raw SQL, you can also provide your Secret Key (sb_secret_...) or PostgreSQL URI.'
          : undefined
      });
    }

    // ── 2. ACTION: get_schema ───────────────────────────────────────────────
    if (action === 'get_schema') {
      // Direct Postgres Schema Query
      if (connectionType === 'postgres' || (connectionString && !supabaseUrl)) {
        if (!connectionString) {
          return Response.json({ error: 'PostgreSQL connection string is required.' }, { status: 400 });
        }

        const client = new pg.Client({
          connectionString: connectionString.trim(),
          ssl: { rejectUnauthorized: false },
          connectionTimeoutMillis: 8000
        });

        try {
          await client.connect();

          // Get columns and primary keys
          const colsRes = await client.query(`
            SELECT 
              c.table_name,
              c.column_name,
              c.data_type,
              c.is_nullable,
              c.column_default,
              COALESCE(pk.is_pk, false) as is_primary
            FROM information_schema.columns c
            LEFT JOIN (
              SELECT ku.table_name, ku.column_name, true as is_pk
              FROM information_schema.table_constraints tc
              JOIN information_schema.key_column_usage ku
                ON tc.constraint_name = ku.constraint_name
               AND tc.table_schema = ku.table_schema
              WHERE tc.constraint_type = 'PRIMARY KEY'
                AND tc.table_schema = 'public'
            ) pk ON pk.table_name = c.table_name AND pk.column_name = c.column_name
            WHERE c.table_schema = 'public'
            ORDER BY c.table_name, c.ordinal_position;
          `);

          // Get approximate row counts
          const countsRes = await client.query(`
            SELECT relname as table_name, n_live_tup as row_count
            FROM pg_stat_user_tables;
          `);

          await client.end();

          const countMap = {};
          countsRes.rows.forEach(r => { countMap[r.table_name] = parseInt(r.row_count, 10) || 0; });

          const tablesMap = {};
          colsRes.rows.forEach(r => {
            if (!tablesMap[r.table_name]) {
              tablesMap[r.table_name] = {
                name: r.table_name,
                rowCount: countMap[r.table_name] ?? null,
                columns: []
              };
            }
            tablesMap[r.table_name].columns.push({
              name: r.column_name,
              type: r.data_type,
              nullable: r.is_nullable === 'YES',
              default: r.column_default,
              isPrimary: Boolean(r.is_primary)
            });
          });

          return Response.json({
            success: true,
            tables: Object.values(tablesMap)
          });
        } catch (err) {
          try { await client.end(); } catch {}
          return Response.json({ error: `Failed to fetch schema: ${err.message}` }, { status: 500 });
        }
      }

      // Supabase REST OpenAPI Schema Query
      if (!supabaseUrl || !supabaseKey) {
        return Response.json({ error: 'Supabase credentials are required.' }, { status: 400 });
      }

      let cleanUrl = supabaseUrl.trim().replace(/\/+$/, '');
      if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
        cleanUrl = `https://${cleanUrl}`;
      }
      const cleanKey = supabaseKey.trim();

      try {
        const openApiRes = await fetch(`${cleanUrl}/rest/v1/?apikey=${cleanKey}`, {
          headers: {
            apikey: cleanKey,
            Authorization: `Bearer ${cleanKey}`,
            Accept: 'application/openapi+json, application/json'
          }
        });

        if (openApiRes.ok) {
          const openApiData = await openApiRes.json();
          const definitions = openApiData.definitions || {};

          const tables = Object.entries(definitions).map(([tableName, def]) => {
            const properties = def.properties || {};
            const required = def.required || [];

            const columns = Object.entries(properties).map(([colName, prop]) => {
              const isPrimary = prop.description?.toLowerCase().includes('primary key') || colName === 'id';
              return {
                name: colName,
                type: prop.format || prop.type || 'text',
                nullable: !required.includes(colName),
                default: prop.default || null,
                isPrimary
              };
            });

            return {
              name: tableName,
              rowCount: null,
              columns
            };
          });

          return Response.json({
            success: true,
            tables
          });
        }

        // If OpenAPI returns 401 (e.g. publishable key used where secret key is required for full schema)
        const errJson = await openApiRes.json().catch(() => ({}));
        if (openApiRes.status === 401 || (errJson.message && errJson.message.includes('Secret API key required'))) {
          // Probe Auth API to confirm connection is valid
          const authRes = await fetch(`${cleanUrl}/auth/v1/health`, { headers: { apikey: cleanKey } });
          if (authRes.ok) {
            return Response.json({
              success: true,
              tables: [],
              keyType: 'publishable',
              requiresSecretKeyForSchema: true,
              note: 'Connected with Publishable Key. Supabase restricts automated OpenAPI schema introspection to Secret Keys. You can query any existing table directly, or use your Secret Key / PostgreSQL URI for full schema introspection.'
            });
          }
        }

        return Response.json({ error: errJson.message || 'Failed to retrieve Supabase schema definition.' }, { status: openApiRes.status });
      } catch (err) {
        return Response.json({ error: `Failed to fetch schema: ${err.message}` }, { status: 500 });
      }
    }

    // ── 3. ACTION: query_table ──────────────────────────────────────────────
    if (action === 'query_table') {
      if (!table || !table.trim()) {
        return Response.json({ error: 'Table name is required.' }, { status: 400 });
      }

      const sanitizedTable = table.trim();
      const numLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
      const numOffset = Math.max(parseInt(offset, 10) || 0, 0);
      const startTime = Date.now();

      // Direct Postgres Query
      if (connectionType === 'postgres' || (connectionString && !supabaseUrl)) {
        if (!connectionString) {
          return Response.json({ error: 'PostgreSQL connection string is required.' }, { status: 400 });
        }

        const client = new pg.Client({
          connectionString: connectionString.trim(),
          ssl: { rejectUnauthorized: false },
          connectionTimeoutMillis: 8000
        });

        try {
          await client.connect();
          // Safe identifier quotes
          const dataRes = await client.query(
            `SELECT * FROM "${sanitizedTable.replace(/"/g, '""')}" LIMIT $1 OFFSET $2;`,
            [numLimit, numOffset]
          );
          const countRes = await client.query(
            `SELECT count(*)::int as count FROM "${sanitizedTable.replace(/"/g, '""')}";`
          );
          await client.end();

          const latency = Date.now() - startTime;
          const rows = dataRes.rows || [];
          const columns = dataRes.fields.map(f => f.name);

          return Response.json({
            success: true,
            table: sanitizedTable,
            columns,
            rows,
            totalCount: countRes.rows[0]?.count || rows.length,
            limit: numLimit,
            offset: numOffset,
            latencyMs: latency
          });
        } catch (err) {
          try { await client.end(); } catch {}
          return Response.json({ error: `Query failed: ${err.message}` }, { status: 500 });
        }
      }

      // Supabase REST Query
      if (!supabaseUrl || !supabaseKey) {
        return Response.json({ error: 'Supabase credentials are required.' }, { status: 400 });
      }

      const cleanUrl = supabaseUrl.trim().replace(/\/+$/, '');
      const cleanKey = supabaseKey.trim();

      const rangeEnd = numOffset + numLimit - 1;
      const queryRes = await fetch(
        `${cleanUrl}/rest/v1/${encodeURIComponent(sanitizedTable)}?select=*`,
        {
          headers: {
            apikey: cleanKey,
            Authorization: `Bearer ${cleanKey}`,
            Range: `${numOffset}-${rangeEnd}`,
            Prefer: 'count=exact'
          }
        }
      );

      const latency = Date.now() - startTime;

      if (!queryRes.ok) {
        const errJson = await queryRes.json().catch(() => ({}));
        return Response.json({
          error: errJson.message || `Failed to query table "${sanitizedTable}". Check Row Level Security (RLS) policies.`
        }, { status: queryRes.status });
      }

      const rows = await queryRes.json();
      const contentRange = queryRes.headers.get('content-range') || '';
      let totalCount = rows.length;
      if (contentRange.includes('/')) {
        const parsedTotal = parseInt(contentRange.split('/')[1], 10);
        if (!isNaN(parsedTotal)) totalCount = parsedTotal;
      }

      const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

      return Response.json({
        success: true,
        table: sanitizedTable,
        columns,
        rows,
        totalCount,
        limit: numLimit,
        offset: numOffset,
        latencyMs: latency
      });
    }

    // ── 4. ACTION: execute_sql ──────────────────────────────────────────────
    if (action === 'execute_sql') {
      if (!sql || !sql.trim()) {
        return Response.json({ error: 'SQL query cannot be empty.' }, { status: 400 });
      }

      const trimmedSql = sql.trim();
      const startTime = Date.now();

      // If connectionString is provided: Direct execution with 5-second timeout
      if (connectionString && connectionString.trim()) {
        const client = new pg.Client({
          connectionString: connectionString.trim(),
          ssl: { rejectUnauthorized: false },
          statement_timeout: 5000
        });

        try {
          await client.connect();
          const queryRes = await client.query(trimmedSql);
          await client.end();

          const latency = Date.now() - startTime;
          const rows = Array.isArray(queryRes) ? (queryRes[queryRes.length - 1]?.rows || []) : (queryRes.rows || []);
          const fields = Array.isArray(queryRes) ? (queryRes[queryRes.length - 1]?.fields || []) : (queryRes.fields || []);
          const rowCount = Array.isArray(queryRes) ? (queryRes[queryRes.length - 1]?.rowCount ?? rows.length) : (queryRes.rowCount ?? rows.length);
          const columns = fields.map(f => f.name);

          return Response.json({
            success: true,
            columns,
            rows: rows.slice(0, 100),
            rowCount,
            latencyMs: latency
          });
        } catch (err) {
          try { await client.end(); } catch {}
          return Response.json({ error: `SQL execution error: ${err.message}` }, { status: 400 });
        }
      }

      // If only Supabase URL & Key provided:
      // Check if query is a simple SELECT that can be routed to Supabase REST
      const selectMatch = trimmedSql.match(/^SELECT\s+(.+?)\s+FROM\s+([a-zA-Z0-9_.-]+)(\s+LIMIT\s+(\d+))?/i);
      if (selectMatch && supabaseUrl && supabaseKey) {
        const tableName = selectMatch[2];
        const requestedLimit = selectMatch[4] ? parseInt(selectMatch[4], 10) : 50;

        const cleanUrl = supabaseUrl.trim().replace(/\/+$/, '');
        const cleanKey = supabaseKey.trim();

        const restRes = await fetch(
          `${cleanUrl}/rest/v1/${encodeURIComponent(tableName)}?select=*`,
          {
            headers: {
              apikey: cleanKey,
              Authorization: `Bearer ${cleanKey}`,
              Range: `0-${Math.min(requestedLimit, 100) - 1}`,
              Prefer: 'count=exact'
            }
          }
        );

        const latency = Date.now() - startTime;

        if (restRes.ok) {
          const rows = await restRes.json();
          const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
          return Response.json({
            success: true,
            columns,
            rows,
            rowCount: rows.length,
            latencyMs: latency
          });
        }
      }

      return Response.json({
        error: 'To run arbitrary DDL SQL (CREATE, DROP, ALTER), please supply the PostgreSQL Connection String from your Supabase Project Settings (Database -> Connection String).'
      }, { status: 400 });
    }

    return Response.json({ error: `Unsupported action "${action}".` }, { status: 400 });

  } catch (error) {
    console.error('Database API error:', error);
    return Response.json({
      error: error.message || 'Internal database service error.'
    }, { status: 500 });
  }
}
