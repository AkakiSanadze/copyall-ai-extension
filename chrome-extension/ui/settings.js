/**
 * CopyAll AI - Shared Settings Module
 * Persists and loads UI/extraction preferences consistently across Panel and Background.
 */

export const SETTINGS_STORAGE_KEY = 'copyall_settings';

export const DEFAULT_SETTINGS = {
  lang: 'ka',
  alwaysOpenSidebar: false,
  outputFormat: 'xml',
  promptPreset: 'venice_continue',
  customPrompt: '',
  chunkLimit: '32000',
  cleanNoise: true,
  includeLinks: true,
  includeTables: true,
  includeMetadata: true,
  ytTranscript: true,
  ytTimestamps: false,
  ytDescription: true,
  ytComments: true,
  ytMaxComments: 50,
  xTargetLimit: 'Infinity',
  xAutoScrollOnExtract: true,
  xFetchListComments: true,
  xIncludeMultimedia: true,
  xVideoTranscripts: true
};

/**
 * Loads merged settings from storage.local, migrating legacy keys if present.
 */
export async function loadSettings(api) {
  const stored = await api.storage.local.get([
    SETTINGS_STORAGE_KEY,
    'copyall_lang',
    'alwaysOpenSidebar',
    'customPrompt'
  ]);

  const saved = stored?.[SETTINGS_STORAGE_KEY] || {};
  return {
    ...DEFAULT_SETTINGS,
    ...(stored?.copyall_lang ? { lang: stored.copyall_lang } : {}),
    ...(typeof stored?.alwaysOpenSidebar === 'boolean'
      ? { alwaysOpenSidebar: stored.alwaysOpenSidebar }
      : {}),
    ...(typeof stored?.customPrompt === 'string' && !saved.customPrompt
      ? { customPrompt: stored.customPrompt }
      : {}),
    ...saved
  };
}

/**
 * Persists partial settings updates into storage.local.
 */
export async function saveSettings(api, partial) {
  const current = await loadSettings(api);
  const next = { ...current, ...partial };
  await api.storage.local.set({
    [SETTINGS_STORAGE_KEY]: next,
    copyall_lang: next.lang,
    alwaysOpenSidebar: !!next.alwaysOpenSidebar,
    customPrompt: next.customPrompt || ''
  });
  return next;
}

/**
 * Maps UI settings object to content-script extraction options.
 */
export function buildExtractionOptions(settings) {
  const rawLimit = String(settings.xTargetLimit ?? 'Infinity');
  // For one-click extraction, cap 'Infinity' safely at 500 instead of silently capping at 100
  const xTargetCount = rawLimit === 'Infinity' ? 500 : parseInt(rawLimit, 10) || 100;

  return {
    cleanNoise: settings.cleanNoise !== false,
    includeLinks: settings.includeLinks !== false,
    includeTables: settings.includeTables !== false,
    includeMetadata: settings.includeMetadata !== false,
    ytTranscript: settings.ytTranscript !== false,
    ytTimestamps: Boolean(settings.ytTimestamps),
    ytDescription: settings.ytDescription !== false,
    ytComments: settings.ytComments !== false,
    ytMaxComments: parseInt(settings.ytMaxComments, 10) || 50,
    xAutoScrollOnExtract: settings.xAutoScrollOnExtract !== false,
    xTargetCount,
    xFetchListComments: settings.xFetchListComments !== false,
    xIncludeMultimedia: settings.xIncludeMultimedia !== false,
    xVideoTranscripts: settings.xVideoTranscripts !== false
  };
}
