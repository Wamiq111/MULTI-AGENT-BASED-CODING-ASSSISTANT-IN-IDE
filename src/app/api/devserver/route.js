import { getRequestUser, scopedProjectId, checkProjectAccess } from '../../../utils/serverAuth.js';
import { isCancelledRequest, cancelledResponse } from '../../../utils/apiErrors.js';
import { suggestRunCommand } from '../../../utils/devServerCommands.js';
import {
  startDevServer, waitForDevServer, probeDevServer, stopDevServer, listDevServers, getDevServer, snapshot
} from '../../../utils/devServers.js';

/**
 * Dev-server API (runs the project's web app on this machine at http://localhost:<port>)
 *   start  {projectId, files, command?, subdir?, name?, port?, wait?}  → { server }
 *   status {projectId}                                                  → { servers: [...] }
 *   stop   {projectId, name?}                                           → { stopped }
 *   suggest {files}                                                     → { command, framework }
 */
export async function POST(request) {
  try {
    const auth = await getRequestUser(request);
    if (auth.error) return Response.json({ error: auth.error, code: 'AUTH' }, { status: auth.status });
    const user = auth.user;
    const body = await request.json();
    const action = body.action || 'status';

    if (action === 'suggest') {
      return Response.json({ suggestion: suggestRunCommand(body.files || {}) });
    }

    const projectId = scopedProjectId(body.projectId, user);
    const denied = await checkProjectAccess(projectId, user, { demo: auth.demo });
    if (denied) return Response.json({ error: denied.error, code: 'FORBIDDEN' }, { status: denied.status });

    if (action === 'status') {
      return Response.json({ servers: listDevServers(projectId, user.id).map(e => snapshot(e, body.logLines || 30)) });
    }

    if (action === 'logs') {
      const e = getDevServer(projectId, user.id, body.name);
      if (!e) return Response.json({ error: 'No app is running for this project.' }, { status: 404 });
      return Response.json({ server: snapshot(e, body.logLines || 120) });
    }

    if (action === 'stop') {
      return Response.json({ stopped: stopDevServer(projectId, user.id, body.name) });
    }

    if (action === 'start') {
      const files = body.files || {};
      const suggestion = suggestRunCommand(files);
      const command = String(body.command || suggestion?.command || '').trim();
      if (!command) {
        return Response.json({ error: 'Nothing to run: add a package.json with a "dev" or "start" script, or a server file (server.js, app.py…).' }, { status: 400 });
      }
      const entry = await startDevServer({
        projectId, ownerId: user.id, files, command,
        subdir: body.subdir, name: body.name, port: body.port,
        framework: body.command ? '' : suggestion?.framework || ''
      });
      if (body.wait) await waitForDevServer(entry, Math.min(170000, Number(body.wait) || 60000));
      return Response.json({ server: snapshot(entry, 30) });
    }

    if (action === 'probe') {
      const e = getDevServer(projectId, user.id, body.name);
      if (!e || e.status !== 'running') return Response.json({ error: 'The app is not running.' }, { status: 404 });
      return Response.json({ probe: await probeDevServer(e, 20000) });
    }

    return Response.json({ error: `Unknown action ${action}` }, { status: 400 });
  } catch (error) {
    if (isCancelledRequest(error)) return cancelledResponse();
    console.error('Dev server API error:', error);
    return Response.json({ error: error.message || 'Dev server error' }, { status: 500 });
  }
}
