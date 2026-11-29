import { nativeImage, safeStorage } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_TAGGER_VOCABULARY,
  TAGGER_PROVIDER_PRESETS,
  type AnalyzeImageInput,
  type AnalyzeLibraryImageInput,
  type AnalyzeStagedInput,
  type SaveTaggerSettingsInput,
  type SuggestedTag,
  type TaggerProviderId,
  type TaggerSettings,
  type TaggerSettingsDraft,
  type TaggerTestResult,
  type TagSuggestionResult,
} from '../../shared/tagger'

interface PersistedTaggerSettings extends TaggerSettingsDraft {
  version: 1
  encryptedApiKeys?: Partial<Record<TaggerProviderId, string>>
}

interface ResolvedProvider {
  baseUrl: string
  model: string
  apiKey: string
}

let settingsFile = ''
let stagingDirectory = ''

const DEFAULT_SETTINGS: TaggerSettingsDraft = {
  enabled: true,
  provider: 'lmstudio',
  baseUrl: TAGGER_PROVIDER_PRESETS.lmstudio.baseUrl,
  model: TAGGER_PROVIDER_PRESETS.lmstudio.model,
  autoAnalyze: false,
  maxTags: 5,
  maxConcurrency: 2,
  vocabulary: DEFAULT_TAGGER_VOCABULARY,
}

export function initTagger(userDataDir: string, stagingDir: string) {
  settingsFile = path.join(userDataDir, 'tagger-settings.json')
  stagingDirectory = stagingDir
}

function normalizeBaseUrl(value: string) {
  return value.trim().replace(/\/+$/, '')
}

function normalizeDraft(draft: Partial<TaggerSettingsDraft>): TaggerSettingsDraft {
  const requestedProvider = draft.provider
  const provider: TaggerProviderId =
    typeof requestedProvider === 'string' && requestedProvider in TAGGER_PROVIDER_PRESETS
      ? requestedProvider
      : DEFAULT_SETTINGS.provider
  const preset = TAGGER_PROVIDER_PRESETS[provider]
  const vocabulary = Array.from(
    new Set(
      (Array.isArray(draft.vocabulary) ? draft.vocabulary : DEFAULT_SETTINGS.vocabulary)
        .map(normalizeTag)
        .filter(Boolean),
    ),
  )
  const maxTags = Math.min(8, Math.max(1, Number(draft.maxTags) || DEFAULT_SETTINGS.maxTags))
  const maxConcurrency = Math.min(
    8,
    Math.max(1, Number(draft.maxConcurrency) || DEFAULT_SETTINGS.maxConcurrency),
  )
  return {
    enabled: draft.enabled !== false,
    provider,
    baseUrl: normalizeBaseUrl(String(draft.baseUrl ?? preset.baseUrl)) || preset.baseUrl,
    model: String(draft.model ?? preset.model).trim(),
    autoAnalyze: draft.autoAnalyze === true,
    maxTags,
    maxConcurrency,
    vocabulary,
  }
}

async function loadPersisted(): Promise<PersistedTaggerSettings> {
  try {
    const raw = await fs.readFile(settingsFile, 'utf8')
    const parsed = JSON.parse(raw) as Partial<PersistedTaggerSettings>
    return { ...normalizeDraft(parsed), version: 1, encryptedApiKeys: parsed.encryptedApiKeys ?? {} }
  } catch {
    return { ...DEFAULT_SETTINGS, version: 1, encryptedApiKeys: {} }
  }
}

function toPublicSettings(persisted: PersistedTaggerSettings): TaggerSettings {
  const { encryptedApiKeys, ...settings } = persisted
  return {
    ...settings,
    apiKeyPresent: Boolean(encryptedApiKeys?.[persisted.provider]),
  }
}

async function writePersisted(settings: PersistedTaggerSettings) {
  const tmp = `${settingsFile}.tmp`
  await fs.writeFile(tmp, JSON.stringify(settings), 'utf8')
  await fs.rename(tmp, settingsFile)
}

export async function getTaggerSettings(): Promise<TaggerSettings> {
  return toPublicSettings(await loadPersisted())
}

