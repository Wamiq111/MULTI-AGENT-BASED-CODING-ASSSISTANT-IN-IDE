'use client';
/**
 * Bring-your-own-key storage — strictly per signed-in user.
 *
 * Keys live in this browser under `<userId>_<provider>_api_key` and are only sent with that
 * user's own agent requests. There is deliberately no global / unscoped slot any more: the old
 * `<provider>_api_key` copies let one account's key be used by whoever signed in next on the
 * same browser, so they are purged on load.
 */
export const BYOK_PROVIDERS = ['groq', 'openai', 'claude', 'gemini', 'deepseek'];

export const providerOfModel = (modelId) => {
  const m = String(modelId || 'groq').toLowerCase();
  if (m.startsWith('gemini')) return 'gemini';
  if (m.startsWith('claude')) return 'claude';
  if (m === 'chatgpt' || m.startsWith('openai')) return 'openai';
  if (m.startsWith('deepseek')) return 'deepseek';
  return 'groq';
};

const slot = (userId, provider) => `${userId}_${provider}_api_key`;

export function purgeLegacyGlobalKeys() {
  if (typeof window === 'undefined') return;
  try {
    for (const p of BYOK_PROVIDERS) localStorage.removeItem(`${p}_api_key`);
  } catch { /* storage unavailable */ }
}

export function getByokKey(userId, provider) {
  if (typeof window === 'undefined' || !userId) return '';
  try { return (localStorage.getItem(slot(userId, provider)) || '').trim(); } catch { return ''; }
}

export function setByokKey(userId, provider, key) {
  if (typeof window === 'undefined' || !userId) return;
  const v = String(key || '').trim();
  try {
    if (v) localStorage.setItem(slot(userId, provider), v);
    else localStorage.removeItem(slot(userId, provider));
  } catch { /* storage unavailable */ }
  window.dispatchEvent(new CustomEvent('byok_keys_changed', { detail: { provider, userId } }));
}

export const removeByokKey = (userId, provider) => setByokKey(userId, provider, '');

export function byokStatus(userId) {
  return Object.fromEntries(BYOK_PROVIDERS.map(p => [p, Boolean(getByokKey(userId, p))]));
}
