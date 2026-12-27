/**
 * Per-model input types for QwenWork.
 *
 * Upstream advertises vision support; DSH trusts adapter metadata for image
 * admission. User choices persist in plugin config as
 * inputModalities[site][modelId] = ["text", "image"] (a non-empty subset).
 * An absent key inherits upstream. Effective entries align supportsImages so
 * vendor request serialization, pricing and DSH admission use the same answer.
 */
import { SITE_IDS, isKnownSite, normalizeSiteId, siteIdOfProvider } from '../vendor/dsh-qwenwork-connect/dist/core/index.js';
import {
  offloadedImageText,
  requestImageHandleText,
  resolveImageAttachmentAccess,
  textOnlyImageText,
} from '@deepseek-ai/dsh-llm';

export const INPUT_TYPE_KEYS = Object.freeze(['text', 'image']);
export const MODEL_MODALITIES_CONFIG_KEY = 'inputModalities';

/** Non-empty unique subset of text/image, in canonical order, or undefined. */
export function normalizeModalities(value) {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const present = new Set();
  for (const item of value) {
    if (typeof item !== 'string' || !INPUT_TYPE_KEYS.includes(item) || present.has(item)) return undefined;
    present.add(item);
  }
  return INPUT_TYPE_KEYS.filter((key) => present.has(key));
}

/** Upstream model capability (vendor entries expose supportsImages). */
export function upstreamModalities(entry) {
  return entry?.supportsImages === true ? ['text', 'image'] : ['text'];
}

/** Read valid configured entries for known sites; unwrap volatile refs if present. */
export function readModalitiesConfig(raw) {
  if (!raw || typeof raw !== 'object') return {};
  if (!Object.prototype.hasOwnProperty.call(raw, MODEL_MODALITIES_CONFIG_KEY)) return {};
  // Raw config carries each volatile group as a {get()} ref on a plain object.
  const direct = raw[MODEL_MODALITIES_CONFIG_KEY];
  let rec;
  try { rec = typeof direct?.get === 'function' ? direct.get() : direct; } catch { rec = undefined; }
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return {};
  const out = {};
  for (const siteId of SITE_IDS) {
    const entries = rec[siteId];
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) continue;
    const clean = {};
    for (const [id, value] of Object.entries(entries)) {
      const modalities = normalizeModalities(value);
      if (id.trim() !== '' && modalities !== undefined) clean[id] = modalities;
    }
    if (Object.keys(clean).length > 0) out[siteId] = clean;
  }
  return out;
}

/** Effective input types for one entry; unknown site IDs never fall back to cn overrides. */
export function effectiveModalities(raw, siteId, entry) {
  if (!entry) return undefined;
  if (!isKnownSite(siteId)) return upstreamModalities(entry);
  const site = normalizeSiteId(siteId);
  const explicit = readModalitiesConfig(raw)[site]?.[entry.id];
  return explicit === undefined ? upstreamModalities(entry) : explicit;
}

/**
 * Persist one model's input types. value=null removes the override and restores
 * inheritance. The returned patch preserves all unrelated raw config keys and
 * is computed from current by the caller (never an older request snapshot).
 */
export function withModelModalities(raw, siteId, modelId, value) {
  const cleanModel = typeof modelId === 'string' ? modelId.trim() : '';
  if (!isKnownSite(siteId) || cleanModel === '') return { ok: false, error: '站点或模型 ID 无效。' };
  const site = normalizeSiteId(siteId);
  if (value === undefined) return { ok: true, patch: { ...raw } };
  const existing = readModalitiesConfig(raw);
  const siteEntries = { ...(existing[site] ?? {}) };
  if (value === null) {
    delete siteEntries[cleanModel];
  } else {
    const modalities = normalizeModalities(value);
    if (modalities === undefined) return { ok: false, error: '输入类型仅接受文字或图片，且每个模型至少保留一种。' };
    siteEntries[cleanModel] = modalities;
  }
  const next = { ...existing };
  if (Object.keys(siteEntries).length > 0) next[site] = siteEntries;
  else delete next[site];
  return { ok: true, patch: { ...raw, [MODEL_MODALITIES_CONFIG_KEY]: next } };
}

/** Effective catalog entry; unchanged entries retain their original identity. */
export function effectiveEntry(raw, siteId, entry) {
  if (!entry) return entry;
  const inputModalities = effectiveModalities(raw, siteId, entry);
  const upstream = upstreamModalities(entry);
  if (inputModalities.length === upstream.length && inputModalities.every((x, i) => x === upstream[i])) return entry;
  return { ...entry, supportsImages: inputModalities.includes('image'), inputModalities };
}

