/**
 * Per-model input-type preferences for QwenWork.
 * GET  /plugins/dsh-qwenwork/model-inputs?site=cn|intl
 * POST /plugins/dsh-qwenwork/model-inputs {site, updates:[{model, inputModalities}]}
 * POST /plugins/dsh-qwenwork/model-inputs {site, model, inputType, enabled}
 * inputModalities may be null to clear the override and inherit upstream.
 * All updates are validated before the one atomic configEditor edit; current
 * config is re-read inside the editor callback to preserve concurrent edits.
 * Owner only.
 */
import { normalizeSiteId, isKnownSite, redactSecrets } from '../vendor/dsh-qwenwork-connect/dist/core/index.js';
import { sendJson, pathnameOf } from './routes.js';
import {
  INPUT_TYPE_KEYS,
  normalizeModalities,
  readModalitiesConfig,
  upstreamModalities,
  withModelModalities,
  effectiveModalities,
} from './model-modalities.js';

export const MODEL_INPUTS_PATH = '/plugins/dsh-qwenwork/model-inputs';
const MAX_BODY_BYTES = 128 * 1024;

export class ModelInputsHttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
function invalid(code, message) {
  return new ModelInputsHttpError(400, code, message);
}

function readJson(req, signal) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => fail(new ModelInputsHttpError(499, 'request-aborted', '请求已取消'));
    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const timer = setTimeout(() => fail(new ModelInputsHttpError(400, 'body-timeout', '读取请求体超时')), 10_000);
    if (signal?.aborted) return fail(new ModelInputsHttpError(499, 'request-aborted', '请求已取消'));
    signal?.addEventListener('abort', onAbort, { once: true });
    req.on('data', (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.byteLength;
      if (total > MAX_BODY_BYTES) {
        req.destroy?.();
        fail(new ModelInputsHttpError(413, 'body-too-large', '请求体过大'));
      }
      chunks.push(buf);
    });
    req.on('end', () => {
      if (settled) return;
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
        settled = true;
        cleanup();
        resolve(parsed);
      } catch {
        fail(new ModelInputsHttpError(400, 'invalid-body', '请求体必须是 JSON 对象'));
      }
    });
    req.on('error', () => fail(new ModelInputsHttpError(400, 'invalid-body', '读取请求体失败')));
  });
}

/** Keep all unrelated raw fields and unwrap Schemastery volatile getters. */
export function plainConfig(raw) {
  let source = raw;
  if (typeof source?.get === 'function') {
    try { source = source.get(); } catch { return {}; }
  }
  const out = {};
  if (!source || typeof source !== 'object') return out;
  for (const [key, value] of Object.entries(source)) {
    let plain = value;
    if (typeof plain?.get === 'function') {
      try { plain = plain.get(); } catch { plain = undefined; }
    }
    out[key] = plain;
  }
  return out;
}

/** Validate one row update (strict types; no coercion). null clears the override. */
export function readUpdate(update) {
  if (!update || typeof update !== 'object' || Array.isArray(update)) return undefined;
  const model = typeof update.model === 'string' ? update.model.trim() : '';
  if (model === '') return undefined;
  if ('inputModalities' in update) {
    if (update.inputModalities === null) return { model, clear: true };
    const modalities = normalizeModalities(update.inputModalities);
    return modalities === undefined ? undefined : { model, inputModalities: modalities };
  }
  if (update.inputType !== 'text' && update.inputType !== 'image') return undefined;
  if (typeof update.enabled !== 'boolean') return undefined;
  return { model, inputType: update.inputType, enabled: update.enabled };
}

