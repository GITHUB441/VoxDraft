import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import VoxDraftPlugin from "./main";
import { STTProviderType, STT_PROVIDER_LABELS } from "./services/stt-provider";
import { testVolcengineConnection } from "./services/volcengine-stt";
import { testQwenConnection } from "./services/qwen-stt";
import { testSiliconFlowConnection } from "./services/siliconflow-stt";
import { LLMSettings, createDefaultLLMSettings } from "./services/llm-provider";
import { LLMSettingsSection } from "./llm-settings";

/**
 * 插件设置项
 */
export interface VoxDraftSettings {
  // ── STT 服务商 ──
  /** STT 服务商类型 */
  sttProvider: STTProviderType;
  /** 火山引擎 Access Key */
  volcAccessKey: string;
  /** 火山引擎 Secret Key */
  volcSecretKey: string;
  /** 火山引擎 App ID */
  volcAppId: string;
  /** 千问 API Key */
  qwenApiKey: string;
  /** 硅基流动 API Key */
  siliconflowApiKey: string;
  /** OpenAI API Key */
  openaiApiKey: string;

  // ── 文件存放路径 ──
  /** 音频文件存放文件夹（相对于 vault 根目录） */
  audioFolder: string;
  /** 笔记文件存放文件夹（相对于 vault 根目录） */
  noteFolder: string;

  // ── 文本润色 ──
  /** 润色所用的大模型服务商与模型 */
  llm: LLMSettings;
  /** 润色风格 */
  polishStyle: "formal" | "concise" | "casual" | "raw";
  /** 自定义润色指令（追加到系统 prompt 末尾） */
  customPrompt: string;
  /** 润色结果按语义排版成 Markdown（小标题、列表、加粗和颜色标记） */
  markdownFormat: boolean;
  /** 插入笔记时参考该笔记的标题结构：层级接着排，并归入已有的章节 */
  noteContext: boolean;

  // ── 录音条 ──
  /** 录音条上次使用的模式；重开 Obsidian 后保持 */
  recorderMode: RecorderMode;
}

/** 录音条模式：插入到光标位置，或新建笔记 */
export type RecorderMode = "insert" | "note";

export const DEFAULT_SETTINGS: VoxDraftSettings = {
  sttProvider: "volcengine",
  volcAccessKey: "",
  volcSecretKey: "",
  volcAppId: "",
  qwenApiKey: "",
  siliconflowApiKey: "",
  openaiApiKey: "",
  audioFolder: "voice",
  noteFolder: "",
  llm: createDefaultLLMSettings(),
  polishStyle: "formal",
  customPrompt: "",
  markdownFormat: true,
  noteContext: true,
  recorderMode: "insert",
};

/**
 * 合并已保存的设置与默认值
 *
 * 补齐 llm.providers 中缺失的厂商，这样以后新增预设时旧设置可以直接使用。
 */
export function normalizeSettings(
  saved: Record<string, unknown>
): VoxDraftSettings {
  const defaults = createDefaultLLMSettings();
  const savedLLM = (saved.llm ?? {}) as Partial<LLMSettings>;

  const llm: LLMSettings = {
    provider: (savedLLM.provider ?? defaults.provider) as LLMSettings["provider"],
    providers: Object.assign(
      defaults.providers,
      savedLLM.providers ?? {}
    ) as LLMSettings["providers"],
    maxTokens: savedLLM.maxTokens ?? defaults.maxTokens,
  };

  // 旧设置或异常数据里的模式不是「笔记」时，一律按插入模式处理
  const recorderMode: RecorderMode = saved.recorderMode === "note" ? "note" : "insert";

  return Object.assign({}, DEFAULT_SETTINGS, saved, {
    llm,
    recorderMode,
  }) as VoxDraftSettings;
}

export class VoxDraftSettingTab extends PluginSettingTab {
  plugin: VoxDraftPlugin;
  private llmSection: LLMSettingsSection;

