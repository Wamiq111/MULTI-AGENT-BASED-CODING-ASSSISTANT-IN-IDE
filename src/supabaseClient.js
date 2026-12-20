import { createClient } from '@supabase/supabase-js';

// ── Credentials ──────────────────────────────────────────────────────────
const getSupabaseCredentials = () => {
  const envUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const envKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const localUrl = typeof window !== 'undefined' ? localStorage.getItem('supabase_url') : null;
  const localKey = typeof window !== 'undefined' ? localStorage.getItem('supabase_anon_key') : null;
  return {
    url: envUrl || localUrl || '',
    key: envKey || localKey || '',
    isMock: !(envUrl || localUrl) || !(envKey || localKey)
  };
};

const credentials = getSupabaseCredentials();
export const isSupabaseConfigured = () => !credentials.isMock;

// ── Real Supabase Client ──────────────────────────────────────────────────
let supabaseClient;
if (!credentials.isMock) {
  try {
    // One client per browser tab, even if this module is evaluated twice (HMR / duplicated chunks)
    supabaseClient = globalThis.__ideSupabaseClient || (globalThis.__ideSupabaseClient = createClient(credentials.url, credentials.key));
    console.log('✅ Supabase Client initialized with live database credentials.');
  } catch (error) {
    console.error('Failed to initialize Supabase Client, falling back to mock.', error);
    credentials.isMock = true;
  }
}

// ── Admin Client (Service Role - server-side only) ─────────────────────
// This is used for admin operations. The service role key is only on the server.
export const getAdminClient = () => {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!serviceKey || !url) return null;
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
};

