import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  BookOpen,
  Check,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FolderOpen,
  GraduationCap,
  Info,
  KeyRound,
  Layers,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Route,
  Save,
  ShieldCheck,
  Sparkles,
  Upload,
  UserRound,
  Waypoints,
  XCircle,
} from 'lucide-react';
import { useAppStore } from '../store';
import type { AISettings, ExportPayload } from '../types';
import type { AppInfo } from '../global';
import * as platform from '../platform';
import { testConnection } from '../ai/service';
import { validateImportPayload } from '../lib/transfer';
import { formatDate } from '../lib/date';
import { ConfirmDialog, Modal, PageHeader } from '../components/ui';
import { BrandMark } from '../components/BrandMark';
import '../styles/settings.css';

type AIField = 'mode' | 'baseUrl' | 'apiKey' | 'model' | 'temperature' | 'fallbackToMock';
type PrefField = 'userName' | 'remindersEnabled';

type ImportModalState =
  | { stage: 'error'; error: string }
  | { stage: 'ready'; payload: ExportPayload; filePath?: string };

const PLATFORM_LABEL: Record<string, string> = {
  win32: 'Windows',
  darwin: 'macOS',
  linux: 'Linux',
  web: '浏览器预览',
};

export function SettingsPage() {
  const navigate = useNavigate();
  const settings = useAppStore((s) => s.settings);
  const kb = useAppStore((s) => s.kb);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const exportKB = useAppStore((s) => s.exportKB);
  const importKB = useAppStore((s) => s.importKB);
  const resetDemo = useAppStore((s) => s.resetDemo);
  const toast = useAppStore((s) => s.toast);

  /* ----------------------------- 本地表单 ----------------------------- */
  const [form, setForm] = useState<AISettings>(() => ({ ...settings }));
  const [aiErrors, setAiErrors] = useState<{ baseUrl?: string; model?: string }>({});
  const [showKey, setShowKey] = useState(false);
  const [savingAI, setSavingAI] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);

  /* ----------------------------- 导入导出 ----------------------------- */
  const [exportOpen, setExportOpen] = useState(false);
  const [includeProgress, setIncludeProgress] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [importingFile, setImportingFile] = useState(false);
  const [importModal, setImportModal] = useState<ImportModalState | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importBusy, setImportBusy] = useState(false);

  /* ----------------------------- 其他 ----------------------------- */
  const [resetOpen, setResetOpen] = useState(false);
  const [folderBusy, setFolderBusy] = useState(false);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);

  const aiDirty =
    form.mode !== settings.mode ||
    form.baseUrl !== settings.baseUrl ||
    form.apiKey !== settings.apiKey ||
    form.model !== settings.model ||
    form.temperature !== settings.temperature ||
    form.fallbackToMock !== settings.fallbackToMock;
  const prefsDirty = form.userName !== settings.userName || form.remindersEnabled !== settings.remindersEnabled;

  const dirtyRef = useRef({ ai: aiDirty, prefs: prefsDirty });
  dirtyRef.current = { ai: aiDirty, prefs: prefsDirty };

  // 外部设置变化时（例如别处切换了回退模式），只同步未在编辑的部分，避免覆盖用户正在填写的内容
  useEffect(() => {
    setForm((prev) => {
      const next = { ...prev };
      if (!dirtyRef.current.ai) {
        next.mode = settings.mode;
        next.baseUrl = settings.baseUrl;
        next.apiKey = settings.apiKey;
        next.model = settings.model;
        next.temperature = settings.temperature;
        next.fallbackToMock = settings.fallbackToMock;
      }
      if (!dirtyRef.current.prefs) {
        next.userName = settings.userName;
        next.remindersEnabled = settings.remindersEnabled;
      }
      return next;
    });
  }, [settings]);

  useEffect(() => {
    let alive = true;
    void platform
      .appInfo()
      .then((info) => {
        if (alive) setAppInfo(info);
      })
      .catch(() => {
        /* 读取应用信息失败不影响设置页 */
      });
    return () => {
      alive = false;
    };
  }, []);

  const platformText = appInfo ? (PLATFORM_LABEL[appInfo.platform] ?? appInfo.platform) : '—';
  const version = appInfo?.version ?? '1.0.0';

  const readyImport = importModal?.stage === 'ready' ? importModal : null;
  const importCounts = useMemo(() => {
    if (!readyImport) return null;
    const { kb: importedKb } = readyImport.payload;
    return {
      domains: importedKb.domains.length,
      nodes: importedKb.nodes.length,
      edges: importedKb.edges.length,
      paths: importedKb.paths.length,
    };
  }, [readyImport]);

  /* ----------------------------- 表单动作 ----------------------------- */

  const updateAI = (patch: Partial<Pick<AISettings, AIField>>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setTestResult(null);
    if (patch.baseUrl !== undefined) setAiErrors((prev) => ({ ...prev, baseUrl: undefined }));
    if (patch.model !== undefined) setAiErrors((prev) => ({ ...prev, model: undefined }));
  };

  const updatePrefs = (patch: Partial<Pick<AISettings, PrefField>>) => {
    setForm((prev) => ({ ...prev, ...patch }));
  };

  const buildAIPayload = (): Pick<
    AISettings,
    'mode' | 'baseUrl' | 'apiKey' | 'model' | 'temperature' | 'fallbackToMock'
  > => ({
    mode: form.mode,
    baseUrl: form.baseUrl.trim(),
    apiKey: form.apiKey.trim(),
    model: form.model.trim(),
    temperature: form.temperature,
    fallbackToMock: form.fallbackToMock,
  });

  const validateAI = (): boolean => {
    if (form.mode !== 'openai') {
      setAiErrors({});
      return true;
    }
    const errors: { baseUrl?: string; model?: string } = {};
    const baseUrl = form.baseUrl.trim();
    if (!baseUrl) {
      errors.baseUrl = '请填写 API Base URL，例如 https://api.openai.com/v1。';
    } else if (!/^https?:\/\/[^\s]+$/i.test(baseUrl)) {
      errors.baseUrl = 'Base URL 需要以 http:// 或 https:// 开头，例如 https://api.openai.com/v1。';
    }
    if (!form.model.trim()) {
      errors.model = '请填写模型名称，例如 gpt-4o-mini。';
    }
    setAiErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSaveAI = async () => {
    if (savingAI || testing) return;
    if (!validateAI()) return;
    setSavingAI(true);
    const payload = buildAIPayload();
    try {
      await updateSettings(payload);
      setForm((prev) => ({ ...prev, ...payload }));
      toast('AI 设置已保存。', 'success');
    } catch (error) {
      toast(`保存失败：${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setSavingAI(false);
    }
  };

  const handleTestConnection = async () => {
    if (testing || savingAI) return;
    if (!validateAI()) return;
    setTesting(true);
    setTestResult(null);
    const payload = buildAIPayload();
    try {
      // 先保存当前表单，测试连接读取的始终是已保存的配置
      await updateSettings(payload);
      setForm((prev) => ({ ...prev, ...payload }));
      const result = await testConnection();
      setTestResult(result);
    } catch (error) {
      setTestResult({ ok: false, message: error instanceof Error ? error.message : String(error) });
    } finally {
      setTesting(false);
    }
  };

  const handleSavePrefs = async () => {
    if (savingPrefs) return;
    setSavingPrefs(true);
    const userName = form.userName.trim() || '学习者';
    try {
      await updateSettings({ userName, remindersEnabled: form.remindersEnabled });
      setForm((prev) => ({ ...prev, userName }));
      toast('学习与提醒设置已保存。', 'success');
    } catch (error) {
      toast(`保存失败：${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setSavingPrefs(false);
    }
  };

  /* ----------------------------- 导出 ----------------------------- */

  const openExport = () => {
    setExportError('');
    setExportOpen(true);
  };

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError('');
    try {
      const payload = exportKB(includeProgress);
      const suggestedName = `图式生长知识库-${formatDate(new Date())}.json`;
      const result = await platform.exportFile({
        suggestedName,
        content: JSON.stringify(payload, null, 2),
      });
      if (result.canceled) return;
      if (!result.ok) {
        setExportError(result.error || '导出失败，请检查保存位置后重试。');
        return;
      }
      setExportOpen(false);
      toast(result.filePath ? `已导出知识库：${result.filePath}` : '已导出知识库文件。', 'success');
    } catch (error) {
      setExportError(error instanceof Error ? error.message : String(error));
    } finally {
      setExporting(false);
    }
  };

  /* ----------------------------- 导入 ----------------------------- */

  const handlePickImport = async () => {
    if (importingFile || importBusy) return;
    setImportingFile(true);
    try {
      const result = await platform.importFile();
      if (result.canceled) return;
      if (!result.ok) {
        setImportModal({ stage: 'error', error: result.error || '读取文件失败，请重试。' });
        return;
      }
      const validation = validateImportPayload(result.payload);
      if (!validation.ok) {
        setImportModal({ stage: 'error', error: validation.error });
        return;
      }
      setImportMode('merge');
      setImportModal({ stage: 'ready', payload: validation.payload, filePath: result.filePath });
    } catch (error) {
      setImportModal({ stage: 'error', error: error instanceof Error ? error.message : String(error) });
    } finally {
      setImportingFile(false);
    }
  };

  const handlePickAgain = () => {
    setImportModal(null);
    void handlePickImport();
  };

  const handleImportConfirm = () => {
    if (!readyImport || importBusy) return;
    setImportBusy(true);
    try {
      const summary = importKB(readyImport.payload, importMode);
      const parts = [`新增 ${summary.addedNodes} 个知识点`];
      if (summary.addedEdges) parts.push(`${summary.addedEdges} 条依赖`);
      if (summary.addedPaths) parts.push(`${summary.addedPaths} 条路径`);
      if (summary.addedDomains) parts.push(`${summary.addedDomains} 个学习领域`);
      const skipped = summary.skippedNodes ? `；${summary.skippedNodes} 个同名知识点保留原内容` : '';
      setImportModal(null);
      setImportBusy(false);
      toast(`${importMode === 'replace' ? '已替换知识库' : '已合并导入'}：${parts.join('、')}${skipped}。`, 'success');
      navigate('/library');
    } catch (error) {
      setImportBusy(false);
      setImportModal({
        stage: 'error',
        error: `导入失败：${error instanceof Error ? error.message : String(error)}`,
      });
    }
  };

  /* ----------------------------- 其他数据动作 ----------------------------- */

  const handleOpenFolder = async () => {
    if (folderBusy) return;
    setFolderBusy(true);
    try {
      const result = await platform.openDataFolder();
      if (!result.ok) toast(result.error || '无法打开数据目录，请稍后重试。', 'error');
    } catch (error) {
      toast(error instanceof Error ? error.message : '无法打开数据目录，请稍后重试。', 'error');
    } finally {
      setFolderBusy(false);
    }
  };

  const handleResetDemo = () => {
    resetDemo();
    setResetOpen(false);
    toast('已恢复为示例知识库，AI 设置保持不变。', 'success');
  };

  /* ------------------------------------------------------------------ */
  /* 渲染                                                                */
  /* ------------------------------------------------------------------ */

  return (
    <div className="page settings-page">
      <PageHeader
        eyebrow="SETTINGS · 本地优先"
        title="设置"
        subtitle="AI 接入、学习提醒与数据备份都集中在这里。你的知识库与设置默认只保存在这台电脑上，由你决定何时导出、导入或重置。"
      />

      <div className="settings-stack">
        {/* ------------------------------ AI 接入 ------------------------------ */}
        <section className="settings-section card" aria-labelledby="settings-ai-title">
          <header className="settings-section-head">
            <div className="settings-section-icon is-pine">
              <Cpu size={19} />
            </div>
            <div className="settings-section-heading">
              <div className="settings-section-kicker">AI PROVIDER</div>
              <h2 className="settings-section-title serif" id="settings-ai-title">
                AI 接入
              </h2>
              <p className="settings-section-sub">
                决定问答、解释与出题由谁来生成。演示模式开箱即用；接口模式会使用你自己的模型服务。
              </p>
            </div>
            <span className={`settings-status ${form.mode === 'openai' ? 'is-live' : 'is-mock'}`}>
              {form.mode === 'openai' ? <PlugZap size={14} /> : <Sparkles size={14} />}
              {form.mode === 'openai' ? 'OpenAI 兼容接口' : '演示模式'}
            </span>
          </header>

          <div className="settings-section-body">
            <div className="settings-field-block">
              <div className="settings-field-label">生成方式</div>
              <div className="segmented settings-mode-seg" role="tablist" aria-label="AI 生成方式">
                <button
                  type="button"
                  role="tab"
                  aria-selected={form.mode === 'mock'}
                  className={form.mode === 'mock' ? 'is-active' : ''}
                  onClick={() => updateAI({ mode: 'mock' })}
                >
                  <Sparkles size={14} />
                  演示模式
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={form.mode === 'openai'}
                  className={form.mode === 'openai' ? 'is-active' : ''}
                  onClick={() => updateAI({ mode: 'openai' })}
                >
                  <PlugZap size={14} />
                  OpenAI 兼容接口
                </button>
              </div>
              <div className="settings-mode-note">
                {form.mode === 'mock' ? (
                  <>
                    <Info size={14} />
                    <span>演示模式使用内置示例内容，除 AI 外的功能也可离线使用；不需要联网。</span>
                  </>
                ) : (
                  <>
                    <Info size={14} />
                    <span>
                      接口模式会把问题、知识库概览等必要内容发送到下面填写的服务；若服务无需鉴权，API Key 可以留空。
                    </span>
                  </>
                )}
              </div>
            </div>

            {form.mode === 'openai' && (
              <div className="settings-ai-fields">
                <div className="field settings-field-wide">
                  <label className="field-label" htmlFor="settings-base-url">
                    Base URL
                  </label>
                  <input
                    id="settings-base-url"
                    className={`input ${aiErrors.baseUrl ? 'is-invalid' : ''}`}
                    type="url"
                    value={form.baseUrl}
                    placeholder="https://api.openai.com/v1"
                    spellCheck={false}
                    autoComplete="off"
                    aria-invalid={Boolean(aiErrors.baseUrl)}
                    onChange={(e) => updateAI({ baseUrl: e.target.value })}
                  />
                  {aiErrors.baseUrl ? (
                    <div className="settings-field-error" role="alert">
                      <AlertCircle size={13} />
                      {aiErrors.baseUrl}
                    </div>
                  ) : (
                    <div className="field-hint">兼容 OpenAI Chat Completions 的接口，通常以 /v1 结尾。</div>
                  )}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="settings-model">
                    模型
                  </label>
                  <input
                    id="settings-model"
                    className={`input ${aiErrors.model ? 'is-invalid' : ''}`}
                    type="text"
                    value={form.model}
                    placeholder="gpt-4o-mini"
                    spellCheck={false}
                    autoComplete="off"
                    aria-invalid={Boolean(aiErrors.model)}
                    onChange={(e) => updateAI({ model: e.target.value })}
                  />
                  {aiErrors.model ? (
                    <div className="settings-field-error" role="alert">
                      <AlertCircle size={13} />
                      {aiErrors.model}
                    </div>
                  ) : (
                    <div className="field-hint">填写服务端可用的模型名称，例如 gpt-4o-mini、deepseek-chat。</div>
                  )}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="settings-api-key">
                    API Key
                    <span className="optional">仅保存在本机</span>
                  </label>
                  <div className="settings-key-wrap">
                    <input
                      id="settings-api-key"
                      className="input settings-key-input"
                      type={showKey ? 'text' : 'password'}
                      value={form.apiKey}
                      placeholder="sk-…"
                      spellCheck={false}
                      autoComplete="new-password"
                      onChange={(e) => updateAI({ apiKey: e.target.value })}
                    />
                    <button
                      type="button"
                      className="settings-key-toggle"
                      onClick={() => setShowKey((v) => !v)}
                      aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                      title={showKey ? '隐藏 API Key' : '显示 API Key'}
                    >
                      {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  <div className="field-hint settings-key-hint">
                    <KeyRound size={12} />
                    仅保存在本机 settings.json，不会写入知识库导出文件。
                  </div>
                </div>

                <div className="field settings-field-wide">
                  <div className="field-label">
                    <label htmlFor="settings-temperature">温度</label>
                    <span className="settings-temp-value">{form.temperature.toFixed(2)}</span>
                  </div>
                  <div className="settings-temp-row">
                    <span className="settings-temp-edge">0 · 稳定</span>
                    <input
                      id="settings-temperature"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={form.temperature}
                      aria-valuetext={`温度 ${form.temperature.toFixed(2)}`}
                      onChange={(e) => updateAI({ temperature: Number(e.target.value) })}
                    />
                    <span className="settings-temp-edge">发散 · 1</span>
                  </div>
                  <div className="field-hint">
                    越低回答越稳定、越贴近给定材料；越高越发散。学习场景推荐 0.3–0.5。
                  </div>
                </div>

                <div className="settings-toggle-row settings-field-wide">
                  <div className="settings-toggle-text">
                    <div className="settings-toggle-title">AI 调用失败时自动回退到演示模式</div>
                    <div className="settings-toggle-hint">
                      开启后，接口超时或报错时会自动改用内置示例内容继续流程，并在结果里标注；关闭后则直接提示错误。
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={form.fallbackToMock}
                    aria-label="AI 调用失败时自动回退到演示模式"
                    className={`settings-switch ${form.fallbackToMock ? 'is-on' : ''}`}
                    onClick={() => updateAI({ fallbackToMock: !form.fallbackToMock })}
                  >
                    <span className="settings-switch-knob" />
                  </button>
                </div>
              </div>
            )}

            {testResult && (
              <div className={`settings-banner ${testResult.ok ? 'is-success' : 'is-error'}`} role="status">
                {testResult.ok ? <CheckCircle2 size={18} /> : <XCircle size={18} />}
                <div className="settings-banner-text">
                  <strong>{testResult.ok ? '连接正常' : '连接失败'}</strong>
                  <span>{testResult.message}</span>
                </div>
              </div>
            )}

            <div className="settings-actions">
              <div className={`settings-actions-state ${aiDirty ? 'is-dirty' : ''}`}>
                {aiDirty ? (
                  <>
                    <span className="settings-dirty-dot" />
                    有未保存的更改
                  </>
                ) : (
                  <>
                    <Check size={13} />
                    当前配置已保存
                  </>
                )}
              </div>
              <div className="settings-actions-buttons">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void handleTestConnection()}
                  disabled={testing || savingAI}
                >
                  {testing ? <span className="spinner" /> : <PlugZap size={15} />}
                  {testing ? '正在测试…' : '测试连接'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleSaveAI()}
                  disabled={savingAI || testing}
                >
                  {savingAI ? <span className="spinner" /> : <Save size={15} />}
                  {savingAI ? '保存中…' : '保存设置'}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------ 学习与提醒 ------------------------------ */}
        <section className="settings-section card" aria-labelledby="settings-learning-title">
          <header className="settings-section-head">
            <div className="settings-section-icon is-ochre">
              <GraduationCap size={19} />
            </div>
            <div className="settings-section-heading">
              <div className="settings-section-kicker">LEARNING &amp; REMINDERS</div>
              <h2 className="settings-section-title serif" id="settings-learning-title">
                学习与提醒
              </h2>
              <p className="settings-section-sub">
                称呼会出现在问候与个人知识库里；提醒只发生在应用内，不会打扰系统通知栏。
              </p>
            </div>
            <span className="settings-status is-soft">
              <Bell size={14} />
              仅应用内提醒
            </span>
          </header>

          <div className="settings-section-body">
            <div className="settings-form-row">
              <div className="settings-form-label">
                <label htmlFor="settings-username">学习称呼</label>
                <div className="field-hint">
                  用于首页问候与个人知识库，例如「小林」。留空保存会恢复为「学习者」。
                </div>
              </div>
              <div className="settings-form-control">
                <div className="settings-name-wrap">
                  <UserRound size={15} />
                  <input
                    id="settings-username"
                    className="input"
                    type="text"
                    value={form.userName}
                    placeholder="学习者"
                    maxLength={20}
                    onChange={(e) => updatePrefs({ userName: e.target.value })}
                  />
                </div>
              </div>
            </div>

            <div className="settings-form-row">
              <div className="settings-form-label">
                <div className="settings-form-label-title">在应用内提醒复习与待巩固</div>
                <div className="field-hint">
                  开启后，通知中心与侧边栏角标会提醒你到期复习和待巩固的知识。提醒只在应用内生效，不会发送系统推送，也不会出现在系统通知栏。
                </div>
              </div>
              <div className="settings-form-control settings-form-control--switch">
                <button
                  type="button"
                  role="switch"
                  aria-checked={form.remindersEnabled}
                  aria-label="在应用内提醒复习与待巩固"
                  className={`settings-switch ${form.remindersEnabled ? 'is-on' : ''}`}
                  onClick={() => updatePrefs({ remindersEnabled: !form.remindersEnabled })}
                >
                  <span className="settings-switch-knob" />
                </button>
                <span className="settings-switch-state">{form.remindersEnabled ? '已开启' : '已关闭'}</span>
              </div>
            </div>

            <div className="settings-actions">
              <div className={`settings-actions-state ${prefsDirty ? 'is-dirty' : ''}`}>
                {prefsDirty ? (
                  <>
                    <span className="settings-dirty-dot" />
                    有未保存的更改
                  </>
                ) : (
                  <>
                    <Check size={13} />
                    当前偏好已保存
                  </>
                )}
              </div>
              <div className="settings-actions-buttons">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleSavePrefs()}
                  disabled={savingPrefs || !prefsDirty}
                >
                  {savingPrefs ? <span className="spinner" /> : <Save size={15} />}
                  {savingPrefs ? '保存中…' : '保存偏好'}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------ 数据与备份 ------------------------------ */}
        <section className="settings-section card" aria-labelledby="settings-data-title">
          <header className="settings-section-head">
            <div className="settings-section-icon is-blue">
              <Database size={19} />
            </div>
            <div className="settings-section-heading">
              <div className="settings-section-kicker">DATA &amp; BACKUP</div>
              <h2 className="settings-section-title serif" id="settings-data-title">
                数据与备份
              </h2>
              <p className="settings-section-sub">
                你的知识库默认只保存在本机。可以随时导出备份、从文件恢复，或回到示例知识库重新开始。
              </p>
            </div>
            <span className="settings-status is-soft">
              <ShieldCheck size={14} />
              本地存储
            </span>
          </header>

          <div className="settings-section-body">
            <div className="settings-data-stats">
              <div className="settings-data-stat">
                <span className="settings-data-stat-icon">
                  <BookOpen size={15} />
                </span>
                <span className="settings-data-stat-text">
                  <span className="settings-data-stat-value serif">{kb.nodes.length}</span>
                  <span className="settings-data-stat-label">知识点</span>
                </span>
              </div>
              <div className="settings-data-stat">
                <span className="settings-data-stat-icon">
                  <Waypoints size={15} />
                </span>
                <span className="settings-data-stat-text">
                  <span className="settings-data-stat-value serif">{kb.edges.length}</span>
                  <span className="settings-data-stat-label">依赖关系</span>
                </span>
              </div>
              <div className="settings-data-stat">
                <span className="settings-data-stat-icon">
                  <Route size={15} />
                </span>
                <span className="settings-data-stat-text">
                  <span className="settings-data-stat-value serif">{kb.paths.length}</span>
                  <span className="settings-data-stat-label">学习路径</span>
                </span>
              </div>
              <div className="settings-data-stat">
                <span className="settings-data-stat-icon">
                  <Layers size={15} />
                </span>
                <span className="settings-data-stat-text">
                  <span className="settings-data-stat-value serif">{kb.domains.length}</span>
                  <span className="settings-data-stat-label">学习领域</span>
                </span>
              </div>
            </div>

            <div className="settings-data-rows">
              <div className="settings-data-row">
                <div className="settings-data-row-icon">
                  <Download size={16} />
                </div>
                <div className="settings-data-row-text">
                  <div className="settings-data-row-title">备份与分享</div>
                  <div className="settings-data-row-desc">
                    把知识领域、知识点、依赖与路径保存为 JSON 文件；可以自己选择是否带上掌握程度与复习进度。
                  </div>
                </div>
                <button type="button" className="btn btn-secondary" onClick={openExport}>
                  <Download size={15} />
                  导出知识库
                </button>
              </div>

              <div className="settings-data-row">
                <div className="settings-data-row-icon">
                  <Upload size={16} />
                </div>
                <div className="settings-data-row-text">
                  <div className="settings-data-row-title">从文件恢复</div>
                  <div className="settings-data-row-desc">
                    读取由图式生长导出的 JSON 知识库文件；可以合并到当前知识库，也可以整库替换。
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void handlePickImport()}
                  disabled={importingFile || importBusy}
                >
                  {importingFile ? <span className="spinner" /> : <Upload size={15} />}
                  {importingFile ? '正在读取…' : '导入知识库'}
                </button>
              </div>

              <div className="settings-data-row">
                <div className="settings-data-row-icon">
                  <FolderOpen size={16} />
                </div>
                <div className="settings-data-row-text">
                  <div className="settings-data-row-title">本机数据位置</div>
                  <div className="settings-data-row-desc">
                    查看本机保存知识库与设置文件的位置，方便手动备份
                    {appInfo?.dataDir ? (
                      <>
                        ：<span className="mono settings-data-dir" title={appInfo.dataDir}>{appInfo.dataDir}</span>
                      </>
                    ) : (
                      '。'
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void handleOpenFolder()}
                  disabled={folderBusy}
                >
                  {folderBusy ? <span className="spinner" /> : <FolderOpen size={15} />}
                  {folderBusy ? '正在打开…' : '打开数据目录'}
                </button>
              </div>

              <div className="settings-data-row is-danger">
                <div className="settings-data-row-icon">
                  <RotateCcw size={16} />
                </div>
                <div className="settings-data-row-text">
                  <div className="settings-data-row-title">重新开始</div>
                  <div className="settings-data-row-desc">
                    重置为内置的三块示例知识，当前的知识库、待整理与通知会被替换，AI 设置会保留。
                  </div>
                </div>
                <button type="button" className="btn btn-danger-soft" onClick={() => setResetOpen(true)}>
                  <RotateCcw size={15} />
                  恢复示例知识库
                </button>
              </div>
            </div>

            <div className="settings-data-note">
              <Info size={14} />
              <span>
                导出文件不包含 AI 设置、API Key、通知、待整理草稿与纠错记录；导入的「替换」模式会清空这些本机记录，建议先导出备份。
              </span>
            </div>
          </div>
        </section>

        {/* ------------------------------ 关于图式生长 ------------------------------ */}
        <section className="settings-about card" aria-labelledby="settings-about-title">
          <div className="settings-about-main">
            <div className="settings-section-kicker settings-about-kicker">ABOUT · 关于图式生长</div>
            <div className="settings-about-brand">
              <span className="settings-about-mark">
                <BrandMark size={34} />
              </span>
              <div className="settings-about-brand-text">
                <div className="settings-about-name serif" id="settings-about-title">
                  图式生长 <span>EquilibraGrow</span>
                </div>
                <div className="settings-about-tagline">从已知，走向未知。</div>
              </div>
              <span className="settings-about-version">V{version}</span>
            </div>

            <p className="settings-about-desc">
              图式生长是一款本地优先的个人学习桌面应用：先提问，把理解整理成自己的知识网络，再用间隔复习把它握稳。你的知识、复习记录与设置默认只保存在这台电脑上，不会上传云端；只有在你主动启用 OpenAI 兼容接口时，才会把必要内容发送给你配置的模型服务。
            </p>

            <div className="settings-about-grid">
              <div className="settings-about-item">
                <span className="settings-about-label">版本</span>
                <span className="settings-about-value">V{version}</span>
              </div>
              <div className="settings-about-item">
                <span className="settings-about-label">平台</span>
                <span className="settings-about-value">{platformText}</span>
              </div>
              <div className="settings-about-item settings-about-item--wide">
                <span className="settings-about-label">数据目录</span>
                <span className="settings-about-value mono" title={appInfo?.dataDir}>
                  {appInfo?.dataDir ?? '读取中…'}
                </span>
              </div>
            </div>

            <div className="settings-about-foot">
              <span className="settings-about-foot-item">
                <ShieldCheck size={14} />
                本地优先 · 数据只保存在这台电脑上
              </span>
              <span className="settings-about-foot-item">
                图式生长 EquilibraGrow · V{version} 本地优先桌面应用
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* ------------------------------ 导出 Modal ------------------------------ */}
      <Modal
        open={exportOpen}
        onClose={() => {
          if (!exporting) setExportOpen(false);
        }}
        title="导出知识库"
        subtitle="导出的 JSON 文件可以重新导入图式生长，用于备份或分享。"
        icon={<Download size={19} />}
        size="md"
        closeOnBackdrop={!exporting}
        footer={
          <>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setExportOpen(false)}
              disabled={exporting}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleExport()}
              disabled={exporting}
            >
              {exporting ? <span className="spinner" /> : <Download size={15} />}
              {exporting ? '正在导出…' : '选择保存位置并导出'}
            </button>
          </>
        }
      >
        <div className="settings-export-option">
          <label className="checkbox-row settings-export-check">
            <input
              type="checkbox"
              checked={includeProgress}
              onChange={(e) => {
                setIncludeProgress(e.target.checked);
                setExportError('');
              }}
            />
            <span className="settings-export-check-text">
              <strong>包含我的学习记录（掌握程度、复习进度）</strong>
              <span className="settings-export-check-hint">
                {includeProgress
                  ? '适合做完整备份：导入后可以接着原来的掌握程度与复习安排继续学习。'
                  : '适合分享给朋友：只包含知识内容与结构，不包含你的掌握程度、复习安排与复习记录。'}
              </span>
            </span>
          </label>
        </div>

        <div className="settings-export-preview">
          <div className="settings-export-preview-title">将写入文件的内容</div>
          <div className="settings-export-preview-chips">
            <span className="tag">学习领域 {kb.domains.length}</span>
            <span className="tag">知识点 {kb.nodes.length}</span>
            <span className="tag">依赖 {kb.edges.length}</span>
            <span className="tag">学习路径 {kb.paths.length}</span>
            <span className={`tag ${includeProgress ? 'is-included' : ''}`}>
              {includeProgress ? '掌握程度与复习进度' : '不含学习记录'}
            </span>
          </div>
        </div>

        <div className="inset-note settings-export-note">
          <FileJson size={14} />
          <span>
            AI 设置、API Key、通知、待整理草稿与纠错记录不会写入导出文件；API Key 始终只保存在本机。
          </span>
        </div>

        {exportError && (
          <div className="settings-export-error" role="alert">
            <AlertCircle size={15} />
            <span>{exportError}</span>
          </div>
        )}
      </Modal>

      {/* ------------------------------ 导入 Modal ------------------------------ */}
      <Modal
        open={importModal !== null}
        onClose={() => {
          if (!importBusy && !importingFile) setImportModal(null);
        }}
        title={importModal?.stage === 'error' ? '无法导入这个文件' : '导入知识库'}
        subtitle={
          importModal?.stage === 'error'
            ? '文件没有被修改，当前知识库也没有受到影响。'
            : '确认文件内容与导入方式后，再开始导入。'
        }
        icon={importModal?.stage === 'error' ? <AlertTriangle size={19} /> : <Upload size={19} />}
        size="md"
        closeOnBackdrop={!importBusy && !importingFile}
        footer={
          importModal?.stage === 'error' ? (
            <>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setImportModal(null)}
                disabled={importingFile}
              >
                关闭
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handlePickAgain}
                disabled={importingFile}
              >
                {importingFile ? <span className="spinner" /> : <Upload size={15} />}
                {importingFile ? '正在读取…' : '重新选择文件'}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setImportModal(null)}
                disabled={importBusy}
              >
                取消
              </button>
              <button
                type="button"
                className={`btn ${importMode === 'replace' ? 'btn-danger' : 'btn-primary'}`}
                onClick={handleImportConfirm}
                disabled={importBusy}
              >
                {importBusy ? (
                  <span className="spinner" />
                ) : importMode === 'replace' ? (
                  <RefreshCw size={15} />
                ) : (
                  <Check size={15} />
                )}
                {importBusy ? '正在导入…' : importMode === 'replace' ? '开始替换' : '开始合并'}
              </button>
            </>
          )
        }
      >
        {importModal?.stage === 'error' && (
          <>
            <div className="settings-import-error" role="alert">
              <span className="settings-import-error-icon">
                <AlertCircle size={20} />
              </span>
              <div>
                <strong>读取或校验失败</strong>
                <p>{importModal.error}</p>
              </div>
            </div>
            <div className="inset-note settings-import-tip">
              <Info size={14} />
              <span>
                请确认选择的是由图式生长「导出知识库」生成的 JSON 文件（format 为 equilibragrow-kb，兼容旧版 knowpulse-kb）。当前知识库、学习记录与设置均未受影响。
              </span>
            </div>
          </>
        )}

        {readyImport && importCounts && (
          <>
            <div className="settings-import-file">
              <div className="settings-import-file-icon">
                <FileJson size={20} />
              </div>
              <div className="settings-import-file-text">
                <div className="settings-import-file-name">
                  {readyImport.filePath
                    ? readyImport.filePath.split(/[\\/]/).pop() || '知识库文件'
                    : '知识库文件'}
                </div>
                <div className="settings-import-file-meta">
                  导出自 {formatDate(readyImport.payload.exportedAt)} · {readyImport.payload.app}
                </div>
              </div>
              <span
                className={`settings-import-progress ${
                  readyImport.payload.includesProgress ? 'is-with' : 'is-without'
                }`}
              >
                {readyImport.payload.includesProgress ? (
                  <>
                    <CheckCircle2 size={13} />
                    含学习记录
                  </>
                ) : (
                  <>
                    <Info size={13} />
                    不含学习记录
                  </>
                )}
              </span>
            </div>

            <div className="settings-import-counts">
              <div className="settings-import-count">
                <span className="settings-import-count-value serif">{importCounts.domains}</span>
                <span className="settings-import-count-label">学习领域</span>
              </div>
              <div className="settings-import-count">
                <span className="settings-import-count-value serif">{importCounts.nodes}</span>
                <span className="settings-import-count-label">知识点</span>
              </div>
              <div className="settings-import-count">
                <span className="settings-import-count-value serif">{importCounts.edges}</span>
                <span className="settings-import-count-label">依赖</span>
              </div>
              <div className="settings-import-count">
                <span className="settings-import-count-value serif">{importCounts.paths}</span>
                <span className="settings-import-count-label">学习路径</span>
              </div>
            </div>

            <div
              className={`settings-import-note ${
                readyImport.payload.includesProgress ? 'is-info' : 'is-amber'
              }`}
            >
              {readyImport.payload.includesProgress ? (
                <>
                  <CheckCircle2 size={15} />
                  <span>文件包含学习进度：掌握程度与复习安排会一并导入。</span>
                </>
              ) : (
                <>
                  <Info size={15} />
                  <span>文件不含学习进度：导入后的知识点会以「未接触」开始，需要重新学习并安排复习。</span>
                </>
              )}
            </div>

            <div className="settings-import-mode" role="radiogroup" aria-label="导入方式">
              <div className="settings-import-mode-label">选择导入方式</div>
              <button
                type="button"
                role="radio"
                aria-checked={importMode === 'merge'}
                className={`settings-mode-card ${importMode === 'merge' ? 'is-active' : ''}`}
                onClick={() => setImportMode('merge')}
              >
                <span className="settings-mode-radio">
                  <span />
                </span>
                <span className="settings-mode-text">
                  <span className="settings-mode-title">
                    合并到当前知识库
                    <span className="settings-mode-badge">推荐</span>
                  </span>
                  <span className="settings-mode-desc">
                    同名知识保留现有内容与学习记录，只补充缺失内容；当前知识库里的其他内容不受影响。
                  </span>
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={importMode === 'replace'}
                className={`settings-mode-card is-danger ${importMode === 'replace' ? 'is-active' : ''}`}
                onClick={() => setImportMode('replace')}
              >
                <span className="settings-mode-radio">
                  <span />
                </span>
                <span className="settings-mode-text">
                  <span className="settings-mode-title">替换当前知识库</span>
                  <span className="settings-mode-desc">
                    会清空当前知识、待整理、通知与纠错记录，再导入文件内容，无法撤销。
                  </span>
                </span>
              </button>
            </div>
          </>
        )}
      </Modal>

      {/* ------------------------------ 恢复示例 Confirm ------------------------------ */}
      <ConfirmDialog
        open={resetOpen}
        title="恢复示例知识库？"
        description="将重置为内置示例知识库（3 个学习领域），你当前的知识库、待整理与通知会被替换，AI 设置会保留。建议先导出备份。"
        confirmLabel="确认恢复"
        cancelLabel="取消"
        tone="danger"
        onClose={() => setResetOpen(false)}
        onConfirm={handleResetDemo}
      />
    </div>
  );
}
