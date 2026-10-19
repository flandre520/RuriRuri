import React, { useEffect, useMemo, useState } from 'react';
import { X, Loader2, Settings2, ShieldAlert, CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  TAGGER_PROVIDER_PRESETS,
  type SaveTaggerSettingsInput,
  type TaggerProviderId,
  type TaggerSettingsDraft,
  type TaggerTestResult,
} from '../../shared/tagger';

interface SettingsModalProps {
  onClose: () => void;
}

function normalizeVocabulary(value: string) {
  return Array.from(
    new Set(
      value
        .split(/[\n,，、;；]+/)
        .map((tag) => tag.trim().replace(/^#+/, '').trim())
        .filter(Boolean),
    ),
  )
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ onClose }) => {
  const [draft, setDraft] = useState<TaggerSettingsDraft | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [clearKey, setClearKey] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    window.memeAPI?.getTaggerSettings().then((settings) => {
      if (cancelled) return
      setDraft({
        enabled: settings.enabled,
        provider: settings.provider,
        baseUrl: settings.baseUrl,
        model: settings.model,
        autoAnalyze: settings.autoAnalyze,
        maxTags: settings.maxTags,
        maxConcurrency: settings.maxConcurrency ?? 2,
        vocabulary: settings.vocabulary,
      })
      setLoading(false)
    }).catch(() => {
      if (!cancelled) setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const requiresKey = draft
    ? TAGGER_PROVIDER_PRESETS[draft.provider].requiresKey
    : false
  const isCloud = draft?.provider === 'dashscope' || draft?.provider === 'bigmodel'
  const vocabularyText = useMemo(() => draft?.vocabulary.join('\n') ?? '', [draft])

  const buildInput = (): SaveTaggerSettingsInput | null => {
    if (!draft) return null
    return {
      settings: draft,
      apiKey: clearKey ? null : apiKey.trim() ? apiKey.trim() : undefined,
    }
  }

  const updateDraft = (patch: Partial<TaggerSettingsDraft>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev))
    setMessage(null)
  }

  const changeProvider = (provider: TaggerProviderId) => {
    const preset = TAGGER_PROVIDER_PRESETS[provider]
    setApiKey('')
    setClearKey(false)
    updateDraft({ provider, baseUrl: preset.baseUrl, model: preset.model })
  }

  const handleSave = async () => {
    const input = buildInput()
    if (!input) return
    setSaving(true)
    setMessage(null)
    try {
      const saved = await window.memeAPI?.saveTaggerSettings(input)
      if (saved) {
        setDraft({
          enabled: saved.enabled,
          provider: saved.provider,
          baseUrl: saved.baseUrl,
          model: saved.model,
          autoAnalyze: saved.autoAnalyze,
          maxTags: saved.maxTags,
          maxConcurrency: saved.maxConcurrency ?? 2,
          vocabulary: saved.vocabulary,
        })
      }
      setApiKey('')
      setClearKey(false)
      setMessage({ ok: true, text: '设置已保存' })
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : '保存失败' })
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async () => {
    const input = buildInput()
    if (!input) return
    setTesting(true)
    setMessage(null)
    try {
      const result: TaggerTestResult | undefined = await window.memeAPI?.testTaggerProvider(input)
      if (result) {
        setMessage({
          ok: result.ok,
          text: result.message,
        })
      }
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : '测试失败' })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-xs select-none">
      <div className="relative w-full max-w-xl bg-white rounded-2xl border border-stone-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
          <div className="flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-teal-600" />
            <h2 className="text-sm font-bold text-stone-800">智能标签设置</h2>
          </div>
          <button onClick={onClose} className="p-1.5 text-stone-400 hover:text-stone-700 hover:bg-stone-100 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {loading || !draft ? (
            <div className="py-12 flex items-center justify-center text-stone-400 text-xs">
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
              正在加载设置...
            </div>
          ) : (
            <>
              <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-stone-200 bg-stone-50">
                <div>
                  <div className="text-xs font-bold text-stone-800">启用图片识别</div>
                  <div className="text-[11px] text-stone-500 mt-0.5">关闭后导入弹窗不显示识别按钮</div>
                </div>
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(event) => updateDraft({ enabled: event.target.checked })}
                  className="w-4 h-4 accent-teal-600"
                />
              </label>

              <div>
                <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1.5">
                  识别服务
                </label>
                <select
                  value={draft.provider}
                  onChange={(event) => changeProvider(event.target.value as TaggerProviderId)}
                  className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-500"
                >
                  {Object.entries(TAGGER_PROVIDER_PRESETS).map(([id, preset]) => (
                    <option key={id} value={id}>{preset.label}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1.5">
                    Base URL
                  </label>
                  <input
                    type="text"
                    value={draft.baseUrl}
                    onChange={(event) => updateDraft({ baseUrl: event.target.value })}
                    className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-500 font-mono"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1.5">
                    模型 ID
                  </label>
                  <input
                    type="text"
                    value={draft.model}
                    onChange={(event) => updateDraft({ model: event.target.value })}
                    className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-500 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1.5">
                  API Key {requiresKey ? '' : '（本地服务可留空）'}
                </label>
                <input
                  type="password"
                  value={apiKey}
                  onChange={(event) => {
                    setApiKey(event.target.value)
                    setClearKey(false)
                  }}
                  placeholder={clearKey ? '保存后清除 Key' : '输入新 Key；留空表示不修改已保存的 Key'}
                  className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-500"
                />
                <label className="flex items-center gap-1.5 mt-1.5 text-[11px] text-stone-500">
                  <input
                    type="checkbox"
                    checked={clearKey}
                    onChange={(event) => setClearKey(event.target.checked)}
                    className="w-3 h-3 accent-teal-600"
                  />
                  清除该服务商已保存的 Key
                </label>
              </div>

              {isCloud && (
                <div className="flex gap-2 p-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-800">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <p className="text-[11px] leading-relaxed">
                    云端识别会将压缩后的图片（最长边约 1024px）发送到所选服务，不上传原文件路径或文件名。本地 LM Studio 不会产生外网请求。
                  </p>
                </div>
              )}

              <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-stone-200 bg-stone-50">
                <div>
                  <div className="text-xs font-bold text-stone-800">导入后自动识别</div>
                  <div className="text-[11px] text-stone-500 mt-0.5">关闭时可在每张暂存图上手动点击识别</div>
                </div>
                <input
                  type="checkbox"
                  checked={draft.autoAnalyze}
                  onChange={(event) => updateDraft({ autoAnalyze: event.target.checked })}
                  className="w-4 h-4 accent-teal-600"
                />
              </label>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1.5">
                    每张最多标签数
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={draft.maxTags}
                    onChange={(event) => updateDraft({ maxTags: Number(event.target.value) })}
                    className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1.5">
                    同时识别图片数
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={draft.maxConcurrency}
                    onChange={(event) => updateDraft({ maxConcurrency: Number(event.target.value) })}
                    className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-500"
                  />
                  <p className="text-[10px] text-stone-400 mt-1">
                    同时发给视觉模型的图片上限（1–8），超出的自动排队等待
                  </p>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1.5">
                  优先词表（逗号、顿号或换行分隔）
                </label>
                <textarea
                  value={vocabularyText}
                  onChange={(event) => updateDraft({ vocabulary: normalizeVocabulary(event.target.value) })}
                  rows={7}
                  className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-500 resize-none"
                />
                <p className="text-[10px] text-stone-400 mt-1">识别时还会自动合并当前库里已经存在的标签。</p>
              </div>

              {message && (
                <div className={`flex gap-2 p-3 rounded-xl border text-xs ${message.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'}`}
                >
                  {message.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                  <span>{message.text}</span>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-stone-200 bg-stone-50">
          <button
            onClick={handleTest}
            disabled={loading || saving || testing || !draft}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-100 disabled:opacity-50 flex items-center gap-1.5"
          >
            {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            测试视觉能力
          </button>
          <button
            onClick={handleSave}
            disabled={loading || saving || testing || !draft}
            className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 hover:bg-teal-700 text-white disabled:opacity-50"
          >
            {saving ? '保存中...' : '保存设置'}
          </button>
        </div>
      </div>
    </div>
  )
}
