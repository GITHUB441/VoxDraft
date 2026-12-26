import {
  Notice,
  MarkdownView,
  TFile,
  setIcon,
} from "obsidian";
import VoxDraftPlugin from "../main";
import { AudioRecorder, AudioData } from "../services/audio-recorder";
import {
  createSTTProvider,
  isSTTConfigReady,
  getSTTConfigHint,
  STTProvider,
} from "../services/stt-provider";
import {
  nextPolishStyle,
  polishText,
  PolishStyle,
  POLISH_STYLE_OPTIONS,
} from "../services/ai-service";
import { isLLMConfigReady, getLLMConfigHint } from "../services/llm-provider";
import { RecorderMode } from "../settings";
import {
  dateFolder,
  ensureFolder,
  findFreeBaseName,
  listVoiceNotes,
  renumberVoiceNotes,
  resolveFolder,
} from "../utils/voice-notes";
import {
  describeNoteContext,
  findSection,
  headingPathAt,
  isInsideSection,
  parseHeadings,
  pathLabel,
  sectionInsertionSpot,
  sectionInsertText,
} from "../utils/note-structure";
import { polishSelection } from "../utils/selection-polish";

/** 写进 Markdown 编辑器的那段原文：位置和实际内容，后台润色靠它找到并替换 */
interface Insertion {
  start: { line: number; ch: number };
  end: { line: number; ch: number };
  text: string;
}

/** starting：正在等待麦克风就绪，这段时间面板被关掉的话录音作废 */
type RecorderState =
  | "idle"
  | "starting"
  | "recording"
  | "stt"
  | "polishing"
  | "done";

/** 鼠标移动超过这个距离（像素）才算拖动面板，否则只是点击 */
const DRAG_THRESHOLD = 4;
/** 面板与窗口边缘至少保持的距离 */
const SCREEN_MARGIN = 8;

/**
 * 可拖动的浮动录音条 — 类似 Windows 语音输入小浮窗
 *
 * - 光标在哪，文字就插在哪（input / textarea / contenteditable / Markdown）
 * - 不阻塞其他交互，可拖动
 */
export class FloatingRecorder {
  private plugin: VoxDraftPlugin;
  private recorder: AudioRecorder;
  private sttProvider: STTProvider;

  private state: RecorderState = "idle";
  private rawText = "";
  private polishedText = "";

  /** 用户录音前光标所在的元素（录音按钮不抢焦点） */
  private savedTarget: HTMLElement | null = null;

  /** 当前模式（从设置里恢复上次的选择） */
  private mode: RecorderMode;

  /** 这次录音的文字是否会写进 Markdown 环境（笔记或 Obsidian 编辑器），决定润色时要不要排版 */
  private polishMarkdown = false;

  /** 插入前记下的笔记标题结构和光标位置，润色时交给模型 */
  private noteContext: string | null = null;

  // DOM
  private panelEl!: HTMLElement;
  private micBtn!: HTMLButtonElement;
  private recordIconEl!: HTMLElement;
  private recordLabelEl!: HTMLElement;
  private modeBtn!: HTMLElement;
  private modeIconEl!: HTMLElement;
  private modeLabelEl!: HTMLElement;
  private styleBtn!: HTMLElement;
  private statusEl!: HTMLElement;
  private durationEl!: HTMLElement;

  /** 录音数据（笔记模式需要存到 vault） */
  private lastAudioBlob: Blob | null = null;

  /** 笔记模式刚创建的笔记，后台润色完成后把正文替换进去 */
  private createdNote: TFile | null = null;

  /** 插入原文时记录的位置（给后台润色替换用） */
  private insertedStart: { line: number; ch: number } | null = null;
  private insertedEnd: { line: number; ch: number } | null = null;
  /** 实际插入的完整文字（可能比识别原文多出前后的换行） */
  private insertedRaw = "";

  // 拖动
  private isDragging = false;
  /** 这次按下是否真的移动过（超过阈值） */
  private dragMoved = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private panelStartX = 0;
  private panelStartY = 0;
  private panelWidth = 0;
  private panelHeight = 0;

  // 保存 bound 引用，防止 addEventListener/removeEventListener 不匹配
  private boundDragMove: (e: MouseEvent | TouchEvent) => void;
  private boundDragEnd: () => void;

  // 计时
  private durationTimer: number | null = null;
  private recordStartTime = 0;

  // 位置存储 key
  private static POSITION_KEY = "vd-floating-pos";

  constructor(plugin: VoxDraftPlugin) {
    this.plugin = plugin;
    this.recorder = new AudioRecorder();
    this.sttProvider = createSTTProvider(plugin.settings);
    this.mode = plugin.settings.recorderMode === "note" ? "note" : "insert";

    // 提前绑定事件处理器，确保 add/removeEventListener 用同一引用
    this.boundDragMove = (e) => this.onDragMove(e);
    this.boundDragEnd = () => this.onDragEnd();

    this.createPanel();
    this.updateModeButton();

    // 全局监听焦点变化：用户点到哪，就记住哪
    document.addEventListener("focusin", this.boundFocusIn);
  }

  /** 焦点变化监听器；保存引用，插件卸载时才能正确移除 */
  private boundFocusIn = (e: FocusEvent) => {
    if (!this.panelEl.contains(e.target as Node)) {
      this.savedTarget = e.target as HTMLElement;
    }
  };

