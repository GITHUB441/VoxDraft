/**
 * 文本润色服务
 *
 * 通过 OpenAI 兼容的 /chat/completions 接口调用任意厂商的大模型，
 * 具体地址、密钥、模型由 llm-provider 中的预设和用户配置决定。
 *
 * 用 Obsidian 的 requestUrl API 代替 fetch，
 * 解决手机端 CORS 拦截问题（failed to fetch）。
 */

import { requestUrl } from "obsidian";
import {
  LLMConfig,
  LLMProviderConfig,
  getLLMConfigHint,
  isLLMConfigReady,
  resolveLLMConfig,
} from "./llm-provider";
import { extractPlacement } from "../utils/note-structure";

export interface PolishResult {
  original: string;
  polished: string;
  /** 模型输出是否因为达到长度上限而被截断 */
  truncated: boolean;
  /** 模型认为这段内容属于当前笔记的哪一节（标题路径）；没有指定时为 null */
  under: string[] | null;
}

export interface LLMTestResult {
  ok: boolean;
  message: string;
}

/** 润色风格 */
export type PolishStyle = "formal" | "concise" | "casual" | "raw";

/** 润色风格选项，设置页与浮动录音条共用同一份文案 */
export const POLISH_STYLE_OPTIONS: Array<{ value: PolishStyle; label: string }> = [
  { value: "formal", label: "正式" },
  { value: "concise", label: "简洁" },
  { value: "casual", label: "口语化" },
  { value: "raw", label: "仅纠错" },
];

/** 当前风格的下一种风格（循环），用于在录音条上快速切换 */
export function nextPolishStyle(style: PolishStyle): PolishStyle {
  const index = POLISH_STYLE_OPTIONS.findIndex((item) => item.value === style);
  const next = (index + 1) % POLISH_STYLE_OPTIONS.length;
  return POLISH_STYLE_OPTIONS[next].value;
}

/**
 * 根据风格返回对应的 prompt 指令
 */
function styleInstruction(style: PolishStyle): string {
  const map: Record<PolishStyle, string> = {
    formal: "语气正式、专业，适合书面表达。修正语法错误，把口语化的说法改成规范的表达。",
    concise:
      "简洁精炼。删除重复、口头禅和冗余的铺垫，但不要丢掉任何一条独立的信息。",
    casual:
      "保留自然的口语风格，只需让句子通顺流畅，去掉口头禅和不必要的重复。",
    raw:
      "只修正明显的错别字、同音字错误和标点，保留原有的用词、句式和段落，不要改写。",
  };
  return map[style] ?? map.formal;
}

/** 排版选项 */
export interface PolishOptions {
  /** 按语义用 Markdown 排版（小标题、列表、加粗和颜色标记）；「仅纠错」风格下无效 */
  markdown?: boolean;
  /** 正文第一行用一级标题概括全文（新建笔记时使用），需要同时开启 markdown */
  title?: boolean;
  /** 当前笔记的说明（标题结构、光标所在章节），需要同时开启 markdown */
  context?: string;
  /** 输入是用户在笔记里选中的文字：保留作者用词，并标出重点 */
  source?: "selection";
}

/**
 * 生成润色的系统提示词
 *
 * 输入是语音识别结果，常见问题是同音字错误、重复、缺少标点、断句生硬，
 * 因此除了风格要求，还要明确告诉模型哪些内容必须原样保留。
 */
