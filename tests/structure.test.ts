import assert from "node:assert/strict";
import {
  describeNoteContext,
  extractPlacement,
  findSection,
  headingPathAt,
  isInsideSection,
  normalizeHeadingText,
  parseHeadings,
  sectionEnd,
  sectionInsertionSpot,
  sectionInsertText,
} from "../src/utils/note-structure";

export const structureTests: Array<[string, () => void | Promise<void>]> = [];

/** 一篇有层级的示例笔记 */
const NOTE = [
  "# 软件工程",
  "",
  "## 软件测试",
  "",
  "### 黑盒测试",
  "",
  "- 等价类划分",
  "- 边界值分析",
  "",
  "### 白盒测试",
  "",
  "关注内部结构与逻辑。",
  "",
  "## 软件维护",
  "",
  "```sh",
  "# 代码块里的注释不是标题",
  "```",
  "> ## 引用里的也不是标题",
  "",
  "维护的内容。",
];

structureTests.push([
  "笔记结构：识别标题，忽略代码块和引用块里的 #",
  () => {
    const headings = parseHeadings(NOTE);
    assert.deepEqual(
      headings.map((h) => [h.line, h.level, h.text]),
      [
        [0, 1, "软件工程"],
        [2, 2, "软件测试"],
        [4, 3, "黑盒测试"],
        [9, 3, "白盒测试"],
        [13, 2, "软件维护"],
      ]
    );
  },
]);

structureTests.push([
  "笔记结构：标题比较时忽略空白、加粗和大小写",
  () => {
    assert.equal(normalizeHeadingText(" **黑盒 测试** "), "黑盒 测试");
    assert.equal(normalizeHeadingText("边界值分析"), "边界值分析");
  },
]);

structureTests.push([
  "笔记结构：光标所在的章节是从外到内的标题路径",
  () => {
    const headings = parseHeadings(NOTE);
    assert.deepEqual(headingPathAt(headings, 12).map((h) => h.text), [
      "软件工程",
      "软件测试",
      "白盒测试",
    ]);
    // 二级标题之后、三级标题之前，只到二级为止；一级标题之后只到一级
    assert.deepEqual(headingPathAt(headings, 3).map((h) => h.text), ["软件工程", "软件测试"]);
    assert.deepEqual(headingPathAt(headings, 1).map((h) => h.text), ["软件工程"]);
    // 第一个标题之前不属于任何章节
    assert.deepEqual(headingPathAt(parseHeadings(NOTE.slice(1)), 0), []);
  },
]);

structureTests.push([
  "笔记结构：按标题路径找到章节，上级对不上时找不到",
  () => {
    const headings = parseHeadings(NOTE);
    assert.equal(findSection(headings, ["白盒测试"])?.line, 9);
    assert.equal(findSection(headings, ["软件测试", "白盒测试"])?.line, 9);
    assert.equal(findSection(headings, ["软件工程", "软件测试", "白盒测试"])?.line, 9);
    assert.equal(findSection(headings, ["软件维护", "白盒测试"]), null);
    assert.equal(findSection(headings, ["不存在的标题"]), null);
    assert.equal(findSection(headings, []), null);
  },
]);

structureTests.push([
  "笔记结构：章节在下一个同级或更高级标题处结束",
  () => {
    const headings = parseHeadings(NOTE);
    const whiteBox = findSection(headings, ["白盒测试"])!;
    const maintenance = findSection(headings, ["软件维护"])!;
    // 白盒测试到「软件维护」为止，软件维护一直到文末
    assert.equal(sectionEnd(headings, whiteBox), 13);
    assert.equal(sectionEnd(headings, maintenance), Number.MAX_SAFE_INTEGER);
    assert.equal(isInsideSection(headings, whiteBox, 12), true);
    assert.equal(isInsideSection(headings, whiteBox, 12), true);
    assert.equal(isInsideSection(headings, whiteBox, 9), false);
    assert.equal(isInsideSection(headings, whiteBox, 13), false);
  },
]);

