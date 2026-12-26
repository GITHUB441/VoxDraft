import { TAbstractFile, TFile, TFolder, normalizePath } from "obsidian";

/**
 * 笔记模式的文件管理
 *
 * 笔记和录音按日期分文件夹、按序号命名，例如：
 *   笔记  notes/2026-07-17/2026-07-17-01.md
 *   录音  voice/2026-07-17/2026-07-17-01.webm
 *
 * 这个模块只改名为本插件生成的文件，并且任何情况下都不删除文件：
 * 目标位置被别的文件占用时，宁可跳过改名或换一个序号。
 */

/** 创建笔记时用到的 vault 操作（Vault 的子集） */
export interface NoteVault {
  getAbstractFileByPath(path: string): TAbstractFile | null;
  createFolder(path: string): Promise<unknown>;
  rename(file: TFile, newPath: string): Promise<void>;
}

/** 本插件支持的录音扩展名 */
const AUDIO_EXTENSIONS = ["webm", "mp4", "ogg", "wav", "aac", "mp3"];

const pad = (n: number) => n.toString().padStart(2, "0");

/** 把设置里的文件夹路径整理成不带首尾斜杠的相对路径，空值表示仓库根目录 */
export function resolveFolder(setting: string | undefined): string {
  const normalized = normalizeFolder(setting);
  return normalized === "." ? "" : normalized;
}

function normalizeFolder(setting: string | undefined): string {
  const trimmed = (setting ?? "").trim();
  if (!trimmed) return "";
  return normalizePath(trimmed).replace(/^\/+|\/+$/g, "");
}

/** 日期子文件夹的完整路径，例如 notes/2026-07-17 */
export function dateFolder(root: string, fileDate: string): string {
  return root ? `${root}/${fileDate}` : fileDate;
}

/** 从本插件生成的笔记名里取序号，2026-07-17-02.md → 2 */
function noteNumber(fileName: string): number {
  const match = fileName.match(/-(\d+)\.md$/);
  return match ? parseInt(match[1], 10) : Number.MAX_SAFE_INTEGER;
}

/**
 * 列出某天文件夹里由本插件生成的笔记，按序号从小到大排列。
 * 只认「日期-序号.md」这种命名，用户自己起的文件名不会被当成语音笔记。
 */
export function listVoiceNotes(
  vault: NoteVault,
  noteDir: string,
  fileDate: string
): TFile[] {
  const folder = vault.getAbstractFileByPath(noteDir);
  if (!(folder instanceof TFolder)) return [];
  const pattern = new RegExp(`^${fileDate}-(\\d+)\\.md$`);

  return folder.children
    .filter(
      (child): child is TFile =>
        child instanceof TFile && pattern.test(child.name)
    )
    .sort((a, b) => noteNumber(a.name) - noteNumber(b.name));
}

/** 目标路径是否可用：不存在，或就是文件自己现在的位置 */
function isFree(vault: NoteVault, path: string, ownPath: string): boolean {
  const existing = vault.getAbstractFileByPath(path);
  return !existing || existing.path === ownPath;
}

/**
 * 把某天的语音笔记重新排成连续的序号（中间的笔记被删后不留空号），
 * 对应的录音跟着一起改名。
 *
 * 目标文件名被别的文件占用时，就停止本次整理并保持其余文件原样，
 * 不删除、不覆盖任何文件。
 */
export async function renumberVoiceNotes(
  vault: NoteVault,
  noteDir: string,
  audioDir: string,
  fileDate: string
): Promise<void> {
  const notes = listVoiceNotes(vault, noteDir, fileDate);

  for (let i = 0; i < notes.length; i++) {
    const note = notes[i];
    const oldNumber = noteNumber(note.name);
    const newNumber = i + 1;
    if (oldNumber === newNumber) continue;

    const newNotePath = `${noteDir}/${fileDate}-${pad(newNumber)}.md`;
    if (!isFree(vault, newNotePath, note.path)) break;
    await vault.rename(note, newNotePath);

    for (const ext of AUDIO_EXTENSIONS) {
      const audio = vault.getAbstractFileByPath(
        `${audioDir}/${fileDate}-${pad(oldNumber)}.${ext}`
      );
      if (!(audio instanceof TFile)) continue;

      const newAudioPath = `${audioDir}/${fileDate}-${pad(newNumber)}.${ext}`;
      if (isFree(vault, newAudioPath, audio.path)) {
        await vault.rename(audio, newAudioPath);
      }
      break; // 每条录音只会以一种扩展名存在
    }
  }
}

/**
 * 找一个还没被占用的「日期-序号」作为新笔记和录音的文件名，
 * 从 start 开始往后找，笔记或录音任一被占用就跳过这个序号。
 */
export function findFreeBaseName(
  vault: NoteVault,
  noteDir: string,
  audioDir: string,
  fileDate: string,
  start: number
): string {
  for (let n = Math.max(1, start); n < Math.max(1, start) + 10000; n++) {
    const base = `${fileDate}-${pad(n)}`;
    const noteTaken = vault.getAbstractFileByPath(`${noteDir}/${base}.md`);
    const audioTaken = AUDIO_EXTENSIONS.some((ext) =>
      vault.getAbstractFileByPath(`${audioDir}/${base}.${ext}`)
    );
    if (!noteTaken && !audioTaken) return base;
  }
  throw new Error("无法找到可用的文件名");
}

/** 文件夹不存在时创建它 */
export async function ensureFolder(
  vault: NoteVault,
  path: string
): Promise<void> {
  if (vault.getAbstractFileByPath(path) instanceof TFolder) return;
  await vault.createFolder(path);
}
