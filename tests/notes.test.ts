import assert from "node:assert/strict";
import { TAbstractFile, TFile, TFolder } from "./obsidian-stub";
import {
  findFreeBaseName,
  listVoiceNotes,
  renumberVoiceNotes,
  resolveFolder,
  ensureFolder,
  NoteVault,
} from "../src/utils/voice-notes";

/** 用内存里的文件列表模拟 vault，并记录执行过的操作 */
class FakeVault implements NoteVault {
  all: TAbstractFile[] = [];
  log: string[] = [];

  /** 在 path 下创建几个文件，返回这个文件夹 */
  folder(path: string, ...names: string[]): TFolder {
    const dir = new TFolder();
    dir.path = path;
    dir.name = path.split("/").pop() ?? path;
    dir.children = names.map((name) => {
      const file = new TFile();
      file.path = `${path}/${name}`;
      file.name = name;
      file.basename = name.replace(/\.\w+$/, "");
      file.extension = name.split(".").pop() ?? "";
      this.all.push(file);
      return file;
    });
    this.all.push(dir);
    return dir;
  }

  getAbstractFileByPath(path: string): TAbstractFile | null {
    return this.all.find((item) => item.path === path) ?? null;
  }

  async createFolder(path: string): Promise<unknown> {
    this.log.push(`mkdir ${path}`);
    const dir = new TFolder();
    dir.path = path;
    dir.name = path.split("/").pop() ?? path;
    dir.children = [];
    this.all.push(dir);
    return dir;
  }

  async rename(file: TFile, newPath: string): Promise<void> {
    this.log.push(`rename ${file.path} -> ${newPath}`);
    const parent = this.all.find(
      (item): item is TFolder =>
        item instanceof TFolder && item.children.includes(file)
    );
    file.path = newPath;
    file.name = newPath.split("/").pop() ?? newPath;
    file.extension = file.name.split(".").pop() ?? "";
  }

  paths(): string[] {
    return this.all.map((item) => item.path).sort();
  }
}

const DATE = "2026-07-17";
const NOTES = `notes/${DATE}`;
const AUDIO = `voice/${DATE}`;

export const noteTests: Array<[string, () => void | Promise<void>]> = [
  [
    "文件夹路径：去掉首尾斜杠和反斜杠，空值表示根目录",
    () => {
      assert.equal(resolveFolder(""), "");
      assert.equal(resolveFolder(undefined), "");
      assert.equal(resolveFolder("  "), "");
      assert.equal(resolveFolder("."), "");
      assert.equal(resolveFolder("/notes/"), "notes");
      assert.equal(resolveFolder("\\我的笔记\\"), "我的笔记");
      assert.equal(resolveFolder("a//b/"), "a/b");
    },
  ],

  [
    "只把「日期-序号.md」当作语音笔记，用户自己的文件被忽略",
    () => {
      const vault = new FakeVault();
      vault.folder(
        NOTES,
        `${DATE}-02.md`,
        `${DATE}-01.md`,
        "想法.md",
        "会议记录-03.md",
        `${DATE}-03.txt`
      );
      const names = listVoiceNotes(vault, NOTES, DATE).map((f) => f.name);
      assert.deepEqual(names, [`${DATE}-01.md`, `${DATE}-02.md`]);
    },
  ],

  [
    "文件夹不存在时返回空列表",
    () => {
      const vault = new FakeVault();
      assert.deepEqual(listVoiceNotes(vault, NOTES, DATE), []);
    },
  ],

  [
    "重新编号：删除中间笔记后补齐空号，录音跟着改名",
    async () => {
      const vault = new FakeVault();
      vault.folder(NOTES, `${DATE}-01.md`, `${DATE}-03.md`);
      vault.folder(AUDIO, `${DATE}-01.webm`, `${DATE}-03.webm`);

      await renumberVoiceNotes(vault, NOTES, AUDIO, DATE);

      assert.deepEqual(vault.paths(), [
        NOTES,
        `${NOTES}/${DATE}-01.md`,
        `${NOTES}/${DATE}-02.md`,
        AUDIO,
        `${AUDIO}/${DATE}-01.webm`,
        `${AUDIO}/${DATE}-02.webm`,
      ]);
    },
  ],

  [
    "重新编号：目标文件名被占用时停止整理，不删除任何文件",
    async () => {
      const vault = new FakeVault();
      // 01 和 1 序号相同；第二条想改成 02，但 02 已经是另一条笔记
      vault.folder(
        NOTES,
        `${DATE}-01.md`,
        `${DATE}-1.md`,
        `${DATE}-02.md`
      );
      const before = vault.paths();

      await renumberVoiceNotes(vault, NOTES, AUDIO, DATE);

      // 第二条 01 因目标被占用而保持原名，后面的笔记也不再挪动；没有删除任何文件
      assert.deepEqual(vault.paths(), before);
      assert.deepEqual(vault.log, []);
    },
  ],

  [
    "重新编号：用户自己放在日期文件夹里的笔记不会被改名",
    async () => {
      const vault = new FakeVault();
      vault.folder(NOTES, `${DATE}-02.md`, "想法.md");

      await renumberVoiceNotes(vault, NOTES, AUDIO, DATE);

      // 语音笔记从 02 补到 01，用户自己的笔记原名原位
      assert.deepEqual(vault.paths(), [
        NOTES,
        `${NOTES}/${DATE}-01.md`,
        `${NOTES}/想法.md`,
      ]);
      assert.deepEqual(vault.log, [
        `rename ${NOTES}/${DATE}-02.md -> ${NOTES}/${DATE}-01.md`,
      ]);
    },
  ],

  [
    "新文件名：序号对应的笔记或录音已存在时自动往后找",
    () => {
      const vault = new FakeVault();
      vault.folder(NOTES, `${DATE}-01.md`);
      vault.folder(AUDIO, `${DATE}-02.mp3`);

      // 01 有笔记，02 有录音，所以从 03 开始
      assert.equal(
        findFreeBaseName(vault, NOTES, AUDIO, DATE, 1),
        `${DATE}-03`
      );
      assert.equal(
        findFreeBaseName(vault, NOTES, AUDIO, DATE, 5),
        `${DATE}-05`
      );
    },
  ],

  [
    "文件夹已存在时不再创建",
    async () => {
      const vault = new FakeVault();
      vault.folder(NOTES);
      await ensureFolder(vault, NOTES);
      await ensureFolder(vault, AUDIO);
      assert.deepEqual(vault.log, [`mkdir ${AUDIO}`]);
    },
  ],
];
