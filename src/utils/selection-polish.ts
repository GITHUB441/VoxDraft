import { MarkdownView, Notice } from "obsidian";
import VoxDraftPlugin from "../main";
import { polishText, PolishStyle } from "../services/ai-service";
import { describeNoteContext } from "./note-structure";

/**
 * 润色并排版笔记里选中的文字
 *
 * 选中的内容按整行处理，这样标题和列表不会插在半句话中间。
 * 结果直接替换回原位置；失败时保留原文，不做任何改动。
 *
 * @returns 是否发起了润色（没有选中文字时返回 false）
 */
export async function polishSelection(plugin: VoxDraftPlugin): Promise<boolean> {
  const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
  if (!view) {
    new Notice("请先在笔记中选中要润色的文字");
    return false;
  }
  const editor = view.editor;

  const range = wholeLineRange(
    editor.getCursor("from"),
    editor.getCursor("to"),
    (line) => editor.getLine(line)
  );
  const text = editor.getRange(range.from, range.to);
  if (!text.trim()) {
    new Notice("请先选中要润色的文字");
    return false;
  }

  // 选中内容所在位置的笔记结构：小标题层级接着排
  const lines = editor.getValue().split("\n");
  const before =
    lines.slice(0, range.from.line).join("\n") +
    (range.from.line > 0 ? "\n" : "");
  const context = plugin.settings.noteContext
    ? describeNoteContext(lines, range.from.line, before)
    : null;

  new Notice("⏳ 正在润色选中的文字...");
  try {
    const result = await polishText(
      plugin.settings,
      text,
      plugin.settings.polishStyle as PolishStyle,
      plugin.settings.customPrompt || undefined,
      { markdown: true, context: context ?? undefined, source: "selection" }
    );

    // 等待期间这段文字被改过：不覆盖用户的新内容，结果放到剪贴板
    if (editor.getRange(range.from, range.to) !== text) {
      await copyToClipboard(result.polished);
      new Notice("选中的文字在润色期间被改动，润色结果已复制到剪贴板", 5000);
      return true;
    }

    editor.replaceRange(result.polished, range.from, range.to);
    if (result.truncated) {
      new Notice(
        "⚠️ 润色结果达到输出长度上限，可能不完整，可在设置中调高「输出长度上限」",
        6000
      );
    } else {
      new Notice("✅ 已润色并排版选中的文字");
    }
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.error("润色选中的文字失败:", reason);
    new Notice(`润色未完成，已保留原文：${reason}`, 6000);
  }
  return true;
}

/**
 * 把选区扩展到整行：从起始行的行首到结束行的行尾
 *
 * 选区结束在行首时不包含那一行。
 */
export function wholeLineRange(
  from: { line: number; ch: number },
  to: { line: number; ch: number },
  getLine: (line: number) => string
): { from: { line: number; ch: number }; to: { line: number; ch: number } } {
  const endsInsideLine = to.ch > 0;
  return {
    from: { line: from.line, ch: 0 },
    to: endsInsideLine
      ? { line: to.line, ch: getLine(to.line).length }
      : { line: to.line, ch: 0 },
  };
}

async function copyToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // 剪贴板不可用时，提示里已经说明了情况
  }
}
