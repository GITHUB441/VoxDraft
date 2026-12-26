import assert from "node:assert/strict";
import { stub } from "./obsidian-stub";
import { noteTests } from "./notes.test";
import { structureTests } from "./structure.test";
import { normalizeSettings } from "../src/settings";
import {
  LLM_PRESETS,
  getLLMConfigHint,
  getLLMPreset,
  isLLMConfigReady,
  resolveLLMConfig,
  suggestModels,
} from "../src/services/llm-provider";
import {
  cleanPolishedText,
  fetchModelList,
  nextPolishStyle,
  polishText,
  testLLMConnection,
} from "../src/services/ai-service";

const tests: Array<[string, () => void | Promise<void>]> = [];
function test(name: string, fn: () => void | Promise<void>) {
  tests.push([name, fn]);
}

/** 生成一份指定厂商且密钥有效的设置 */
function settingsWith(provider: string, apiKey = "sk-test") {
  const settings = normalizeSettings({});
  settings.llm.provider = provider as never;
  settings.llm.providers[provider as never].apiKey = apiKey;
  return settings;
}

const okReply = (content: string, finishReason = "stop") => async () => ({
  status: 200,
  json: { choices: [{ message: { content }, finish_reason: finishReason }] },
});

// ── 设置合并 ──

test("全新安装：默认 DeepSeek，每家厂商都有空配置", () => {
  const s = normalizeSettings({});
  assert.equal(s.llm.provider, "deepseek");
  assert.equal(Object.keys(s.llm.providers).length, LLM_PRESETS.length);
  assert.equal(s.llm.maxTokens, 4096);
});

test("已保存的厂商配置和输出上限会被保留", () => {
  const s = normalizeSettings({
    llm: {
      provider: "qwen",
      providers: { qwen: { apiKey: "sk-q", model: "qwen-max" } },
      maxTokens: 1024,
    },
  });
  assert.equal(s.llm.provider, "qwen");
  assert.equal(s.llm.providers.qwen.apiKey, "sk-q");
  assert.equal(s.llm.providers.qwen.model, "qwen-max");
  assert.equal(s.llm.maxTokens, 1024);
  // 没有保存过的厂商仍然是空配置
  assert.equal(s.llm.providers.deepseek.apiKey, "");
});

// ── 配置解析 ──

test("未填写时使用厂商预设的地址和模型", () => {
  const c = resolveLLMConfig(settingsWith("qwen"));
  assert.equal(c.baseUrl, "https://dashscope.aliyuncs.com/compatible-mode/v1");
  assert.equal(c.model, "qwen-plus");
});

test("用户填写的地址和模型优先，地址末尾斜杠会被去掉", () => {
  const s = settingsWith("custom");
  s.llm.providers.custom.baseUrl = " https://example.com/v1/ ";
  s.llm.providers.custom.model = " my-model ";
  const c = resolveLLMConfig(s);
  assert.equal(c.baseUrl, "https://example.com/v1");
  assert.equal(c.model, "my-model");
});

test("需要密钥的厂商缺少密钥时配置不完整，并给出提示", () => {
  const s = settingsWith("moonshot", "");
  assert.equal(isLLMConfigReady(s), false);
  assert.match(getLLMConfigHint(s), /「月之暗面 Kimi」的 API Key/);
});

test("Ollama 不需要密钥即可使用", () => {
  assert.equal(isLLMConfigReady(settingsWith("ollama", "")), true);
});

test("自定义接口缺少地址时提示填写接口地址", () => {
  const s = settingsWith("custom");
  assert.equal(isLLMConfigReady(s), false);
  assert.match(getLLMConfigHint(s), /接口地址/);
});

test("未知厂商 id 退回到「自定义」", () => {
  assert.equal(getLLMPreset("not-exist").id, "custom");
});

test("模型候选把当前已填模型排在最前且不重复", () => {
  const s = settingsWith("deepseek");
  s.llm.providers.deepseek.model = "deepseek-reasoner";
  assert.deepEqual(suggestModels(s), ["deepseek-reasoner", "deepseek-chat"]);
});