function buildPolishSystemPrompt(
  style: PolishStyle,
  extraInstructions?: string,
  options: PolishOptions = {}
): string {
  // 「仅纠错」只改错字，加标题和列表已经算改写，所以不排版
  const useMarkdown = !!options.markdown && style !== "raw";
  const useContext = useMarkdown && !!options.context;
  const isSelection = options.source === "selection";
  // Obsidian 的 Markdown 没有彩色文字，颜色标记用内联 HTML 写；这几个色值在明暗主题下都能看清
  const emphasisRules = `- 标出重点时用加粗和颜色区分层次，每段只挑最关键的几处，不要整句、整段都标记：
  - 加粗：关键术语、核心结论和重要数字
  - 高亮 ==文字==：最需要记住的那一句结论，没有就不加
  - 红色 <span style="color:#e0403f">文字</span>：易错点、注意事项和限制条件（必须、不能、注意之类的提醒）
  - 蓝色 <span style="color:#1976d2">文字</span>：术语和定义
  - 绿色 <span style="color:#388e3c">文字</span>：示例、技巧和补充说明
  - 不属于以上类型的内容只加粗，不要硬套颜色；同一段文字只用一种标记，不要叠加；颜色标记只用在正文文字上，不要用在标题里`;
  const markdownRules = useMarkdown
    ? `- 用 Markdown 按语义排版：讲了几个不同主题时，给每个主题加小标题；并列的要点、条件写成无序列表，有先后顺序的步骤写成有序列表
- 排版要贴合内容：内容简短或只讲一件事时不加小标题；连贯的论述保持自然段，不要把每句话都拆成列表项
- 小标题要概括这部分在讲什么，不要用「第一部分」这类没有信息的标题
- ${
      useContext
        ? "小标题的层级按下面「当前笔记」中的说明确定，最深到六级"
        : "小标题从二级（##）开始"
    }；不要使用表格、引用块和代码块，除非原文描述的就是这些内容；除了上面指定的颜色标记，不要输出其他 HTML
${options.title ? "- 第一行用一个一级标题概括整段内容（# 标题），标题后空一行再写正文\n" : ""}${emphasisRules}
`
    : "";

  // 把笔记的标题结构和光标位置告诉模型，让它接着笔记的层级排版，并指出内容属于哪一节
  const contextRules = useContext
    ? `
当前笔记：
${options.context}

结合当前笔记排版的要求：
- 小标题的层级接着这段内容所在位置的层级往下排：所在位置的标题是 N 级时，小标题从 N+1 级开始；写了归属标记时，以归属的那一节为准。所在位置不在任何标题之下时，小标题从二级（##）开始
- 这段内容明显属于笔记里已有的某一节时，在输出的第一行写一个归属标记：<!-- under: 标题A > 标题B -->。其中的标题按层级从外到内逐字照抄笔记里已有的标题文字（不含 #），用「 > 」分隔；正文从第二行开始
- 这段内容本身是独立的一节，或者无法确定属于哪一节时，不要写归属标记
- 归属到已有的一节时，不要再写出和该节标题含义相同的小标题
`
    : "";

  const intro = isSelection
    ? "你是一位文字编辑。用户发来的是从笔记里选中的一段文字，请按下面的要求润色并排版。"
    : "你是一位文字整理编辑。用户发来的是一段语音识别转写出来的文字，请按下面的要求把它整理成通顺的文字。";
  const sourceRule = isSelection
    ? "- 原文是用户自己写下的内容：只修正明显的错别字、病句和标点，保留作者的用词和语气"
    : "- 原文是语音识别结果，可能存在同音字错误、重复和缺失的标点；结合上下文修正明显的识别错误并补全标点";

  return `${intro}

整理要求：${styleInstruction(style)}

必须遵守：
- 保留原意、说话人的观点和信息的先后顺序；不补充原文没有的内容，不做评价
- 保留说话时使用的语言，中英文混说的部分保持原样，不要翻译
- 人名、地名、机构名、专有名词、术语、数字、日期、代码、命令、文件名、链接保持原样，不要换成别的写法
${sourceRule}
${style === "raw" ? "" : "- 内容较长时按语义分成若干段\n"}${markdownRules}- 只输出整理后的文字：不要开场白、解释、总结、备注，也不要给全文加引号或代码块${contextRules}${
    extraInstructions ? `\n\n额外要求：${extraInstructions}` : ""
  }`;
}

/**
 * 清理模型输出中不该出现在笔记里的包装内容
 *
 * - 推理模型可能把思考过程放在 <think> 标签里
 * - 模型偶尔无视指令，把全文包在代码块或引号里
 */
export function cleanPolishedText(raw: string): string {
  let text = raw.trim();

  // 完整的思考块直接去掉；只有开头的 <think> 而没有结尾，说明思考没结束，正文为空
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (/^<think>/i.test(text)) return "";

  const fence = text.match(/^```[a-zA-Z]*\s*\n?([\s\S]*?)\n?```$/);
  if (fence) {
    text = fence[1].trim();
  }

  const quotePairs: Array<[string, string]> = [
    ["“", "”"],
    ['"', '"'],
    ["「", "」"],
    ["『", "』"],
  ];
  for (const [open, close] of quotePairs) {
    if (text.length >= 2 && text.startsWith(open) && text.endsWith(close)) {
      text = text.slice(1, -1).trim();
      break;
    }
  }

  return text;
}

/**
 * 把 HTTP 错误翻译成用户能看懂的原因
 */
function describeHttpError(
  config: LLMConfig,
  status: number,
  body: unknown
): string {
  const serverMessage: string | undefined = (body as any)?.error?.message;
  const detail = serverMessage ? `：${serverMessage}` : "";
  if (status === 401 || status === 403) {
    return `${config.label} 的 API Key 无效或没有权限 (${status})`;
  }
  if (status === 404) {
    return `${config.label} 接口地址或模型名不正确，请检查「${config.model}」是否可用 (${status})${detail}`;
  }
  if (status === 429) {
    return `${config.label} 请求过于频繁或额度不足 (${status})${detail}`;
  }
  if (status >= 500) {
    return `${config.label} 服务暂时不可用 (${status})`;
  }
  return `${config.label} API 错误 (${status})${detail}`;
}