structureTests.push([
  "笔记结构：有内容的章节插在最后一段内容之后，并保留空行",
  () => {
    const headings = parseHeadings(NOTE);
    const whiteBox = findSection(headings, ["白盒测试"])!;
    const spot = sectionInsertionSpot(NOTE, headings, whiteBox);
    // 第 11 行是内容，第 12 行是空行；插入点在空行开头
    assert.deepEqual(spot, { line: 12, hasContent: true, blankAfter: true });
    assert.equal(sectionInsertText("新内容", spot), "\n新内容\n");
  },
]);

structureTests.push([
  "笔记结构：空章节插在标题后面，并与下一节隔开空行",
  () => {
    const lines = ["## 空节", "## 下一节", "内容"];
    const headings = parseHeadings(lines);
    const spot = sectionInsertionSpot(lines, headings, headings[0]);
    assert.deepEqual(spot, { line: 1, hasContent: false, blankAfter: false });
    assert.equal(sectionInsertText("新内容", spot), "新内容\n\n");
  },
]);

structureTests.push([
  "笔记结构：文末的章节插在最后一段内容之后",
  () => {
    const headings = parseHeadings(NOTE);
    const maintenance = findSection(headings, ["软件维护"])!;
    const spot = sectionInsertionSpot(NOTE, headings, maintenance);
    assert.deepEqual(spot, { line: 21, hasContent: true, blankAfter: true });
  },
]);

