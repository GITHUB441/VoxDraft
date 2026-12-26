/**
 * 「文本润色」设置区块
 *
 * 负责服务商、密钥、接口地址、模型等配置的界面，
 * 从 settings.ts 中拆出，避免设置页文件过长。
 */

import { ButtonComponent, Setting } from "obsidian";
import VoxDraftPlugin from "./main";
import {
  LLM_PRESETS,
  LLMProviderType,
  getLLMPreset,
  suggestModels,
} from "./services/llm-provider";
import {
  LLMTestResult,
  POLISH_STYLE_OPTIONS,
  fetchModelList,
  testLLMConnection,
} from "./services/ai-service";

/** 模型输入框的候选列表 id */
const MODEL_LIST_ID = "vd-llm-model-suggestions";

export class LLMSettingsSection {
  private plugin: VoxDraftPlugin;
  /** 配置改动后需要重绘整个设置页 */
  private rerender: () => void;
  /** 最近一次从厂商拉取到的模型列表，仅用于界面选择，不写入设置 */
  private fetchedModels: string[] = [];

  constructor(plugin: VoxDraftPlugin, rerender: () => void) {
    this.plugin = plugin;
    this.rerender = rerender;
  }

  /** 切换厂商后清空已拉取的列表 */
  resetFetchedModels(): void {
    this.fetchedModels = [];
  }