export async function saveTaggerSettings(input: SaveTaggerSettingsInput): Promise<TaggerSettings> {
  const current = await loadPersisted()
  const draft = normalizeDraft(input.settings)
  const encryptedApiKeys = { ...(current.encryptedApiKeys ?? {}) }

  if (input.apiKey !== undefined) {
    if (input.apiKey === null || input.apiKey.trim() === '') {
      delete encryptedApiKeys[draft.provider]
    } else {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('系统加密服务不可用，无法安全保存 API Key')
      }
      encryptedApiKeys[draft.provider] = safeStorage.encryptString(input.apiKey.trim()).toString('base64')
    }
  }

  const next: PersistedTaggerSettings = {
    ...draft,
    version: 1,
    encryptedApiKeys,
  }
  await writePersisted(next)
  return toPublicSettings(next)
}

function decryptApiKey(settings: PersistedTaggerSettings): string {
  const encrypted = settings.encryptedApiKeys?.[settings.provider]
  if (!encrypted || !safeStorage.isEncryptionAvailable()) return ''
  try {
    return safeStorage.decryptString(Buffer.from(encrypted, 'base64'))
  } catch {
    return ''
  }
}

function resolveProvider(
  draft: TaggerSettingsDraft,
  apiKeyOverride?: string | null,
  storedKey = '',
): ResolvedProvider {
  const apiKey = apiKeyOverride === undefined
    ? storedKey
    : apiKeyOverride === null
      ? ''
      : apiKeyOverride.trim()
  return {
    baseUrl: normalizeBaseUrl(draft.baseUrl),
    model: draft.model.trim(),
    apiKey,
  }
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

function authHeaders(apiKey: string): Record<string, string> {
  return apiKey ? { authorization: `Bearer ${apiKey}` } : {}
}

function makeTestImageJpeg() {
  const width = 64
  const height = 64
  const pixels = Buffer.alloc(width * height * 4)
  for (let i = 0; i < width * height; i += 1) {
    const offset = i * 4
    pixels[offset] = 0
    pixels[offset + 1] = 0
    pixels[offset + 2] = 255
    pixels[offset + 3] = 255
  }
  return nativeImage.createFromBitmap(pixels, { width, height }).toJPEG(90)
}

async function chatCompletion(provider: ResolvedProvider, body: unknown, timeoutMs: number) {
  if (!provider.baseUrl) throw new Error('请填写接口地址')
  if (!provider.model) throw new Error('请填写模型 ID')

  const response = await fetchWithTimeout(
    `${provider.baseUrl}/chat/completions`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...authHeaders(provider.apiKey),
      },
      body: JSON.stringify(body),
    },
    timeoutMs,
  )

  const responseText = await response.text()
  if (!response.ok) {
    throw new Error(`接口返回 ${response.status}：${responseText.slice(0, 300)}`)
  }
  return JSON.parse(responseText) as {
    choices?: Array<{ message?: { content?: unknown } }>
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Local inference engines (LM Studio etc.) intermittently fail a whole request
// with HTTP 5xx, an aborted stream, or a 400 wrapping an engine code 500.
function isRetryableEngineError(status: number, text: string): boolean {
  if (status >= 500) return true
  if (status === 400 && /predict stream|engine/i.test(text) && /"code"\s*:\s*5\d\d/.test(text)) return true
  return false
}

async function analyzeCompletionWithRetry(
  provider: ResolvedProvider,
  body: unknown,
  timeoutMs: number,
): Promise<{ choices?: Array<{ message?: { content?: unknown } }> }> {
  const attempts = 3
  let lastError: unknown
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await chatCompletion(provider, body, timeoutMs)
    } catch (error) {
      lastError = error
      const message = error instanceof Error ? error.message : String(error)
      const match = /接口返回 (\d{3})/.exec(message)
      const retryable = match ? isRetryableEngineError(Number(match[1]), message) : attempt < attempts
      if (!retryable || attempt === attempts) throw error
      await sleep(1500 * attempt)
    }
  }
  throw lastError instanceof Error ? lastError : new Error('识别失败')
}

