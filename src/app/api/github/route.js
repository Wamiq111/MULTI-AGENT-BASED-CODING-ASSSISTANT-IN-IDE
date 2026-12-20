export async function POST(request) {
  try {
    const body = await request.json();
    const { action = 'push', token, repoName, isPrivate = false, commitMessage, files = {}, branch = 'main' } = body;

    if (!token || !token.trim()) {
      return Response.json({ error: 'GitHub Personal Access Token is required.' }, { status: 400 });
    }

    const cleanToken = token.trim();
    const authHeaders = {
      Authorization: `Bearer ${cleanToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Multi-Agent-Coding-Assistant-IDE'
    };

    // ── 1. Verify User Identity ──────────────────────────────────────────────
    const userRes = await fetch('https://api.github.com/user', { headers: authHeaders });
    if (!userRes.ok) {
      const errData = await userRes.json().catch(() => ({}));
      return Response.json({
        error: errData.message || 'Invalid GitHub token or insufficient permissions. Ensure token has "repo" scope.',
        status: userRes.status
      }, { status: 401 });
    }

    const userData = await userRes.json();
    const owner = userData.login;

    if (action === 'verify_token') {
      return Response.json({
        success: true,
        user: {
          login: userData.login,
          name: userData.name || userData.login,
          avatar: userData.avatar_url,
          html_url: userData.html_url
        }
      });
    }

    // ── 2. Validate & Sanitize Repository Name ────────────────────────────────
    if (!repoName || !repoName.trim()) {
      return Response.json({ error: 'Repository name is required.' }, { status: 400 });
    }

    const cleanRepoName = repoName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_.-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');

    if (!cleanRepoName) {
      return Response.json({ error: 'Invalid repository name. Use letters, numbers, hyphens, and periods.' }, { status: 400 });
    }

    // ── 3. Check or Create Repository on GitHub ───────────────────────────────
    let repoRes = await fetch(`https://api.github.com/repos/${owner}/${cleanRepoName}`, { headers: authHeaders });
    let repoData;

    if (repoRes.status === 404) {
      // Repository doesn't exist yet -> Create it automatically with auto_init: true!
      const createRes = await fetch('https://api.github.com/user/repos', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanRepoName,
          private: Boolean(isPrivate),
          auto_init: true,
          description: 'Created with Multi Agent Based Coding Assistant in IDE'
        })
      });

      if (!createRes.ok) {
        const createErr = await createRes.json().catch(() => ({}));
        return Response.json({
          error: createErr.message || `Failed to create repository "${cleanRepoName}". Check token permissions.`,
          details: createErr.errors
        }, { status: createRes.status });
      }

      repoData = await createRes.json();
      // Brief pause to allow GitHub Git DB to initialize after repo creation
      await new Promise(r => setTimeout(r, 1000));
    } else if (!repoRes.ok) {
      const repoErr = await repoRes.json().catch(() => ({}));
      return Response.json({ error: repoErr.message || 'Failed to inspect repository on GitHub.' }, { status: repoRes.status });
    } else {
      repoData = await repoRes.json();
    }

    // ── 3.5. Ensure Repository is Initialized (Fix for empty repo 409 error) ───
    // Low-level Git endpoints (/git/blobs) fail with 409 'Git Repository is empty.'
    // on uninitialized repos. We check and initialize with Contents API if empty.
    let isRepoEmpty = false;
    const branchesRes = await fetch(`https://api.github.com/repos/${owner}/${cleanRepoName}/branches`, {
      headers: authHeaders
    });

    if (branchesRes.ok) {
      const branchesList = await branchesRes.json();
      if (!Array.isArray(branchesList) || branchesList.length === 0) {
        isRepoEmpty = true;
      }
    } else if (branchesRes.status === 404 || branchesRes.status === 409) {
      isRepoEmpty = true;
    }

    if (isRepoEmpty) {
      // Pick existing README from files payload or create a clean one
      let initialReadmeContent = `# ${cleanRepoName}\n\nProject created with Multi Agent Based Coding Assistant in IDE.\n`;
      for (const [p, c] of Object.entries(files)) {
        if (p.toLowerCase().endsWith('readme.md') && typeof c === 'string' && c.trim()) {
          initialReadmeContent = c;
          break;
        }
      }

      const initContentsRes = await fetch(`https://api.github.com/repos/${owner}/${cleanRepoName}/contents/README.md`, {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Initial commit',
          content: Buffer.from(initialReadmeContent, 'utf-8').toString('base64'),
          branch: 'main'
        })
      });

      if (!initContentsRes.ok) {
        const initErr = await initContentsRes.json().catch(() => ({}));
        return Response.json({
          error: `Failed to initialize empty repository on GitHub: ${initErr.message || 'Contents initialization failed'}`
        }, { status: 500 });
      }

      // Allow GitHub git database to sync the new head
      await new Promise(r => setTimeout(r, 1200));
    }

    // ── 4. Upload Files as Git Blobs ──────────────────────────────────────────
    const allFiles = { ...files };

    const fileEntries = Object.entries(allFiles).filter(([p, content]) => {
      if (!p || typeof content !== 'string') return false;
      const lower = p.toLowerCase();
      // Never publish secrets: .env, .env.local, .env.production, ...
      if (/(^|\/)\.env(\.|$)/.test(lower)) return false;
      // Ignore system directories and package artifacts
      if (lower.includes('/node_modules/') || lower.includes('/.git/') || lower.includes('/.next/')) return false;
      return true;
    });

    if (fileEntries.length === 0) {
      return Response.json({ error: 'No workspace files found to push to GitHub.' }, { status: 400 });
    }

    const treeItems = [];

    for (const [filePath, fileContent] of fileEntries) {
      // Clean leading slashes
      const cleanPath = filePath.replace(/^[/\\]+/, '');
      if (!cleanPath) continue;

      const blobRes = await fetch(`https://api.github.com/repos/${owner}/${cleanRepoName}/git/blobs`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: fileContent,
          encoding: 'utf-8'
        })
      });

      if (!blobRes.ok) {
        const blobErr = await blobRes.json().catch(() => ({}));
        return Response.json({
          error: `Failed to upload "${cleanPath}" to GitHub: ${blobErr.message || 'Blob creation failed'}`
        }, { status: 500 });
      }

      const blobData = await blobRes.json();
      treeItems.push({
        path: cleanPath,
        mode: '100644', // standard file
        type: 'blob',
        sha: blobData.sha
      });
    }

    // ── 5. Detect Current Head Commit & Base Tree on Branch ─────────────────
    let parentSha = null;
    let baseTreeSha = null;
    let targetBranch = branch || 'main';

    const refRes = await fetch(`https://api.github.com/repos/${owner}/${cleanRepoName}/git/ref/heads/${targetBranch}`, {
      headers: authHeaders
    });

    if (refRes.ok) {
      const refData = await refRes.json();
      parentSha = refData.object?.sha || null;
    } else {
      // Try 'master' branch fallback
      const masterRes = await fetch(`https://api.github.com/repos/${owner}/${cleanRepoName}/git/ref/heads/master`, {
        headers: authHeaders
      });
      if (masterRes.ok) {
        const masterData = await masterRes.json();
        parentSha = masterData.object?.sha || null;
        targetBranch = 'master';
      }
    }

    if (parentSha) {
      try {
        const parentCommitRes = await fetch(`https://api.github.com/repos/${owner}/${cleanRepoName}/git/commits/${parentSha}`, {
          headers: authHeaders
        });
        if (parentCommitRes.ok) {
          const parentCommitData = await parentCommitRes.json();
          baseTreeSha = parentCommitData.tree?.sha || null;
        }
      } catch (err) {
        console.warn('Could not fetch parent commit tree, proceeding without base_tree:', err);
      }
    }

    // ── 6. Create Git Tree ────────────────────────────────────────────────────
    const treePayload = { tree: treeItems };
    if (baseTreeSha) {
      treePayload.base_tree = baseTreeSha;
    }

    const treeRes = await fetch(`https://api.github.com/repos/${owner}/${cleanRepoName}/git/trees`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify(treePayload)
    });

    if (!treeRes.ok) {
      const treeErr = await treeRes.json().catch(() => ({}));
      return Response.json({ error: `Failed to create Git tree: ${treeErr.message || 'Tree creation failed'}` }, { status: 500 });
    }

    const treeData = await treeRes.json();

    // ── 7. Create Git Commit ──────────────────────────────────────────────────
    const commitMsg = (commitMessage && commitMessage.trim()) || `Update from Multi-Agent Coding Assistant (${new Date().toISOString()})`;

    const commitRes = await fetch(`https://api.github.com/repos/${owner}/${cleanRepoName}/git/commits`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: commitMsg,
        tree: treeData.sha,
        parents: parentSha ? [parentSha] : []
      })
    });

    if (!commitRes.ok) {
      const commitErr = await commitRes.json().catch(() => ({}));
      return Response.json({ error: `Failed to create Git commit: ${commitErr.message || 'Commit creation failed'}` }, { status: 500 });
    }

    const commitData = await commitRes.json();
    const newCommitSha = commitData.sha;

    // ── 8. Update / Create Branch Reference ───────────────────────────────────
    if (parentSha) {
      // Existing branch -> update HEAD
      const updateRefRes = await fetch(`https://api.github.com/repos/${owner}/${cleanRepoName}/git/refs/heads/${targetBranch}`, {
        method: 'PATCH',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sha: newCommitSha,
          force: true
        })
      });

      if (!updateRefRes.ok) {
        // Fallback: try creating ref if PATCH returned 404/422
        const createRefRes = await fetch(`https://api.github.com/repos/${owner}/${cleanRepoName}/git/refs`, {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ref: `refs/heads/${targetBranch}`,
            sha: newCommitSha
          })
        });

        if (!createRefRes.ok) {
          const refErr = await updateRefRes.json().catch(() => ({}));
          return Response.json({ error: `Failed to update branch "${targetBranch}": ${refErr.message || 'Reference update failed'}` }, { status: 500 });
        }
      }
    } else {
      // Newly created empty repo -> create refs/heads/main
      const createRefRes = await fetch(`https://api.github.com/repos/${owner}/${cleanRepoName}/git/refs`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ref: `refs/heads/${targetBranch}`,
          sha: newCommitSha
        })
      });

      if (!createRefRes.ok) {
        const refErr = await createRefRes.json().catch(() => ({}));
        return Response.json({ error: `Failed to initialize branch "${targetBranch}": ${refErr.message || 'Reference creation failed'}` }, { status: 500 });
      }
    }

    return Response.json({
      success: true,
      repoUrl: repoData.html_url || `https://github.com/${owner}/${cleanRepoName}`,
      cloneUrl: repoData.clone_url || `https://github.com/${owner}/${cleanRepoName}.git`,
      repoName: cleanRepoName,
      owner,
      branch: targetBranch,
      commitSha: newCommitSha,
      filesUploaded: treeItems.length
    });

  } catch (error) {
    console.error('GitHub API error:', error);
    return Response.json({
      error: error.message || 'Failed to push project to GitHub.'
    }, { status: 500 });
  }
}
