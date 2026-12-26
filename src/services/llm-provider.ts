/**
 * 润色大模型（LLM）服务商预设与配置解析
 *
 * 所有预设都使用 OpenAI 兼容的 /chat/completions 接口，
 * 因此新增厂商只需在 LLM_PRESETS 中加一项，不需要改动请求代码。
 */

export type LLMProviderType =
  | "deepseek"
  | "openai"
  | "qwen"
  | "siliconflow"
  | "moonshot"
  | "zhipu"
  | "doubao"
  | "gemini"
  | "ollama"
  | "custom";

export interface LLMProviderPreset {
  id: LLMProviderType;
  /** 显示名称 */
  label: string;
  /** 默认接口地址（OpenAI 兼容，不含 /chat/completions） */
  baseUrl: string;
  /** 默认模型 */
  defaultModel: string;
  /** 常用模型建议，仅作输入提示，可以手动填写其他模型 */
  models: string[];
  /** 是否必须填写 API Key */
  requiresKey: boolean;
  /** 配置说明：在哪里获取 Key、有什么注意事项 */
  help: string;
}

export const LLM_PRESETS: LLMProviderPreset[] = [
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    models: ["deepseek-chat", "deepseek-reasoner"],
    requiresKey: true,
    help: "在 platform.deepseek.com 创建 API Key。",
  },
  {
    id: "qwen",
    label: "通义千问（阿里云百炼）",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen-plus",
    models: ["qwen-plus", "qwen-turbo", "qwen-max"],
    requiresKey: true,
    help: "在阿里云百炼控制台创建 API Key。海外账号请把接口地址改为 https://dashscope-intl.aliyuncs.com/compatible-mode/v1。",
  },
  {
    id: "siliconflow",
    label: "硅基流动",
    baseUrl: "https://api.siliconflow.cn/v1",
    defaultModel: "Qwen/Qwen2.5-7B-Instruct",
    models: [
      "Qwen/Qwen2.5-7B-Instruct",
      "Qwen/Qwen2.5-72B-Instruct",
      "deepseek-ai/DeepSeek-V3",
    ],
    requiresKey: true,
    help: "在 siliconflow.cn 控制台创建 API Key。可用模型较多，建议点击「获取模型列表」后选择。",
  },
  {
    id: "doubao",
    label: "豆包（火山方舟）",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    defaultModel: "doubao-1-5-pro-32k-250115",
    models: [
      "doubao-1-5-pro-32k-250115",
      "doubao-1-5-lite-32k-250115",
      "deepseek-v3",
    ],
    requiresKey: true,
    help: "在火山方舟控制台创建 API Key。模型处填模型名称或接入点 ID（ep- 开头）均可。",
  },
  {
    id: "moonshot",
    label: "月之暗面 Kimi",
    baseUrl: "https://api.moonshot.cn/v1",
    defaultModel: "moonshot-v1-32k",
    models: ["moonshot-v1-8k", "moonshot-v1-32k", "moonshot-v1-128k"],
    requiresKey: true,
    help: "在 platform.moonshot.cn 创建 API Key。",
  },
  {
    id: "zhipu",
    label: "智谱 GLM",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    defaultModel: "glm-4-flash",
    models: ["glm-4-flash", "glm-4.5-air", "glm-4.5"],
    requiresKey: true,
    help: "在 open.bigmodel.cn 创建 API Key。",
  },
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1"],
    requiresKey: true,
    help: "在 platform.openai.com 创建 API Key。接口需要能访问海外网络。",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-2.5-flash",
    models: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
    requiresKey: true,
    help: "在 aistudio.google.com 创建 API Key。接口需要能访问海外网络。",
  },
  {
    id: "ollama",
    label: "Ollama（本地模型）",
    baseUrl: "http://localhost:11434/v1",
    defaultModel: "qwen2.5",
    models: ["qwen2.5", "llama3.1", "deepseek-r1"],
    requiresKey: false,
    help: "本机运行 Ollama 后即可使用，无需 API Key。在手机上使用时，请把接口地址改成电脑的局域网 IP，例如 http://192.168.1.10:11434/v1。",
  },
  {
    id: "custom",
    label: "自定义（OpenAI 兼容接口）",
    baseUrl: "",
    defaultModel: "",
    models: [],
    requiresKey: false,
    help: "适用于任何提供 OpenAI 兼容 /chat/completions 接口的服务。请填写接口地址和模型名，需要鉴权时再填 API Key。",
  },
];