interface ChatReply {
  content: string;
  finishReason: string;
  /** 服务端是否返回了回复；推理模型可能返回空的 content */
  hasChoice: boolean;
}

/**
 * 发送一次对话请求，返回首条回复及其结束原因
 *
 * 使用 Obsidian 的 requestUrl 绕过 CORS 限制，
 * 手机端和桌面端都能正常工作。
 */
async function chat(
  config: LLMConfig,
  messages: Array<{ role: string; content: string }>,
  maxTokens: number
): Promise<ChatReply> {
  const headers: Record<string, string> = {};
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }

  let response;
  try {
    response = await requestUrl({
      url: `${config.baseUrl}/chat/completions`,
      method: "POST",
      contentType: "application/json",
      body: JSON.stringify({
        model: config.model,
        messages,
        temperature: 0.5,
        max_tokens: maxTokens,
      }),
      headers,
    });
  } catch (err) {
    // requestUrl 只在网络层失败时抛错；HTTP 错误码通过 status 返回
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`${config.label} 请求失败: ${msg}`);
  }

  if (response.status !== 200) {
    throw new Error(describeHttpError(config, response.status, response.json));
  }

  const choice = response.json?.choices?.[0];
  return {
    content: (choice?.message?.content ?? "").trim(),
    finishReason: choice?.finish_reason ?? "",
    hasChoice: !!choice,
  };
}

/** 模型有回复但没有可用正文时，说明原因 */
function describeEmptyReply(reply: ChatReply): string {
  if (reply.finishReason === "length") {
    return "模型把输出长度全用在了思考过程上，没有产出正文。请调高「输出长度上限」，或换一个非推理模型";
  }
  return "模型没有返回任何文字，请重试或更换模型";
}

/**
 * 调用大模型润色文本
 *
 * @param settings 插件设置（使用其中 llm 部分）
 * @param text 原始文本
 * @param style 润色风格
 * @param extraInstructions 额外的自定义指令（可选）
 * @param options 排版选项：是否用 Markdown 排版、是否生成标题
 */
export async function polishText(
  settings: LLMProviderConfig,
  text: string,
  style: PolishStyle = "formal",
  extraInstructions?: string,
  options: PolishOptions = {}
): Promise<PolishResult> {
  if (!isLLMConfigReady(settings)) {
    throw new Error(getLLMConfigHint(settings));
  }
  const config = resolveLLMConfig(settings);

  const reply = await chat(
    config,
    [
      {
        role: "system",
        content: buildPolishSystemPrompt(style, extraInstructions, options),
      },
      { role: "user", content: text },
    ],
    settings.llm.maxTokens
  );

  const placement = extractPlacement(cleanPolishedText(reply.content));
  if (!placement.text) {
    throw new Error(describeEmptyReply(reply));
  }

  return {
    original: text,
    polished: placement.text,
    under: placement.under,
    truncated: reply.finishReason === "length",
  };
}

/**
 * 测试当前配置的模型能否正常响应
 *
 * 只要求服务端返回了回复，不检查正文：推理模型会把少量输出额度用在思考上，
 * 正文为空并不代表连接有问题。
 */
export async function testLLMConnection(
  settings: LLMProviderConfig
): Promise<LLMTestResult> {
  if (!isLLMConfigReady(settings)) {
    return { ok: false, message: getLLMConfigHint(settings) };
  }
  const config = resolveLLMConfig(settings);
  const target = `${config.label} / ${config.model}`;

  try {
    const reply = await chat(
      config,
      [{ role: "user", content: "请只回复：OK" }],
      256
    );
    if (reply.hasChoice) {
      return { ok: true, message: `${target} 连接正常 ✅` };
    }
    return { ok: false, message: `${target} 已连接，但没有返回回复` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * 从厂商拉取可用模型列表（OpenAI 兼容的 /models 接口）
 *
 * 个别服务不提供该接口时会抛错，此时仍可手动填写模型名。
 */
export async function fetchModelList(
  settings: LLMProviderConfig
): Promise<string[]> {
  const config = resolveLLMConfig(settings);
  if (!config.baseUrl) {
    throw new Error("请先填写接口地址");
  }

  const headers: Record<string, string> = {};
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }

  let response;
  try {
    response = await requestUrl({
      url: `${config.baseUrl}/models`,
      method: "GET",
      headers,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`${config.label} 请求失败: ${msg}`);
  }

  if (response.status !== 200) {
    throw new Error(describeHttpError(config, response.status, response.json));
  }

  const list: Array<{ id?: string }> = response.json?.data ?? [];
  const models = list
    .map((item) => (item?.id ?? "").trim())
    .filter((id) => !!id);
  if (models.length === 0) {
    throw new Error(`${config.label} 没有返回任何模型，请手动填写模型名`);
  }
  return models.sort();
}
