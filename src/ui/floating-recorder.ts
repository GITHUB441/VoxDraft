import {
  Notice,
  MarkdownView,
  TFile,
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

type RecorderState = "idle" | "recording" | "stt" | "polishing" | "done";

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
  private micBtn!: HTMLElement;
  private modeBtn!: HTMLElement;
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
  private dragStartX = 0;
  private dragStartY = 0;
  private panelStartX = 0;
  private panelStartY = 0;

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

  private createPanel() {
    this.panelEl = document.createElement("div");
    this.panelEl.className = "vd-floating-panel";

    // 录音按钮
    this.micBtn = document.createElement("button");
    this.micBtn.className = "vd-floating-mic";
    this.micBtn.textContent = "🎤";
    this.micBtn.addEventListener("click", () => this.handleMicClick());
    this.panelEl.appendChild(this.micBtn);

    // 模式切换按钮
    this.modeBtn = document.createElement("button");
    this.modeBtn.className = "vd-floating-mode";
    this.modeBtn.textContent = "📝";
    this.modeBtn.title = "插入模式：文字插入光标位置";
    this.modeBtn.addEventListener("click", () => this.toggleMode());
    this.panelEl.appendChild(this.modeBtn);

    // 润色风格按钮：点击在几种风格间循环切换，省去每次都进设置
    this.styleBtn = document.createElement("button");
    this.styleBtn.className = "vd-floating-style";
    this.styleBtn.addEventListener("click", () => this.cyclePolishStyle());
    this.updateStyleButton();
    this.panelEl.appendChild(this.styleBtn);

    // 润色选中文字按钮：对笔记里当前选中的文字润色并排版
    const polishBtn = document.createElement("button");
    polishBtn.className = "vd-floating-mode";
    polishBtn.textContent = "✨";
    polishBtn.title = "润色并排版选中的文字（先在笔记里选中一段）";
    polishBtn.addEventListener("click", () => {
      void polishSelection(this.plugin);
    });
    this.panelEl.appendChild(polishBtn);

    // 状态文字
    this.statusEl = document.createElement("span");
    this.statusEl.className = "vd-floating-status";
    this.statusEl.textContent = "点击录音";
    this.panelEl.appendChild(this.statusEl);

    // 时长
    this.durationEl = document.createElement("span");
    this.durationEl.className = "vd-floating-duration";
    this.durationEl.textContent = "";
    this.panelEl.appendChild(this.durationEl);

    // 关闭按钮
    const closeBtn = document.createElement("button");
    closeBtn.className = "vd-floating-close";
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", () => this.close());
    this.panelEl.appendChild(closeBtn);

    // 拖动（鼠标 + 触屏）
    this.panelEl.addEventListener("mousedown", (e) => this.onDragStart(e));
    this.panelEl.addEventListener("touchstart", (e) => this.onDragStart(e), { passive: false });
    document.addEventListener("mousemove", this.boundDragMove);
    document.addEventListener("touchmove", this.boundDragMove, { passive: false });
    document.addEventListener("mouseup", this.boundDragEnd);
    document.addEventListener("touchend", this.boundDragEnd);

    // 恢复上次位置
    this.restorePosition();

    // 追加到 body
    document.body.appendChild(this.panelEl);
  }

  // ── 显示 / 关闭 ─────────────────────────────

  open() {
    // 记住当前焦点位置（用户打开浮窗前可能已经把光标放在输入框了）
    this.savedTarget = document.activeElement as HTMLElement;
    this.panelEl.addClass("is-open");
    this.resetAll();
  }

  close() {
    // 录音过程中关闭等于放弃这段录音，明确告诉用户
    if (this.state === "recording") {
      new Notice("已取消录音");
    }
    this.cleanup();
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
      this.statusEl.textContent = "录音已中断，点击停止";
    }
  }

  private async startRecording() {
    if (!this.checkConfig()) return;

    try {
      await this.recorder.start();
      this.state = "recording";
      this.recordStartTime = Date.now();
      this.micBtn.textContent = "⏹";
      this.setMicLook("recording");
      this.statusEl.textContent = "录音中... 点击停止";
      this.plugin.setStatusBar("🎙 录音中...", true);

      document.addEventListener("visibilitychange", this.onVisibilityChange);
      this.startDurationTimer();
    } catch (err) {
      new Notice(`无法启动麦克风: ${err}`);
    }
  }

  private async stopRecording() {
    this.state = "stt";
    this.micBtn.textContent = "⏳";
    this.setMicLook("busy");
    this.micBtn.setAttr("disabled", "true");
    this.statusEl.textContent = "识别中...";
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
    new Notice("⏳ 润色中...");

    try {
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
    } catch (err) {
      // 润色失败：告诉用户具体原因，识别出的原文已经插入，不影响使用
      const reason = err instanceof Error ? err.message : String(err);
      console.error("润色失败:", reason);
      new Notice(`润色未完成，已保留识别原文：${reason}`, 6000);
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

    // contentEditable（含 CodeMirror）
    if ((target as HTMLElement).isContentEditable) {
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

    // Obsidian Markdown 编辑器
    const view = this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
    if (view) {
      const editor = view.editor;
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
      this.modeBtn.textContent = "🎵";
      this.modeBtn.title = "笔记模式：新建 .md 笔记并保存录音（点击切换为插入模式）";
    } else {
      this.modeBtn.textContent = "📝";
      this.modeBtn.title = "插入模式：文字放到光标位置（点击切换为笔记模式）";
    }
  }

  private idleStatusText(): string {
    return this.mode === "note" ? "笔记模式：新建 .md 笔记" : "点击录音";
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
  }

  private checkConfig(): boolean {
    const s = this.plugin.settings;
    if (!s) {
      new Notice("插件设置尚未加载完成，请稍后重试");
      this.close();
      return false;
    }
    if (!isSTTConfigReady(s)) {
      new Notice(getSTTConfigHint(s));
      this.close();
      return false;
    }
    if (!isLLMConfigReady(s)) {
      new Notice(getLLMConfigHint(s));
      this.close();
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

  private onDragStart(e: MouseEvent | TouchEvent) {
    if ((e.target as HTMLElement).tagName === "BUTTON") return;
    if ("touches" in e) e.preventDefault();
    this.isDragging = true;
    this.dragStartX = this.clientX(e);
    this.dragStartY = this.clientY(e);
    this.panelStartX = this.panelEl.offsetLeft;
    this.panelStartY = this.panelEl.offsetTop;
    // 拖动后改为按 left/top 定位（见样式表 .vd-floating-panel.is-positioned）
    this.panelEl.addClass("is-dragging", "is-positioned");
  }

  private onDragMove(e: MouseEvent | TouchEvent) {
    if (!this.isDragging) return;
    if ("touches" in e) e.preventDefault();
    const dx = this.clientX(e) - this.dragStartX;
    const dy = this.clientY(e) - this.dragStartY;
    this.panelEl.style.left = `${this.panelStartX + dx}px`;
    this.panelEl.style.top = `${this.panelStartY + dy}px`;
  }

  private onDragEnd() {
    if (!this.isDragging) return;
    this.isDragging = false;
    this.panelEl.removeClass("is-dragging");
    try {
      localStorage.setItem(
        FloatingRecorder.POSITION_KEY,
        JSON.stringify({
          left: this.panelEl.style.left,
          top: this.panelEl.style.top,
        })
      );
    } catch {}
  }

  /** 恢复上次拖到的位置；没有记录时停在右下角（样式表里的默认定位） */
  private restorePosition() {
    try {
      const saved = localStorage.getItem(FloatingRecorder.POSITION_KEY);
      if (saved) {
        const pos = JSON.parse(saved);
        if (pos.left && pos.top) {
          this.panelEl.style.left = pos.left;
          this.panelEl.style.top = pos.top;
          this.panelEl.addClass("is-positioned");
          return;
        }
      }
    } catch {}
  }

  /** 切换录音按钮的外观：idle / recording（录音中）/ busy（识别或润色中）/ interrupted（录音中断） */
  private setMicLook(look: "idle" | "recording" | "busy" | "interrupted") {
    this.micBtn.removeClass("is-recording", "is-busy", "is-interrupted");
    if (look !== "idle") {
      this.micBtn.addClass(`is-${look}`);
    }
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
    this.micBtn.textContent = "🎤";
    this.setMicLook("idle");
    this.micBtn.removeAttribute("disabled");
    this.durationEl.textContent = "";
    this.cleanupDurationTimer();
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.plugin.setStatusBar("🎙 待命", false);
    this.statusEl.textContent = this.idleStatusText();
  }
}