// ── Mock Client ───────────────────────────────────────────────────────────
if (credentials.isMock) {
  console.warn('⚠️ Supabase credentials not configured. Using Mock Database (Demo Mode).');

  const getMockUsers = () => typeof window !== 'undefined' ? JSON.parse(localStorage.getItem('mock_users') || '[]') : [];
  const getMockSession = () => typeof window !== 'undefined' ? JSON.parse(localStorage.getItem('mock_session') || 'null') : null;
  const setMockSession = (session) => { if (typeof window !== 'undefined') localStorage.setItem('mock_session', JSON.stringify(session)); };
  const authStateCallbacks = [];

  supabaseClient = {
    auth: {
      async signUp({ email, password, options }) {
        await new Promise(r => setTimeout(r, 800));
        const users = getMockUsers();
        if (users.find(u => u.email === email)) return { data: { user: null }, error: { message: 'User already exists.' } };
        const displayName = options?.data?.display_name || email.split('@')[0];
        const newUser = { id: 'mock-user-' + Math.random().toString(36).substr(2, 9), email, user_metadata: { display_name: displayName }, created_at: new Date().toISOString() };
        users.push({ ...newUser, password });
        if (typeof window !== 'undefined') localStorage.setItem('mock_users', JSON.stringify(users));
        return { data: { user: newUser }, error: null };
      },
      async signInWithPassword({ email, password }) {
        await new Promise(r => setTimeout(r, 800));
        const users = getMockUsers();
        const user = users.find(u => u.email === email && u.password === password);
        if (!user) return { data: { user: null, session: null }, error: { message: 'Invalid login credentials.' } };
        const session = { access_token: 'mock-jwt-' + Math.random().toString(36).substr(2, 12), user: { id: user.id, email: user.email, user_metadata: user.user_metadata, created_at: user.created_at } };
        setMockSession(session);
        authStateCallbacks.forEach(cb => cb('SIGNED_IN', session));
        return { data: { user: session.user, session }, error: null };
      },
      async signOut() {
        await new Promise(r => setTimeout(r, 400));
        setMockSession(null);
        authStateCallbacks.forEach(cb => cb('SIGNED_OUT', null));
        return { error: null };
      },
      async getSession() { return { data: { session: getMockSession() }, error: null }; },
      async getUser() { const s = getMockSession(); return { data: { user: s?.user || null }, error: null }; },
      onAuthStateChange(callback) {
        authStateCallbacks.push(callback);
        const session = getMockSession();
        callback(session ? 'INITIAL_SESSION' : 'SIGNED_OUT', session);
        return { data: { subscription: { unsubscribe() { const i = authStateCallbacks.indexOf(callback); if (i !== -1) authStateCallbacks.splice(i, 1); } } } };
      }
    },
    from(table) {
      // Chainable query builder that mimics the Supabase client. Nothing runs until the chain is awaited,
      // so update()/delete() only touch rows that match the eq()/neq()/in() filters.
      const key = `mock_table_${table}`;
      const read = () => (typeof window !== 'undefined' ? JSON.parse(localStorage.getItem(key) || '[]') : []);
      const write = (rows) => { if (typeof window !== 'undefined') localStorage.setItem(key, JSON.stringify(rows)); };
      const newId = () => 'rec-' + Math.random().toString(36).slice(2, 11);
      const filters = [];
      let op = 'select';
      let payload = null;
      let conflictKey = 'id';
      let ordering = null;
      let max = null;
      const matches = (r) => filters.every(f => f(r));

      const execute = () => {
        let rows = read();
        const now = new Date().toISOString();
        if (op === 'insert') {
          const created = (Array.isArray(payload) ? payload : [payload]).map(r => ({ id: r.id || newId(), created_at: now, ...r }));
          write([...rows, ...created]);
          rows = created;
        } else if (op === 'upsert') {
          const touched = [];
          (Array.isArray(payload) ? payload : [payload]).forEach(r => {
            const idx = rows.findIndex(d => d[conflictKey] === r[conflictKey]);
            if (idx !== -1) { rows[idx] = { ...rows[idx], ...r }; touched.push(rows[idx]); }
            else { const rec = { id: newId(), created_at: now, ...r }; rows.push(rec); touched.push(rec); }
          });
          write(rows);
          rows = touched;
        } else if (op === 'update') {
          write(rows.map(r => (matches(r) ? { ...r, ...payload, updated_at: now } : r)));
          rows = read().filter(matches);
        } else if (op === 'delete') {
          write(rows.filter(r => !matches(r)));
          rows = [];
        } else {
          rows = rows.filter(matches);
        }
        if (ordering) {
          const { col, ascending } = ordering;
          rows = [...rows].sort((x, y) => (x[col] === y[col] ? 0 : (x[col] > y[col] ? 1 : -1) * (ascending ? 1 : -1)));
        }
        if (max !== null) rows = rows.slice(0, max);
        return rows;
      };

      const qb = {
        select() { return qb; },
        insert(records) { op = 'insert'; payload = records; return qb; },
        update(patch) { op = 'update'; payload = patch; return qb; },
        upsert(records, opts) { op = 'upsert'; payload = records; conflictKey = opts?.onConflict || 'id'; return qb; },
        delete() { op = 'delete'; return qb; },
        eq(col, val) { filters.push(r => r[col] === val); return qb; },
        neq(col, val) { filters.push(r => r[col] !== val); return qb; },
        in(col, values) { filters.push(r => values.includes(r[col])); return qb; },
        order(col, { ascending = true } = {}) { ordering = { col, ascending }; return qb; },
        limit(n) { max = n; return qb; },
        single() { return Promise.resolve({ data: execute()[0] || null, error: null }); },
        maybeSingle() { return Promise.resolve({ data: execute()[0] || null, error: null }); },
        then(resolve, reject) { return Promise.resolve({ data: execute(), error: null }).then(resolve, reject); }
      };
      return qb;
    }
  };
}

export const supabase = supabaseClient;
export const getActiveCredentials = getSupabaseCredentials;

// ── DB Helper Functions (Safely Wrapped) ───────────────────────────────────

/** Fetch a user's profile from the profiles table */
export async function getUserProfile(userId) {
  try {
    const { data, error } = await supabase.from('profiles').select('*').eq('user_id', userId).single();
    return { data, error };
  } catch (err) {
    console.warn('getUserProfile error ignored:', err.message);
    return { data: null, error: err };
  }
}

/** Upsert (create/update) a user profile */
export async function upsertProfile(userId, fields) {
  try {
    const { data, error } = await supabase.from('profiles').upsert({ user_id: userId, ...fields }, { onConflict: 'user_id' });
    return { data, error };
  } catch (err) {
    console.warn('upsertProfile error ignored:', err.message);
    return { data: null, error: err };
  }
}

// ── Projects ──────────────────────────────────────────────────────────────