  // ── 面板创建 ────────────────────────────────

  /** 建一个带图标和文字的按钮 */
  private createToolButton(
    cls: string,
    icon: string,
    label: string,
    onClick: () => void
  ): { button: HTMLElement; iconEl: HTMLElement; labelEl: HTMLElement } {
    const button = document.createElement("button");
    button.className = `vd-tool ${cls}`;
    button.setAttribute("type", "button");
    button.setAttribute("aria-label", label);
    button.title = label;

    const iconEl = document.createElement("span");
    iconEl.className = "vd-tool-icon";
    setIcon(iconEl, icon);
    button.appendChild(iconEl);

    const labelEl = document.createElement("span");
    labelEl.className = "vd-tool-text";
    labelEl.textContent = label;
    button.appendChild(labelEl);

    button.addEventListener("click", onClick);
    return { button, iconEl, labelEl };
  }

  private createPanel() {
    this.panelEl = document.createElement("div");
    this.panelEl.className = "vd-floating-panel";
    this.panelEl.setAttribute("role", "toolbar");
    this.panelEl.setAttribute("aria-label", "VoxDraft 语音录音条");

    // 第一行：录音按钮 | 模式、风格、润色选中文字 | 关闭
    const row = document.createElement("div");
    row.className = "vd-floating-row";

    // 录音按钮：图标、文字和计时放在一起，整块都能点
    this.micBtn = document.createElement("button");
    this.micBtn.className = "vd-record";
    this.micBtn.setAttribute("type", "button");
    this.micBtn.setAttribute("aria-label", "开始录音");
    this.recordIconEl = document.createElement("span");
    this.recordIconEl.className = "vd-record-icon";
    this.micBtn.appendChild(this.recordIconEl);
    this.recordLabelEl = document.createElement("span");
    this.recordLabelEl.className = "vd-record-label";
    this.micBtn.appendChild(this.recordLabelEl);
    this.durationEl = document.createElement("span");
    this.durationEl.className = "vd-record-time";
    this.durationEl.textContent = "";
    this.micBtn.appendChild(this.durationEl);
    this.micBtn.addEventListener("click", () => this.handleMicClick());
    row.appendChild(this.micBtn);

    const divider = document.createElement("span");
    divider.className = "vd-divider";
    row.appendChild(divider);

    // 模式切换按钮：插入到光标位置 / 新建笔记
    const mode = this.createToolButton("vd-mode", "pencil", "", () =>
      this.toggleMode()
    );
    this.modeBtn = mode.button;
    this.modeIconEl = mode.iconEl;
    this.modeLabelEl = mode.labelEl;
    row.appendChild(this.modeBtn);

    // 润色风格按钮：点击在几种风格间循环切换，省去每次都进设置
    const style = this.createToolButton("vd-style", "", "", () =>
      this.cyclePolishStyle()
    );
    this.styleBtn = style.button;
    style.iconEl.remove();
    row.appendChild(this.styleBtn);

    // 润色选中文字按钮：对笔记里当前选中的文字润色并排版
    const polish = this.createToolButton(
      "vd-polish",
      "sparkles",
      "润色选中",
      () => {
        void polishSelection(this.plugin);
      }
    );
    polish.button.setAttribute(
      "aria-label",
      "润色并排版选中的文字（先在笔记里选中一段）"
    );
    polish.button.title = "润色并排版选中的文字（先在笔记里选中一段）";
    row.appendChild(polish.button);

    // 关闭按钮
    const close = this.createToolButton("vd-close", "x", "", () =>
      this.close()
    );
    close.button.setAttribute("aria-label", "关闭录音条");
    close.button.title = "关闭";
    row.appendChild(close.button);

    this.panelEl.appendChild(row);

    // 第二行：说明当前会发生什么（录音中、识别中、文字写到哪里）
    this.statusEl = document.createElement("div");
    this.statusEl.className = "vd-floating-hint";
    this.panelEl.appendChild(this.statusEl);

    // 拖动（鼠标 + 触屏）
    this.panelEl.addEventListener("mousedown", (e) => this.onDragStart(e));
    this.panelEl.addEventListener("touchstart", (e) => this.onDragStart(e), { passive: false });
    document.addEventListener("mousemove", this.boundDragMove);
    document.addEventListener("touchmove", this.boundDragMove, { passive: false });
    document.addEventListener("mouseup", this.boundDragEnd);
    document.addEventListener("touchend", this.boundDragEnd);

    // 恢复上次位置
    this.restorePosition();

    this.updateModeButton();
    this.updateStyleButton();
    this.setMicLook("idle");

    // 追加到 body
    document.body.appendChild(this.panelEl);
  }

  // ── 显示 / 关闭 ─────────────────────────────

  open() {
    // 关着的时候才重置；录音过程中再点一次图标只是把面板留在原地，不打断录音
    if (!this.panelEl.hasClass("is-open")) {
      this.rememberFocus(document.activeElement as HTMLElement | null);
      this.resetAll();
    }
    // 面板可能被拖到窗口外，或者窗口变小了：先拉回屏幕内再显示
    this.bringIntoView();
    this.panelEl.addClass("is-open");
  }

  close() {
    // 录音过程中关闭等于放弃这段录音，明确告诉用户
    if (this.state === "recording") {
      new Notice("已取消录音");
    }
    if (this.state === "starting" || this.state === "recording") {
      // 正在等麦克风或正在录音：整段录音作废，按钮和状态栏恢复原样
      this.resetAll();
    } else {
      this.cleanup();
      this.plugin.setStatusBar("🎙 待命", false);
    }
    this.panelEl.removeClass("is-open");
  }

