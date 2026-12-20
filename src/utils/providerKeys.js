/**
 * Server-only access to the platform's shared provider keys (from .env.local).
 * These keys never reach the browser; they back the shared, per-user-limited quota.
 * Users who bring their own key (BYOK) bypass the shared quota entirely.
 */
const ENV_NAMES = {
  groq: ['GROQ_API_KEY', 'NEXT_PUBLIC_GROQ_API_KEY'],
  openai: ['OPENAI_API_KEY', 'NEXT_PUBLIC_OPENAI_API_KEY'],
  claude: ['ANTHROPIC_API_KEY', 'CLAUDE_API_KEY', 'NEXT_PUBLIC_CLAUDE_API_KEY'],
  gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'NEXT_PUBLIC_GEMINI_API_KEY'],
  deepseek: ['DEEPSEEK_API_KEY', 'NEXT_PUBLIC_DEEPSEEK_API_KEY']
};

export const PROVIDERS = Object.keys(ENV_NAMES);

/** Maps a model selector id ("gemini-pro", "chatgpt", …) to its provider. */
export function providerOf(modelId) {
  const m = String(modelId || 'groq').toLowerCase();
  if (m.startsWith('gemini')) return 'gemini';
  if (m.startsWith('claude')) return 'claude';
  if (m === 'chatgpt' || m.startsWith('openai')) return 'openai';
  if (m.startsWith('deepseek')) return 'deepseek';
  return 'groq';
}

export function getSharedKey(provider) {
  for (const name of ENV_NAMES[provider] || []) {
    const v = (process.env[name] || '').trim();
    if (v) return v;
  }
  return '';
}

/** Optional Anthropic-compatible endpoint and model name used with the shared Claude key. */
export function getClaudeEndpoint() {
  return {
    baseUrl: (process.env.CLAUDE_BASE_URL || '').trim(),
    model: (process.env.CLAUDE_MODEL || '').trim()
  };
}

export function sharedProviders() {
  return PROVIDERS.filter(p => Boolean(getSharedKey(p)));
}