// ── 润色请求 ──

test("润色请求发往厂商地址，携带密钥、模型和长度上限", async () => {
  const s = settingsWith("zhipu");
  s.llm.maxTokens = 2048;
  stub.calls = [];
  stub.handler = okReply("  润色后的文字  ");

  const result = await polishText(s, "原文", "concise", "使用 Markdown");

  assert.equal(result.polished, "润色后的文字");
  assert.equal(result.truncated, false);
  assert.equal(stub.calls.length, 1);
  const req = stub.calls[0];
  assert.equal(
    req.url,
    "https://open.bigmodel.cn/api/paas/v4/chat/completions"
  );
  assert.equal(req.headers?.Authorization, "Bearer sk-test");
  const body = JSON.parse(req.body ?? "{}");
  assert.equal(body.model, "glm-4-flash");
  assert.equal(body.max_tokens, 2048);
  assert.match(body.messages[0].content, /简洁精炼/);
  assert.match(body.messages[0].content, /使用 Markdown/);
  assert.equal(body.messages[1].content, "原文");
});

test("模型因长度上限停止输出时标记为被截断", async () => {
  stub.handler = okReply("部分结果", "length");
  const result = await polishText(settingsWith("deepseek"), "原文");
  assert.equal(result.truncated, true);
});

test("Ollama 使用本机地址，未填密钥时不携带 Authorization", async () => {
  stub.calls = [];
  stub.handler = okReply("ok");
  await polishText(settingsWith("ollama", ""), "原文");
  assert.equal(stub.calls[0].url, "http://localhost:11434/v1/chat/completions");
  assert.equal(stub.calls[0].headers?.Authorization, undefined);
});

test("配置不完整时直接报出提示，不发送请求", async () => {
  stub.calls = [];
  await assert.rejects(polishText(settingsWith("deepseek", ""), "原文"), /API Key/);
  assert.equal(stub.calls.length, 0);
});

test("密钥无效（401）和模型不存在（404）给出不同提示", async () => {
  const s = settingsWith("deepseek");
  stub.handler = async () => ({ status: 401, json: {} });
  await assert.rejects(polishText(s, "原文"), /API Key 无效或没有权限/);
  stub.handler = async () => ({
    status: 404,
    json: { error: { message: "Model Not Exist" } },
  });
  await assert.rejects(polishText(s, "原文"), /模型名不正确.*Model Not Exist/);
});

test("网络层失败时给出「请求失败」提示", async () => {
  stub.handler = async () => {
    throw new Error("ECONNREFUSED");
  };
  await assert.rejects(
    polishText(settingsWith("deepseek"), "原文"),
    /DeepSeek 请求失败: ECONNREFUSED/
  );
});

// ── 测试连接与模型列表 ──

test("测试连接成功时返回厂商与模型名", async () => {
  stub.handler = okReply("OK");
  const result = await testLLMConnection(settingsWith("doubao"));
  assert.equal(result.ok, true);
  assert.match(result.message, /豆包（火山方舟） \/ doubao-1-5-pro-32k-250115 连接正常/);
});

test("获取模型列表会排序并忽略空 id", async () => {
  stub.calls = [];
  stub.handler = async () => ({
    status: 200,
    json: { data: [{ id: "model-b" }, { id: " " }, { id: "model-a" }] },
  });
  const models = await fetchModelList(settingsWith("siliconflow"));
  assert.deepEqual(models, ["model-a", "model-b"]);
  assert.equal(stub.calls[0].url, "https://api.siliconflow.cn/v1/models");
});

test("模型列表为空时报错，提示手动填写", async () => {
  stub.handler = async () => ({ status: 200, json: { data: [] } });
  await assert.rejects(fetchModelList(settingsWith("siliconflow")), /手动填写模型名/);
});

// ── 提示词与输出清理 ──