  constructor(app: App, plugin: VoxDraftPlugin) {
    super(app, plugin);
    this.plugin = plugin;
    this.llmSection = new LLMSettingsSection(plugin, () => this.display());
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    // ════════════════════════════════════════════
    //  语音转文字（STT）
    // ════════════════════════════════════════════

    new Setting(containerEl)
      .setName("🎤 语音转文字（STT）")
      .setHeading();

    // STT 服务商选择
    new Setting(containerEl)
      .setName("STT 服务商")
      .setDesc("选择语音转文字的服务提供商")
      .addDropdown((dropdown) => {
        const providers: STTProviderType[] = [
          "siliconflow",
          "qwen",
          "volcengine",
          "openai-whisper",
        ];
        for (const p of providers) {
          const label =
            p === "openai-whisper"
              ? `${STT_PROVIDER_LABELS[p]} (即将支持)`
              : p === "siliconflow"
              ? `🔥 ${STT_PROVIDER_LABELS[p]}（推荐）`
              : STT_PROVIDER_LABELS[p];
          dropdown.addOption(p, label);
        }
        dropdown
          .setValue(this.plugin.settings.sttProvider)
          .onChange(async (value) => {
            this.plugin.settings.sttProvider = value as STTProviderType;
            await this.plugin.saveSettings();
            this.display();
          });
      });

    // ── 条件：火山引擎配置 ──
    if (this.plugin.settings.sttProvider === "volcengine") {
      containerEl.createEl("p", {
        text: "在火山引擎控制台创建语音识别应用获取凭证。",
        cls: "setting-item-description",
      });

      new Setting(containerEl)
        .setName("Access Key")
        .setDesc("火山引擎的 Access Key")
        .addText((text) =>
          text
            .setPlaceholder("AK...")
            .setValue(this.plugin.settings.volcAccessKey)
            .onChange(async (value) => {
              this.plugin.settings.volcAccessKey = value;
              await this.plugin.saveSettings();
            })
        );

      new Setting(containerEl)
        .setName("Secret Key")
        .setDesc("火山引擎的 Secret Key")
        .addText((text) => {
          text
            .setPlaceholder("SK...")
            .setValue(this.plugin.settings.volcSecretKey)
            .onChange(async (value) => {
              this.plugin.settings.volcSecretKey = value;
              await this.plugin.saveSettings();
            });
          text.inputEl.type = "password";
        });

      new Setting(containerEl)
        .setName("App ID")
        .setDesc("火山引擎语音识别应用的 App ID")
        .addText((text) =>
          text
            .setPlaceholder("4xxxxxxxxxx")
            .setValue(this.plugin.settings.volcAppId)
            .onChange(async (value) => {
              this.plugin.settings.volcAppId = value;
              await this.plugin.saveSettings();
            })
        );

      // 火山引擎测试连接按钮
      this.addTestButton("测试火山引擎连接", async () => {
        const s = this.plugin.settings;
        return testVolcengineConnection(s.volcAccessKey, s.volcSecretKey, s.volcAppId);
      });
    }

    // ── 条件：千问配置 ──
    if (this.plugin.settings.sttProvider === "qwen") {
      containerEl.createEl("p", {
        text: "在阿里云模型服务灵积（DashScope）创建 API Key。",
        cls: "setting-item-description",
      });

      new Setting(containerEl)
        .setName("API Key")
        .setDesc("千问（DashScope）的 API Key，以 sk- 开头")
        .addText((text) => {
          text
            .setPlaceholder("sk-...")
            .setValue(this.plugin.settings.qwenApiKey)
            .onChange(async (value) => {
              this.plugin.settings.qwenApiKey = value;
              await this.plugin.saveSettings();
            });
          text.inputEl.type = "password";
        });

      // 千问测试连接按钮
      this.addTestButton("测试千问连接", async () => {
        return testQwenConnection(this.plugin.settings.qwenApiKey);
      });
    }

    // ── 条件：硅基流动配置 ──
    if (this.plugin.settings.sttProvider === "siliconflow") {
      containerEl.createEl("p", {
        text: "在硅基流动控制台创建 API Key。SenseVoiceSmall 模型永久免费，中文识别效果优于 Whisper，国内直连。",
        cls: "setting-item-description",
      });

      new Setting(containerEl)
        .setName("API Key")
        .setDesc("硅基流动的 API Key，以 sk- 开头")
        .addText((text) => {
          text
            .setPlaceholder("sk-...")
            .setValue(this.plugin.settings.siliconflowApiKey)
            .onChange(async (value) => {
              this.plugin.settings.siliconflowApiKey = value;
              await this.plugin.saveSettings();
            });
          text.inputEl.type = "password";
        });

      // 硅基流动测试连接按钮
      this.addTestButton("测试硅基流动连接", async () => {
        return testSiliconFlowConnection(
          this.plugin.settings.siliconflowApiKey
        );
      });
    }

    // ── 条件：OpenAI Whisper ──
    if (this.plugin.settings.sttProvider === "openai-whisper") {
      containerEl.createEl("p", {
        text: "OpenAI 兼容接口支持尚未完成，敬请期待。可用于接入本地 Whisper 服务或任何 OpenAI 格式的 STT API。",
        cls: "setting-item-description",
      });

      new Setting(containerEl)
        .setName("API Key")
        .setDesc("OpenAI API Key（预留字段）")
        .addText((text) => {
          text
            .setPlaceholder("sk-...")
            .setValue(this.plugin.settings.openaiApiKey)
            .onChange(async (value) => {
              this.plugin.settings.openaiApiKey = value;
              await this.plugin.saveSettings();
            });
          text.inputEl.type = "password";
        });
    }

    // ════════════════════════════════════════════
    //  文件存放路径
    // ════════════════════════════════════════════

    new Setting(containerEl)
      .setName("📂 文件存放路径")
      .setHeading();

    containerEl.createEl("p", {
      text: "笔记模式和音频文件的存放位置，相对于 vault 根目录。留空表示 vault 根目录。",
      cls: "setting-item-description",
    });

    new Setting(containerEl)
      .setName("笔记存放文件夹")
      .setDesc(
        "语音笔记 .md 文件的存放路径。录音条上点 📝 / 🎵 可切换「插入」和「笔记」模式，选择会被记住"
      )
      .addText((text) =>
        text
          .setPlaceholder("留空 = vault 根目录")
          .setValue(this.plugin.settings.noteFolder)
          .onChange(async (value) => {
            this.plugin.settings.noteFolder = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("音频存放文件夹")
      .setDesc("录音音频文件的存放路径")
      .addText((text) =>
        text
          .setPlaceholder('默认 "voice"')
          .setValue(this.plugin.settings.audioFolder)
          .onChange(async (value) => {
            this.plugin.settings.audioFolder = value.trim();
            await this.plugin.saveSettings();
          })
      );

    // ════════════════════════════════════════════
    //  文本润色
    // ════════════════════════════════════════════

    this.llmSection.render(containerEl);
  }

  /**
   * 添加一个"测试连接"按钮，点击后执行测试并显示结果
   */
  private addTestButton(
    label: string,
    testFn: () => Promise<{ ok: boolean; message: string }>
  ): void {
    const setting = new Setting(this.containerEl)
      .setDesc("")
      .addButton((btn) => {
        btn.setButtonText("测试连接");
        btn.onClick(async () => {
          btn.setButtonText("⏳ 测试中...");
          btn.setDisabled(true);

          try {
            const result = await testFn();
            btn.setButtonText("测试连接");
            btn.setDisabled(false);

            if (result.ok) {
              new Notice(result.message, 3000);
              setting.setDesc(`✅ ${result.message}`);
            } else {
              new Notice(`❌ ${result.message}`, 5000);
              setting.setDesc(`❌ ${result.message}`);
            }
          } catch (err) {
            btn.setButtonText("测试连接");
            btn.setDisabled(false);
            setting.setDesc(`❌ 测试异常: ${err}`);
          }
        });
      });
  }
}