structureTests.push([
  "笔记结构：交给模型的说明包含大纲、光标所在章节和前文",
  () => {
    const text = describeNoteContext(NOTE, 12, "前文内容");
    assert.match(text, /- # 软件工程/);
    assert.match(text, /  - ### 白盒测试/);
    assert.match(text, /光标当前位于「软件工程 > 软件测试 > 白盒测试」/);
    assert.match(text, /3 级/);
    assert.match(text, /前文内容/);
    assert.doesNotMatch(text, /# 代码块里的注释/);

    const outside = describeNoteContext(["没有标题的笔记", "内容"], 1, "");
    assert.match(outside, /还没有任何标题/);
    assert.match(outside, /不在任何标题之下/);
    assert.doesNotMatch(outside, /光标前面的内容/);
  },
]);

structureTests.push([
  "笔记结构：取出第一行的归属标记，正文里不再保留它",
  () => {
    const marked = extractPlacement("<!-- under: 软件测试 > 白盒测试 -->\n### 正文标题\n\n内容");
    assert.deepEqual(marked.under, ["软件测试", "白盒测试"]);
    assert.equal(marked.text, "### 正文标题\n\n内容");

    const plain = extractPlacement("正文第一行\n<!-- under: 出现在中间的不算 -->");
    assert.equal(plain.under, null);
    assert.equal(plain.text, "正文第一行\n<!-- under: 出现在中间的不算 -->");

    const empty = extractPlacement("<!-- under:  -->\n正文");
    assert.equal(empty.under, null);
  },
]);

/** 用字符串模拟编辑器，只需要支持录音条挪动文字时用到的几个操作 */
class FakeEditor {
  selection = "";
  constructor(public text: string) {}

  protected offset(pos: { line: number; ch: number }): number {
    const lines = this.text.split("\n");
    return lines.slice(0, pos.line).join("\n").length + (pos.line > 0 ? 1 : 0) + pos.ch;
  }

  getValue(): string {
    return this.text;
  }

  getSelection(): string {
    return this.selection;
  }

  setSelection(from: { line: number; ch: number }, to: { line: number; ch: number }): void {
    this.selection = this.text.slice(this.offset(from), this.offset(to));
  }

  replaceRange(
    replacement: string,
    from: { line: number; ch: number },
    to = from
  ): void {
    this.text = this.text.slice(0, this.offset(from)) + replacement + this.text.slice(this.offset(to));
  }
}

/** 创建一个不依赖真实页面元素的录音条，用来调用它的挪动方法 */
async function recorderFor(): Promise<{ recorder: any; plugin: any }> {
  const { FloatingRecorder } = await import("../src/ui/floating-recorder");
  const { normalizeSettings } = await import("../src/settings");
  const makeEl = (): any => ({
    style: {},
    textContent: "",
    className: "",
    addEventListener() {},
    removeEventListener() {},
    appendChild(child: any) {
      return child;
    },
    addClass() {},
    removeClass() {},
    remove() {},
    setAttribute() {},
    removeAttribute() {},
    setAttr() {},
    contains() {
      return false;
    },
  });
  (globalThis as any).document = {
    createElement: () => makeEl(),
    addEventListener() {},
    removeEventListener() {},
    body: { appendChild() {} },
    activeElement: null,
  };
  (globalThis as any).localStorage = { getItem: () => null, setItem() {} };
  const plugin: any = {
    settings: normalizeSettings({}),
    saveSettings: async () => {},
    setStatusBar() {},
    app: {},
  };
  return { recorder: new FloatingRecorder(plugin), plugin };
}

/** 原文「原文」被插在笔记末尾（软件维护一节里）时的位置记录 */
const INSERTED_AT_END = { start: { line: 21, ch: 0 }, end: { line: 21, ch: 2 }, text: "原文" };

structureTests.push([
  "录音条：润色后把原文挪到模型指定的章节末尾，并留好空行",
  async () => {
    const { recorder } = await recorderFor();
    const editor = new FakeEditor(NOTE.join("\n") + "\n原文");
    const placed = recorder.moveIntoSection(editor, INSERTED_AT_END, ["软件测试", "白盒测试"], "润色结果");

    assert.equal(placed, "软件工程 > 软件测试 > 白盒测试");
    assert.equal(
      editor.text,
      // 新内容前后各有一个空行；NOTE 的第 12 行（空行）排在新内容后面
      [...NOTE.slice(0, 12), "", "润色结果", ...NOTE.slice(12)].join("\n") + "\n"
    );
    assert.equal(editor.text.includes("原文"), false);
  },
]);

structureTests.push([
  "录音条：找不到章节、原文被改过、或光标就在该节内时不挪动",
  async () => {
    const { recorder } = await recorderFor();

    // 笔记里没有这一节
    const missing = new FakeEditor(NOTE.join("\n") + "\n原文");
    assert.equal(recorder.moveIntoSection(missing, INSERTED_AT_END, ["不存在的节"], "润色结果"), null);
    assert.equal(missing.text, NOTE.join("\n") + "\n原文");

    // 用户在润色期间改过原文
    const edited = new FakeEditor(NOTE.join("\n") + "\n改过的原文");
    assert.equal(recorder.moveIntoSection(edited, INSERTED_AT_END, ["白盒测试"], "润色结果"), null);
    assert.equal(edited.text, NOTE.join("\n") + "\n改过的原文");

    // 光标本来就在白盒测试一节里
    const inside = new FakeEditor([...NOTE.slice(0, 12), "原文", ...NOTE.slice(12)].join("\n"));
    const here = { start: { line: 12, ch: 0 }, end: { line: 12, ch: 2 }, text: "原文" };
    assert.equal(recorder.moveIntoSection(inside, here, ["白盒测试"], "润色结果"), null);
    assert.equal(inside.text, [...NOTE.slice(0, 12), "原文", ...NOTE.slice(12)].join("\n"));
  },
]);



/** 带选区的编辑器：在 FakeEditor 之上补上读取选区需要的几个方法 */
class FakeEditorWithSelection extends FakeEditor {
  from = { line: 0, ch: 0 };
  to = { line: 0, ch: 0 };

  getCursor(which: "from" | "to" = "from"): { line: number; ch: number } {
    return which === "from" ? { ...this.from } : { ...this.to };
  }

  getLine(line: number): string {
    return this.text.split("\n")[line] ?? "";
  }

  getRange(
    from: { line: number; ch: number },
    to: { line: number; ch: number }
  ): string {
    return this.text.slice(this.offset(from), this.offset(to));
  }

  select(from: { line: number; ch: number }, to: { line: number; ch: number }): void {
    this.from = { ...from };
    this.to = { ...to };
  }
}

structureTests.push([
  "选中文本润色：选区按整行处理，结束在行首时不包含那一行",
  async () => {
    const { wholeLineRange } = await import("../src/utils/selection-polish");
    const lines = ["第一行", "第二行内容", "第三行"];
    const getLine = (line: number) => lines[line];

    // 从第一行中间选到第二行中间：扩展为第一行到第二行的全部
    assert.deepEqual(wholeLineRange({ line: 0, ch: 2 }, { line: 1, ch: 3 }, getLine), {
      from: { line: 0, ch: 0 },
      to: { line: 1, ch: 5 },
    });
    // 选到第三行开头：第三行不算在内
    assert.deepEqual(wholeLineRange({ line: 0, ch: 0 }, { line: 2, ch: 0 }, getLine), {
      from: { line: 0, ch: 0 },
      to: { line: 2, ch: 0 },
    });
  },
]);

structureTests.push([
  "选中文本润色：把整行的原文交给模型（要求标出重点词），结果写回原位",
  async () => {
    const { polishSelection } = await import("../src/utils/selection-polish");
    const { normalizeSettings } = await import("../src/settings");
    const { stub } = await import("./obsidian-stub");

    const editor = new FakeEditorWithSelection("# 笔记\n\n这是需要润色的一段话，包含重点词。\n\n后面还有内容。");
    editor.select({ line: 2, ch: 2 }, { line: 2, ch: 8 });
    const plugin: any = {
      settings: normalizeSettings({}),
      app: { workspace: { getActiveViewOfType: () => ({ editor }) } },
    };
    plugin.settings.llm.providers.deepseek.apiKey = "sk-test";

    stub.calls = [];
    stub.handler = async () => ({
      status: 200,
      json: { choices: [{ message: { content: "这是**润色后**的一段话，包含**重点词**。" }, finish_reason: "stop" }] },
    });
    const started = await polishSelection(plugin);

    assert.equal(started, true);
    assert.equal(
      editor.text,
      "# 笔记\n\n这是**润色后**的一段话，包含**重点词**。\n\n后面还有内容。"
    );
    const body = JSON.parse(stub.calls[0].body ?? "{}");
    // 发给模型的是选中的整行，不是选中的半句
    assert.equal(body.messages[1].content, "这是需要润色的一段话，包含重点词。");
    assert.match(body.messages[0].content, /从笔记里选中的一段文字/);
    assert.match(body.messages[0].content, /用加粗标出重点词/);
    assert.match(body.messages[0].content, /保留作者的用词和语气/);
    // 小标题层级接着笔记结构排
    assert.match(body.messages[0].content, /当前笔记：/);
  },
]);

structureTests.push([
  "选中文本润色：没有选中内容时不请求模型；润色失败时保留原文",
  async () => {
    const { polishSelection } = await import("../src/utils/selection-polish");
    const { normalizeSettings } = await import("../src/settings");
    const { stub } = await import("./obsidian-stub");

    const editor = new FakeEditorWithSelection("原文");
    editor.select({ line: 0, ch: 0 }, { line: 0, ch: 0 });
    const plugin: any = {
      settings: normalizeSettings({}),
      app: { workspace: { getActiveViewOfType: () => ({ editor }) } },
    };
    plugin.settings.llm.providers.deepseek.apiKey = "sk-test";

    stub.calls = [];
    assert.equal(await polishSelection(plugin), false);
    assert.equal(stub.calls.length, 0);

    editor.select({ line: 0, ch: 0 }, { line: 0, ch: 2 });
    stub.handler = async () => ({ status: 500, json: {} });
    assert.equal(await polishSelection(plugin), true);
    assert.equal(editor.text, "原文");
  },
]);