  render(containerEl: HTMLElement): void {
    const llm = this.plugin.settings.llm;
    const preset = getLLMPreset(llm.provider);
    const saved = llm.providers[preset.id];

    new Setting(containerEl)
      .setName("✍️ 文本润色（大模型）")
      .setHeading();

    containerEl.createEl("p", {
      text: "选择用于润色的模型服务商。每家厂商的配置分别保存，切换后不会丢失。",
      cls: "setting-item-description",
    });

    // 服务商选择
    new Setting(containerEl)
      .setName("润色服务商")
      .setDesc("所有厂商均通过 OpenAI 兼容接口调用")
      .addDropdown((dropdown) => {
        for (const p of LLM_PRESETS) {
          dropdown.addOption(p.id, p.label);
        }
        dropdown
          .setValue(preset.id)
          .onChange(async (value) => {
            llm.provider = value as LLMProviderType;
            this.fetchedModels = [];
            await this.plugin.saveSettings();
            this.rerender();
          });
      });

    containerEl.createEl("p", {
      text: preset.help,
      cls: "setting-item-description",
    });

    // API Key（本地模型和自定义接口不强制）
    if (preset.requiresKey) {
      new Setting(containerEl)
        .setName("API Key")
        .setDesc(`${preset.label}的 API Key`)
        .addText((text) => {
          text
            .setPlaceholder("sk-...")
            .setValue(saved.apiKey)
            .onChange(async (value) => {
              saved.apiKey = value.trim();
              await this.plugin.saveSettings();
            });
          text.inputEl.type = "password";
        });
    }

    // 接口地址
    new Setting(containerEl)
      .setName("接口地址")
      .setDesc(
        preset.baseUrl
          ? "留空使用默认地址"
          : "OpenAI 兼容接口的根地址，不含 /chat/completions"
      )
      .addText((text) =>
        text
          .setPlaceholder(preset.baseUrl || "https://example.com/v1")
          .setValue(saved.baseUrl)
          .onChange(async (value) => {
            saved.baseUrl = value.trim();
            this.fetchedModels = [];
            await this.plugin.saveSettings();
          })
      );

    // 模型输入框的候选
    const datalist = containerEl.createEl("datalist");
    datalist.id = MODEL_LIST_ID;
    for (const model of suggestModels(this.plugin.settings).concat(
      this.fetchedModels
    )) {
      datalist.createEl("option", { attr: { value: model } });
    }

    // 模型
    const modelSetting = new Setting(containerEl)
      .setName("模型")
      .setDesc("可直接填写模型名，或点击右侧按钮从厂商获取")
      .addText((text) => {
        text
          .setPlaceholder(preset.defaultModel || "填写模型名")
          .setValue(saved.model)
          .onChange(async (value) => {
            saved.model = value.trim();
            await this.plugin.saveSettings();
          });
        text.inputEl.setAttribute("list", MODEL_LIST_ID);
      })
      .addButton((btn) =>
        btn
          .setButtonText("获取模型列表")
          .onClick(() => this.fetchModels(btn, modelSetting))
      );

    // 已获取的模型列表
    if (this.fetchedModels.length > 0) {
      new Setting(containerEl)
        .setName(`可用模型（${this.fetchedModels.length} 个）`)
        .setDesc("选择后填入上方的模型输入框")
        .addDropdown((dropdown) => {
          dropdown.addOption("", "— 请选择 —");
          for (const model of this.fetchedModels) {
            dropdown.addOption(model, model);
          }
          dropdown.onChange(async (value) => {
            if (!value) return;
            saved.model = value;
            await this.plugin.saveSettings();
            this.rerender();
          });
        });
    }

    // 输出长度上限
    new Setting(containerEl)
      .setName("输出长度上限")
      .setDesc("单次润色返回的最大 token 数，长录音被截断时调大")
      .addText((text) => {
        text
          .setValue(String(llm.maxTokens))
          .onChange(async (value) => {
            const num = parseInt(value, 10);
            if (!isNaN(num) && num > 0) {
              llm.maxTokens = num;
              await this.plugin.saveSettings();
            }
          });
        text.inputEl.type = "number";
      });

    // 测试连接
    this.addTestButton(containerEl, async () =>
      testLLMConnection(this.plugin.settings)
    );

    // 润色风格
    new Setting(containerEl)
      .setName("润色风格")
      .setDesc("默认风格。录音时也可以直接在浮动录音条上切换")
      .addDropdown((dropdown) => {
        for (const item of POLISH_STYLE_OPTIONS) {
          dropdown.addOption(item.value, item.label);
        }
        dropdown
          .setValue(this.plugin.settings.polishStyle)
          .onChange(async (value) => {
            this.plugin.settings.polishStyle = value as any;
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("按语义排版")
      .setDesc(
        "润色后按内容加上小标题、列表、加粗和颜色标记，写进笔记时就是排好版的 Markdown。「仅纠错」风格保持原样，不排版"
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.markdownFormat)
          .onChange(async (value) => {
            this.plugin.settings.markdownFormat = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("结合当前笔记排版")
      .setDesc(
        "插入到笔记时，把这篇笔记的标题结构和光标位置一并交给模型：小标题的层级接着所在位置往下排；内容明显属于笔记里已有的章节时，自动放到那一节末尾"
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.noteContext)
          .onChange(async (value) => {
            this.plugin.settings.noteContext = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("自定义润色指令")
      .setDesc("额外的润色要求，会追加到系统 prompt 末尾。例如：每个小标题下不超过三段")
      .addTextArea((text) =>
        text
          .setPlaceholder("例如：步骤统一用有序列表输出...")
          .setValue(this.plugin.settings.customPrompt)
          .onChange(async (value) => {
            this.plugin.settings.customPrompt = value;
            await this.plugin.saveSettings();
          })
      );

    containerEl.createEl("p", {
      text: "💡 录完即出文字，润色在后台自动完成，无需等待。在笔记里选中一段文字后，点录音条上的 ✨、在右键菜单里选「用 VoxDraft 润色并排版」，或执行命令「润色并排版选中的文字」，可以单独润色这一段并标出重点词。",
      cls: "setting-item-description",
    });
  }

  /** 从厂商拉取模型列表，成功后重绘设置页以显示下拉选择 */
  private async fetchModels(btn: ButtonComponent, setting: Setting) {
    const label = "获取模型列表";
    btn.setButtonText("⏳ 获取中...");
    btn.setDisabled(true);
    try {
      this.fetchedModels = await fetchModelList(this.plugin.settings);
      this.rerender();
    } catch (err) {
      btn.setButtonText(label);
      btn.setDisabled(false);
      setting.setDesc(`❌ ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** 显示测试结果的「测试连接」按钮行 */
  private addTestButton(
    containerEl: HTMLElement,
    testFn: () => Promise<LLMTestResult>
  ): void {
    const setting = new Setting(containerEl)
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
            setting.setDesc(`${result.ok ? "✅" : "❌"} ${result.message}`);
          } catch (err) {
            btn.setButtonText("测试连接");
            btn.setDisabled(false);
            setting.setDesc(`❌ 测试异常: ${err}`);
          }
        });
      });
  }
}