  /** 完全销毁（插件卸载时调用） */
  destroy() {
    this.cleanup();
    document.removeEventListener("mousemove", this.boundDragMove);
    document.removeEventListener("mouseup", this.boundDragEnd);
    document.removeEventListener("touchmove", this.boundDragMove);
    document.removeEventListener("touchend", this.boundDragEnd);
    document.removeEventListener("focusin", this.boundFocusIn);
    this.panelEl.remove();
  }

  private cleanup() {
    this.cleanupDurationTimer();
    if (this.recorder.state !== "inactive") {
      this.recorder.cancel();
    }
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
  }

  /**
   * 记住录音文字要写到哪里
   *
   * 光标在输入框或编辑区里时记下它；点的是功能区图标之类不能输入的地方时，
   * 保留之前记下的位置，这样先点进笔记再点图标也不会弄丢光标。
   */
  private rememberFocus(target: HTMLElement | null) {
    if (target && isTextEntry(target)) {
      this.savedTarget = target;
      return;
    }
    if (!this.savedTarget || !isTextEntry(this.savedTarget)) {
      this.savedTarget = target;
    }
  }

  // ── 状态机 ─────────────────────────────────

  private async handleMicClick() {
    switch (this.state) {
      case "idle":
        if (this.mode === "insert") {
          // 插入模式：录音前先检查光标是否在有效位置
          const target = this.savedTarget;
        if (!target || !this.isValidTarget(target)) {
          new Notice("请先把光标放到要输入文字的位置，再点击录音");
          return;
        }
      }
      await this.startRecording();
        break;
      case "recording":
        await this.stopRecording();
        break;
      case "done":
        this.resetAll();
        break;
      // starting / stt / polishing：等待期间按钮不响应
    }
  }

