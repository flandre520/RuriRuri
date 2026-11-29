export type TaggerProviderId = 'lmstudio' | 'dashscope' | 'bigmodel' | 'custom'

export interface TaggerSettings {
  enabled: boolean
  provider: TaggerProviderId
  baseUrl: string
  model: string
  apiKeyPresent: boolean
  autoAnalyze: boolean
  maxTags: number
  maxConcurrency: number
  vocabulary: string[]
}

export interface TaggerSettingsDraft {
  enabled: boolean
  provider: TaggerProviderId
  baseUrl: string
  model: string
  autoAnalyze: boolean
  maxTags: number
  maxConcurrency: number
  vocabulary: string[]
}

export interface SaveTaggerSettingsInput {
  settings: TaggerSettingsDraft
  apiKey?: string | null
}

export interface SuggestedTag {
  tag: string
  confidence: number
  known: boolean
}

export type TagSuggestionStatus = 'ready' | 'error'

export interface TagSuggestionResult {
  fileName: string
  status: TagSuggestionStatus
  title?: string
  tags: SuggestedTag[]
  error?: string
}

export interface AnalyzeImageInput {
  fileName: string
  imageDataUrl?: string
}

export interface AnalyzeStagedInput {
  images: AnalyzeImageInput[]
  vocabulary: string[]
}

export interface AnalyzeLibraryImageInput extends AnalyzeImageInput {
  vocabulary: string[]
}

export function buildTaggerVocabulary(configuredTags: string[], libraryTags: string[]): string[] {
  const tags = [...configuredTags, ...libraryTags]
    .map((tag) => tag.trim().replace(/^#+/, '').trim())
    .filter(Boolean)
  return Array.from(new Set(tags))
}

export interface TaggerTestResult {
  ok: boolean
  connected: boolean
  visionSupported: boolean
  message: string
  model?: string
}

export const TAGGER_PROVIDER_PRESETS: Record<
  TaggerProviderId,
  { label: string; baseUrl: string; model: string; requiresKey: boolean }
> = {
  lmstudio: {
    label: '本地 LM Studio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    model: 'uncategorized',
    requiresKey: false,
  },
  dashscope: {
    label: '通义千问 VL',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-vl-max-latest',
    requiresKey: true,
  },
  bigmodel: {
    label: '智谱 GLM-4V',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4v-plus',
    requiresKey: true,
  },
  custom: {
    label: 'OpenAI 兼容接口',
    baseUrl: 'http://127.0.0.1:8000/v1',
    model: '',
    requiresKey: false,
  },
}

export const DEFAULT_TAGGER_VOCABULARY = [
  '摸鱼',
  '加班',
  '下班',
  '放假',
  '周五',
  '周一',
  '工作',
  '敲代码',
  '佛系',
  '躺平',
  '摆烂',
  '心态良好',
  '开心',
  '快乐',
  '喜欢',
  '爱你',
  '比心',
  '撒娇',
  '赞',
  'OK',
  '收到',
  '好嘞',
  '稳妥',
  '附议',
  '破防',
  '大哭',
  'emo',
  '焦虑',
  '崩溃',
  '困了',
  '睡觉',
  '打哈欠',
  '震惊',
  '问号',
  '懵了',
  '无语',
  '尴尬',
  '怎么回事',
  '吃瓜',
  '看戏',
  '淡定',
  '暗中观察',
  '探头',
  '可爱',
  '治愈',
  '猫猫',
  '狗狗',
  '熊猫',
  '卡皮巴拉',
  '小动物',
  '吃货',
  '咖啡',
  '日常',
  '自制',
]