test("系统提示词说明输入是语音识别结果，并要求保留语言和专有名词", async () => {
  stub.calls = [];
  stub.handler = okReply("结果");
  await polishText(settingsWith("deepseek"), "原文", "formal");
  const prompt = JSON.parse(stub.calls[0].body ?? "{}").messages[0].content;
  assert.match(prompt, /语音识别/);
  assert.match(prompt, /不要翻译/);
  assert.match(prompt, /专有名词/);
  assert.match(prompt, /不要开场白/);
  // 非纠错风格要求分段
  assert.match(prompt, /分成若干段/);
});

test("「仅纠错」风格不要求分段，且提示词禁止改写", async () => {
  stub.calls = [];
  stub.handler = okReply("结果");
  await polishText(settingsWith("deepseek"), "原文", "raw");
  const prompt = JSON.parse(stub.calls[0].body ?? "{}").messages[0].content;
  assert.doesNotMatch(prompt, /分成若干段/);
  assert.match(prompt, /不要改写/);
});

test("请求携带 temperature", async () => {
  stub.calls = [];
  stub.handler = okReply("结果");
  await polishText(settingsWith("deepseek"), "原文");
  assert.equal(JSON.parse(stub.calls[0].body ?? "{}").temperature, 0.5);
});

// ── 按语义排版 ──

async function promptOf(options: { markdown?: boolean; title?: boolean }, style = "formal") {
  stub.calls = [];
  stub.handler = okReply("结果");
  await polishText(settingsWith("deepseek"), "原文", style, undefined, options);
  return JSON.parse(stub.calls[0].body ?? "{}").messages[0].content as string;
}

test("按语义排版默认开启，用户关闭后保持关闭", () => {
  assert.equal(normalizeSettings({}).markdownFormat, true);
  assert.equal(normalizeSettings({ markdownFormat: false }).markdownFormat, false);
});

test("未指定排版选项时只要求分段，不要求 Markdown", async () => {
  const prompt = await promptOf({});
  assert.match(prompt, /分成若干段/);
  assert.doesNotMatch(prompt, /Markdown/);
});

