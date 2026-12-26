import {
  Plugin,
  Notice,
  addIcon,
} from "obsidian";
import { FloatingRecorder } from "./ui/floating-recorder";
import {
  VoxDraftSettings,
  VoxDraftSettingTab,
  normalizeSettings,
} from "./settings";
import { polishSelection } from "./utils/selection-polish";

// 插件图标（使用 lucide 内置的 microphone 图标）
const MIC_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>`;

// 「润色选中的文字」用的魔棒图标（lucide wand-2）
const WAND_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/><path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/></svg>`;

export default class VoxDraftPlugin extends Plugin {
  settings: VoxDraftSettings;
  private floatingRecorder: FloatingRecorder | null = null;
  /** 状态栏文本元素 */
  statusBarItem: HTMLElement;

  async onload() {
    await this.loadSettings();

    // 状态栏指示器
    this.statusBarItem = this.addStatusBarItem();
    this.statusBarItem.addClass("vd-status-bar-idle");
    this.statusBarItem.textContent = "🎙 待命";

    // 注册自定义麦克风图标
    addIcon("vd-mic", MIC_ICON);
    addIcon("vd-wand", WAND_ICON);

    // 创建浮动录音条（单例，只创建一次）
    this.floatingRecorder = new FloatingRecorder(this);

    // 核心命令：打开浮动录音条
    this.addCommand({
      id: "open-voice-recorder",
      name: "打开语音录制器",
      icon: "vd-mic",
      callback: () => {
        this.openRecorder();
      },
    });

    // 润色并排版笔记里选中的文字
    this.addCommand({
      id: "polish-selection",
      name: "润色并排版选中的文字",
      icon: "vd-wand",
      editorCallback: () => {
        void polishSelection(this);
      },
    });

    // 编辑器右键菜单里也放一个入口
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu) => {
        menu.addItem((item) =>
          item
            .setTitle("用 VoxDraft 润色并排版")
            .setIcon("vd-wand")
            .onClick(() => {
              void polishSelection(this);
            })
        );
      })
    );

    // 功能区图标（左侧 Ribbon）
    const ribbonIcon = this.addRibbonIcon("message-square", "VoxDraft", () => {
      this.openRecorder();
    });
    ribbonIcon.setAttribute("data-vd-ribbon", "true");

    // 设置面板
    this.addSettingTab(new VoxDraftSettingTab(this.app, this));
  }

  onunload() {
    if (this.floatingRecorder) {
      this.floatingRecorder.destroy();
      this.floatingRecorder = null;
    }
  }

  /** 打开浮动录音条 */
  openRecorder() {
    if (this.floatingRecorder) {
      this.floatingRecorder.open();
    }
  }

  /** 更新状态栏文本 */
  setStatusBar(text: string, isRecording: boolean) {
    if (!this.statusBarItem) return;
    this.statusBarItem.textContent = text;
    this.statusBarItem.removeClass("vd-status-bar-idle", "vd-status-bar-recording");
    this.statusBarItem.addClass(isRecording ? "vd-status-bar-recording" : "vd-status-bar-idle");
  }

  async loadSettings() {
    this.settings = normalizeSettings((await this.loadData()) ?? {});
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }
}
