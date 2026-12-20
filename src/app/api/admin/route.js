import { createClient } from '@supabase/supabase-js';
import { getRequestUser } from '../../../utils/serverAuth.js';
import { getAgentMetrics } from '../../../utils/agentMetrics.js';

export async function POST(request) {
    try {
        const { action, payload = {} } = await request.json();

        const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL;

        if ((!serviceKey || !url) && action === 'getAgentMetrics') {
            // Local demo mode (no Supabase): the only user is the local administrator
            const local = await getRequestUser(request);
            if (local.error) return Response.json({ error: local.error }, { status: local.status });
            if (local.demo) return Response.json(getAgentMetrics(payload.limit));
        }

        if (!serviceKey || !url) {
            return Response.json({ error: 'Admin client not configured. Set SUPABASE_SERVICE_ROLE_KEY in .env.local.' }, { status: 503 });
        }

        const adminClient = createClient(url, serviceKey, {
            auth: { autoRefreshToken: false, persistSession: false }
        });

        // This route uses the service-role key, so the caller must be a signed-in administrator
        const auth = await getRequestUser(request);
        if (auth.error) return Response.json({ error: auth.error }, { status: auth.status });
        const { data: caller } = await adminClient.from('profiles').select('role').eq('user_id', auth.user.id).maybeSingle();
        if (caller?.role !== 'admin') {
            return Response.json({ error: 'Administrator access required.' }, { status: 403 });
        }

        switch (action) {
            case 'listUsers': {
                const { data, error } = await adminClient.auth.admin.listUsers({ perPage: 1000 });
                if (error) return Response.json({ error: error.message }, { status: 500 });
                
                // Fetch profiles to get display names, roles, themes
                const { data: profiles } = await adminClient.from('profiles').select('*');
                const profileMap = {};
                (profiles || []).forEach(p => { profileMap[p.user_id] = p; });

                // Also fetch project counts and message counts per user for activities/development status
                const { data: projects } = await adminClient.from('projects').select('id, user_id, updated_at');
                const { data: messages } = await adminClient.from('chat_messages').select('id, user_id, created_at');

                const projectCountMap = {};
                const lastProjectUpdateMap = {};
                (projects || []).forEach(pr => {
                    projectCountMap[pr.user_id] = (projectCountMap[pr.user_id] || 0) + 1;
                    if (!lastProjectUpdateMap[pr.user_id] || new Date(pr.updated_at) > new Date(lastProjectUpdateMap[pr.user_id])) {
                        lastProjectUpdateMap[pr.user_id] = pr.updated_at;
                    }
                });

                const messageCountMap = {};
                const lastMessageDateMap = {};
                (messages || []).forEach(m => {
                    messageCountMap[m.user_id] = (messageCountMap[m.user_id] || 0) + 1;
                    if (!lastMessageDateMap[m.user_id] || new Date(m.created_at) > new Date(lastMessageDateMap[m.user_id])) {
                        lastMessageDateMap[m.user_id] = m.created_at;
                    }
                });

                const merged = (data.users || []).map(u => ({
                    id: u.id,
                    email: u.email,
                    created_at: u.created_at,
                    last_sign_in_at: u.last_sign_in_at,
                    display_name: profileMap[u.id]?.display_name || u.user_metadata?.display_name || '',
                    role: profileMap[u.id]?.role || 'user',
                    theme: profileMap[u.id]?.theme || 'dark',
                    project_count: projectCountMap[u.id] || 0,
                    message_count: messageCountMap[u.id] || 0,
                    last_activity: lastMessageDateMap[u.id] || lastProjectUpdateMap[u.id] || u.last_sign_in_at || u.created_at
                }));
                return Response.json({ users: merged });
            }

            case 'updateUser': {
                const { userId, display_name, role, password } = payload;
                if (!userId) return Response.json({ error: 'Missing userId' }, { status: 400 });

                // Update profile in profiles table
                const updateFields = { user_id: userId, updated_at: new Date().toISOString() };
                if (display_name !== undefined) updateFields.display_name = display_name;
                if (role !== undefined) updateFields.role = role;

                const { error: profileError } = await adminClient.from('profiles')
                    .upsert(updateFields, { onConflict: 'user_id' });
                if (profileError) return Response.json({ error: profileError.message }, { status: 500 });

                // If password or display name needs auth update
                const authUpdates = {};
                if (password && password.trim().length >= 6) authUpdates.password = password.trim();
                if (display_name) authUpdates.user_metadata = { display_name };

                if (Object.keys(authUpdates).length > 0) {
                    const { error: authError } = await adminClient.auth.admin.updateUserById(userId, authUpdates);
                    if (authError) return Response.json({ error: authError.message }, { status: 500 });
                }

                return Response.json({ success: true });
            }

            case 'deleteUser': {
                const { userId } = payload;
                if (!userId) return Response.json({ error: 'Missing userId' }, { status: 400 });

                // Delete associated projects (and their files/messages) and profiles
                await adminClient.from('chat_messages').delete().eq('user_id', userId);
                const { data: userProjects } = await adminClient.from('projects').select('id').eq('user_id', userId);
                if (userProjects && userProjects.length > 0) {
                    const pids = userProjects.map(p => p.id);
                    await adminClient.from('project_files').delete().in('project_id', pids);
                    await adminClient.from('projects').delete().eq('user_id', userId);
                }
                await adminClient.from('profiles').delete().eq('user_id', userId);

                const { error } = await adminClient.auth.admin.deleteUser(userId);
                if (error) return Response.json({ error: error.message }, { status: 500 });
                return Response.json({ success: true });
            }

            case 'getUserActivity': {
                const { userId } = payload;
                if (!userId) return Response.json({ error: 'Missing userId' }, { status: 400 });

                // Fetch user's projects with file counts and files
                const { data: projects, error: pErr } = await adminClient
                    .from('projects')
                    .select('*')
                    .eq('user_id', userId)
                    .order('updated_at', { ascending: false });

                if (pErr) return Response.json({ error: pErr.message }, { status: 500 });

                const pids = (projects || []).map(p => p.id);
                let files = [];
                if (pids.length > 0) {
                    const { data: fData } = await adminClient
                        .from('project_files')
                        .select('project_id, path, node_data, updated_at')
                        .in('project_id', pids);
                    files = fData || [];
                }

                // Fetch user's recent chat messages
                const { data: messages, error: mErr } = await adminClient
                    .from('chat_messages')
                    .select('*, projects(name)')
                    .eq('user_id', userId)
                    .order('created_at', { ascending: false })
                    .limit(50);

                if (mErr) return Response.json({ error: mErr.message }, { status: 500 });

                return Response.json({
                    projects: projects || [],
                    files,
                    messages: messages || []
                });
            }

            case 'getAllProjects': {
                const { data: projects, error } = await adminClient
                    .from('projects')
                    .select('*')
                    .order('created_at', { ascending: false });
                if (error) return Response.json({ error: error.message }, { status: 500 });

                // Also get profiles map for owner names
                const { data: profiles } = await adminClient.from('profiles').select('user_id, display_name, role');
                const pMap = {};
                (profiles || []).forEach(p => { pMap[p.user_id] = p; });

                // Get file counts
                const { data: files } = await adminClient.from('project_files').select('project_id');
                const fileCount = {};
                (files || []).forEach(f => { fileCount[f.project_id] = (fileCount[f.project_id] || 0) + 1; });

                const result = (projects || []).map(p => ({
                    ...p,
                    owner_name: pMap[p.user_id]?.display_name || 'User ' + p.user_id.slice(0, 6),
                    file_count: fileCount[p.id] || 0
                }));
                return Response.json({ projects: result });
            }

            case 'deleteProject': {
                const { projectId } = payload;
                if (!projectId) return Response.json({ error: 'Missing projectId' }, { status: 400 });

                await adminClient.from('chat_messages').delete().eq('project_id', projectId);
                await adminClient.from('project_files').delete().eq('project_id', projectId);
                const { error: delErr } = await adminClient.from('projects').delete().eq('id', projectId);
                if (delErr) return Response.json({ error: delErr.message }, { status: 500 });

                return Response.json({ success: true });
            }

            case 'getProjectDetails': {
                const { projectId } = payload;
                if (!projectId) return Response.json({ error: 'Missing projectId' }, { status: 400 });

                const { data: project } = await adminClient.from('projects').select('*').eq('id', projectId).single();
                const { data: files } = await adminClient.from('project_files').select('id, path, node_data, updated_at').eq('project_id', projectId);
                const { data: messages } = await adminClient.from('chat_messages').select('*').eq('project_id', projectId).order('created_at', { ascending: true });

                return Response.json({ project, files: files || [], messages: messages || [] });
            }

            case 'getAllMessages': {
                const { userId } = payload;
                let query = adminClient.from('chat_messages').select('*, projects(name)').order('created_at', { ascending: false }).limit(200);
                if (userId) query = query.eq('user_id', userId);
                const { data, error } = await query;
                if (error) return Response.json({ error: error.message }, { status: 500 });
                return Response.json({ messages: data || [] });
            }

            case 'getAgentMetrics':
                return Response.json(getAgentMetrics(payload.limit));

            case 'getStats': {
                const [usersRes, projectsRes, messagesRes, filesRes] = await Promise.all([
                    adminClient.auth.admin.listUsers({ perPage: 1 }),
                    adminClient.from('projects').select('id', { count: 'exact', head: true }),
                    adminClient.from('chat_messages').select('id', { count: 'exact', head: true }),
                    adminClient.from('project_files').select('id', { count: 'exact', head: true })
                ]);
                return Response.json({
                    totalUsers: usersRes.data?.total || 0,
                    totalProjects: projectsRes.count || 0,
                    totalMessages: messagesRes.count || 0,
                    totalFiles: filesRes.count || 0
                });
            }

            default:
                return Response.json({ error: 'Unknown action' }, { status: 400 });
        }
    } catch (err) {
        return Response.json({ error: err.message }, { status: 500 });
    }
}