test("开启排版时提示词要求小标题、列表和加粗，但不要一级标题", async () => {
  const prompt = await promptOf({ markdown: true });
  assert.match(prompt, /Markdown 按语义排版/);
  assert.match(prompt, /无序列表/);
  assert.match(prompt, /有序列表/);
  assert.match(prompt, /加粗/);
  assert.match(prompt, /从二级（##）开始/);
  assert.doesNotMatch(prompt, /一级标题/);
});

test("开启排版时用颜色区分重点的类型，并要求标记克制", async () => {
  const prompt = await promptOf({ markdown: true });
  assert.match(prompt, /高亮 ==文字==/);
  assert.match(prompt, /红色 <span style="color:#e0403f">文字<\/span>/);
  assert.match(prompt, /蓝色 <span style="color:#1976d2">文字<\/span>/);
  assert.match(prompt, /绿色 <span style="color:#388e3c">文字<\/span>/);
  assert.match(prompt, /易错点、注意事项和限制条件/);
  assert.match(prompt, /不要硬套颜色/);
  assert.match(prompt, /只用一种标记，不要叠加/);
  assert.match(prompt, /除了上面指定的颜色标记，不要输出其他 HTML/);
});

test("关闭排版时不要求任何重点标记", async () => {
  const prompt = await promptOf({ markdown: false });
  assert.doesNotMatch(prompt, /加粗/);
  assert.doesNotMatch(prompt, /<span/);
  assert.doesNotMatch(prompt, /==文字==/);
});

test("新建笔记时额外要求第一行给出一级标题", async () => {
  const prompt = await promptOf({ markdown: true, title: true });
  assert.match(prompt, /一级标题/);
});

test("「仅纠错」风格即使开启排版也不加标题和列表", async () => {
  const prompt = await promptOf({ markdown: true, title: true }, "raw");
  assert.doesNotMatch(prompt, /Markdown/);
  assert.doesNotMatch(prompt, /一级标题/);
  assert.match(prompt, /不要改写/);
});

test("结合当前笔记排版默认开启，用户关闭后保持关闭", () => {
  assert.equal(normalizeSettings({}).noteContext, true);
  assert.equal(normalizeSettings({ noteContext: false }).noteContext, false);
});

test("提供笔记上下文时提示词要求接着层级排，并说明归属标记的写法", async () => {
  stub.calls = [];
  stub.handler = okReply("结果");
  await polishText(settingsWith("deepseek"), "原文", "formal", undefined, {
    markdown: true,
    context: "已有的标题结构：\n- ## 软件测试",
  });
  const prompt = JSON.parse(stub.calls[0].body ?? "{}").messages[0].content;
  assert.match(prompt, /当前笔记：\n已有的标题结构/);
  assert.match(prompt, /归属标记/);
  assert.match(prompt, /<!-- under: 标题A > 标题B -->/);
  // 层级改由笔记决定，不再固定从二级开始
  assert.doesNotMatch(prompt, /- 小标题从二级（##）开始；/);
});

test("没有笔记上下文时不提归属标记，小标题仍从二级开始", async () => {
  const prompt = await promptOf({ markdown: true });
  assert.doesNotMatch(prompt, /归属标记/);
  assert.match(prompt, /- 小标题从二级（##）开始；/);
});

test("模型指定归属章节时，从润色结果里取出章节路径并去掉标记", async () => {
  stub.calls = [];
  stub.handler = okReply("<!-- under: 软件测试 > 白盒测试 -->\n整理后的正文");
  const result = await polishText(settingsWith("deepseek"), "原文");
  assert.deepEqual(result.under, ["软件测试", "白盒测试"]);
  assert.equal(result.polished, "整理后的正文");
});

test("录音条模式会被记住，非法值按插入模式处理", () => {
  assert.equal(normalizeSettings({ recorderMode: "note" }).recorderMode, "note");
  assert.equal(normalizeSettings({ recorderMode: "insert" }).recorderMode, "insert");
  assert.equal(normalizeSettings({ recorderMode: "other" }).recorderMode, "insert");
});

test("清理输出中的思考过程、代码块和整体包裹的引号", () => {
  assert.equal(cleanPolishedText("<think>推理内容</think>\n正文"), "正文");
  assert.equal(cleanPolishedText("```markdown\n正文\n```"), "正文");
  assert.equal(cleanPolishedText("“正文内容”"), "正文内容");
  // 成对引号只去掉最外层一层
  assert.equal(cleanPolishedText("“他说‘你好’”"), "他说‘你好’");
  // 没有闭合的思考块说明正文还没开始
  assert.equal(cleanPolishedText("<think>一直在思考"), "");
  // 正常文字不受影响
  assert.equal(cleanPolishedText("保留 “引号里的词” 不动"), "保留 “引号里的词” 不动");
});

test("推理模型耗尽输出额度时给出针对性的提示", async () => {
  stub.handler = async () => ({
    status: 200,
    json: { choices: [{ message: { content: "" }, finish_reason: "length" }] },
  });
  await assert.rejects(
    polishText(settingsWith("deepseek"), "原文"),
    /输出长度全用在了思考过程上/
  );
});

test("模型返回空内容时提示更换模型", async () => {
  stub.handler = okReply("", "stop");
  await assert.rejects(polishText(settingsWith("deepseek"), "原文"), /没有返回任何文字/);
});

test("推理模型测试连接时正文为空也算成功", async () => {
  stub.handler = okReply("", "length");
  const result = await testLLMConnection(settingsWith("deepseek"));
  assert.equal(result.ok, true);
});

test("风格在四种之间循环切换", () => {
  assert.equal(nextPolishStyle("formal"), "concise");
  assert.equal(nextPolishStyle("raw"), "formal");
});

tests.push(...noteTests, ...structureTests);

let failed = 0;
for (const [name, fn] of tests) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ❌ ${name}\n     ${err instanceof Error ? err.message : err}`);
  }
}
console.log(`\n${tests.length - failed}/${tests.length} 项测试通过`);
if (failed > 0) process.exit(1);