export async function testTaggerProvider(input: SaveTaggerSettingsInput): Promise<TaggerTestResult> {
  const persisted = await loadPersisted()
  const draft = normalizeDraft(input.settings)
  const provider = resolveProvider(draft, input.apiKey, decryptApiKey(persisted))

  try {
    const modelsResponse = await fetchWithTimeout(
      `${provider.baseUrl}/models`,
      { headers: { ...authHeaders(provider.apiKey) } },
      10000,
    )
    if (!modelsResponse.ok) {
      return {
        ok: false,
        connected: false,
        visionSupported: false,
        message: modelsResponse.status === 401 || modelsResponse.status === 403
          ? '鉴权失败，请检查 API Key'
          : `无法连接模型服务（${modelsResponse.status}）`,
      }
    }

    const jpeg = makeTestImageJpeg()
    try {
      const data = await chatCompletion(
        provider,
        {
          model: provider.model,
          max_tokens: 80,
          temperature: 0,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: '这是视觉能力测试。说明这张测试图的主色，只返回 JSON：{"color":"颜色"}',
                },
                {
                  type: 'image_url',
                  image_url: { url: `data:image/jpeg;base64,${jpeg.toString('base64')}` },
                },
              ],
            },
          ],
        },
        30000,
      )
      const content = String(data.choices?.[0]?.message?.content ?? '')
      const visionSupported = /红|red/i.test(content)
      return {
        ok: visionSupported,
        connected: true,
        visionSupported,
        model: provider.model,
        message: visionSupported
          ? '连接正常，模型支持图片输入'
          : '服务可连接，但未能确认模型支持图片输入；请确认加载的是 VL 视觉模型',
      }
    } catch (error) {
      return {
        ok: false,
        connected: true,
        visionSupported: false,
        model: provider.model,
        message: error instanceof Error
          ? `服务可连接，但当前模型不支持图片输入：${error.message}`
          : '服务可连接，但当前模型不支持图片输入',
      }
    }
  } catch (error) {
    return {
      ok: false,
      connected: false,
      visionSupported: false,
      message: error instanceof Error ? error.message : '连接失败',
    }
  }
}