export function createModelInputRoutes(deps) {
  const edit = async (change) => {
    if (typeof deps.saveConfig === 'function') return deps.saveConfig(change);
    const editor = deps.rootCtx?.get?.('configEditor');
    const entry = deps.rootCtx?.fiber?.entry;
    if (!editor || !entry) throw new Error('DSH configEditor 服务不可用，无法保存输入类型');
    return editor.edit(entry, change);
  };
  return async function handleModelInputRoute(req, res, peer) {
    if (pathnameOf(req.url) !== MODEL_INPUTS_PATH) return false;
    if (peer?.principal?.kind !== 'owner') {
      sendJson(res, 403, { error: 'forbidden' });
      return true;
    }
    const method = (req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'POST') {
      sendJson(res, 405, { error: 'method-not-allowed' });
      return true;
    }
    const controller = new AbortController();
    const onClose = () => { if (!res.writableEnded) controller.abort(); };
    res.on?.('close', onClose);
    try {
      if (method === 'GET') {
        const url = new URL(req.url || MODEL_INPUTS_PATH, 'http://localhost');
        const requested = url.searchParams.get('site');
        if (requested !== null && !isKnownSite(requested)) {
          sendJson(res, 400, { error: 'invalid-site' });
          return true;
        }
        const site = normalizeSiteId(requested);
        const raw = plainConfig(deps.getConfig?.());
        sendJson(res, 200, {
          ok: true, site,
          inputModalities: readModalitiesConfig(raw)[site] ?? {},
          allowed: [...INPUT_TYPE_KEYS],
        });
        return true;
      }
      const body = await readJson(req, controller.signal);
      if (!isKnownSite(body.site)) {
        throw invalid('invalid-site', '站点无效');
      }
      const site = normalizeSiteId(body.site);
      const list = Array.isArray(body.updates) ? body.updates : [body];
      const updates = list.map(readUpdate);
      if (list.length === 0 || updates.some((u) => u === undefined)) {
        throw invalid('invalid-input-types', '需要提供有效模型及至少一种输入类型（文字或图片）');
      }
      if (new Set(updates.map((u) => u.model)).size !== updates.length) {
        throw invalid('duplicate-model', '同一批请求不能重复修改同一个模型');
      }
      const currentModels = new Map((deps.getModels?.(site) ?? []).map((m) => [m.id, m]));
      // Validate every row against the catalog before taking the editor lock.
      const before = plainConfig(deps.getConfig?.());
      const preflight = buildPatch(before, site, updates, currentModels);
      if (!sameOverrides(readModalitiesConfig(before), readModalitiesConfig(preflight))) {
        await edit((current) => {
          // Re-read inside the lock so concurrent fingerprint/settings edits survive.
          const models = new Map((deps.getModels?.(site) ?? []).map((m) => [m.id, m]));
          return buildPatch(plainConfig(current), site, updates, models);
        });
      }
      const after = plainConfig(deps.getConfig?.());
      const configured = readModalitiesConfig(after)[site] ?? {};
      const inputModalities = Object.fromEntries(updates.map((u) => [
        u.model,
        configured[u.model] ?? effectiveModalities(after, site, currentModels.get(u.model)),
      ]));
      sendJson(res, 200, { ok: true, site, inputModalities, overrides: configured });
      return true;
    } catch (error) {
      if (controller.signal.aborted) return true;
      if (error instanceof ModelInputsHttpError) {
        sendJson(res, error.status, { error: error.code, hint: error.message, message: error.message });
        return true;
      }
      // Internal failures can carry local paths; never echo them raw.
      deps.rootCtx?.logger?.warn?.('dsh-qwenwork: model-inputs failed', error);
      const message = redactSecrets(error, 200);
      sendJson(res, 500, { error: 'input-types-save-failed', hint: message, message });
      return true;
    } finally {
      res.off?.('close', onClose);
    }
  };
}

/** Apply one validated batch to a raw config; throws ModelInputsHttpError on any bad row. */
function buildPatch(raw, site, updates, models) {
  let next = raw;
  for (const update of updates) {
    const model = models.get(update.model);
    if (model === undefined) {
      throw new ModelInputsHttpError(404, 'model-not-found', `模型不存在：${update.model}`);
    }
    const value = resolveUpdate(next, site, update, model);
    if (value === undefined) continue;
    const result = withModelModalities(next, site, update.model, value);
    if (!result.ok) throw invalid('invalid-input-types', result.error);
    next = result.patch;
  }
  return next;
}

function sameOverrides(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Convert an API row (explicit set, clear, or single type toggle) into the
 * value expected by withModelModalities: an array, null (clear the override and
 * inherit upstream again) or undefined (nothing to write). Toggling a type
 * that is already in that state writes nothing, and a choice equal to the
 * upstream capability is stored as inheritance rather than a frozen override.
 */
function resolveUpdate(raw, site, update, model) {
  if (update.clear === true) return null;
  const upstream = upstreamModalities(model);
  const sameAs = (left, right) => left.length === right.length && left.every((kind, i) => kind === right[i]);
  if (update.inputModalities !== undefined) {
    return sameAs(update.inputModalities, upstream) ? null : update.inputModalities;
  }
  const current = effectiveModalities(raw, site, model);
  if (update.enabled) {
    if (current.includes(update.inputType)) return undefined;
    const next = normalizeModalities([...current, update.inputType]);
    return sameAs(next, upstream) ? null : next;
  }
  if (!current.includes(update.inputType)) return undefined;
  const next = normalizeModalities(current.filter((kind) => kind !== update.inputType));
  if (next === undefined) {
    throw invalid('keep-one-input-type', '每个模型至少保留一种输入类型');
  }
  return sameAs(next, upstream) ? null : next;
}
