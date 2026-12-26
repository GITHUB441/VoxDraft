/**
 * 当前笔记的结构：标题大纲、光标所在的章节、章节的结束位置
 *
 * 插入模式下，把这些信息交给润色模型，让小标题的层级接着笔记已有的层级排，
 * 并让模型指出这段内容属于笔记里的哪一节。
 */

/** 笔记里的一个标题 */
export interface NoteHeading {
  /** 所在行（从 0 开始） */
  line: number;
  /** 标题层级 1-6 */
  level: number;
  /** 标题文字，不含 # 和首尾空格 */
  text: string;
}

/** 比较标题时用的写法：去掉空白、加粗等标记，不区分大小写 */
export function normalizeHeadingText(text: string): string {
  return text
    .replace(/[*_`~]/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * 找出笔记里的 ATX 标题（# 开头）
 *
 * 代码块和引用块里以 # 开头的行不算标题。
 */
export function parseHeadings(
  lines: string[],
  limit = 400
): NoteHeading[] {
  const headings: NoteHeading[] = [];
  let fence: string | null = null;

  for (let i = 0; i < lines.length && headings.length < limit; i++) {
    const trimmed = lines[i].trimStart();

    // 围栏代码块：以 ``` 或 ~~~ 开关
    const mark = trimmed.match(/^(`{3,}|~{3,})/);
    if (mark) {
      const char = mark[1][0];
      if (fence === null) fence = char;
      else if (fence === char) fence = null;
      continue;
    }
    if (fence !== null) continue;
    if (trimmed.startsWith(">")) continue;

    const match = trimmed.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (match) {
      headings.push({ line: i, level: match[1].length, text: match[2] });
    }
  }
  return headings;
}

/** 某一行所在的章节：从最外层标题到最里层标题，依次排列 */
export function headingPathAt(
  headings: NoteHeading[],
  line: number
): NoteHeading[] {
  let index = -1;
  for (let i = 0; i < headings.length; i++) {
    if (headings[i].line < line) index = i;
    else break;
  }
  if (index === -1) return [];

  const path: NoteHeading[] = [headings[index]];
  let level = headings[index].level;
  for (let i = index - 1; i >= 0 && level > 1; i--) {
    if (headings[i].level < level) {
      path.unshift(headings[i]);
      level = headings[i].level;
    }
  }
  return path;
}

/** 把标题大纲写成缩进列表，模型据此决定层级和归属 */
export function formatOutline(headings: NoteHeading[], limit = 80): string {
  if (headings.length === 0) return "（这篇笔记还没有任何标题）";
  const shown = headings.slice(0, limit);
  const rows = shown.map((h) => `${"  ".repeat(h.level - 1)}- ${"#".repeat(h.level)} ${h.text}`);
  if (headings.length > limit) rows.push("（后面的标题已省略）");
  return rows.join("\n");
}

/** 光标前面的几段文字，帮助模型判断这段内容和前文的关系 */
export function textBeforeCursor(text: string, limit = 500): string {
  const trimmed = text.trimEnd();
  if (!trimmed) return "";
  return trimmed.length > limit ? "……" + trimmed.slice(-limit) : trimmed;
}

/** 把笔记信息整理成交给模型的说明 */
export function describeNoteContext(
  lines: string[],
  cursorLine: number,
  textBefore: string
): string {
  const headings = parseHeadings(lines);
  const path = headingPathAt(headings, cursorLine);
  const rows = [
    `已有的标题结构（缩进表示层级）：\n${formatOutline(headings)}`,
  ];

  if (path.length > 0) {
    const current = path[path.length - 1];
    rows.push(
      `光标当前位于「${pathLabel(path.map((h) => h.text))}」这一节之内，这一节的标题是 ${current.level} 级`
    );
  } else {
    rows.push("光标当前不在任何标题之下");
  }

  const before = textBeforeCursor(textBefore);
  if (before) rows.push(`光标前面的内容（可能不完整）：\n${before}`);

  return rows.join("\n\n");
}

/** 章节的显示名称，例如「软件测试 > 黑盒测试」 */
export function pathLabel(path: string[]): string {
  return path.join(" > ");
}

/**
 * 按模型给出的标题路径找到笔记里的标题
 *
 * 路径的最后一段必须和某个标题一致，前面的各段必须依次是它的上级标题；
 * 对不上时返回 null，调用方保持原位插入。
 */
export function findSection(
  headings: NoteHeading[],
  path: string[]
): NoteHeading | null {
  const wanted = path.map(normalizeHeadingText).filter(Boolean);
  if (wanted.length === 0) return null;
  const last = wanted[wanted.length - 1];
  const ancestors = wanted.slice(0, -1);

  for (let i = 0; i < headings.length; i++) {
    if (normalizeHeadingText(headings[i].text) !== last) continue;

    const actual = headingPathAt(headings, headings[i].line + 1)
      .slice(0, -1)
      .map((h) => normalizeHeadingText(h.text));
    const expected = actual.slice(Math.max(0, actual.length - ancestors.length));
    if (ancestors.length === 0 || expected.join("\n") === ancestors.join("\n")) {
      return headings[i];
    }
  }
  return null;
}

/** 某一节结束的位置（下一行的行号）：到下一个同级或更高级标题为止 */
export function sectionEnd(headings: NoteHeading[], heading: NoteHeading): number {
  for (const h of headings) {
    if (h.line > heading.line && h.level <= heading.level) return h.line;
  }
  return Number.MAX_SAFE_INTEGER;
}

/** 某一行是否在这一节之内（不含标题行本身） */
export function isInsideSection(
  headings: NoteHeading[],
  heading: NoteHeading,
  line: number
): boolean {
  return line > heading.line && line < sectionEnd(headings, heading);
}

/** 章节插入点：到该节的最后一行内容之后，nextLine 为空或不存在时 blankAfter 为 true */
export interface SectionSpot {
  /** 在这一行的行首插入 */
  line: number;
  /** 该节是否已有内容 */
  hasContent: boolean;
  /** 插入点后面是否紧跟空行（或已是文末） */
  blankAfter: boolean;
}

/**
 * 算出某节末尾的插入位置
 *
 * 一节从标题行开始，到下一个同级或更高级标题之前结束。
 */
export function sectionInsertionSpot(
  lines: string[],
  headings: NoteHeading[],
  heading: NoteHeading
): SectionSpot {
  let end = lines.length;
  for (const h of headings) {
    if (h.line > heading.line && h.level <= heading.level) {
      end = h.line;
      break;
    }
  }

  let last = heading.line;
  for (let i = end - 1; i > heading.line; i--) {
    if (lines[i].trim() !== "") {
      last = i;
      break;
    }
  }

  const line = last + 1;
  const blankAfter = line >= lines.length || lines[line].trim() === "";
  return { line, hasContent: last > heading.line, blankAfter };
}

/**
 * 放到某节末尾时要插入的文字
 *
 * 插入点在某一行的行首。这一行是空行时，它成为新内容后面的空行，
 * 新内容前面的空行由这里补出；不是空行时，前后的空行都由这里补出。
 */
export function sectionInsertText(
  polished: string,
  spot: SectionSpot
): string {
  return (
    (spot.hasContent ? "\n" : "") +
    polished +
    (spot.blankAfter ? "\n" : "\n\n")
  );
}

/** 归属标记的写法：正文第一行写 <!-- under: 标题A > 标题B --> */
const PLACEMENT_MARK = /^<!--[ \t]*under:[ \t]*(.*?)[ \t]*-->[ \t]*(?:\r?\n)?/i;

/** 模型回复的归属信息 */
export interface Placement {
  /** 去掉归属标记后的正文 */
  text: string;
  /** 归属章节的标题路径；模型没有指定时为 null */
  under: string[] | null;
}

/**
 * 取出回复第一行的归属标记
 *
 * 标记只是给插件看的，任何情况下都不能留在笔记里。
 */
export function extractPlacement(text: string): Placement {
  const match = text.match(PLACEMENT_MARK);
  if (!match) return { text, under: null };

  const body = text.slice(match[0].length).replace(/^[ \t]*\r?\n/, "");
  const under = match[1]
    .split(/\s*>\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  return { text: body, under: under.length > 0 ? under : null };
}
