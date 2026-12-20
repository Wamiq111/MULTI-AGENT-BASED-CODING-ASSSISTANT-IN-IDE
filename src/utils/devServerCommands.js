/**
 * Figures out how to start a project as a web app (pure function: safe on client and server).
 * `{PORT}` in a command is replaced by the port the dev-server manager allocated.
 */
const readJson = (text) => { try { return JSON.parse(text); } catch { return null; } };

export function suggestRunCommand(files = {}) {
  const pkgFile = files['/package.json'];
  const pkg = typeof pkgFile === 'string' ? readJson(pkgFile) : null;

  if (pkg) {
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    const scripts = pkg.scripts || {};
    const has = (n) => Object.prototype.hasOwnProperty.call(deps, n);
    const script = scripts.dev ? 'dev' : scripts.start ? 'start' : scripts.serve ? 'serve' : null;

    if (script) {
      // Frameworks that read PORT from the environment need nothing extra
      if (has('next')) return { command: `npm run ${script}`, framework: 'Next.js' };
      if (has('react-scripts')) return { command: `npm run ${script}`, framework: 'Create React App' };
      if (has('nuxt')) return { command: `npm run ${script}`, framework: 'Nuxt' };
      // These take the port as a CLI flag
      if (has('vite') || has('@sveltejs/kit') || has('@remix-run/dev')) {
        return { command: `npm run ${script} -- --port {PORT} --strictPort`, framework: has('@sveltejs/kit') ? 'SvelteKit' : has('@remix-run/dev') ? 'Remix' : 'Vite' };
      }
      if (has('astro')) return { command: `npm run ${script} -- --port {PORT}`, framework: 'Astro' };
      if (has('@angular/core')) return { command: `npm run ${script} -- --port {PORT}`, framework: 'Angular' };
      if (has('express') || has('fastify') || has('koa') || has('@nestjs/core') || has('hono')) {
        return { command: `npm run ${script}`, framework: has('@nestjs/core') ? 'NestJS' : has('fastify') ? 'Fastify' : has('koa') ? 'Koa' : has('hono') ? 'Hono' : 'Express' };
      }
      return { command: `npm run ${script}`, framework: 'Node.js' };
    }
    const main = pkg.main && files[`/${pkg.main.replace(/^\.?\//, '')}`] != null ? pkg.main.replace(/^\.?\//, '') : null;
    const entry = main || ['server.js', 'app.js', 'index.js', 'server.mjs', 'src/server.js', 'src/index.js']
      .find(f => files[`/${f}`] != null);
    if (entry) return { command: `node ${entry}`, framework: has('express') ? 'Express' : 'Node.js' };
  }

  // Python web frameworks
  const py = (name) => files[`/${name}`];
  const req = `${files['/requirements.txt'] || ''}`.toLowerCase();
  if (py('manage.py')) return { command: 'python manage.py runserver {PORT}', framework: 'Django' };
  for (const f of ['app.py', 'main.py', 'server.py', 'api.py', 'src/main.py', 'src/app.py']) {
    const src = py(f);
    if (typeof src !== 'string') continue;
    const mod = f.replace(/\.py$/, '').replace(/\//g, '.');
    if (/fastapi|starlette/i.test(src) || req.includes('fastapi')) return { command: `python -m uvicorn ${mod}:app --port {PORT}`, framework: 'FastAPI' };
    if (/flask/i.test(src) || req.includes('flask')) return { command: `python -m flask --app ${mod} run --port {PORT}`, framework: 'Flask' };
  }

  // Plain static site
  if (files['/index.html'] != null) return { command: 'npx --yes http-server . -p {PORT} -c-1 --silent', framework: 'Static site' };
  return null;
}

/** True when the project has something that can be served as a web app. */
export function looksRunnable(files = {}) {
  return Boolean(suggestRunCommand(files));
}