  /** 判断目标是否是可插入文本的有效元素 */
  private isValidTarget(target: HTMLElement): boolean {
    // input / textarea
    if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") {
      return true;
    }
    // contentEditable（含 CodeMirror 等富文本编辑器）
    if ((target as HTMLElement).isContentEditable) {
      return true;
    }
    // Obsidian Markdown 编辑器
    const view = this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
    if (view) {
      return true;
    }
    return false;
  }

  /** 前后台切换处理器 */
  private onVisibilityChange = () => {
    if (document.visibilityState === "hidden" && this.state === "recording") {
      // 切到后台：啥也不做，录音自己扛着
    } else if (document.visibilityState === "visible" && this.state === "recording") {
      // 切回前台：尝试恢复录音（新 stream + 新 recorder，保留已有数据）
      this.recoverRecording();
    }
  };

  /** 恢复被后台打断的录音 */
  private async recoverRecording() {
    try {
      await this.recorder.recover();
      new Notice("🔁 录音已恢复");
    } catch {
      new Notice("⚠️ 录音未能恢复，请点停止重新录制");
      this.setMicLook("interrupted");
      this.statusEl.textContent = "录音已中断，点「结束」把已录下的部分转成文字";
    }
  }

  private async startRecording() {
    if (!this.checkConfig()) return;
    // 上一次录音如果还占着麦克风，先放开
    if (this.recorder.state !== "inactive") {
      this.recorder.cancel();
    }

    this.state = "starting";
    this.setMicLook("busy");
    this.micBtn.setAttribute("aria-label", "正在打开麦克风");
    this.statusEl.textContent = "正在打开麦克风…";

    try {
      await this.recorder.start();
    } catch (err) {
      new Notice(`无法启动麦克风: ${err instanceof Error ? err.message : err}`);
      this.resetAll();
      return;
    }

    // 等麦克风就绪的这段时间里面板被关掉了：这次录音作废
    if (this.state !== "starting") {
      this.recorder.cancel();
      return;
    }

    this.state = "recording";
    this.recordStartTime = Date.now();
    this.setMicLook("recording");
    this.micBtn.setAttribute("aria-label", "停止录音");
    this.statusEl.textContent = "正在录音，再点一次结束";
    this.plugin.setStatusBar("🎙 录音中...", true);

    document.addEventListener("visibilitychange", this.onVisibilityChange);
    this.startDurationTimer();
  }

  private async stopRecording() {
    this.state = "stt";
    this.setMicLook("busy");
    this.micBtn.disabled = true;
    this.micBtn.setAttribute("aria-label", "正在识别");
    this.statusEl.textContent = "正在把录音转成文字…";
    this.cleanupDurationTimer();

    let audioData: AudioData;
    try {
      audioData = await this.recorder.stop();
    } catch (err) {
      new Notice(`录音失败: ${err}`);
      this.resetAll();
      return;
    }

    if (audioData.durationSeconds < 0.5) {
      new Notice("录音太短，请重新录制");
      this.resetAll();
      return;
    }

    // 保存音频 blob（笔记模式要用）
    this.lastAudioBlob = audioData.blob;

    await this.doSTT(audioData);
  }

  // ── 语音转文字 ─────────────────────────────

  private async doSTT(audioData: AudioData) {
    const mime = audioData.mimeType.toLowerCase();
    let audioFormat = "webm";
    let audioEncoding = "opus";
    if (mime.includes("mp4") || mime.includes("m4a")) {
      audioFormat = "mp4";
      audioEncoding = "aac";
    } else if (mime.includes("ogg")) {
      audioFormat = "ogg";
      audioEncoding = "opus";
    }

    try {
      this.sttProvider = createSTTProvider(this.plugin.settings);
    } catch (err) {
      new Notice(`语音识别服务初始化失败: ${err}`);
      this.resetAll();
      return;
    }

    try {
      const result = await this.sttProvider.transcribe(
        audioData.blob,
        audioFormat,
        audioEncoding
      );
      this.rawText = result.text;
      if (!this.rawText) {
        new Notice("未能识别出文字，请重试");
        this.resetAll();
        return;
      }

      // 先插原文 → 用户立刻看到文字，不等待润色
      await this.insertRawText();
      // 关闭浮窗，返回正常编辑状态
      this.close();

      // 后台润色
      this.backgroundPolish();
    } catch (err) {
      new Notice(`语音识别失败: ${err}`);
      this.resetAll();
    }
  }

  /** 插入原文（不等待润色）；同时记下这次的文字会不会进入 Markdown 环境 */
  private async insertRawText() {
    const text = this.rawText || this.polishedText;
    if (!text) return;

    this.polishMarkdown = this.writesIntoMarkdown();
    this.captureNoteContext();
    // 上一次插入的位置记录作废，只有本次写进 Markdown 编辑器时才会重新记录
    this.insertedStart = this.insertedEnd = null;
    this.insertedRaw = "";

    if (this.mode === "note") {
      await this.createNoteWithAudio(text);
    } else {
      await this.insertTextAtCursor(text);
    }
  }

  /**
   * 这次录音的文字是否会写进能渲染 Markdown 的地方
   *
   * 笔记和 Obsidian 编辑器可以排版；普通输入框（搜索框、文件名等）只显示纯文本，
   * 写进去的 # 和 ** 会原样露出来，所以不排版。
   */
  private writesIntoMarkdown(): boolean {
    if (!this.plugin.settings.markdownFormat) return false;
    if (this.mode === "note") return true;
    const target = this.savedTarget;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
      return false;
    }
    return true;
  }

  /**
   * 记下当前笔记的标题结构和光标位置
   *
   * 必须在插入之前调用，这样交给模型的笔记里还没有这段录音的文字。
   * 只有文字要写进当前打开的笔记时才需要；写进普通输入框或新建笔记时没有可参考的结构。
   */
  private captureNoteContext() {
    this.noteContext = null;
    if (
      !this.plugin.settings.noteContext ||
      !this.polishMarkdown ||
      this.mode !== "insert"
    ) {
      return;
    }
    const view = this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
    const target = this.savedTarget;
    if (!view || !target || target.tagName === "INPUT" || target.tagName === "TEXTAREA") {
      return;
    }

    const editor = view.editor;
    const cursor = editor.getCursor("from");
    const lines = editor.getValue().split("\n");
    const before =
      lines.slice(0, cursor.line).join("\n") +
      (cursor.line > 0 ? "\n" : "") +
      (lines[cursor.line] ?? "").slice(0, cursor.ch);
    this.noteContext = describeNoteContext(lines, cursor.line, before);
  }

  /**
   * 把刚插入的原文挪到模型指定的章节末尾
   *
   * 返回归入的章节名称；以下情况不挪动、保持原位并返回 null：
   * 笔记里找不到这一节、用户已经改过原文、光标本来就在这一节里。
   */
  private moveIntoSection(
    editor: {
      getValue(): string;
      getSelection(): string;
      setSelection(
        from: { line: number; ch: number },
        to: { line: number; ch: number }
      ): void;
      replaceRange(
        replacement: string,
        from: { line: number; ch: number },
        to?: { line: number; ch: number }
      ): void;
    },
    insertion: Insertion,
    under: string[],
    polished: string
  ): string | null {
    const lines = editor.getValue().split("\n");
    const headings = parseHeadings(lines);
    const target = findSection(headings, under);
    if (!target) return null;

    // 原文必须原封不动地还在插入时的位置
    editor.setSelection(insertion.start, insertion.end);
    if (editor.getSelection() !== insertion.text) return null;
    if (isInsideSection(headings, target, insertion.start.line)) return null;

    editor.replaceRange("", insertion.start, insertion.end);

    // 删掉原文后行号变了，按标题重新找一次
    const movedLines = editor.getValue().split("\n");
    const movedHeadings = parseHeadings(movedLines);
    const movedTarget = findSection(movedHeadings, under);
    if (!movedTarget) {
      // 找不到的话把润色结果放回原来的位置，不让内容丢失
      editor.replaceRange(polished, insertion.start, insertion.start);
      return null;
    }

    const spot = sectionInsertionSpot(movedLines, movedHeadings, movedTarget);
    const at = { line: spot.line, ch: 0 };
    editor.replaceRange(sectionInsertText(polished, spot), at, at);
    return pathLabel(
      headingPathAt(movedHeadings, movedTarget.line + 1).map((h) => h.text)
    );
  }

  /** 后台润色：成功就把原文替换成润色结果，失败则保留原文 */
  private async backgroundPolish() {
    const rawText = this.rawText;
    // 先记下这次录音对应的笔记，用户在润色期间再次打开录音条也不会弄丢
    const noteFile = this.createdNote;
    // 润色期间若再次录音，这些记录会被新一轮覆盖，所以先把本轮的记下来
    const markdown = this.polishMarkdown;
    const needTitle = !!noteFile;
    const context = this.noteContext;
    const insertion: Insertion | null =
      this.insertedStart && this.insertedEnd
        ? { start: this.insertedStart, end: this.insertedEnd, text: this.insertedRaw || rawText }
        : null;
    this.state = "polishing";
    this.plugin.setStatusBar("✨ 润色中...", false);
    new Notice("⏳ 润色中...");

    try {
      await this.polishAndWrite(rawText, noteFile, insertion, markdown, needTitle, context);
    } catch (err) {
      // 润色失败：告诉用户具体原因，识别出的原文已经插入，不影响使用
      const reason = err instanceof Error ? err.message : String(err);
      console.error("润色失败:", reason);
      new Notice(`润色未完成，已保留识别原文：${reason}`, 6000);
    } finally {
      // 润色期间用户已经开始下一段录音时，状态栏归录音流程管，这里不动
      const now = this.state as RecorderState;
      if (now !== "recording" && now !== "starting") {
        this.plugin.setStatusBar("🎙 待命", false);
      }
    }
  }

  /** 请求润色并把结果写回笔记或编辑器 */
  private async polishAndWrite(
    rawText: string,
    noteFile: TFile | null,
    insertion: Insertion | null,
    markdown: boolean,
    needTitle: boolean,
    context: string | null
  ): Promise<void> {
    {
      const result = await polishText(
        this.plugin.settings,
        rawText,
        this.plugin.settings.polishStyle as PolishStyle,
        this.plugin.settings.customPrompt || undefined,
        { markdown, title: needTitle, context: context ?? undefined }
      );

      if (!result.polished || result.polished === rawText) {
        new Notice("文字已经很通顺，保留了原文");
        return;
      }

      if (result.truncated) {
        new Notice(
          "⚠️ 润色结果达到输出长度上限，可能不完整，可在设置中调高「输出长度上限」"
        );
      }

      // 笔记模式：直接改写刚创建的笔记，不依赖当前打开的是哪一篇
      if (noteFile) {
        await this.replaceTextInNote(noteFile, rawText, result.polished);
        return;
      }

      // 插入模式：尝试替换，先按记录的位置替换，失败再全文搜索
      const view = this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
      if (view) {
        const editor = view.editor;

        // 0️⃣ 模型指定了归属的章节：光标不在那一节时，把原文挪到那一节末尾
        if (result.under && insertion) {
          const placed = this.moveIntoSection(
            editor,
            insertion,
            result.under,
            result.polished
          );
          if (placed) {
            new Notice(`✅ 润色已完成，已归入「${placed}」`, 4000);
            return;
          }
        }

        // 1️⃣ 按记录的位置替换（用户没动过原文 → 最精确）
        if (insertion) {
          const at = insertion.text.lastIndexOf(rawText);
          editor.setSelection(insertion.start, insertion.end);
          if (at !== -1 && editor.getSelection() === insertion.text) {
            // 插入的文字前后可能带着用于分段的换行，换行保留，只换掉其中的正文
            editor.replaceSelection(
              insertion.text.slice(0, at) +
                result.polished +
                insertion.text.slice(at + rawText.length)
            );
            new Notice("✅ 润色已完成");
            return;
          }
        }

        // 2️⃣ 用户可能改过原文 → 全文搜索容错
        const content = editor.getValue();
        const index = content.lastIndexOf(rawText);
        if (index !== -1) {
          const from = editor.offsetToPos(index);
          const to = editor.offsetToPos(index + rawText.length);
          editor.replaceRange(result.polished, from, to);
          new Notice("✅ 润色已完成");
          return;
        }
      }

      // 3️⃣ 真的找不到原文了 → 把润色结果放剪贴板，不动笔记
      await this.copyPolishedToClipboard(result.polished);
    }
  }

  /** 把笔记里的原文替换为润色结果；笔记里找不到原文时退回到剪贴板 */
  private async replaceTextInNote(
    file: TFile,
    rawText: string,
    polished: string
  ): Promise<void> {
    let replaced = false;
    try {
      await this.plugin.app.vault.process(file, (data) => {
        const index = data.lastIndexOf(rawText);
        if (index === -1) return data;
        replaced = true;
        return (
          data.slice(0, index) + polished + data.slice(index + rawText.length)
        );
      });
    } catch (err) {
      console.error("写入润色结果失败:", err);
    }

    if (replaced) {
      new Notice("✅ 润色已完成");
      return;
    }
    await this.copyPolishedToClipboard(polished);
  }

  /** 无法直接替换时，把润色结果放进剪贴板，由用户决定贴到哪里 */
  private async copyPolishedToClipboard(polished: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(polished);
      new Notice("✅ 润色完成：原文未被改动，结果已复制到剪贴板");
    } catch {
      new Notice("✅ 润色完成：原文未被改动，结果如下\n" + polished.slice(0, 100));
    }
  }

  // ── 插入到光标位置 ──────────────────────────

  /** 插入模式：文字放到光标位置 */
  private async insertTextAtCursor(text: string) {
    const target = this.savedTarget;

    if (!target) {
      new Notice("❌ 未检测到光标位置，请先点击要输入文字的地方");
      this.close();
      return;
    }

    // input / textarea
    if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") {
      const input = target as HTMLInputElement;
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? input.value.length;
      input.value =
        input.value.substring(0, start) + text + input.value.substring(end);
      const newPos = start + text.length;
      input.selectionStart = newPos;
      input.selectionEnd = newPos;
      this.close();
      return;
    }

    const view = this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
    // 光标在当前笔记里，或者点的是不能输入的地方（如功能区图标）而当前开着笔记：都写进这篇笔记
    const inMarkdownView =
      !!view &&
      (this.isInsideView(view!, target) || !isTextEntry(target));

    // 其他可编辑区域（非 Obsidian 编辑器的 contentEditable）
    if ((target as HTMLElement).isContentEditable && !inMarkdownView) {
      const sel = window.getSelection();
      if (sel) {
        target.focus();
        const textNode = document.createTextNode(text);
        if (sel.rangeCount > 0) {
          const r = sel.getRangeAt(0);
          r.deleteContents();
          r.insertNode(textNode);
          r.collapse(false);
        } else {
          const range = document.createRange();
          range.selectNodeContents(target);
          range.collapse(false);
          range.insertNode(textNode);
        }
        sel.removeAllRanges();
        const newRange = document.createRange();
        newRange.setStartAfter(textNode);
        newRange.collapse(true);
        sel.addRange(newRange);
      }
      this.close();
      return;
    }

    // Obsidian Markdown 编辑器：只要光标在当前笔记里就走编辑器接口，
    // 这样文字进入文档的撤销记录，也能记下位置供后台润色替换
    if (inMarkdownView) {
      const editor = view!.editor;
      // 记下插入前位置
      const cursor = editor.getCursor();
      // 光标不在行首时先空一行，让语音内容成为独立的段落，而不是接在上一行末尾
      const prefix = cursor.ch > 0 ? "\n\n" : "";
      // 同一行上光标后面还有文字时换行，避免语音内容和后面的内容粘在一起
      const suffix = editor.getLine(cursor.line).length > cursor.ch ? "\n" : "";
      const inserted = prefix + text + suffix;
      editor.replaceSelection(inserted);
      // 记下插入后位置（给后台润色替换用）
      this.insertedStart = { ...cursor };
      this.insertedEnd = { ...editor.getCursor() };
      this.insertedRaw = inserted;
      this.close();
      return;
    }

    new Notice("❌ 找不到可插入的位置，请把光标放在输入框中再试");
    this.close();
  }

  /** 目标元素是否在当前这篇笔记的界面里 */
  private isInsideView(view: MarkdownView, target: HTMLElement): boolean {
    try {
      return !!view.containerEl && view.containerEl.contains(target);
    } catch {
      return false;
    }
  }

  /** 笔记模式：创建新笔记（含润色文字 + 录音音频），不会删除任何已有文件 */
  private async createNoteWithAudio(text: string) {
    const ts = new Date();
    const pad = (n: number) => n.toString().padStart(2, "0");
    const fileDate = `${ts.getFullYear()}-${pad(ts.getMonth() + 1)}-${pad(ts.getDate())}`;

    // 存放路径：{folder}/{date}/{date}-{序号}.ext
    const vault = this.plugin.app.vault;
    const noteDir = dateFolder(
      resolveFolder(this.plugin.settings.noteFolder),
      fileDate
    );
    const audioDir = dateFolder(
      resolveFolder(this.plugin.settings.audioFolder),
      fileDate
    );

    try {
      // 1) 补齐今天语音笔记的空号（只改名，不删除）
      await renumberVoiceNotes(vault, noteDir, audioDir, fileDate);

      // 2) 找一个还没被占用的序号
      const todayNotes = listVoiceNotes(vault, noteDir, fileDate);
      const baseName = findFreeBaseName(
        vault,
        noteDir,
        audioDir,
        fileDate,
        todayNotes.length + 1
      );

      // 3) 保存录音
      let audioEmbed = "";
      if (this.lastAudioBlob) {
        // 从 MIME 类型推断正确扩展名，保证播放器能识别
        const ext = this.getAudioExtension(this.lastAudioBlob.type);
        const audioPath = `${audioDir}/${baseName}.${ext}`;
        await ensureFolder(vault, audioDir);
        const buffer = await this.lastAudioBlob.arrayBuffer();
        await vault.createBinary(audioPath, buffer);
        audioEmbed = `\n![[${audioPath}]]`;
      }

      // 4) 创建笔记：开头是标签和录音，其后是正文；润色完成后正文第一行会是概括内容的标题
      const notePath = `${noteDir}/${baseName}.md`;
      await ensureFolder(vault, noteDir);
      const noteContent = `#voice/${fileDate}${audioEmbed}\n\n${text}\n`;
      const noteFile = await vault.create(notePath, noteContent);
      this.createdNote = noteFile;

      // 5) 打开笔记
      const leaf = this.plugin.app.workspace.getLeaf(false);
      await leaf.openFile(noteFile);

      new Notice(`✅ 已创建语音笔记`);
    } catch (err) {
      new Notice(`❌ 创建笔记失败: ${err}`);
    }
    this.close();
  }

  /** 从 MIME 类型推断音频文件扩展名 */
  private getAudioExtension(mimeType: string): string {
    const mime = mimeType.toLowerCase();
    if (mime.includes("mp4") || mime.includes("m4a")) return "mp4";
    if (mime.includes("ogg")) return "ogg";
    if (mime.includes("wav")) return "wav";
    if (mime.includes("aac")) return "aac";
    if (mime.includes("mp3")) return "mp3";
    return "webm"; // 默认
  }

  /** 切换模式，并记住选择 */
  private toggleMode() {
    this.setMode(this.mode === "insert" ? "note" : "insert");
    void this.plugin.saveSettings();
  }

  private setMode(mode: RecorderMode) {
    this.mode = mode;
    this.plugin.settings.recorderMode = mode;
    this.updateModeButton();
    // 空闲时顺带更新状态文字；录音过程中状态文字由录音流程负责
    if (this.state === "idle") {
      this.statusEl.textContent = this.idleStatusText();
    }
  }

  /** 让模式按钮显示当前模式 */
  private updateModeButton() {
    if (this.mode === "note") {
      setIcon(this.modeIconEl, "file-text");
      this.modeLabelEl.textContent = "笔记";
      this.modeBtn.title = "笔记模式：新建 .md 笔记并保存录音（点击切换为插入模式）";
      this.modeBtn.setAttribute("aria-label", this.modeBtn.title);
    } else {
      setIcon(this.modeIconEl, "pencil");
      this.modeLabelEl.textContent = "插入";
      this.modeBtn.title = "插入模式：文字放到光标位置（点击切换为笔记模式）";
      this.modeBtn.setAttribute("aria-label", this.modeBtn.title);
    }
  }

  private idleStatusText(): string {
    return this.mode === "note"
      ? "录音会转成文字，润色后存成一篇新笔记，并保留录音"
      : "录音会转成文字，润色后写到光标所在的位置";
  }

  // ── 配置检查 ────────────────────────────────

  /** 在录音条上循环切换润色风格 */
  private async cyclePolishStyle() {
    const current = this.plugin.settings.polishStyle as PolishStyle;
    const next = nextPolishStyle(current);
    this.plugin.settings.polishStyle = next;
    await this.plugin.saveSettings();
    this.updateStyleButton();
    new Notice(`润色风格：${this.polishStyleLabel(next)}`, 1500);
  }

  private polishStyleLabel(style: PolishStyle): string {
    return POLISH_STYLE_OPTIONS.find((item) => item.value === style)?.label ?? "正式";
  }

  /** 让风格按钮显示当前风格的名称 */
  private updateStyleButton() {
    const style = this.plugin.settings.polishStyle as PolishStyle;
    const label = this.polishStyleLabel(style);
    this.styleBtn.textContent = label;
    this.styleBtn.title = `润色风格：${label}（点击切换）`;
    this.styleBtn.setAttribute("aria-label", this.styleBtn.title);
  }

  private checkConfig(): boolean {
    const s = this.plugin.settings;
    if (!s) {
      this.statusEl.textContent = "插件设置尚未加载完成，请稍后再试";
      new Notice("插件设置尚未加载完成，请稍后重试");
      return false;
    }
    if (!isSTTConfigReady(s)) {
      this.statusEl.textContent = "还没有配置语音识别服务，请到设置里填写";
      new Notice(getSTTConfigHint(s));
      return false;
    }
    if (!isLLMConfigReady(s)) {
      this.statusEl.textContent = "还没有配置润色用的模型，请到设置里填写";
      new Notice(getLLMConfigHint(s));
      return false;
    }
    return true;
  }

  // ── 拖动 ────────────────────────────────────

  private clientX(e: MouseEvent | TouchEvent): number {
    return "touches" in e ? e.touches[0].clientX : e.clientX;
  }

  private clientY(e: MouseEvent | TouchEvent): number {
    return "touches" in e ? e.touches[0].clientY : e.clientY;
  }

  /** 按下的是不是按钮（按钮上的点击有各自的作用，不当作拖动） */
  private isOnButton(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    if (!el || typeof el.closest !== "function") {
      return el?.tagName === "BUTTON";
    }
    return el.closest("button") !== null;
  }

  private onDragStart(e: MouseEvent | TouchEvent) {
    if (this.isOnButton(e.target)) return;
    if ("touches" in e) e.preventDefault();
    // 只是先记下起点；移动超过阈值才真正开始拖动（见 onDragMove）
    this.isDragging = true;
    this.dragMoved = false;
    this.dragStartX = this.clientX(e);
    this.dragStartY = this.clientY(e);
    const rect = this.panelEl.getBoundingClientRect();
    this.panelStartX = rect.left;
    this.panelStartY = rect.top;
    this.panelWidth = rect.width;
    this.panelHeight = rect.height;
  }

  private onDragMove(e: MouseEvent | TouchEvent) {
    if (!this.isDragging) return;
    const dx = this.clientX(e) - this.dragStartX;
    const dy = this.clientY(e) - this.dragStartY;
    if (!this.dragMoved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      this.dragMoved = true;
      // 从这一刻起改为按 left/top 定位（见样式表 .vd-floating-panel.is-positioned）
      this.panelEl.addClass("is-dragging", "is-positioned");
    }
    if ("touches" in e) e.preventDefault();
    const pos = this.clampToScreen(
      this.panelStartX + dx,
      this.panelStartY + dy,
      this.panelWidth,
      this.panelHeight
    );
    this.panelEl.style.left = `${pos.left}px`;
    this.panelEl.style.top = `${pos.top}px`;
  }

  private onDragEnd() {
    if (!this.isDragging) return;
    this.isDragging = false;
    this.panelEl.removeClass("is-dragging");
    // 没有真正移动过：位置不变，也没有东西要保存
    if (!this.dragMoved) return;
    try {
      localStorage.setItem(
        FloatingRecorder.POSITION_KEY,
        JSON.stringify({
          left: Math.round(this.panelEl.getBoundingClientRect().left),
          top: Math.round(this.panelEl.getBoundingClientRect().top),
        })
      );
    } catch {}
  }

  /** 把左上角坐标限制在窗口范围内，保证面板始终有一大部分留在屏幕里 */
  private clampToScreen(
    left: number,
    top: number,
    width: number,
    height: number
  ): { left: number; top: number } {
    const vw = viewportWidth();
    const vh = viewportHeight();
    if (!Number.isFinite(vw) || !Number.isFinite(vh)) {
      return { left, top };
    }
    // 面板比窗口还大时，保证左上角可见即可
    const maxLeft = Math.max(SCREEN_MARGIN, vw - width - SCREEN_MARGIN);
    const maxTop = Math.max(SCREEN_MARGIN, vh - height - SCREEN_MARGIN);
    return {
      left: Math.min(Math.max(left, SCREEN_MARGIN), maxLeft),
      top: Math.min(Math.max(top, SCREEN_MARGIN), maxTop),
    };
  }

  /** 面板被拖出屏幕或窗口变小时，把它拉回可见范围；坐标无效则回到默认角落 */
  private bringIntoView() {
    if (!this.panelEl.hasClass("is-positioned")) return;
    const left = parseFloat(this.panelEl.style.left);
    const top = parseFloat(this.panelEl.style.top);
    if (!Number.isFinite(left) || !Number.isFinite(top)) {
      // 没有有效坐标却处于按坐标定位的状态：去掉这个状态，回到样式表里的默认位置
      this.panelEl.removeClass("is-positioned");
      this.panelEl.style.left = "";
      this.panelEl.style.top = "";
      return;
    }
    const rect = this.panelEl.getBoundingClientRect();
    const pos = this.clampToScreen(left, top, rect.width, rect.height);
    this.panelEl.style.left = `${pos.left}px`;
    this.panelEl.style.top = `${pos.top}px`;
  }

  /** 恢复上次拖到的位置；没有有效记录时停在右下角（样式表里的默认定位） */
  private restorePosition() {
    try {
      const saved = localStorage.getItem(FloatingRecorder.POSITION_KEY);
      if (!saved) return;
      const pos = JSON.parse(saved);
      const left = toPixels(pos?.left);
      const top = toPixels(pos?.top);
      if (left === null || top === null) return;
      this.panelEl.style.left = `${left}px`;
      this.panelEl.style.top = `${top}px`;
      this.panelEl.addClass("is-positioned");
    } catch {}
  }

  /**
   * 切换录音按钮的外观
   *
   * idle（可以录音）/ recording（录音中）/ busy（等待麦克风或识别中）/ interrupted（录音中断）
   */
  private setMicLook(look: "idle" | "recording" | "busy" | "interrupted") {
    this.micBtn.removeClass("is-recording", "is-busy", "is-interrupted");
    if (look !== "idle") {
      this.micBtn.addClass(`is-${look}`);
    }
    setIcon(
      this.recordIconEl,
      look === "recording" ? "square" : look === "idle" ? "mic" : "loader"
    );
    this.recordLabelEl.textContent =
      look === "idle"
        ? "录音"
        : look === "recording"
          ? "结束"
          : look === "busy"
            ? "识别中"
            : "已中断";
  }

  // ── 计时器 ─────────────────────────────────

  private startDurationTimer() {
    this.durationTimer = window.setInterval(() => {
      const secs = Math.floor((Date.now() - this.recordStartTime) / 1000);
      const m = Math.floor(secs / 60);
      const s = secs % 60;
      this.durationEl.textContent = `${m}:${s.toString().padStart(2, "0")}`;
    }, 200);
  }

  private cleanupDurationTimer() {
    if (this.durationTimer !== null) {
      clearInterval(this.durationTimer);
      this.durationTimer = null;
    }
    this.durationEl.textContent = "";
  }

  // ── 重置 ───────────────────────────────────

  private resetAll() {
    this.state = "idle";
    this.createdNote = null;
    // 录音还在进行时被重置：松开麦克风，否则下次录音会打不开
    if (this.recorder.state !== "inactive") {
      this.recorder.cancel();
    }
    this.setMicLook("idle");
    this.micBtn.removeAttribute("disabled");
    this.micBtn.setAttribute("aria-label", "开始录音");
    this.durationEl.textContent = "";
    this.cleanupDurationTimer();
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.plugin.setStatusBar("🎙 待命", false);
    this.statusEl.textContent = this.idleStatusText();
  }
}

/** 这个元素能不能输入文字 */
function isTextEntry(target: HTMLElement): boolean {
  if (!target) return false;
  if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") return true;
  return !!target.isContentEditable;
}

/** 把保存下来的坐标换成像素数；不是有效数字时返回 null */
function toPixels(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function viewportWidth(): number {
  return typeof window !== "undefined" && window.innerWidth
    ? window.innerWidth
    : Number.NaN;
}

function viewportHeight(): number {
  return typeof window !== "undefined" && window.innerHeight
    ? window.innerHeight
    : Number.NaN;
}
