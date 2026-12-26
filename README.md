# VoxDraft

> Record your voice → AI polishes the text → straight into your notes.

Record your voice, let an AI model polish the transcription, and insert it at your cursor or into a new note. Works with many speech-to-text providers and many model providers, and handles mixed Chinese/English speech.

[中文说明 ↓](#功能)

## Features

- 🎙 **Voice recording** — floating, draggable bar that never blocks your editing
- 🤖 **Multiple speech-to-text providers** — SiliconFlow / Qwen (DashScope) / Volcengine
- ✨ **AI polishing with any model** — DeepSeek, Qwen, SiliconFlow, Doubao, Kimi, GLM, OpenAI, Gemini, local Ollama, or any OpenAI-compatible endpoint
- ✂️ **Four polish styles** — formal / concise / casual / corrections only, switchable on the floating bar
- 📝 **Insert mode** — text lands wherever your cursor is, in any input field
- 🎵 **Note mode** — creates a date-organized note with the embedded audio recording
- 📱 **Mobile support** — iOS and Android

## 功能

- 🎙 **语音录制** — 浮动录音条不阻塞操作，可拖到任意位置
- 🤖 **多语音识别服务商** — 支持硅基流动 / 千问（通义 DashScope）/ 火山引擎
- ✨ **多家厂商和模型的 AI 润色** — DeepSeek、通义千问、硅基流动、豆包、Kimi、智谱 GLM、OpenAI、Gemini、本地 Ollama，以及任意 OpenAI 兼容接口
- ✂️ **四种润色风格** — 正式 / 简洁 / 口语化 / 仅纠错，可在录音条上直接切换
- 🧩 **按语义排版** — 润色结果自动带上小标题、列表、加粗和颜色标记，写进笔记即是排好版的 Markdown
- 🧭 **接着笔记结构排版** — 插入已有笔记时，小标题层级接着所在位置往下排；内容属于某个已有章节时，自动放到那一节末尾
- ✨ **润色选中的文字** — 选中一段文字，一键润色、排版并标出重点词
- 📝 **插入模式** — 光标在哪个输入框，文字就插哪，不限于 Obsidian 编辑器
- 🎵 **笔记模式** — 自动创建按日期归档的 `.md` 笔记，并附带可播放的录音；所选模式会被记住
- 📱 **移动端支持** — iOS 与 Android

## Usage

1. Open **Settings → VoxDraft** and configure a speech-to-text provider and a polishing model.
2. Click the ribbon icon to open the floating recorder.
3. Click 🎤 to start recording and ⏹ to stop.

The recognized text is written first, then the polished version replaces it in the background. If the original text can no longer be found (for example you edited it in the meantime), the polished text is copied to the clipboard instead.

Polished text is laid out as Markdown according to its meaning: sub-headings for distinct topics, lists for parallel points or steps, and emphasis marked by meaning — bold for key terms and figures, `==highlight==` for the one conclusion worth remembering, red for pitfalls, cautions and constraints, blue for terms and definitions, and green for examples, tips and asides. In note mode the first line is a heading that sums up the content.

When inserting into an existing note, the note's heading outline and the cursor position are handed to the model as well, so sub-headings continue the note's own hierarchy, and text that clearly belongs to an existing section is placed at the end of that section (a notice tells you where it went).

To polish text you have already written, select it and run **VoxDraft: Polish and format selection** (also available from the editor's right-click menu and the **润色选中** button on the floating bar). The selection is polished, formatted by meaning, and its key terms are marked with bold and colours, the same way as recorded text.

| Button | Purpose |
|--------|---------|
| 录音 / 结束 | Start / stop recording; the elapsed time is shown while recording |
| 插入 / 笔记 | Switch between insert mode and note mode |
| 正式 / 简洁 / 口语化 / 仅纠错 | Cycle through polish styles; the choice is saved as the new default |
| 润色选中 | Polish, format and highlight the text currently selected in the note |

The second line of the bar always says what will happen next. Drag the bar by its background; a plain click on it does nothing, and the bar is kept inside the window.

## 使用

1. 打开 **设置 → VoxDraft**，配置语音识别服务商和润色模型。
2. 点击左侧功能区的图标打开浮动录音条。
3. 点击「录音」开始录音，点击「结束」结束。

识别出的原文会先写入，随后在后台被替换为润色结果。如果原文已经找不到（比如中途被手动改过），润色结果会改为复制到剪贴板。

两种模式的区别：

- **插入模式**：文字写到光标位置，不会新建文件。要把一段话录进已有的笔记时用这个。
- **笔记模式**：每次录音新建一篇 `.md` 笔记并保存录音，存放在「笔记存放文件夹」下。想单独成篇时点录音条上的「插入」切到这个模式，选择会被记住。

润色结果会按语义排成 Markdown：讲了几个主题就分几个小标题，并列的要点和步骤写成列表，重点按含义标记：

| 标记 | 用于 |
|------|------|
| **加粗** | 关键术语、核心结论和重要数字 |
| `==高亮==` | 最需要记住的那一句结论 |
| <span style="color:#e0403f">红色</span> | 易错点、注意事项和限制条件 |
| <span style="color:#1976d2">蓝色</span> | 术语和定义 |
| <span style="color:#388e3c">绿色</span> | 示例、技巧和补充说明 |

标记会保持克制，不属于以上类型的内容只加粗。颜色用的是 Obsidian 支持的内联 HTML，在阅读视图和实时预览中生效。笔记模式下正文第一行是概括整段内容的标题。「仅纠错」风格只改错字，不排版、不标记。

插入到已有笔记时，插件还会把这篇笔记的标题结构和光标位置交给模型：小标题的层级接着光标所在位置往下排（例如光标在三级标题之下，小标题就从四级开始）；如果这段内容明显属于笔记里已有的某一节，会自动放到那一节的末尾，并提示归入了哪一节。找不到对应章节、或你已经改动过刚插入的文字时，保持原位不动。

### 润色已有的文字

在笔记里选中一段文字，然后用下面任意一种方式：

- 点击浮动录音条上的「润色选中」；
- 在编辑器里右键，选择「用 VoxDraft 润色并排版」；
- 执行命令「VoxDraft: 润色并排版选中的文字」，可以在 **设置 → 快捷键** 里为它绑定快捷键。

选中的内容会按整行处理：修正错别字和病句、保留原有用词和语气，按语义排版，并用加粗和颜色标出重点（规则与录音润色相同）。润色失败时原文保持不变。

## Installation

### Community directory

Once VoxDraft is listed, open **Settings → Community plugins → Browse**, search for "VoxDraft", and select **Install**.

### Manual installation

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/GITHUB441/VoxDraft/releases).
2. Create a folder named `voxdraft` under `<vault>/.obsidian/plugins/` and copy the three files into it.
3. Reload Obsidian (or press the refresh button in **Settings → Community plugins**) and enable **VoxDraft**.

## Configuration

See [配置](#配置) below for the list of speech-to-text and polishing providers. Both a speech-to-text provider and a polishing model must be configured before recording.

## 配置

### 语音识别（STT）

| 服务商 | 需要填写 |
|--------|----------|
| 硅基流动 | API Key |
| 千问（DashScope） | API Key |
| 火山引擎 | Access Key + Secret Key + App ID |

### 文本润色（大模型）

所有厂商都通过 OpenAI 兼容的 `/chat/completions` 接口调用。在设置中选择厂商、填写 API Key、选择模型即可。每家厂商的配置分别保存，切换不会丢失。

| 厂商 | 默认模型 | 是否需要密钥 |
|------|----------|--------------|
| DeepSeek | `deepseek-chat` | 是 |
| 通义千问（阿里云百炼） | `qwen-plus` | 是 |
| 硅基流动 | `Qwen/Qwen2.5-7B-Instruct` | 是 |
| 豆包（火山方舟） | `doubao-1-5-pro-32k-250115` | 是 |
| 月之暗面 Kimi | `moonshot-v1-32k` | 是 |
| 智谱 GLM | `glm-4-flash` | 是 |
| OpenAI | `gpt-4o-mini` | 是 |
| Google Gemini | `gemini-2.5-flash` | 是 |
| Ollama（本地） | `qwen2.5` | 否 |
| 自定义（任意 OpenAI 兼容接口） | 手动填写 | 可选 |

- **模型**：可直接填写任意模型名，也可以点击「获取模型列表」从厂商拉取后选择
- **接口地址**：每家厂商有预设地址，自建或海外节点可自行修改
- **输出长度上限**：单次润色返回的最大 token 数，长录音被截断时调大
- **润色风格**：正式 / 简洁 / 口语化 / 仅纠错，可在录音条或设置中切换
- **按语义排版**：默认开启。关闭后只分段落，不加标题、列表、加粗和颜色标记
- **结合当前笔记排版**：默认开启。把笔记的标题结构和光标位置一并交给模型，让层级接着排，并把内容归入已有的章节
- **自定义润色指令**：追加到提示词末尾的额外要求

提示词会告知模型输入是语音识别结果，因此模型会修正明显的同音字错误、补全标点，同时保留原有语言、人名、数字和代码。支持推理模型：输出中的思考过程会被自动去掉；如果模型把输出额度全部用在思考上，会给出明确提示。

### 文件存放路径

- **笔记存放文件夹**：笔记模式下 `.md` 文件的存放位置
- **音频存放文件夹**：录音文件的存放位置

两者都会按日期自动建立子文件夹，文件名形如 `2026-07-17/2026-07-17-01.md`。新录音会补齐当天语音笔记的空号：如果中间的笔记被删掉，后面的笔记和录音会依次前移。插件只改名的对象是自己生成的笔记，任何情况下都不会删除已有文件。

## Acknowledgements

VoxDraft began as a fork of [AI Voice Polish](https://github.com/pangtouyu717/obsidian-ai-voice-polish) by [PangTouyu717](https://github.com/pangtouyu717), released under the MIT License. It has since been extended with support for multiple polishing providers and models, a style switcher on the floating bar, and safer note handling. The original copyright notice is retained in the license.

## 致谢

VoxDraft 基于 [PangTouyu717](https://github.com/pangtouyu717) 的 [AI Voice Polish](https://github.com/pangtouyu717/obsidian-ai-voice-polish)（MIT 许可证）改造而来，在此基础上增加了多厂商多模型的润色支持、录音条上的风格切换，以及更安全的笔记处理方式。原作者的版权声明保留在许可证中。

## Development

```bash
npm install
npm run build   # outputs main.js
npm test        # runs the test suite, no network or API keys needed
```

Releases are built automatically by GitHub Actions whenever a version tag is pushed. The tag must match the `version` in `manifest.json`.

## License

MIT. The license file keeps both the current maintainer's notice and the original author's notice.