/** Get all projects for a user */
export async function getProjects(userId) {
  try {
    const { data, error } = await supabase.from('projects').select('*').eq('user_id', userId).order('created_at', { ascending: false });
    return { data, error };
  } catch (err) {
    console.warn('getProjects error ignored:', err.message);
    return { data: [], error: err };
  }
}

/** Create a new project */
export async function createProject(userId, name, description = '') {
  try {
    const { data, error } = await supabase.from('projects').insert({ user_id: userId, name, description, created_at: new Date().toISOString() }).select().single();
    return { data, error };
  } catch (err) {
    console.warn('createProject error ignored:', err.message);
    return { data: null, error: err };
  }
}

/** Update a project */
export async function updateProject(projectId, fields) {
  try {
    const { data, error } = await supabase.from('projects').update(fields).eq('id', projectId);
    return { data, error };
  } catch (err) {
    console.warn('updateProject error ignored:', err.message);
    return { data: null, error: err };
  }
}

/** Delete a project and its files/chats */
export async function deleteProject(projectId) {
  try {
    await supabase.from('project_files').delete().eq('project_id', projectId);
    await supabase.from('chat_messages').delete().eq('project_id', projectId);
    const { error } = await supabase.from('projects').delete().eq('id', projectId);
    return { error };
  } catch (err) {
    console.warn('deleteProject error ignored:', err.message);
    return { error: err };
  }
}

// ── Project Files ──────────────────────────────────────────────────────────

/** Save entire filesystem for a project */
export async function saveProjectFiles(projectId, fileSystem) {
  try {
    await supabase.from('project_files').delete().eq('project_id', projectId);
    const rows = Object.entries(fileSystem).map(([path, node]) => ({
      project_id: projectId,
      path,
      node_data: JSON.stringify(node),
      updated_at: new Date().toISOString()
    }));
    if (rows.length === 0) return { error: null };
    const { error } = await supabase.from('project_files').insert(rows);
    return { error };
  } catch (err) {
    console.warn('saveProjectFiles error ignored:', err.message);
    return { error: err };
  }
}

/** Load filesystem for a project */
export async function loadProjectFiles(projectId) {
  try {
    const { data, error } = await supabase.from('project_files').select('*').eq('project_id', projectId);
    if (error || !data) return { data: null, error };
    const fileSystem = {};
    data.forEach(row => { fileSystem[row.path] = JSON.parse(row.node_data); });
    return { data: fileSystem, error: null };
  } catch (err) {
    console.warn('loadProjectFiles error ignored:', err.message);
    return { data: null, error: err };
  }
}

// ── Chat Messages ──────────────────────────────────────────────────────────

/** Load chat messages for a project */
export async function getChatMessages(projectId) {
  try {
    const { data, error } = await supabase.from('chat_messages').select('*').eq('project_id', projectId).order('created_at', { ascending: true });
    return { data, error };
  } catch (err) {
    console.warn('getChatMessages error ignored:', err.message);
    return { data: [], error: err };
  }
}

/** Save a single chat message */
export async function saveChatMessage(projectId, userId, sender, roleId, text) {
  try {
    const { error } = await supabase.from('chat_messages').insert({
      project_id: projectId,
      user_id: userId,
      sender,
      role_id: roleId,
      text,
      created_at: new Date().toISOString()
    });
    return { error };
  } catch (err) {
    console.warn('saveChatMessage error ignored:', err.message);
    return { error: err };
  }
}

/** Clear all chat messages for a project */
export async function clearChatMessages(projectId) {
  try {
    const { error } = await supabase.from('chat_messages').delete().eq('project_id', projectId);
    return { error };
  } catch (err) {
    console.warn('clearChatMessages error ignored:', err.message);
    return { error: err };
  }
}

// ── Theme Preference ──────────────────────────────────────────────────────

/** Save user's preferred theme to their profile */
export async function saveTheme(userId, theme) {
  try {
    const { error } = await supabase
      .from('profiles')
      .upsert({ user_id: userId, theme, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    return { error };
  } catch (err) {
    console.warn('saveTheme error ignored:', err.message);
    return { error: err };
  }
}

/** Load user's preferred theme from their profile */
export async function loadTheme(userId) {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('theme')
      .eq('user_id', userId)
      .single();
    return { theme: data?.theme || 'dark', error };
  } catch (err) {
    console.warn('loadTheme error ignored:', err.message);
    return { theme: 'dark', error: err };
  }
}

