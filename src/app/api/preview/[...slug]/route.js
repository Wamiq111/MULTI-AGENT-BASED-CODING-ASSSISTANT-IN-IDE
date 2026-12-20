import fs from 'fs';
import path from 'path';
import { getProjectWorkspaceDir } from '../../../../utils/workspaceManager.js';

const MIME_TYPES = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'application/javascript; charset=utf-8',
  mjs: 'application/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};

const BINARY_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'pdf', 'docx']);

export async function GET(request, context) {
  try {
    const params = await context.params;
    const slug = params?.slug || [];

    const projectId = slug[0] || 'default';
    let relPath = slug.slice(1).join('/') || 'index.html';

    if (relPath.endsWith('/') || !relPath) {
      relPath += 'index.html';
    }

    const workspaceDir = getProjectWorkspaceDir(projectId);
    let diskPath = path.resolve(workspaceDir, relPath);

    // Never serve secrets or tool folders (.env, .git, .ide …) — this route is public
    if (relPath.split(/[\\/]/).some(seg => seg.startsWith('.') && seg !== '.' && seg !== '..')) {
      return new Response('Not found.', { status: 404 });
    }

    // Guard against path traversal
    if (!diskPath.startsWith(workspaceDir + path.sep)) {
      return new Response('Access denied: Path traversal outside workspace.', { status: 403 });
    }

    // Try finding the file in root or under src/
    if (!fs.existsSync(diskPath)) {
      if (fs.existsSync(diskPath + '.html')) {
        diskPath = diskPath + '.html';
      } else {
        const srcAlternative = path.resolve(workspaceDir, 'src', relPath);
        if (fs.existsSync(srcAlternative)) {
          diskPath = srcAlternative;
        } else if (fs.existsSync(srcAlternative + '.html')) {
          diskPath = srcAlternative + '.html';
        }
      }
    }

    // If still not found, check if index.html can be served
    if (!fs.existsSync(diskPath)) {
      if (relPath === 'index.html') {
        const srcIndex = path.resolve(workspaceDir, 'src', 'index.html');
        if (fs.existsSync(srcIndex)) diskPath = srcIndex;
      }
    }

    if (!fs.existsSync(diskPath) || fs.statSync(diskPath).isDirectory()) {
      // Return helpful 404 page with available workspace files
      let filesList = [];
      try {
        const readdirRec = (dir, base = '') => {
          const entries = fs.readdirSync(dir, { withFileTypes: true });
          for (const e of entries) {
            if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
            const full = path.join(dir, e.name);
            const rel = path.join(base, e.name).replace(/\\/g, '/');
            if (e.isDirectory()) readdirRec(full, rel);
            else if (rel.endsWith('.html')) filesList.push(rel);
          }
        };
        readdirRec(workspaceDir);
      } catch {}

      const linksHtml = filesList.length > 0
        ? filesList.map(f => `<li><a style="color:#6366f1;text-decoration:none;font-weight:600;" href="/api/preview/${projectId}/${f}">${f}</a></li>`).join('')
        : '<li>No HTML pages found in workspace.</li>';

      const notFoundHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Page Not Found — Live Preview</title>
  <style>
    body { background: #0f172a; color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { background: rgba(30, 41, 59, 0.7); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 12px; padding: 32px; max-width: 500px; width: 100%; box-shadow: 0 8px 32px rgba(0,0,0,0.4); text-align: center; }
    h2 { color: #f43f5e; margin-top: 0; }
    p { color: #94a3b8; font-size: 0.9rem; line-height: 1.5; }
    code { background: rgba(0,0,0,0.3); padding: 2px 6px; border-radius: 4px; color: #38bdf8; font-family: monospace; }
    ul { text-align: left; background: rgba(15, 23, 42, 0.6); padding: 16px 24px; border-radius: 8px; list-style: disc; margin: 20px 0; }
    li { margin-bottom: 8px; font-size: 0.9rem; }
  </style>
</head>
<body>
  <div class="card">
    <h2>404 — Page Not Found</h2>
    <p>The requested file <code>${relPath}</code> does not exist in the project workspace.</p>
    <p><strong>Available HTML Pages:</strong></p>
    <ul>${linksHtml}</ul>
  </div>
</body>
</html>`;

      return new Response(notFoundHtml, {
        status: 404,
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    }

    const ext = path.extname(diskPath).toLowerCase().replace('.', '');
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    // Binary files (images, generated PDF / Word documents)
    if (BINARY_EXTS.has(ext)) {
      const buffer = fs.readFileSync(diskPath);
      const headers = {
        'Content-Type': contentType,
        'Cache-Control': 'no-cache, no-store, must-revalidate'
      };
      if (ext === 'pdf' || ext === 'docx') {
        const disposition = ext === 'docx' || new URL(request.url).searchParams.has('download') ? 'attachment' : 'inline';
        headers['Content-Disposition'] = `${disposition}; filename="${path.basename(diskPath)}"`;
      }
      return new Response(buffer, { headers });
    }

    // Text files
    let textContent = fs.readFileSync(diskPath, 'utf8');

    // For CSS files, rewrite any root-relative url('/...') references
    if (ext === 'css') {
      textContent = textContent.replace(/url\(\s*["']?\/([^"')]+)["']?\s*\)/gi, (match, assetPath) => {
        if (assetPath.startsWith('api/preview/') || assetPath.startsWith('http://') || assetPath.startsWith('https://')) {
          return match;
        }
        return `url('/api/preview/${projectId}/${assetPath}')`;
      });
    }

    // For HTML files, rewrite root-relative paths, inject base tag, and attach bridge
    if (ext === 'html' || ext === 'htm') {
      const currentDir = path.dirname(relPath).replace(/\\/g, '/');
      const baseDir = (currentDir === '.' || currentDir === '') ? '' : `${currentDir}/`;
      const previewBasePath = `/api/preview/${projectId}/${baseDir}`;

      // 1. Rewrite root-relative href and src attributes to point inside this project's preview
      const cacheBustTime = Date.now();
      textContent = textContent.replace(/(href|src)=["']\/([^"']+)["']/gi, (match, attr, targetPath) => {
        if (targetPath.startsWith('api/preview/') || targetPath.startsWith('//') || targetPath.startsWith('http:') || targetPath.startsWith('https:')) {
          return match;
        }
        const isAsset = targetPath.endsWith('.css') || targetPath.endsWith('.js');
        const query = isAsset ? (targetPath.includes('?') ? `&_v=${cacheBustTime}` : `?_v=${cacheBustTime}`) : '';
        return `${attr}="/api/preview/${projectId}/${targetPath}${query}"`;
      });

      // Also ensure relative CSS links like href="../css/styles.css" or href="css/styles.css" get fresh cache-busters
      textContent = textContent.replace(/<link\s+([^>]*?)href=["']([^"']+\.css)(?:\?[^"']*)?["']([^>]*?)>/gi, (match, before, cssPath, after) => {
        return `<link ${before}href="${cssPath}?_v=${cacheBustTime}"${after}>`;
      });

      const baseTag = `<base href="${previewBasePath}" />`;

      const injectedScripts = `
<!-- Live Preview Bridge -->
<script>
(function() {
  // 1. Live Console Forwarder
  const _log = console.log;
  const _error = console.error;
  const _warn = console.warn;
  window.addEventListener('error', function(e) {
    try {
      window.parent.postMessage({ type: 'iframe_console', level: 'error', text: 'Uncaught ' + e.message + ' at ' + (e.filename || '') + ':' + e.lineno }, '*');
    } catch {}
  });
  console.log = function(...args) {
    try {
      _log.apply(console, args);
      window.parent.postMessage({ type: 'iframe_console', level: 'log', text: args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ') }, '*');
    } catch {}
  };
  console.error = function(...args) {
    try {
      _error.apply(console, args);
      window.parent.postMessage({ type: 'iframe_console', level: 'error', text: args.map(String).join(' ') }, '*');
    } catch {}
  };
  console.warn = function(...args) {
    try {
      _warn.apply(console, args);
      window.parent.postMessage({ type: 'iframe_console', level: 'warn', text: args.map(String).join(' ') }, '*');
    } catch {}
  };

  // 2. Navigation Tracker
  function reportLocation() {
    try {
      const pathPart = window.location.pathname.replace('/api/preview/${projectId}', '') || '/';
      window.parent.postMessage({ type: 'preview_navigated', path: pathPart }, '*');
    } catch {}
  }
  window.addEventListener('load', reportLocation);
  window.addEventListener('popstate', reportLocation);

  // 3. Intercept all link clicks so navigation always stays within the preview sandbox
  document.addEventListener('click', function(e) {
    const a = e.target.closest('a');
    if (a && a.getAttribute('href')) {
      const href = a.getAttribute('href');
      // If external link, allow or let popout handle it
      if (href.startsWith('http://') || href.startsWith('https://') || href.startsWith('#') || href.startsWith('mailto:')) {
        return;
      }
      if (href.startsWith('/') && !href.startsWith('/api/preview/')) {
        e.preventDefault();
        window.location.href = '/api/preview/${projectId}' + href;
      }
    }
  });
})();
</script>
`;

      // Insert base tag right after <head>
      if (textContent.includes('<head>')) {
        textContent = textContent.replace('<head>', `<head>\n  ${baseTag}`);
      } else {
        textContent = `<head>${baseTag}</head>\n` + textContent;
      }

      // Insert scripts right before </head> or </body> or at end
      if (textContent.includes('</head>')) {
        textContent = textContent.replace('</head>', `${injectedScripts}\n</head>`);
      } else if (textContent.includes('</body>')) {
        textContent = textContent.replace('</body>', `${injectedScripts}\n</body>`);
      } else {
        textContent += injectedScripts;
      }
    }

    return new Response(textContent, {
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'X-Frame-Options': 'SAMEORIGIN'
      }
    });

  } catch (error) {
    console.error('Preview Server Error:', error);
    return new Response(`Preview Server Error: ${error.message}`, { status: 500 });
  }
}