/** Mirrors the vendor request-target sizing so pricing matches what is sent. */
function requestImageSize(image, budget) {
  const width = Math.max(1, Math.round(image.width));
  const height = Math.max(1, Math.round(image.height));
  const maxPixels = budget.pixelBudget;
  const maxDimension = 8000;
  const pixelScale = width * height > maxPixels ? Math.sqrt(maxPixels / (width * height)) : 1;
  const dimScale = Math.max(width, height) > maxDimension ? maxDimension / Math.max(width, height) : 1;
  const scale = Math.min(pixelScale, dimScale);
  return scale >= 1
    ? { width, height }
    : { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

function visualTokens(width, height) {
  return Math.max(85, Math.ceil(width * height / 750));
}

/**
 * Decorate QwenWork's adapter at the host boundary. Each call reads persisted
 * config once. Effective entries reach DSH admission (resolvedModel and
 * listModels) and vendor request serialization (ctx.entry.supportsImages).
 * Only image pricing needs re-evaluation when the option differs from upstream.
 */
export function withModelModalitiesAdapter(adapter, { runtimes, readConfig = () => ({}) }) {
  const configNow = () => (typeof readConfig === 'function' ? readConfig() : readConfig);
  const decorateRuntime = (runtime, entry) => effectiveEntry(configNow(), runtime.siteId, entry);
  const wrapContext = (ctx) => {
    const entry = decorateRuntime(ctx.runtime, ctx.entry);
    if (entry === ctx.entry) return ctx;
    return { ...ctx, entry, resolvedModel: { ...ctx.resolvedModel, inputModalities: entry.inputModalities } };
  };
  const originalResolveContext = adapter.resolveCallContext.bind(adapter);
  adapter.resolveCallContext = async function(provider, model, signal) {
    return wrapContext(await originalResolveContext(provider, model, signal));
  };
  const originalListModels = adapter.listModels.bind(adapter);
  adapter.listModels = async function(provider) {
    const runtime = adapter.runtimeForProvider(provider);
    const models = await originalListModels(provider);
    const raw = configNow();
    return models.map((info) => {
      const entry = runtime.findModel(info.id);
      return entry === undefined ? info : { ...info, inputModalities: effectiveModalities(raw, runtime.siteId, entry) };
    });
  };
  const originalPricing = adapter.imageRequestPricing.bind(adapter);
  adapter.imageRequestPricing = function(provider, model) {
    const runtime = runtimes.get(siteIdForProvider(provider));
    if (runtime === undefined) return originalPricing(provider, model);
    const entry = runtime.findModel(model);
    if (entry === undefined) return originalPricing(provider, model);
    const effective = decorateRuntime(runtime, entry);
    if (effective === entry) return originalPricing(provider, model);
    const original = originalPricing(provider, model);
    if (original === undefined) return original;
    const attachments = adapter.getAttachments?.();
    const fsService = adapter.getFs?.();
    const access = (ref) => (attachments === undefined || fsService === undefined
      ? undefined
      : resolveImageAttachmentAccess(attachments, (hostPath) => fsService.processPathFromHostPath(hostPath), ref));
    return {
      priceImages(images) {
        const budget = runtime.config().images;
        return images.map((block) => {
          if (block.offloaded === true) {
            // Already offloaded by budget: keep the read-only recovery path even
            // when the model's input type is later toggled to text-only (same as vendor).
            return { visualTokens: 0, text: offloadedImageText(block.attachment, access(block.attachment)) };
          }
          if (!effective.supportsImages) {
            // Image disabled: the serializer sends DSH's text-only placeholder.
            return { visualTokens: 0, text: textOnlyImageText(block.attachment) };
          }
          // Image enabled on a non-VL model: the serializer now sends real
          // image bytes, so meter the same vision tokens and handle text.
          const target = requestImageSize(block.attachment, budget);
          return {
            visualTokens: visualTokens(target.width, target.height),
            text: requestImageHandleText(block.attachment, target, access(block.attachment)),
          };
        });
      },
    };
  };
  return adapter;
}

function siteIdForProvider(provider) {
  // Same lookup as the vendor adapter, so a renamed or added site stays in sync.
  return siteIdOfProvider(provider);
}