function normalizeTag(value: unknown): string {
  return String(value ?? '')
    .replace(/^#+/, '')
    .replace(/[#，,、；;]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16)
}

// Models sometimes return multiple labels inside one string
// (e.g. "动漫角色,情绪表达，日常、可爱"); split them into separate tags.
function splitTagPieces(value: unknown): string[] {
  return String(value ?? '')
    .split(/[,，、;；]+/)
    .map((piece) => normalizeTag(piece))
    .filter((piece) => piece.length > 0)
}

function extractJsonObject(text: string): unknown | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
}

function normalizeTitle(value: unknown): string {
  return String(value ?? '')
    .replace(/^#+/, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[#《》【】\[\]（）()"'“”‘’！!？?。，,.~～…]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16)
}

function parseTitle(content: string): string {
  const parsed = extractJsonObject(content) as { title?: unknown; name?: unknown } | null
  return normalizeTitle(parsed?.title ?? parsed?.name)
}

function parseTags(content: string, knownTags: Set<string>, maxTags: number): SuggestedTag[] {
  const parsed = extractJsonObject(content) as { tags?: unknown } | null
  const rawTags = Array.isArray(parsed?.tags) ? parsed.tags : []
  const candidates = rawTags
    .flatMap((item): SuggestedTag[] => {
      if (typeof item === 'string') {
        return splitTagPieces(item).map((tag) => ({
          tag,
          confidence: 0.8,
          known: knownTags.has(tag),
        }))
      }
      if (item && typeof item === 'object') {
        const record = item as Record<string, unknown>
        const rawLabel = record.tag ?? record.name ?? record.label
        let confidence = Number(record.confidence ?? record.score ?? 0.8)
        if (!Number.isFinite(confidence)) confidence = 0.8
        if (confidence > 1) confidence /= 100
        confidence = Math.min(1, Math.max(0, confidence))
        return splitTagPieces(rawLabel).map((tag) => ({
          tag,
          confidence,
          known: knownTags.has(tag),
        }))
      }
      return []
    })

  const unique = new Map<string, SuggestedTag>()
  candidates.forEach((item) => {
    const existing = unique.get(item.tag)
    if (!existing || item.confidence > existing.confidence) unique.set(item.tag, item)
  })

  const sorted = Array.from(unique.values()).sort((a, b) => {
    if (a.known !== b.known) return a.known ? -1 : 1
    return b.confidence - a.confidence
  })
  const known = sorted.filter((item) => item.known).slice(0, maxTags)
  const remainingSlots = Math.max(0, maxTags - known.length)
  const unknown = sorted.filter((item) => !item.known).slice(0, Math.min(2, remainingSlots))
  return [...known, ...unknown]
}

function createVisionJpeg(filePath: string) {
  const image = nativeImage.createFromPath(filePath)
  const size = image.getSize()
  if (image.isEmpty() || size.width === 0 || size.height === 0) {
    throw new Error('图片解码失败')
  }
  const longest = Math.max(size.width, size.height)
  const prepared = longest > 1024
    ? image.resize({ width: Math.round((size.width / longest) * 1024), height: Math.round((size.height / longest) * 1024) })
    : image
  const jpeg = prepared.toJPEG(82)
  if (jpeg.length === 0) throw new Error('图片转换失败')
  return jpeg
}

async function analyzeOne(
  imageInput: AnalyzeImageInput,
  vocabulary: string[],
  sourceDirectory: string,
): Promise<TagSuggestionResult> {
  const { fileName, imageDataUrl } = imageInput
  const resolved = path.resolve(sourceDirectory, fileName)
  if (!resolved.startsWith(sourceDirectory + path.sep)) {
    return { fileName, status: 'error', tags: [], error: '非法文件路径' }
  }

  try {
    const persisted = await loadPersisted()
    if (!persisted.enabled) throw new Error('请先在智能标签设置中启用 AI 识别')
    const provider = resolveProvider(persisted, undefined, decryptApiKey(persisted))
    let dataUrl = imageDataUrl
    if (!dataUrl?.startsWith('data:image/jpeg;base64,')) {
      const jpeg = createVisionJpeg(resolved)
      dataUrl = `data:image/jpeg;base64,${jpeg.toString('base64')}`
    }
    const knownTags = new Set(vocabulary.map(normalizeTag).filter(Boolean))
    const content = await analyzeCompletionWithRetry(
      provider,
      {
        model: provider.model,
        max_tokens: 500,
        temperature: 0.2,
        messages: [
          {
            role: 'system',
            content: [
              '你是中文表情包命名与标签助手。',
              '结合画面、图中文字、角色、情绪、动作、场景和网络梗语境判断。',
              '命名规则（title）：',
              '1. 如果图中有明确文字（台词、配文、梗文字），直接提取最核心、最有代表性的短句作为名称，去掉换行、语气标点和署名，保留原句风格；',
              '2. 如果图中没有文字，根据画面角色、情绪、动作或梗点自由生成一个2到8个汉字的生动名称，不受词表限制；',
              '3. 名称不超过16个汉字，不要加书名号、引号或#号。',
              '4. 如果可以识别到角色名，返回标签中包含角色名。',
              '标签规则（tags）：优先使用给定词表中的标签，允许最多两个简短准确的新标签。',
              '标签必须是简短中文词组，不带#号，每个不超过8个汉字。',
              '只返回 JSON：{"title":"名称","tags":[{"tag":"标签","confidence":0.9}]}',
              `可选词表：${Array.from(knownTags).join('、')}`,
            ].join('\n'),
          },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `请为这张表情包生成一个名称，并返回最多${persisted.maxTags}个标签。有文字时名称取自图中文字，无文字时自由命名。`,
              },
              {
                type: 'image_url',
                image_url: { url: dataUrl },
              },
            ],
          },
        ],
      },
      60000,
    )
    const text = String(content.choices?.[0]?.message?.content ?? '')
    return {
      fileName,
      status: 'ready',
      title: parseTitle(text) || undefined,
      tags: parseTags(text, knownTags, persisted.maxTags),
    }
  } catch (error) {
    return {
      fileName,
      status: 'error',
      tags: [],
      error: error instanceof Error ? error.message : '识别失败',
    }
  }
}

export async function analyzeStagedImages(input: AnalyzeStagedInput): Promise<TagSuggestionResult[]> {
  const images = new Map<string, AnalyzeImageInput>()
  for (const image of input.images ?? []) {
    if (path.isAbsolute(image.fileName) || image.fileName.includes('..')) continue
    if (!images.has(image.fileName)) images.set(image.fileName, image)
  }
  const vocabulary = Array.from(new Set((input.vocabulary ?? []).map(normalizeTag).filter(Boolean)))
  const results: TagSuggestionResult[] = []
  for (const image of images.values()) {
    results.push(await analyzeOne(image, vocabulary, stagingDirectory))
  }
  return results
}

export function analyzeLibraryImage(
  input: AnalyzeLibraryImageInput,
  libraryDirectory: string,
): Promise<TagSuggestionResult> {
  return analyzeOne(input, input.vocabulary ?? [], libraryDirectory)
}
