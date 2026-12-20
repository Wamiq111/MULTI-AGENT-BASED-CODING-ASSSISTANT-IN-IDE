'use client';
import React, { useState, useEffect } from 'react';
import {
  Database,
  RefreshCw,
  Table,
  Key,
  Columns,
  Play,
  Copy,
  Check,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  Search,
  Filter,
  Download,
  AlertCircle,
  FileCode,
  Settings,
  X,
  Plus
} from 'lucide-react';
import { authFetch } from '../utils/clientAuth';

export default function DatabasePanel({ user, currentProject }) {
  // Connection State
  const [connectionType, setConnectionType] = useState('supabase'); // 'supabase' | 'postgres'
  const [supabaseUrl, setSupabaseUrl] = useState('');
  const [supabaseKey, setSupabaseKey] = useState('');
  const [connectionString, setConnectionString] = useState('');
  const [showConfigModal, setShowConfigModal] = useState(false);

  // Status State
  const [connected, setConnected] = useState(false);
  const [connectionInfo, setConnectionInfo] = useState(null);
  const [testing, setTesting] = useState(false);
  const [configError, setConfigError] = useState(null);

  // Schema & Data State
  const [activeTab, setActiveTab] = useState('tables'); // 'tables' | 'sql' | 'data'
  const [tables, setTables] = useState([]);
  const [loadingSchema, setLoadingSchema] = useState(false);
  const [searchFilter, setSearchFilter] = useState('');
  const [expandedTables, setExpandedTables] = useState({});
  const [customTableName, setCustomTableName] = useState('');

  // Active Table Data Viewer
  const [activeTable, setActiveTable] = useState(null);
  const [tableData, setTableData] = useState(null);
  const [loadingTableData, setLoadingTableData] = useState(false);
  const [tableOffset, setTableOffset] = useState(0);
  const tableLimit = 50;

  // SQL Runner State
  const [sqlQuery, setSqlQuery] = useState('SELECT * FROM users LIMIT 10;');
  const [runningSql, setRunningSql] = useState(false);
  const [sqlResult, setSqlResult] = useState(null);
  const [sqlError, setSqlError] = useState(null);

  // UI helpers
  const [, setCopiedText] = useState('');

  // ── Load Saved Credentials on Mount ───────────────────────────────────────
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const userKeyPrefix = user?.id ? `_${user.id}` : '';
    const savedType = localStorage.getItem(`db_conn_type${userKeyPrefix}`) || 'supabase';
    const savedUrl = localStorage.getItem(`supabase_byod_url${userKeyPrefix}`) || localStorage.getItem('supabase_url') || '';
    const savedKey = localStorage.getItem(`supabase_byod_key${userKeyPrefix}`) || localStorage.getItem('supabase_anon_key') || '';
    const savedConnStr = localStorage.getItem(`postgres_byod_uri${userKeyPrefix}`) || '';

    setConnectionType(savedType);
    setSupabaseUrl(savedUrl);
    setSupabaseKey(savedKey);
    setConnectionString(savedConnStr);

    if (savedUrl && savedKey) {
      handleTestConnection({
        url: savedUrl,
        key: savedKey,
        type: savedType,
        connStr: savedConnStr,
        autoLoadSchema: true
      });
    }
    // Mount / user change only: the saved connection is tested once, not on every handler change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // ── Test & Save Connection ────────────────────────────────────────────────
  const handleTestConnection = async ({ url, key, type, connStr, autoLoadSchema = false }) => {
    const targetType = type || connectionType;
    const targetUrl = url !== undefined ? url : supabaseUrl;
    const targetKey = key !== undefined ? key : supabaseKey;
    const targetConnStr = connStr !== undefined ? connStr : connectionString;

    setTesting(true);
    setConfigError(null);

    try {
      const res = await authFetch('/api/database', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_connection',
          projectId: currentProject?.id || 'default',
          connectionType: targetType,
          supabaseUrl: targetUrl,
          supabaseKey: targetKey,
          connectionString: targetConnStr
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Connection failed.');
      }

      setConnected(true);
      setConnectionInfo(data);
      if (data.url) setSupabaseUrl(data.url);

      // Save to localStorage permanently
      const userKeyPrefix = user?.id ? `_${user.id}` : '';
      localStorage.setItem(`db_conn_type${userKeyPrefix}`, targetType);
      if (data.url || targetUrl) localStorage.setItem(`supabase_byod_url${userKeyPrefix}`, data.url || targetUrl);
      if (targetKey) localStorage.setItem(`supabase_byod_key${userKeyPrefix}`, targetKey);
      if (targetConnStr) localStorage.setItem(`postgres_byod_uri${userKeyPrefix}`, targetConnStr);

      // Notify file explorer that .env was generated
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('workspace_files_updated'));
      }

      if (autoLoadSchema) {
        fetchSchema(data.url || targetUrl, targetKey, targetType, targetConnStr);
      }

      return true;
    } catch (err) {
      setConnected(false);
      setConfigError(err.message || 'Unable to connect to database.');
      return false;
    } finally {
      setTesting(false);
    }
  };

  // ── Fetch Schema (Tables and Columns) ─────────────────────────────────────
  const fetchSchema = async (url = supabaseUrl, key = supabaseKey, type = connectionType, connStr = connectionString) => {
    setLoadingSchema(true);
    try {
      const res = await authFetch('/api/database', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'get_schema',
          connectionType: type,
          supabaseUrl: url,
          supabaseKey: key,
          connectionString: connStr
        })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setTables(data.tables || []);
        // Auto-expand first 3 tables
        const initialExpanded = {};
        (data.tables || []).slice(0, 3).forEach(t => { initialExpanded[t.name] = true; });
        setExpandedTables(initialExpanded);
      }
    } catch (err) {
      console.error('Error fetching schema:', err);
    } finally {
      setLoadingSchema(false);
    }
  };

  // ── View Table Data ───────────────────────────────────────────────────────
  const handleSelectTable = async (tableName, offset = 0) => {
    setActiveTable(tableName);
    setActiveTab('data');
    setLoadingTableData(true);
    setTableOffset(offset);

    try {
      const res = await authFetch('/api/database', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'query_table',
          connectionType,
          supabaseUrl,
          supabaseKey,
          connectionString,
          table: tableName,
          limit: tableLimit,
          offset
        })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setTableData(data);
      } else {
        setTableData({ error: data.error || 'Failed to load table data' });
      }
    } catch (err) {
      setTableData({ error: err.message });
    } finally {
      setLoadingTableData(false);
    }
  };

  // ── Execute SQL Query ─────────────────────────────────────────────────────
  const handleRunSql = async () => {
    if (!sqlQuery.trim()) return;

    setRunningSql(true);
    setSqlError(null);
    setSqlResult(null);

    try {
      const res = await authFetch('/api/database', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'execute_sql',
          connectionType,
          supabaseUrl,
          supabaseKey,
          connectionString,
          sql: sqlQuery.trim()
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'SQL query execution failed.');
      }

      setSqlResult(data);
    } catch (err) {
      setSqlError(err.message || 'Execution error.');
    } finally {
      setRunningSql(false);
    }
  };

  // ── Helper: Copy to Clipboard ─────────────────────────────────────────────
  const handleCopy = (text, label) => {
    navigator.clipboard.writeText(text);
    setCopiedText(label);
    setTimeout(() => setCopiedText(''), 2000);
  };

  // ── Helper: Export Data as JSON ───────────────────────────────────────────
  const handleExportJSON = (rows, name) => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(rows, null, 2));
    const dlAnchor = document.createElement('a');
    dlAnchor.setAttribute('href', dataStr);
    dlAnchor.setAttribute('download', `${name}_export_${Date.now()}.json`);
    dlAnchor.click();
  };

  // ── Filtered Tables ───────────────────────────────────────────────────────
  const filteredTables = tables.filter(t =>
    t.name.toLowerCase().includes(searchFilter.toLowerCase())
  );

  return (
    <div style={styles.panel}>
      {/* ── 1. Top Panel Header ─────────────────────────────────────────── */}
      <div style={styles.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={styles.supabaseBadge}>
            <svg height="15" width="15" viewBox="0 0 24 24" fill="none">
              <path
                d="M13.43 2.12a1 1 0 0 0-1.63.78v8.6h8.84a1 1 0 0 0 .84-1.54L13.43 2.12z"
                fill="#3ecf8e"
              />
              <path
                d="M10.57 21.88a1 1 0 0 0 1.63-.78v-8.6H3.36a1 1 0 0 0-.84 1.54l8.05 7.84z"
                fill="#3ecf8e"
                opacity="0.8"
              />
            </svg>
          </div>
          <div>
            <div style={styles.panelTitle}>Supabase DB</div>
            <div style={styles.connStatus}>
              {connected ? (
                <span style={{ color: '#3ecf8e', display: 'flex', alignItems: 'center', gap: 4 }}>
                  <span style={styles.statusDotGreen} />
                  Connected ({connectionInfo?.latencyMs}ms)
                </span>
              ) : (
                <span style={{ color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 4 }}>
                  <span style={styles.statusDotGrey} />
                  Not Connected
                </span>
              )}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {connected && (
            <button
              onClick={() => fetchSchema()}
              style={styles.iconBtn}
              title="Refresh Schema"
              disabled={loadingSchema}
            >
              <RefreshCw size={13} className={loadingSchema ? 'animate-spin' : ''} />
            </button>
          )}
          <button
            onClick={() => setShowConfigModal(true)}
            style={styles.configBtn}
            title="Configure Database Connection"
          >
            <Settings size={13} />
            <span>{connected ? 'Config' : 'Connect'}</span>
          </button>
        </div>
      </div>

      {/* ── 2. Navigation Tabs (Tables | SQL | Data) ──────────────────────── */}
      <div style={styles.tabBar}>
        <button
          onClick={() => setActiveTab('tables')}
          style={{ ...styles.tabBtn, ...(activeTab === 'tables' ? styles.tabBtnActive : {}) }}
        >
          <Table size={13} />
          <span>Tables ({tables.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('sql')}
          style={{ ...styles.tabBtn, ...(activeTab === 'sql' ? styles.tabBtnActive : {}) }}
        >
          <Play size={13} />
          <span>SQL Query</span>
        </button>

        {activeTable && (
          <button
            onClick={() => setActiveTab('data')}
            style={{ ...styles.tabBtn, ...(activeTab === 'data' ? styles.tabBtnActive : {}) }}
          >
            <Columns size={13} />
            <span>{activeTable}</span>
          </button>
        )}
      </div>

      {/* ── 3. Tab Content: Schema & Tables ─────────────────────────────── */}
      {activeTab === 'tables' && (
        <div style={styles.tabContent}>
          {!connected ? (
            <div style={styles.emptyState}>
              <div style={styles.emptyIconCircle}>
                <Database size={24} color="#3ecf8e" />
              </div>
              <h4 style={{ margin: '0 0 6px', fontSize: '0.9rem', color: 'var(--text-primary)', fontWeight: 600 }}>
                Connect to Supabase
              </h4>
              <p style={{ margin: '0 0 16px', fontSize: '0.76rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                Explore live tables, view rows, and run SQL directly in the IDE.
              </p>
              <button
                onClick={() => setShowConfigModal(true)}
                style={styles.primaryBtn}
              >
                <span>Connect Database</span>
              </button>
            </div>
          ) : (
            <>
              {/* Search filter */}
              <div style={styles.searchBox}>
                <Search size={13} color="var(--text-muted)" />
                <input
                  type="text"
                  placeholder="Filter tables..."
                  value={searchFilter}
                  onChange={e => setSearchFilter(e.target.value)}
                  style={styles.searchInput}
                />
              </div>

              {loadingSchema ? (
                <div style={styles.loadingContainer}>
                  <RefreshCw size={16} className="animate-spin" color="#3ecf8e" />
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Loading database schema...</span>
                </div>
              ) : filteredTables.length === 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '16px 8px' }}>
                  <div style={{
                    padding: '14px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(62, 207, 142, 0.08)',
                    border: '1px solid rgba(62, 207, 142, 0.2)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Check size={14} color="#3ecf8e" />
                      <span style={{ fontSize: '0.78rem', fontWeight: 600, color: '#3ecf8e' }}>
                        Supabase Connected & Active
                      </span>
                    </div>
                    <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                      {connectionInfo?.keyType === 'publishable'
                        ? 'Connected with Supabase Publishable Key. You can query any existing table directly below or in the SQL Runner tab.'
                        : (searchFilter ? 'No matching tables found for this search filter.' : 'No public tables found yet. You can open any table below or create tables in Supabase.')}
                    </p>

                    <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                      <input
                        type="text"
                        placeholder="Table name (e.g. users, conversions)"
                        value={customTableName}
                        onChange={e => setCustomTableName(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' && customTableName.trim()) {
                            handleSelectTable(customTableName.trim());
                          }
                        }}
                        style={{
                          flex: 1,
                          backgroundColor: 'var(--bg-card)',
                          border: '1px solid var(--border-color)',
                          borderRadius: '6px',
                          padding: '6px 10px',
                          fontSize: '0.74rem',
                          color: 'var(--text-primary)',
                          outline: 'none'
                        }}
                      />
                      <button
                        onClick={() => {
                          if (customTableName.trim()) {
                            handleSelectTable(customTableName.trim());
                          }
                        }}
                        style={{
                          backgroundColor: '#3ecf8e',
                          color: 'var(--bg-card)',
                          border: 'none',
                          borderRadius: '6px',
                          padding: '6px 12px',
                          fontSize: '0.72rem',
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        Open Table
                      </button>
                    </div>
                  </div>

                  <div style={{
                    padding: '10px 12px',
                    borderRadius: '6px',
                    backgroundColor: 'var(--bg-tertiary)',
                    border: '1px solid var(--border-color)',
                    fontSize: '0.68rem',
                    color: 'var(--text-muted)',
                    lineHeight: 1.4
                  }}>
                    💡 <strong>Tip:</strong> For automatic schema discovery of all tables and columns, or DDL SQL execution (<code>CREATE TABLE</code>), you can also supply your Supabase <strong>Secret Key</strong> (<code>sb_secret_...</code>) or <strong>PostgreSQL URI</strong> in <button onClick={() => setShowConfigModal(true)} style={{ color: '#3ecf8e', background: 'none', border: 'none', padding: 0, cursor: 'pointer', textDecoration: 'underline', fontSize: '0.68rem' }}>Connection Settings</button>.
                  </div>
                </div>
              ) : (
                <div style={styles.tableList}>
                  {filteredTables.map(tbl => {
                    const isExpanded = Boolean(expandedTables[tbl.name]);
                    return (
                      <div key={tbl.name} style={styles.tableNode}>
                        <div
                          style={styles.tableNodeHeader}
                          onClick={() =>
                            setExpandedTables(prev => ({ ...prev, [tbl.name]: !prev[tbl.name] }))
                          }
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                            {isExpanded ? (
                              <ChevronDown size={13} color="var(--text-secondary)" />
                            ) : (
                              <ChevronRight size={13} color="var(--text-secondary)" />
                            )}
                            <Table size={13} color="#3ecf8e" style={{ flexShrink: 0 }} />
                            <span style={styles.tableNameText} title={tbl.name}>
                              {tbl.name}
                            </span>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            {tbl.rowCount !== null && (
                              <span style={styles.rowCountBadge}>{tbl.rowCount} rows</span>
                            )}
                            <button
                              onClick={e => {
                                e.stopPropagation();
                                handleSelectTable(tbl.name);
                              }}
                              style={styles.viewDataBtn}
                              title={`View ${tbl.name} Data`}
                            >
                              Data
                            </button>
                          </div>
                        </div>

                        {/* Column details when expanded */}
                        {isExpanded && (
                          <div style={styles.columnList}>
                            {tbl.columns && tbl.columns.length > 0 ? (
                              tbl.columns.map(col => (
                                <div key={col.name} style={styles.columnRow}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                    {col.isPrimary ? (
                                      <Key size={11} color="#f59e0b" title="Primary Key" />
                                    ) : (
                                      <div style={styles.columnBullet} />
                                    )}
                                    <span style={styles.columnNameText}>{col.name}</span>
                                  </div>
                                  <span style={styles.columnTypeTag}>{col.type}</span>
                                </div>
                              ))
                            ) : (
                              <div style={{ padding: '4px 18px', fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                                Click 'Data' to load fields
                              </div>
                            )}

                            {/* Quick query action */}
                            <div style={styles.tableActionsFooter}>
                              <button
                                onClick={() => {
                                  setSqlQuery(`SELECT * FROM ${tbl.name} LIMIT 25;`);
                                  setActiveTab('sql');
                                }}
                                style={styles.quickQueryBtn}
                              >
                                <Play size={10} />
                                <span>Query Table in SQL</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ── 4. Tab Content: SQL Runner ──────────────────────────────────── */}
      {activeTab === 'sql' && (
        <div style={styles.tabContent}>
          <div style={styles.sqlHeader}>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>SQL EDITOR</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                onClick={() => setSqlQuery('SELECT * FROM users LIMIT 10;')}
                style={styles.snippetBtn}
              >
                SELECT
              </button>
              <button
                onClick={() => setSqlQuery("SELECT table_name FROM information_schema.tables WHERE table_schema='public';")}
                style={styles.snippetBtn}
              >
                List Tables
              </button>
            </div>
          </div>

          <div style={styles.sqlInputWrapper}>
            <textarea
              value={sqlQuery}
              onChange={e => setSqlQuery(e.target.value)}
              placeholder="Write SQL query (e.g. SELECT * FROM users LIMIT 20;)"
              style={styles.sqlTextarea}
              rows={4}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '8px 0' }}>
            <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
              Press Run or Ctrl+Enter (Limits 100 rows)
            </span>
            <button
              onClick={handleRunSql}
              disabled={runningSql || !connected}
              style={styles.runSqlBtn}
            >
              {runningSql ? (
                <>
                  <RefreshCw size={12} className="animate-spin" />
                  <span>Running...</span>
                </>
              ) : (
                <>
                  <Play size={12} fill="currentColor" />
                  <span>Run SQL</span>
                </>
              )}
            </button>
          </div>

          {/* SQL Error */}
          {sqlError && (
            <div style={styles.errorAlert}>
              <AlertCircle size={14} color="var(--error)" style={{ flexShrink: 0, marginTop: 2 }} />
              <div style={{ fontSize: '0.75rem', lineHeight: 1.4 }}>{sqlError}</div>
            </div>
          )}

          {/* SQL Results Table */}
          {sqlResult && (
            <div style={styles.sqlResultContainer}>
              <div style={styles.resultMeta}>
                <span>
                  {sqlResult.rowCount ?? sqlResult.rows?.length ?? 0} rows returned in{' '}
                  <strong>{sqlResult.latencyMs}ms</strong>
                </span>
                {sqlResult.rows?.length > 0 && (
                  <button
                    onClick={() => handleExportJSON(sqlResult.rows, 'sql_query')}
                    style={styles.exportBtn}
                  >
                    <Download size={11} />
                    <span>JSON</span>
                  </button>
                )}
              </div>

              {sqlResult.rows && sqlResult.rows.length > 0 ? (
                <div style={styles.tableScrollWrapper}>
                  <table style={styles.dataTable}>
                    <thead>
                      <tr>
                        {sqlResult.columns.map(col => (
                          <th key={col} style={styles.tableHeaderCell}>
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sqlResult.rows.map((row, idx) => (
                        <tr key={idx} style={styles.tableRow}>
                          {sqlResult.columns.map(col => (
                            <td key={col} style={styles.tableCell}>
                              {typeof row[col] === 'object' && row[col] !== null
                                ? JSON.stringify(row[col])
                                : String(row[col] ?? '')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div style={{ padding: '16px', textAlign: 'center', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  Query executed successfully with 0 rows returned.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── 5. Tab Content: Table Data Viewer ───────────────────────────── */}
      {activeTab === 'data' && activeTable && (
        <div style={styles.tabContent}>
          <div style={styles.dataHeader}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Table size={14} color="#3ecf8e" />
              <span style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--text-primary)' }}>
                {activeTable}
              </span>
              {tableData?.totalCount !== undefined && (
                <span style={styles.totalBadge}>{tableData.totalCount} total</span>
              )}
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              <button
                onClick={() => handleSelectTable(activeTable, tableOffset)}
                style={styles.iconBtn}
                title="Refresh Table Data"
              >
                <RefreshCw size={12} className={loadingTableData ? 'animate-spin' : ''} />
              </button>
              {tableData?.rows?.length > 0 && (
                <button
                  onClick={() => handleExportJSON(tableData.rows, activeTable)}
                  style={styles.exportBtn}
                  title="Export to JSON"
                >
                  <Download size={11} />
                  <span>Export</span>
                </button>
              )}
            </div>
          </div>

          {loadingTableData ? (
            <div style={styles.loadingContainer}>
              <RefreshCw size={16} className="animate-spin" color="#3ecf8e" />
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Loading {activeTable} rows...</span>
            </div>
          ) : tableData?.error ? (
            <div style={styles.errorAlert}>
              <AlertCircle size={14} color="var(--error)" style={{ flexShrink: 0, marginTop: 2 }} />
              <div style={{ fontSize: '0.75rem' }}>{tableData.error}</div>
            </div>
          ) : tableData?.rows && tableData.rows.length > 0 ? (
            <>
              <div style={styles.tableScrollWrapper}>
                <table style={styles.dataTable}>
                  <thead>
                    <tr>
                      {tableData.columns.map(col => (
                        <th key={col} style={styles.tableHeaderCell}>
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {tableData.rows.map((row, idx) => (
                      <tr key={idx} style={styles.tableRow}>
                        {tableData.columns.map(col => (
                          <td
                            key={col}
                            style={styles.tableCell}
                            title="Click to copy value"
                            onClick={() => handleCopy(String(row[col] ?? ''), `${idx}_${col}`)}
                          >
                            {typeof row[col] === 'object' && row[col] !== null
                              ? JSON.stringify(row[col])
                              : String(row[col] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination Controls */}
              <div style={styles.paginationBar}>
                <button
                  onClick={() => handleSelectTable(activeTable, Math.max(0, tableOffset - tableLimit))}
                  disabled={tableOffset === 0}
                  style={styles.pageBtn}
                >
                  Previous
                </button>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                  Showing {tableOffset + 1} - {tableOffset + (tableData.rows?.length || 0)} of {tableData.totalCount}
                </span>
                <button
                  onClick={() => handleSelectTable(activeTable, tableOffset + tableLimit)}
                  disabled={tableOffset + tableLimit >= (tableData.totalCount || 0)}
                  style={styles.pageBtn}
                >
                  Next
                </button>
              </div>
            </>
          ) : (
            <div style={{ padding: '30px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.78rem' }}>
              Table is empty (0 rows found).
            </div>
          )}
        </div>
      )}

      {/* ── 6. Connection Configuration Modal ────────────────────────────── */}
      {showConfigModal && (
        <div style={styles.modalOverlay} onClick={() => setShowConfigModal(false)}>
          <div style={styles.modalCard} onClick={e => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Database size={18} color="#3ecf8e" />
                <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Supabase & PostgreSQL Connection
                </h3>
              </div>
              <button onClick={() => setShowConfigModal(false)} style={styles.closeBtn}>
                <X size={16} />
              </button>
            </div>

            <div style={styles.modalBody}>
              {configError && (
                <div style={styles.errorAlert}>
                  <AlertCircle size={14} color="var(--error)" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div style={{ fontSize: '0.78rem', lineHeight: 1.4 }}>{configError}</div>
                </div>
              )}

              {/* Type Switcher */}
              <div style={styles.typeSwitcher}>
                <button
                  type="button"
                  onClick={() => setConnectionType('supabase')}
                  style={{
                    ...styles.typeBtn,
                    backgroundColor: connectionType === 'supabase' ? 'rgba(62, 207, 142, 0.15)' : 'transparent',
                    borderColor: connectionType === 'supabase' ? '#3ecf8e' : 'var(--border-color)',
                    color: connectionType === 'supabase' ? '#3ecf8e' : 'var(--text-secondary)'
                  }}
                >
                  <span>Supabase API Keys</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConnectionType('postgres')}
                  style={{
                    ...styles.typeBtn,
                    backgroundColor: connectionType === 'postgres' ? 'rgba(62, 207, 142, 0.15)' : 'transparent',
                    borderColor: connectionType === 'postgres' ? '#3ecf8e' : 'var(--border-color)',
                    color: connectionType === 'postgres' ? '#3ecf8e' : 'var(--text-secondary)'
                  }}
                >
                  <span>PostgreSQL URI</span>
                </button>
              </div>

              {connectionType === 'supabase' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
                      <label style={styles.fieldLabel}>SUPABASE PROJECT URL</label>
                      <a
                        href="https://supabase.com/dashboard/project/_/settings/api"
                        target="_blank"
                        rel="noreferrer"
                        style={styles.fieldLink}
                      >
                        <span>Find in Supabase Settings</span>
                        <ExternalLink size={10} />
                      </a>
                    </div>
                    <input
                      type="url"
                      placeholder="https://xyzproject.supabase.co"
                      value={supabaseUrl}
                      onChange={e => setSupabaseUrl(e.target.value)}
                      style={styles.modalInput}
                    />
                  </div>

                  <div>
                    <label style={styles.fieldLabel}>SUPABASE API KEY (PUBLISHABLE, SECRET, OR ANON)</label>
                    <input
                      type="password"
                      placeholder="sb_publishable_... or sb_secret_... or eyJhbGci..."
                      value={supabaseKey}
                      onChange={e => setSupabaseKey(e.target.value)}
                      style={styles.modalInput}
                    />
                    <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', marginTop: 4, display: 'block', lineHeight: 1.4 }}>
                      Stored safely in your browser. Supports <strong>Publishable</strong> (<code>sb_publishable_...</code>), <strong>Secret</strong> (<code>sb_secret_...</code>), or legacy JWT <strong>Anon / Service Role</strong>.
                    </span>
                  </div>
                </div>
              ) : (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
                    <label style={styles.fieldLabel}>POSTGRESQL CONNECTION STRING</label>
                    <a
                      href="https://supabase.com/dashboard/project/_/settings/database"
                      target="_blank"
                      rel="noreferrer"
                      style={styles.fieldLink}
                    >
                      <span>Get from Supabase Database settings</span>
                      <ExternalLink size={10} />
                    </a>
                  </div>
                  <input
                    type="password"
                    placeholder="postgresql://postgres:[password]@db.xyz.supabase.co:5432/postgres"
                    value={connectionString}
                    onChange={e => setConnectionString(e.target.value)}
                    style={styles.modalInput}
                  />
                  <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginTop: 4, display: 'block' }}>
                    Enables full raw DDL SQL execution (`CREATE TABLE`, `ALTER TABLE`, joins).
                  </span>
                </div>
              )}

              <div style={styles.modalActions}>
                <button
                  type="button"
                  onClick={() => setShowConfigModal(false)}
                  style={styles.cancelBtn}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const success = await handleTestConnection({ autoLoadSchema: true });
                    if (success) setShowConfigModal(false);
                  }}
                  disabled={testing}
                  style={styles.saveBtn}
                >
                  {testing ? (
                    <>
                      <RefreshCw size={13} className="animate-spin" />
                      <span>Testing...</span>
                    </>
                  ) : (
                    <span>Test & Save Connection</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const styles = {
  panel: {
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: 'var(--bg-secondary)',
    borderRight: '1px solid var(--border-color))',
    overflow: 'hidden',
    fontFamily: 'inherit'
  },
  header: {
    padding: '12px 14px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottom: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-tertiary)'
  },
  supabaseBadge: {
    width: 28,
    height: 28,
    borderRadius: 7,
    backgroundColor: 'rgba(62, 207, 142, 0.12)',
    border: '1px solid rgba(62, 207, 142, 0.3)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center'
  },
  panelTitle: {
    fontSize: '0.84rem',
    fontWeight: 700,
    color: 'var(--text-primary)',
    letterSpacing: '-0.01em',
    lineHeight: 1.2
  },
  connStatus: {
    fontSize: '0.67rem',
    fontWeight: 600
  },
  statusDotGreen: {
    width: 6,
    height: 6,
    borderRadius: '50%',
    backgroundColor: '#3ecf8e',
    boxShadow: '0 0 6px #3ecf8e'
  },
  statusDotGrey: {
    width: 6,
    height: 6,
    borderRadius: '50%',
    backgroundColor: 'var(--text-muted)'
  },
  iconBtn: {
    backgroundColor: 'transparent',
    border: 'none',
    color: 'var(--text-secondary)',
    cursor: 'pointer',
    padding: 5,
    borderRadius: 5,
    display: 'flex',
    alignItems: 'center',
    transition: 'color 0.15s ease'
  },
  configBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'var(--bg-tertiary)',
    border: '1px solid var(--border-color)',
    color: 'var(--text-secondary)',
    padding: '3px 8px',
    borderRadius: 5,
    fontSize: '0.7rem',
    fontWeight: 600,
    cursor: 'pointer'
  },
  tabBar: {
    display: 'flex',
    borderBottom: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-tertiary)'
  },
  tabBtn: {
    flex: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    padding: '8px 6px',
    backgroundColor: 'transparent',
    borderTop: 'none',
    borderLeft: 'none',
    borderRight: 'none',
    borderBottomWidth: '2px',
    borderBottomStyle: 'solid',
    borderBottomColor: 'transparent',
    color: 'var(--text-secondary)',
    fontSize: '0.72rem',
    fontWeight: 600,
    cursor: 'pointer',
    transition: 'all 0.15s ease'
  },
  tabBtnActive: {
    color: '#3ecf8e',
    borderBottomColor: '#3ecf8e',
    backgroundColor: 'rgba(62, 207, 142, 0.06)'
  },
  tabContent: {
    flex: 1,
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    padding: '10px'
  },
  emptyState: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center',
    padding: '40px 20px'
  },
  emptyIconCircle: {
    width: 48,
    height: 48,
    borderRadius: '50%',
    backgroundColor: 'rgba(62, 207, 142, 0.12)',
    border: '1px solid rgba(62, 207, 142, 0.25)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12
  },
  primaryBtn: {
    backgroundColor: '#3ecf8e',
    color: '#062817',
    fontWeight: 700,
    fontSize: '0.78rem',
    border: 'none',
    borderRadius: 7,
    padding: '8px 16px',
    cursor: 'pointer',
    boxShadow: '0 2px 10px rgba(62, 207, 142, 0.25)'
  },
  searchBox: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    padding: '6px 10px',
    backgroundColor: 'var(--bg-tertiary)',
    border: '1px solid var(--border-color)',
    borderRadius: 6,
    marginBottom: 10
  },
  searchInput: {
    backgroundColor: 'transparent',
    border: 'none',
    color: 'var(--text-primary)',
    fontSize: '0.76rem',
    outline: 'none',
    width: '100%'
  },
  loadingContainer: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: '30px 10px'
  },
  tableList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4
  },
  tableNode: {
    borderRadius: 6,
    backgroundColor: 'var(--bg-tertiary)',
    border: '1px solid var(--border-color)',
    overflow: 'hidden'
  },
  tableNodeHeader: {
    padding: '7px 10px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    cursor: 'pointer',
    userSelect: 'none'
  },
  tableNameText: {
    fontSize: '0.76rem',
    fontWeight: 600,
    color: 'var(--text-primary)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap'
  },
  rowCountBadge: {
    fontSize: '0.62rem',
    padding: '2px 6px',
    borderRadius: 4,
    backgroundColor: 'var(--bg-tertiary)',
    color: 'var(--text-secondary)'
  },
  viewDataBtn: {
    backgroundColor: 'rgba(62, 207, 142, 0.12)',
    border: '1px solid rgba(62, 207, 142, 0.3)',
    color: '#3ecf8e',
    fontSize: '0.66rem',
    fontWeight: 600,
    padding: '2px 6px',
    borderRadius: 4,
    cursor: 'pointer'
  },
  columnList: {
    padding: '6px 8px 8px 24px',
    borderTop: '1px solid rgba(255, 255, 255, 0.04)',
    backgroundColor: 'var(--bg-tertiary)',
    display: 'flex',
    flexDirection: 'column',
    gap: 4
  },
  columnRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    fontSize: '0.7rem'
  },
  columnBullet: {
    width: 4,
    height: 4,
    borderRadius: '50%',
    backgroundColor: 'var(--text-muted)'
  },
  columnNameText: {
    color: 'var(--text-secondary)',
    fontFamily: 'monospace'
  },
  columnTypeTag: {
    color: 'var(--text-muted)',
    fontSize: '0.64rem',
    fontFamily: 'monospace'
  },
  tableActionsFooter: {
    marginTop: 6,
    paddingTop: 6,
    borderTop: '1px dashed rgba(255, 255, 255, 0.06)'
  },
  quickQueryBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'transparent',
    border: 'none',
    color: '#3ecf8e',
    fontSize: '0.68rem',
    fontWeight: 600,
    cursor: 'pointer',
    padding: 0
  },
  sqlHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8
  },
  snippetBtn: {
    backgroundColor: 'var(--bg-tertiary)',
    border: '1px solid var(--border-color)',
    color: 'var(--text-secondary)',
    borderRadius: 4,
    padding: '2px 6px',
    fontSize: '0.65rem',
    cursor: 'pointer'
  },
  sqlInputWrapper: {
    borderRadius: 6,
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-tertiary)',
    overflow: 'hidden'
  },
  sqlTextarea: {
    width: '100%',
    backgroundColor: 'transparent',
    border: 'none',
    color: 'var(--text-primary)',
    padding: '8px 10px',
    fontSize: '0.76rem',
    fontFamily: 'monospace',
    outline: 'none',
    resize: 'vertical'
  },
  runSqlBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#3ecf8e',
    color: '#062817',
    border: 'none',
    padding: '6px 12px',
    borderRadius: 6,
    fontWeight: 700,
    fontSize: '0.74rem',
    cursor: 'pointer'
  },
  errorAlert: {
    display: 'flex',
    gap: 8,
    padding: '8px 10px',
    borderRadius: 6,
    backgroundColor: 'var(--error-glow)',
    border: '1px solid transparent',
    color: 'var(--error)',
    margin: '8px 0'
  },
  sqlResultContainer: {
    marginTop: 8,
    display: 'flex',
    flexDirection: 'column',
    flex: 1,
    minHeight: 0
  },
  resultMeta: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    fontSize: '0.7rem',
    color: 'var(--text-secondary)',
    marginBottom: 6
  },
  exportBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'var(--bg-tertiary)',
    border: '1px solid var(--border-color)',
    color: 'var(--text-secondary)',
    borderRadius: 4,
    padding: '2px 6px',
    fontSize: '0.66rem',
    cursor: 'pointer'
  },
  tableScrollWrapper: {
    overflow: 'auto',
    borderRadius: 6,
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-tertiary)',
    maxHeight: '340px'
  },
  dataTable: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '0.72rem',
    textAlign: 'left'
  },
  tableHeaderCell: {
    padding: '6px 10px',
    backgroundColor: 'var(--bg-tertiary)',
    borderBottom: '1px solid var(--border-color)',
    color: '#3ecf8e',
    fontWeight: 700,
    position: 'sticky',
    top: 0,
    fontFamily: 'monospace'
  },
  tableRow: {
    borderBottom: '1px solid rgba(255, 255, 255, 0.04)'
  },
  tableCell: {
    padding: '5px 10px',
    color: 'var(--text-secondary)',
    fontFamily: 'monospace',
    whiteSpace: 'nowrap',
    maxWidth: '220px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    cursor: 'pointer'
  },
  dataHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 8,
    borderBottom: '1px solid var(--border-color)',
    marginBottom: 8
  },
  totalBadge: {
    fontSize: '0.65rem',
    padding: '1px 5px',
    borderRadius: 4,
    backgroundColor: 'var(--bg-hover)',
    color: 'var(--text-secondary)'
  },
  paginationBar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    paddingTop: 6,
    borderTop: '1px solid var(--border-color)'
  },
  pageBtn: {
    backgroundColor: 'var(--bg-tertiary)',
    border: '1px solid var(--border-color)',
    color: 'var(--text-secondary)',
    borderRadius: 4,
    padding: '4px 8px',
    fontSize: '0.68rem',
    cursor: 'pointer'
  },
  modalOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'var(--bg-overlay)',
    backdropFilter: 'blur(6px)',
    zIndex: 99999,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16
  },
  modalCard: {
    backgroundColor: 'var(--bg-card)',
    border: '1px solid var(--border-color)',
    borderRadius: 12,
    width: '100%',
    maxWidth: 480,
    boxShadow: '0 20px 60px rgba(0, 0, 0, 0.9)',
    overflow: 'hidden'
  },
  modalHeader: {
    padding: '14px 18px',
    backgroundColor: 'var(--bg-secondary)',
    borderBottom: '1px solid var(--border-color)',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  closeBtn: {
    backgroundColor: 'transparent',
    border: 'none',
    color: 'var(--text-secondary)',
    cursor: 'pointer'
  },
  modalBody: {
    padding: '18px'
  },
  typeSwitcher: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: 8,
    marginBottom: 16
  },
  typeBtn: {
    padding: '8px 10px',
    borderRadius: 6,
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'var(--border-color)',
    fontSize: '0.75rem',
    fontWeight: 600,
    cursor: 'pointer',
    textAlign: 'center'
  },
  fieldLabel: {
    fontSize: '0.68rem',
    fontWeight: 700,
    color: 'var(--text-secondary)',
    letterSpacing: '0.04em'
  },
  fieldLink: {
    fontSize: '0.68rem',
    color: '#3ecf8e',
    textDecoration: 'none',
    display: 'flex',
    alignItems: 'center',
    gap: 3
  },
  modalInput: {
    width: '100%',
    backgroundColor: 'var(--bg-tertiary)',
    border: '1px solid var(--border-color)',
    borderRadius: 6,
    padding: '8px 10px',
    fontSize: '0.8rem',
    color: 'var(--text-primary)',
    outline: 'none',
    fontFamily: 'monospace',
    marginTop: 4
  },
  modalActions: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 20
  },
  cancelBtn: {
    backgroundColor: 'var(--bg-tertiary)',
    border: '1px solid var(--border-color)',
    color: 'var(--text-secondary)',
    borderRadius: 6,
    padding: '7px 14px',
    fontSize: '0.78rem',
    fontWeight: 600,
    cursor: 'pointer'
  },
  saveBtn: {
    backgroundColor: '#3ecf8e',
    color: '#062817',
    border: 'none',
    borderRadius: 6,
    padding: '7px 16px',
    fontSize: '0.78rem',
    fontWeight: 700,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: 5
  }
};