/** 单个厂商保存的配置 */
export interface LLMProviderSettings {
  apiKey: string;
  /** 留空表示使用预设地址 */
  baseUrl: string;
  /** 留空表示使用预设的默认模型 */
  model: string;
}

export type LLMProviderSettingsMap = Record<
  LLMProviderType,
  LLMProviderSettings
>;

export interface LLMSettings {
  /** 当前使用的厂商 */
  provider: LLMProviderType;
  /** 每家厂商的配置分别保存，切换厂商不会丢失 */
  providers: LLMProviderSettingsMap;
  /** 单次润色返回的最大 token 数 */
  maxTokens: number;
}

/** 解析配置时只需要设置中的 llm 部分 */
export interface LLMProviderConfig {
  llm: LLMSettings;
}

/** 解析后的完整连接信息 */
export interface LLMConfig {
  provider: LLMProviderType;
  label: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export const DEFAULT_MAX_TOKENS = 4096;

/** 为每家厂商生成一份空配置 */
export function createDefaultLLMSettings(): LLMSettings {
  const providers = {} as LLMProviderSettingsMap;
  for (const p of LLM_PRESETS) {
    providers[p.id] = { apiKey: "", baseUrl: "", model: "" };
  }
  return {
    provider: "deepseek",
    providers,
    maxTokens: DEFAULT_MAX_TOKENS,
  };
}

/** 按 id 取预设；遇到未知 id 时退回到「自定义」，避免旧数据导致界面报错 */
export function getLLMPreset(id: string): LLMProviderPreset {
  return LLM_PRESETS.find((p) => p.id === id) ?? LLM_PRESETS[LLM_PRESETS.length - 1];
}

/** 把设置中的 llm 部分合并预设，得到实际请求用的地址、密钥和模型 */
export function resolveLLMConfig(settings: LLMProviderConfig): LLMConfig {
  const preset = getLLMPreset(settings.llm.provider);
  const saved = settings.llm.providers?.[preset.id];
  return {
    provider: preset.id,
    label: preset.label,
    baseUrl: (saved?.baseUrl?.trim() || preset.baseUrl).replace(/\/+$/, ""),
    apiKey: (saved?.apiKey || "").trim(),
    model: saved?.model?.trim() || preset.defaultModel,
  };
}

/** 当前厂商的润色配置是否完整 */
export function isLLMConfigReady(settings: LLMProviderConfig): boolean {
  const preset = getLLMPreset(settings.llm.provider);
  const config = resolveLLMConfig(settings);
  return !!(
    config.baseUrl &&
    config.model &&
    (config.apiKey || !preset.requiresKey)
  );
}

/** 返回配置不完整的提示文字 */
export function getLLMConfigHint(settings: LLMProviderConfig): string {
  const preset = getLLMPreset(settings.llm.provider);
  const config = resolveLLMConfig(settings);
  if (!config.baseUrl) return `请先在设置中填写「${preset.label}」的接口地址`;
  if (preset.requiresKey && !config.apiKey) {
    return `请先在设置中填写「${preset.label}」的 API Key`;
  }
  if (!config.model) return `请先在设置中填写「${preset.label}」使用的模型名`;
  return "润色模型配置不完整，请检查插件设置";
}

/** 模型输入框的候选：当前已填的模型排在最前，其后是预设建议 */
export function suggestModels(settings: LLMProviderConfig): string[] {
  const config = resolveLLMConfig(settings);
  const current = settings.llm.providers?.[config.provider]?.model?.trim();
  const models = current ? [current, ...getLLMPreset(config.provider).models] : [...getLLMPreset(config.provider).models];
  return models.filter((m, i) => m && models.indexOf(m) === i);
}
