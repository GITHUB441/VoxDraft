var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => VoxDraftPlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian10 = require("obsidian");

// src/ui/floating-recorder.ts
var import_obsidian7 = require("obsidian");

// src/services/audio-recorder.ts
var AudioRecorder = class {
  constructor() {
    this.mediaRecorder = null;
    this.chunks = [];
    this.startTime = 0;
    this.stream = null;
    /** 音频管道：将麦克风流接入系统音频输出，阻止 WebView 后台暂停 */
    this.audioPipeline = null;
    /** 当前使用的 MIME 类型（跨 recorder 实例保存） */
    this.savedMimeType = "audio/webm";
  }
  /** 当前录制状态 */
  get state() {
    var _a, _b;
    return (_b = (_a = this.mediaRecorder) == null ? void 0 : _a.state) != null ? _b : "inactive";
  }
  /** 是否有已收集的音频数据（息屏中断后仍有数据） */
  get hasData() {
    return this.chunks.length > 0;
  }
  /**
   * 将麦克风流接入 AudioContext 并静音输出到扬声器。
   * 系统检测到音频管道活跃 → 后台不暂停 WebView → 录音持续。
   */
  startAudioPipeline(stream) {
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor)
        return;
      this.audioPipeline = new Ctor();
      const src = this.audioPipeline.createMediaStreamSource(stream);
      const gain = this.audioPipeline.createGain();
      gain.gain.value = 0;
      src.connect(gain);
      gain.connect(this.audioPipeline.destination);
    } catch (e) {
    }
  }
  /** 关闭音频管道 */
  stopAudioPipeline() {
    if (this.audioPipeline) {
      try {
        this.audioPipeline.close();
      } catch (e) {
      }
      this.audioPipeline = null;
    }
  }
  /**
   * 静默重启录音：保留已有 chunks，用新 stream 继续录。
   * 用于 App 切回前台时恢复录音。
   */
  async recover() {
    var _a, _b;
    if (((_a = this.mediaRecorder) == null ? void 0 : _a.state) === "recording") {
      this.mediaRecorder.stop();
    }
    (_b = this.stream) == null ? void 0 : _b.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.mediaRecorder = null;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.stream = stream;
    this.mediaRecorder = new MediaRecorder(stream, { mimeType: this.savedMimeType });
    this.mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0)
        this.chunks.push(event.data);
    };
    this.mediaRecorder.start(100);
    this.startAudioPipeline(stream);
  }
  /**
   * 开始录制
   * @throws 如果无法获取麦克风权限
   */
  async start() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("\u5F53\u524D\u73AF\u5883\u4E0D\u652F\u6301\u9EA6\u514B\u98CE\u8BBF\u95EE\u3002\u8BF7\u4F7F\u7528 Obsidian \u684C\u9762\u7248\u6216\u79FB\u52A8\u7248\uFF0C\u5E76\u786E\u4FDD\u5DF2\u6388\u4E88\u9EA6\u514B\u98CE\u6743\u9650\u3002");
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true
    });
    this.stream = stream;
    this.chunks = [];
    const priority = [
      "audio/mp4",
      "audio/mp4;codecs=mp4a.40.2",
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/ogg;codecs=opus",
      "audio/ogg",
      "audio/aac",
      "audio/wav"
    ];
    const mimeType = priority.find(
      (type) => MediaRecorder.isTypeSupported(type)
    );
    this.mediaRecorder = new MediaRecorder(stream, { mimeType });
    this.savedMimeType = mimeType != null ? mimeType : "audio/webm";
    this.mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        this.chunks.push(event.data);
      }
    };
    this.startAudioPipeline(stream);
    this.mediaRecorder.start(100);
    this.startTime = Date.now();
  }
  /**
   * 停止录制并返回音频数据
   *
   * 核心原则：只要 chunks 有数据就返回，不 reject。
   * 息屏中断也好、异常也好，录了多少就给你多少。
   * @returns 录制完成的音频数据
   */
  stop() {
    if (!this.mediaRecorder && this.chunks.length > 0) {
      return this.buildAudioDataFromChunks("\u5DF2\u4E2D\u65AD");
    }
    if (!this.mediaRecorder) {
      return Promise.reject(new Error("\u6CA1\u6709\u5F55\u97F3\u6570\u636E"));
    }
    return new Promise((resolve) => {
      if (this.mediaRecorder.state === "inactive") {
        const data = this.buildAudioData("\u5DF2\u4E2D\u65AD");
        this.cleanup();
        resolve(data);
        return;
      }
      this.mediaRecorder.onstop = () => {
        const data = this.buildAudioData("\u6B63\u5E38\u7ED3\u675F");
        this.cleanup();
        resolve(data);
      };
      this.mediaRecorder.onerror = () => {
        const data = this.buildAudioData("\u5F02\u5E38\u7ED3\u675F");
        this.cleanup();
        resolve(data);
      };
      this.mediaRecorder.stop();
    });
  }
  /**
   * 用当前 chunks 拼装 AudioData
   */
  buildAudioData(_reason) {
    var _a, _b;
    const durationSeconds = (Date.now() - this.startTime) / 1e3;
    const blob = new Blob(this.chunks, {
      type: (_b = (_a = this.mediaRecorder) == null ? void 0 : _a.mimeType) != null ? _b : "audio/webm"
    });
    return {
      blob,
      durationSeconds: Math.round(durationSeconds * 10) / 10,
      mimeType: blob.type
    };
  }
  /**
   * 从已有 chunks 构建 AudioData，不依赖 MediaRecorder 实例
   */
  buildAudioDataFromChunks(reason) {
    this.cleanup();
    const durationSeconds = (Date.now() - this.startTime) / 1e3;
    const blob = new Blob(this.chunks, {
      type: "audio/webm"
    });
    return Promise.resolve({
      blob,
      durationSeconds: Math.round(durationSeconds * 10) / 10,
      mimeType: blob.type
    });
  }
  /**
   * 释放麦克风和音频管道
   */
  cleanup() {
    var _a;
    (_a = this.stream) == null ? void 0 : _a.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.mediaRecorder = null;
    this.stopAudioPipeline();
  }
  /** 取消录制（丢弃数据） */
  cancel() {
    var _a, _b;
    if (((_a = this.mediaRecorder) == null ? void 0 : _a.state) === "recording") {
      this.mediaRecorder.onstop = null;
      this.mediaRecorder.stop();
    }
    (_b = this.stream) == null ? void 0 : _b.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.mediaRecorder = null;
    this.chunks = [];
    this.stopAudioPipeline();
  }
};

// src/services/volcengine-stt.ts
var import_obsidian = require("obsidian");
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result;
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("Blob \u8F6C base64 \u5931\u8D25"));
    reader.readAsDataURL(blob);
  });
}
function bytesToHex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function hmacSha256(secret, message) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(message)
  );
  return bytesToHex(new Uint8Array(signature));
}
async function buildAuthorization(accessKey, secretKey, method, uri, queryString, host, date, body) {
  const contentType = "application/json";
  const signedHeaders = "content-type;host;x-date";
  const canonicalHeaders = `content-type:${contentType}
host:${host}
x-date:${date}
`;
  const stringToSign = [
    method,
    uri,
    queryString,
    canonicalHeaders,
    signedHeaders
  ].join("\n");
  const signature = await hmacSha256(secretKey, stringToSign);
  return `HMAC-SHA256 Credential=${accessKey}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}
var VolcengineSTT = class {
  constructor(accessKey, secretKey, appId) {
    this.accessKey = accessKey;
    this.secretKey = secretKey;
    this.appId = appId;
  }
  /**
   * 语音转文字
   *
   * @param audioBlob 录制的音频数据
   * @param audioFormat 音频格式，如 "webm" / "mp4" / "ogg"
   * @param audioEncoding 音频编码，如 "opus" / "aac"
   */
  async transcribe(audioBlob, audioFormat = "webm", audioEncoding = "opus") {
    var _a, _b, _c;
    const host = "openspeech.bytedance.com";
    const uri = "/api/v1/asr";
    const date = (/* @__PURE__ */ new Date()).toUTCString();
    const base64Audio = await blobToBase64(audioBlob);
    const body = {
      app: { appid: this.appId },
      audio: {
        format: audioFormat,
        rate: 16e3,
        encoding: audioEncoding
      },
      request: {
        model_name: "general",
        enable_punctuation: true
      },
      audio_data: base64Audio
    };
    const bodyStr = JSON.stringify(body);
    const authorization = await buildAuthorization(
      this.accessKey,
      this.secretKey,
      "POST",
      uri,
      "",
      host,
      date,
      bodyStr
    );
    const response = await (0, import_obsidian.requestUrl)({
      url: `https://${host}${uri}`,
      method: "POST",
      contentType: "application/json",
      body: bodyStr,
      headers: {
        Host: host,
        "X-Date": date,
        Authorization: authorization
      }
    });
    if (response.status !== 200) {
      throw new Error(`\u706B\u5C71\u5F15\u64CE STT \u9519\u8BEF (${response.status})`);
    }
    if (response.json.code !== 0 && response.json.code !== 3e3) {
      throw new Error(
        `\u706B\u5C71\u5F15\u64CE STT \u4E1A\u52A1\u9519\u8BEF (code=${response.json.code}): ${(_a = response.json.message) != null ? _a : ""}`
      );
    }
    return {
      text: (_c = (_b = response.json.result) == null ? void 0 : _b.text) != null ? _c : "",
      durationSeconds: Math.round(audioBlob.size / 16e3 / 2 * 10) / 10
    };
  }
};
function isVolcConfigReady(accessKey, secretKey, appId) {
  return accessKey.length > 0 && secretKey.length > 0 && appId.length > 0;
}
async function testVolcengineConnection(accessKey, secretKey, appId) {
  if (!isVolcConfigReady(accessKey, secretKey, appId)) {
    return { ok: false, message: "\u8BF7\u5148\u586B\u5199\u5B8C\u6574\u7684\u706B\u5C71\u5F15\u64CE\u914D\u7F6E\uFF08AK/SK/AppID\uFF09" };
  }
  try {
    const host = "openspeech.bytedance.com";
    const uri = "/api/v1/asr";
    const date = (/* @__PURE__ */ new Date()).toUTCString();
    const silentAudio = "AAAA";
    const body = {
      app: { appid: appId },
      audio: { format: "pcm", rate: 16e3, encoding: "pcm" },
      request: { model_name: "general", enable_punctuation: false },
      audio_data: silentAudio
    };
    const bodyStr = JSON.stringify(body);
    const authorization = await buildAuthorization(
      accessKey,
      secretKey,
      "POST",
      uri,
      "",
      host,
      date,
      bodyStr
    );
    const response = await (0, import_obsidian.requestUrl)({
      url: `https://${host}${uri}`,
      method: "POST",
      contentType: "application/json",
      body: bodyStr,
      headers: {
        Host: host,
        "X-Date": date,
        Authorization: authorization
      }
    });
    if (response.status === 401 || response.status === 403) {
      return { ok: false, message: "\u9274\u6743\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5 Access Key\u3001Secret Key \u548C App ID" };
    }
    return { ok: true, message: "\u706B\u5C71\u5F15\u64CE API \u8FDE\u63A5\u6B63\u5E38 \u2705" };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("401") || msg.includes("403")) {
      return { ok: false, message: "\u9274\u6743\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5 Access Key\u3001Secret Key \u548C App ID" };
    }
    return { ok: false, message: `\u7F51\u7EDC\u9519\u8BEF: ${msg}` };
  }
}

// src/services/qwen-stt.ts
var import_obsidian2 = require("obsidian");
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Blob \u8F6C data URL \u5931\u8D25"));
    reader.readAsDataURL(blob);
  });
}
var QwenSTT = class {
  constructor(apiKey) {
    this.apiKey = apiKey;
  }
  async transcribe(audioBlob, _audioFormat = "webm", _audioEncoding = "opus") {
    var _a, _b, _c, _d;
    if (!this.apiKey) {
      throw new Error("\u8BF7\u5148\u5728\u8BBE\u7F6E\u4E2D\u586B\u5199\u5343\u95EE API Key");
    }
    const audioDataUrl = await blobToDataUrl(audioBlob);
    const response = await (0, import_obsidian2.requestUrl)({
      url: "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation",
      method: "POST",
      contentType: "application/json",
      body: JSON.stringify({
        model: "qwen-audio-turbo",
        input: {
          messages: [
            {
              role: "user",
              content: [
                { audio: audioDataUrl },
                { text: "Transcribe this audio to text. Auto-detect the language (Chinese, English, or mixed). Output ONLY the transcription, no explanations." }
              ]
            }
          ]
        },
        parameters: {
          result_format: "message"
        }
      }),
      headers: {
        Authorization: `Bearer ${this.apiKey}`
      }
    });
    if (response.status !== 200) {
      throw new Error(`\u5343\u95EE STT \u9519\u8BEF (${response.status})`);
    }
    const data = response.json;
    const content = (_d = (_c = (_b = (_a = data.output) == null ? void 0 : _a.choices) == null ? void 0 : _b[0]) == null ? void 0 : _c.message) == null ? void 0 : _d.content;
    let text = "";
    if (Array.isArray(content)) {
      for (const part of content) {
        if (part.text)
          text += part.text;
      }
    } else if (typeof content === "string") {
      text = content;
    }
    return {
      text: text.trim(),
      durationSeconds: Math.round(audioBlob.size / 16e3 / 2 * 10) / 10
    };
  }
};
async function testQwenConnection(apiKey) {
  if (!apiKey) {
    return { ok: false, message: "\u8BF7\u5148\u586B\u5199\u5343\u95EE API Key" };
  }
  try {
    const response = await (0, import_obsidian2.requestUrl)({
      url: "https://dashscope.aliyuncs.com/compatible-mode/v1/models",
      headers: {
        Authorization: `Bearer ${apiKey}`
      }
    });
    if (response.status === 200) {
      return { ok: true, message: "\u5343\u95EE API \u8FDE\u63A5\u6B63\u5E38 \u2705" };
    }
    if (response.status === 401) {
      return { ok: false, message: "API Key \u65E0\u6548\uFF0C\u8BF7\u68C0\u67E5\u662F\u5426\u6B63\u786E" };
    }
    return { ok: false, message: `\u8FDE\u63A5\u5931\u8D25 (${response.status})` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, message: `\u7F51\u7EDC\u9519\u8BEF: ${msg}` };
  }
}

// src/services/siliconflow-stt.ts
var import_obsidian3 = require("obsidian");
function blobToArrayBuffer(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Blob \u8F6C ArrayBuffer \u5931\u8D25"));
    reader.readAsArrayBuffer(blob);
  });
}
function mimeToExtension(mimeType) {
  if (mimeType.includes("mp4") || mimeType.includes("aac"))
    return "mp4";
  if (mimeType.includes("ogg") || mimeType.includes("opus"))
    return "ogg";
  if (mimeType.includes("wav"))
    return "wav";
  if (mimeType.includes("mpeg") || mimeType.includes("mp3"))
    return "mp3";
  return "webm";
}
function buildMultipartBody(audioBuffer, fileName, mimeType, model) {
  const boundary = "----SiliconFlowBoundary" + Math.random().toString(36).substring(2);
  const encoder = new TextEncoder();
  const parts = [];
  parts.push(
    encoder.encode(
      `--${boundary}\r
Content-Disposition: form-data; name="model"\r
\r
${model}\r
`
    )
  );
  parts.push(
    encoder.encode(
      `--${boundary}\r
Content-Disposition: form-data; name="file"; filename="${fileName}"\r
Content-Type: ${mimeType}\r
\r
`
    )
  );
  parts.push(new Uint8Array(audioBuffer));
  parts.push(encoder.encode(`\r
--${boundary}--\r
`));
  const totalLength = parts.reduce((sum, p) => sum + p.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return {
    body: result.buffer,
    contentType: `multipart/form-data; boundary=${boundary}`
  };
}
var SiliconFlowSTT = class {
  constructor(apiKey, model = "FunAudioLLM/SenseVoiceSmall") {
    this.apiKey = apiKey;
    this.model = model;
  }
  async transcribe(audioBlob, _audioFormat, _audioEncoding) {
    var _a, _b, _c, _d, _e;
    if (!this.apiKey) {
      throw new Error("\u8BF7\u5148\u5728\u8BBE\u7F6E\u4E2D\u586B\u5199\u7845\u57FA\u6D41\u52A8 API Key");
    }
    const mimeType = audioBlob.type || "audio/webm";
    const extension = mimeToExtension(mimeType);
    const fileName = `audio.${extension}`;
    const audioBuffer = await blobToArrayBuffer(audioBlob);
    const { body, contentType } = buildMultipartBody(
      audioBuffer,
      fileName,
      mimeType,
      this.model
    );
    const response = await (0, import_obsidian3.requestUrl)({
      url: "https://api.siliconflow.cn/v1/audio/transcriptions",
      method: "POST",
      contentType,
      body,
      headers: {
        Authorization: `Bearer ${this.apiKey}`
      }
    });
    if (response.status !== 200) {
      const errMsg = (_c = (_b = (_a = response.json) == null ? void 0 : _a.error) == null ? void 0 : _b.message) != null ? _c : `HTTP ${response.status}`;
      throw new Error(`\u7845\u57FA\u6D41\u52A8 STT \u9519\u8BEF: ${errMsg}`);
    }
    const data = response.json;
    const text = (_e = (_d = data.text) == null ? void 0 : _d.trim()) != null ? _e : "";
    return {
      text,
      durationSeconds: Math.round(audioBlob.size / 16e3 / 2 * 10) / 10
    };
  }
};
async function testSiliconFlowConnection(apiKey) {
  if (!apiKey) {
    return { ok: false, message: "\u8BF7\u5148\u586B\u5199\u7845\u57FA\u6D41\u52A8 API Key" };
  }
  try {
    const response = await (0, import_obsidian3.requestUrl)({
      url: "https://api.siliconflow.cn/v1/models",
      headers: {
        Authorization: `Bearer ${apiKey}`
      }
    });
    if (response.status === 200) {
      return { ok: true, message: "\u7845\u57FA\u6D41\u52A8 API \u8FDE\u63A5\u6B63\u5E38 \u2705" };
    }
    if (response.status === 401) {
      return { ok: false, message: "API Key \u65E0\u6548\uFF0C\u8BF7\u68C0\u67E5\u662F\u5426\u6B63\u786E" };
    }
    return { ok: false, message: `\u8FDE\u63A5\u5931\u8D25 (${response.status})` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, message: `\u7F51\u7EDC\u9519\u8BEF: ${msg}` };
  }
}

// src/services/stt-provider.ts
var STT_PROVIDER_LABELS = {
  volcengine: "\u706B\u5C71\u5F15\u64CE",
  qwen: "\u5343\u95EE\uFF08\u901A\u4E49\uFF09",
  siliconflow: "\u7845\u57FA\u6D41\u52A8 (SenseVoiceSmall)",
  "openai-whisper": "OpenAI \u517C\u5BB9\u63A5\u53E3"
};
function createSTTProvider(config) {
  switch (config.sttProvider) {
    case "volcengine":
      return new VolcengineSTT(
        config.volcAccessKey,
        config.volcSecretKey,
        config.volcAppId
      );
    case "qwen":
      return new QwenSTT(config.qwenApiKey);
    case "siliconflow":
      return new SiliconFlowSTT(config.siliconflowApiKey);
    case "openai-whisper":
      throw new Error("OpenAI \u517C\u5BB9\u63A5\u53E3\u5C1A\u672A\u5B9E\u73B0\uFF0C\u656C\u8BF7\u671F\u5F85");
    default:
      throw new Error(`\u672A\u77E5\u7684 STT \u670D\u52A1\u5546: ${config.sttProvider}`);
  }
}
function isSTTConfigReady(config) {
  switch (config.sttProvider) {
    case "volcengine":
      return !!(config.volcAccessKey && config.volcSecretKey && config.volcAppId);
    case "qwen":
      return !!config.qwenApiKey;
    case "siliconflow":
      return !!config.siliconflowApiKey;
    case "openai-whisper":
      return false;
    default:
      return false;
  }
}
function getSTTConfigHint(config) {
  switch (config.sttProvider) {
    case "volcengine": {
      const missing = [];
      if (!config.volcAccessKey)
        missing.push("Access Key");
      if (!config.volcSecretKey)
        missing.push("Secret Key");
      if (!config.volcAppId)
        missing.push("App ID");
      return `\u8BF7\u5728\u8BBE\u7F6E\u4E2D\u586B\u5199\u706B\u5C71\u5F15\u64CE\u7684 ${missing.join("\u3001")}`;
    }
    case "qwen":
      return "\u8BF7\u5728\u8BBE\u7F6E\u4E2D\u586B\u5199\u5343\u95EE API Key";
    case "siliconflow":
      return "\u8BF7\u5728\u8BBE\u7F6E\u4E2D\u586B\u5199\u7845\u57FA\u6D41\u52A8 API Key";
    case "openai-whisper":
      return "OpenAI \u517C\u5BB9\u63A5\u53E3\u5C1A\u672A\u5B9E\u73B0";
    default:
      return "\u8BF7\u5148\u5728\u8BBE\u7F6E\u4E2D\u9009\u62E9\u5E76\u914D\u7F6E STT \u670D\u52A1\u5546";
  }
}

// src/services/ai-service.ts
var import_obsidian4 = require("obsidian");

// src/services/llm-provider.ts
var LLM_PRESETS = [
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    models: ["deepseek-chat", "deepseek-reasoner"],
    requiresKey: true,
    help: "\u5728 platform.deepseek.com \u521B\u5EFA API Key\u3002"
  },
  {
    id: "qwen",
    label: "\u901A\u4E49\u5343\u95EE\uFF08\u963F\u91CC\u4E91\u767E\u70BC\uFF09",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen-plus",
    models: ["qwen-plus", "qwen-turbo", "qwen-max"],
    requiresKey: true,
    help: "\u5728\u963F\u91CC\u4E91\u767E\u70BC\u63A7\u5236\u53F0\u521B\u5EFA API Key\u3002\u6D77\u5916\u8D26\u53F7\u8BF7\u628A\u63A5\u53E3\u5730\u5740\u6539\u4E3A https://dashscope-intl.aliyuncs.com/compatible-mode/v1\u3002"
  },
  {
    id: "siliconflow",
    label: "\u7845\u57FA\u6D41\u52A8",
    baseUrl: "https://api.siliconflow.cn/v1",
    defaultModel: "Qwen/Qwen2.5-7B-Instruct",
    models: [
      "Qwen/Qwen2.5-7B-Instruct",
      "Qwen/Qwen2.5-72B-Instruct",
      "deepseek-ai/DeepSeek-V3"
    ],
    requiresKey: true,
    help: "\u5728 siliconflow.cn \u63A7\u5236\u53F0\u521B\u5EFA API Key\u3002\u53EF\u7528\u6A21\u578B\u8F83\u591A\uFF0C\u5EFA\u8BAE\u70B9\u51FB\u300C\u83B7\u53D6\u6A21\u578B\u5217\u8868\u300D\u540E\u9009\u62E9\u3002"
  },
  {
    id: "doubao",
    label: "\u8C46\u5305\uFF08\u706B\u5C71\u65B9\u821F\uFF09",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    defaultModel: "doubao-1-5-pro-32k-250115",
    models: [
      "doubao-1-5-pro-32k-250115",
      "doubao-1-5-lite-32k-250115",
      "deepseek-v3"
    ],
    requiresKey: true,
    help: "\u5728\u706B\u5C71\u65B9\u821F\u63A7\u5236\u53F0\u521B\u5EFA API Key\u3002\u6A21\u578B\u5904\u586B\u6A21\u578B\u540D\u79F0\u6216\u63A5\u5165\u70B9 ID\uFF08ep- \u5F00\u5934\uFF09\u5747\u53EF\u3002"
  },
  {
    id: "moonshot",
    label: "\u6708\u4E4B\u6697\u9762 Kimi",
    baseUrl: "https://api.moonshot.cn/v1",
    defaultModel: "moonshot-v1-32k",
    models: ["moonshot-v1-8k", "moonshot-v1-32k", "moonshot-v1-128k"],
    requiresKey: true,
    help: "\u5728 platform.moonshot.cn \u521B\u5EFA API Key\u3002"
  },
  {
    id: "zhipu",
    label: "\u667A\u8C31 GLM",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    defaultModel: "glm-4-flash",
    models: ["glm-4-flash", "glm-4.5-air", "glm-4.5"],
    requiresKey: true,
    help: "\u5728 open.bigmodel.cn \u521B\u5EFA API Key\u3002"
  },
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1"],
    requiresKey: true,
    help: "\u5728 platform.openai.com \u521B\u5EFA API Key\u3002\u63A5\u53E3\u9700\u8981\u80FD\u8BBF\u95EE\u6D77\u5916\u7F51\u7EDC\u3002"
  },
  {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-2.5-flash",
    models: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
    requiresKey: true,
    help: "\u5728 aistudio.google.com \u521B\u5EFA API Key\u3002\u63A5\u53E3\u9700\u8981\u80FD\u8BBF\u95EE\u6D77\u5916\u7F51\u7EDC\u3002"
  },
  {
    id: "ollama",
    label: "Ollama\uFF08\u672C\u5730\u6A21\u578B\uFF09",
    baseUrl: "http://localhost:11434/v1",
    defaultModel: "qwen2.5",
    models: ["qwen2.5", "llama3.1", "deepseek-r1"],
    requiresKey: false,
    help: "\u672C\u673A\u8FD0\u884C Ollama \u540E\u5373\u53EF\u4F7F\u7528\uFF0C\u65E0\u9700 API Key\u3002\u5728\u624B\u673A\u4E0A\u4F7F\u7528\u65F6\uFF0C\u8BF7\u628A\u63A5\u53E3\u5730\u5740\u6539\u6210\u7535\u8111\u7684\u5C40\u57DF\u7F51 IP\uFF0C\u4F8B\u5982 http://192.168.1.10:11434/v1\u3002"
  },
  {
    id: "custom",
    label: "\u81EA\u5B9A\u4E49\uFF08OpenAI \u517C\u5BB9\u63A5\u53E3\uFF09",
    baseUrl: "",
    defaultModel: "",
    models: [],
    requiresKey: false,
    help: "\u9002\u7528\u4E8E\u4EFB\u4F55\u63D0\u4F9B OpenAI \u517C\u5BB9 /chat/completions \u63A5\u53E3\u7684\u670D\u52A1\u3002\u8BF7\u586B\u5199\u63A5\u53E3\u5730\u5740\u548C\u6A21\u578B\u540D\uFF0C\u9700\u8981\u9274\u6743\u65F6\u518D\u586B API Key\u3002"
  }
];
var DEFAULT_MAX_TOKENS = 4096;
function createDefaultLLMSettings() {
  const providers = {};
  for (const p of LLM_PRESETS) {
    providers[p.id] = { apiKey: "", baseUrl: "", model: "" };
  }
  return {
    provider: "deepseek",
    providers,
    maxTokens: DEFAULT_MAX_TOKENS
  };
}
function getLLMPreset(id) {
  var _a;
  return (_a = LLM_PRESETS.find((p) => p.id === id)) != null ? _a : LLM_PRESETS[LLM_PRESETS.length - 1];
}
function resolveLLMConfig(settings) {
  var _a, _b, _c;
  const preset = getLLMPreset(settings.llm.provider);
  const saved = (_a = settings.llm.providers) == null ? void 0 : _a[preset.id];
  return {
    provider: preset.id,
    label: preset.label,
    baseUrl: (((_b = saved == null ? void 0 : saved.baseUrl) == null ? void 0 : _b.trim()) || preset.baseUrl).replace(/\/+$/, ""),
    apiKey: ((saved == null ? void 0 : saved.apiKey) || "").trim(),
    model: ((_c = saved == null ? void 0 : saved.model) == null ? void 0 : _c.trim()) || preset.defaultModel
  };
}
function isLLMConfigReady(settings) {
  const preset = getLLMPreset(settings.llm.provider);
  const config = resolveLLMConfig(settings);
  return !!(config.baseUrl && config.model && (config.apiKey || !preset.requiresKey));
}
function getLLMConfigHint(settings) {
  const preset = getLLMPreset(settings.llm.provider);
  const config = resolveLLMConfig(settings);
  if (!config.baseUrl)
    return `\u8BF7\u5148\u5728\u8BBE\u7F6E\u4E2D\u586B\u5199\u300C${preset.label}\u300D\u7684\u63A5\u53E3\u5730\u5740`;
  if (preset.requiresKey && !config.apiKey) {
    return `\u8BF7\u5148\u5728\u8BBE\u7F6E\u4E2D\u586B\u5199\u300C${preset.label}\u300D\u7684 API Key`;
  }
  if (!config.model)
    return `\u8BF7\u5148\u5728\u8BBE\u7F6E\u4E2D\u586B\u5199\u300C${preset.label}\u300D\u4F7F\u7528\u7684\u6A21\u578B\u540D`;
  return "\u6DA6\u8272\u6A21\u578B\u914D\u7F6E\u4E0D\u5B8C\u6574\uFF0C\u8BF7\u68C0\u67E5\u63D2\u4EF6\u8BBE\u7F6E";
}
function suggestModels(settings) {
  var _a, _b, _c;
  const config = resolveLLMConfig(settings);
  const current = (_c = (_b = (_a = settings.llm.providers) == null ? void 0 : _a[config.provider]) == null ? void 0 : _b.model) == null ? void 0 : _c.trim();
  const models = current ? [current, ...getLLMPreset(config.provider).models] : [...getLLMPreset(config.provider).models];
  return models.filter((m, i) => m && models.indexOf(m) === i);
}

// src/utils/note-structure.ts
function normalizeHeadingText(text) {
  return text.replace(/[*_`~]/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim().toLowerCase();
}
function parseHeadings(lines, limit = 400) {
  const headings = [];
  let fence = null;
  for (let i = 0; i < lines.length && headings.length < limit; i++) {
    const trimmed = lines[i].trimStart();
    const mark = trimmed.match(/^(`{3,}|~{3,})/);
    if (mark) {
      const char = mark[1][0];
      if (fence === null)
        fence = char;
      else if (fence === char)
        fence = null;
      continue;
    }
    if (fence !== null)
      continue;
    if (trimmed.startsWith(">"))
      continue;
    const match = trimmed.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (match) {
      headings.push({ line: i, level: match[1].length, text: match[2] });
    }
  }
  return headings;
}
function headingPathAt(headings, line) {
  let index = -1;
  for (let i = 0; i < headings.length; i++) {
    if (headings[i].line < line)
      index = i;
    else
      break;
  }
  if (index === -1)
    return [];
  const path = [headings[index]];
  let level = headings[index].level;
  for (let i = index - 1; i >= 0 && level > 1; i--) {
    if (headings[i].level < level) {
      path.unshift(headings[i]);
      level = headings[i].level;
    }
  }
  return path;
}
function formatOutline(headings, limit = 80) {
  if (headings.length === 0)
    return "\uFF08\u8FD9\u7BC7\u7B14\u8BB0\u8FD8\u6CA1\u6709\u4EFB\u4F55\u6807\u9898\uFF09";
  const shown = headings.slice(0, limit);
  const rows = shown.map((h) => `${"  ".repeat(h.level - 1)}- ${"#".repeat(h.level)} ${h.text}`);
  if (headings.length > limit)
    rows.push("\uFF08\u540E\u9762\u7684\u6807\u9898\u5DF2\u7701\u7565\uFF09");
  return rows.join("\n");
}
function textBeforeCursor(text, limit = 500) {
  const trimmed = text.trimEnd();
  if (!trimmed)
    return "";
  return trimmed.length > limit ? "\u2026\u2026" + trimmed.slice(-limit) : trimmed;
}
function describeNoteContext(lines, cursorLine, textBefore) {
  const headings = parseHeadings(lines);
  const path = headingPathAt(headings, cursorLine);
  const rows = [
    `\u5DF2\u6709\u7684\u6807\u9898\u7ED3\u6784\uFF08\u7F29\u8FDB\u8868\u793A\u5C42\u7EA7\uFF09\uFF1A
${formatOutline(headings)}`
  ];
  if (path.length > 0) {
    const current = path[path.length - 1];
    rows.push(
      `\u5149\u6807\u5F53\u524D\u4F4D\u4E8E\u300C${pathLabel(path.map((h) => h.text))}\u300D\u8FD9\u4E00\u8282\u4E4B\u5185\uFF0C\u8FD9\u4E00\u8282\u7684\u6807\u9898\u662F ${current.level} \u7EA7`
    );
  } else {
    rows.push("\u5149\u6807\u5F53\u524D\u4E0D\u5728\u4EFB\u4F55\u6807\u9898\u4E4B\u4E0B");
  }
  const before = textBeforeCursor(textBefore);
  if (before)
    rows.push(`\u5149\u6807\u524D\u9762\u7684\u5185\u5BB9\uFF08\u53EF\u80FD\u4E0D\u5B8C\u6574\uFF09\uFF1A
${before}`);
  return rows.join("\n\n");
}
function pathLabel(path) {
  return path.join(" > ");
}
function findSection(headings, path) {
  const wanted = path.map(normalizeHeadingText).filter(Boolean);
  if (wanted.length === 0)
    return null;
  const last = wanted[wanted.length - 1];
  const ancestors = wanted.slice(0, -1);
  for (let i = 0; i < headings.length; i++) {
    if (normalizeHeadingText(headings[i].text) !== last)
      continue;
    const actual = headingPathAt(headings, headings[i].line + 1).slice(0, -1).map((h) => normalizeHeadingText(h.text));
    const expected = actual.slice(Math.max(0, actual.length - ancestors.length));
    if (ancestors.length === 0 || expected.join("\n") === ancestors.join("\n")) {
      return headings[i];
    }
  }
  return null;
}
function sectionEnd(headings, heading) {
  for (const h of headings) {
    if (h.line > heading.line && h.level <= heading.level)
      return h.line;
  }
  return Number.MAX_SAFE_INTEGER;
}
function isInsideSection(headings, heading, line) {
  return line > heading.line && line < sectionEnd(headings, heading);
}
function sectionInsertionSpot(lines, headings, heading) {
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
function sectionInsertText(polished, spot) {
  return (spot.hasContent ? "\n" : "") + polished + (spot.blankAfter ? "\n" : "\n\n");
}
var PLACEMENT_MARK = /^<!--[ \t]*under:[ \t]*(.*?)[ \t]*-->[ \t]*(?:\r?\n)?/i;
function extractPlacement(text) {
  const match = text.match(PLACEMENT_MARK);
  if (!match)
    return { text, under: null };
  const body = text.slice(match[0].length).replace(/^[ \t]*\r?\n/, "");
  const under = match[1].split(/\s*>\s*/).map((part) => part.trim()).filter(Boolean);
  return { text: body, under: under.length > 0 ? under : null };
}

// src/services/ai-service.ts
var POLISH_STYLE_OPTIONS = [
  { value: "formal", label: "\u6B63\u5F0F" },
  { value: "concise", label: "\u7B80\u6D01" },
  { value: "casual", label: "\u53E3\u8BED\u5316" },
  { value: "raw", label: "\u4EC5\u7EA0\u9519" }
];
function nextPolishStyle(style) {
  const index = POLISH_STYLE_OPTIONS.findIndex((item) => item.value === style);
  const next = (index + 1) % POLISH_STYLE_OPTIONS.length;
  return POLISH_STYLE_OPTIONS[next].value;
}
function styleInstruction(style) {
  var _a;
  const map = {
    formal: "\u8BED\u6C14\u6B63\u5F0F\u3001\u4E13\u4E1A\uFF0C\u9002\u5408\u4E66\u9762\u8868\u8FBE\u3002\u4FEE\u6B63\u8BED\u6CD5\u9519\u8BEF\uFF0C\u628A\u53E3\u8BED\u5316\u7684\u8BF4\u6CD5\u6539\u6210\u89C4\u8303\u7684\u8868\u8FBE\u3002",
    concise: "\u7B80\u6D01\u7CBE\u70BC\u3002\u5220\u9664\u91CD\u590D\u3001\u53E3\u5934\u7985\u548C\u5197\u4F59\u7684\u94FA\u57AB\uFF0C\u4F46\u4E0D\u8981\u4E22\u6389\u4EFB\u4F55\u4E00\u6761\u72EC\u7ACB\u7684\u4FE1\u606F\u3002",
    casual: "\u4FDD\u7559\u81EA\u7136\u7684\u53E3\u8BED\u98CE\u683C\uFF0C\u53EA\u9700\u8BA9\u53E5\u5B50\u901A\u987A\u6D41\u7545\uFF0C\u53BB\u6389\u53E3\u5934\u7985\u548C\u4E0D\u5FC5\u8981\u7684\u91CD\u590D\u3002",
    raw: "\u53EA\u4FEE\u6B63\u660E\u663E\u7684\u9519\u522B\u5B57\u3001\u540C\u97F3\u5B57\u9519\u8BEF\u548C\u6807\u70B9\uFF0C\u4FDD\u7559\u539F\u6709\u7684\u7528\u8BCD\u3001\u53E5\u5F0F\u548C\u6BB5\u843D\uFF0C\u4E0D\u8981\u6539\u5199\u3002"
  };
  return (_a = map[style]) != null ? _a : map.formal;
}
function buildPolishSystemPrompt(style, extraInstructions, options = {}) {
  const useMarkdown = !!options.markdown && style !== "raw";
  const useContext = useMarkdown && !!options.context;
  const isSelection = options.source === "selection";
  const emphasisRules = `- \u6807\u51FA\u91CD\u70B9\u65F6\u7528\u52A0\u7C97\u548C\u989C\u8272\u533A\u5206\u5C42\u6B21\uFF0C\u6BCF\u6BB5\u53EA\u6311\u6700\u5173\u952E\u7684\u51E0\u5904\uFF0C\u4E0D\u8981\u6574\u53E5\u3001\u6574\u6BB5\u90FD\u6807\u8BB0\uFF1A
  - \u52A0\u7C97\uFF1A\u5173\u952E\u672F\u8BED\u3001\u6838\u5FC3\u7ED3\u8BBA\u548C\u91CD\u8981\u6570\u5B57
  - \u9AD8\u4EAE ==\u6587\u5B57==\uFF1A\u6700\u9700\u8981\u8BB0\u4F4F\u7684\u90A3\u4E00\u53E5\u7ED3\u8BBA\uFF0C\u6CA1\u6709\u5C31\u4E0D\u52A0
  - \u7EA2\u8272 <span style="color:#e0403f">\u6587\u5B57</span>\uFF1A\u6613\u9519\u70B9\u3001\u6CE8\u610F\u4E8B\u9879\u548C\u9650\u5236\u6761\u4EF6\uFF08\u5FC5\u987B\u3001\u4E0D\u80FD\u3001\u6CE8\u610F\u4E4B\u7C7B\u7684\u63D0\u9192\uFF09
  - \u84DD\u8272 <span style="color:#1976d2">\u6587\u5B57</span>\uFF1A\u672F\u8BED\u548C\u5B9A\u4E49
  - \u7EFF\u8272 <span style="color:#388e3c">\u6587\u5B57</span>\uFF1A\u793A\u4F8B\u3001\u6280\u5DE7\u548C\u8865\u5145\u8BF4\u660E
  - \u4E0D\u5C5E\u4E8E\u4EE5\u4E0A\u7C7B\u578B\u7684\u5185\u5BB9\u53EA\u52A0\u7C97\uFF0C\u4E0D\u8981\u786C\u5957\u989C\u8272\uFF1B\u540C\u4E00\u6BB5\u6587\u5B57\u53EA\u7528\u4E00\u79CD\u6807\u8BB0\uFF0C\u4E0D\u8981\u53E0\u52A0\uFF1B\u989C\u8272\u6807\u8BB0\u53EA\u7528\u5728\u6B63\u6587\u6587\u5B57\u4E0A\uFF0C\u4E0D\u8981\u7528\u5728\u6807\u9898\u91CC`;
  const markdownRules = useMarkdown ? `- \u7528 Markdown \u6309\u8BED\u4E49\u6392\u7248\uFF1A\u8BB2\u4E86\u51E0\u4E2A\u4E0D\u540C\u4E3B\u9898\u65F6\uFF0C\u7ED9\u6BCF\u4E2A\u4E3B\u9898\u52A0\u5C0F\u6807\u9898\uFF1B\u5E76\u5217\u7684\u8981\u70B9\u3001\u6761\u4EF6\u5199\u6210\u65E0\u5E8F\u5217\u8868\uFF0C\u6709\u5148\u540E\u987A\u5E8F\u7684\u6B65\u9AA4\u5199\u6210\u6709\u5E8F\u5217\u8868
- \u6392\u7248\u8981\u8D34\u5408\u5185\u5BB9\uFF1A\u5185\u5BB9\u7B80\u77ED\u6216\u53EA\u8BB2\u4E00\u4EF6\u4E8B\u65F6\u4E0D\u52A0\u5C0F\u6807\u9898\uFF1B\u8FDE\u8D2F\u7684\u8BBA\u8FF0\u4FDD\u6301\u81EA\u7136\u6BB5\uFF0C\u4E0D\u8981\u628A\u6BCF\u53E5\u8BDD\u90FD\u62C6\u6210\u5217\u8868\u9879
- \u5C0F\u6807\u9898\u8981\u6982\u62EC\u8FD9\u90E8\u5206\u5728\u8BB2\u4EC0\u4E48\uFF0C\u4E0D\u8981\u7528\u300C\u7B2C\u4E00\u90E8\u5206\u300D\u8FD9\u7C7B\u6CA1\u6709\u4FE1\u606F\u7684\u6807\u9898
- ${useContext ? "\u5C0F\u6807\u9898\u7684\u5C42\u7EA7\u6309\u4E0B\u9762\u300C\u5F53\u524D\u7B14\u8BB0\u300D\u4E2D\u7684\u8BF4\u660E\u786E\u5B9A\uFF0C\u6700\u6DF1\u5230\u516D\u7EA7" : "\u5C0F\u6807\u9898\u4ECE\u4E8C\u7EA7\uFF08##\uFF09\u5F00\u59CB"}\uFF1B\u4E0D\u8981\u4F7F\u7528\u8868\u683C\u3001\u5F15\u7528\u5757\u548C\u4EE3\u7801\u5757\uFF0C\u9664\u975E\u539F\u6587\u63CF\u8FF0\u7684\u5C31\u662F\u8FD9\u4E9B\u5185\u5BB9\uFF1B\u9664\u4E86\u4E0A\u9762\u6307\u5B9A\u7684\u989C\u8272\u6807\u8BB0\uFF0C\u4E0D\u8981\u8F93\u51FA\u5176\u4ED6 HTML
${options.title ? "- \u7B2C\u4E00\u884C\u7528\u4E00\u4E2A\u4E00\u7EA7\u6807\u9898\u6982\u62EC\u6574\u6BB5\u5185\u5BB9\uFF08# \u6807\u9898\uFF09\uFF0C\u6807\u9898\u540E\u7A7A\u4E00\u884C\u518D\u5199\u6B63\u6587\n" : ""}${emphasisRules}
` : "";
  const contextRules = useContext ? `
\u5F53\u524D\u7B14\u8BB0\uFF1A
${options.context}

\u7ED3\u5408\u5F53\u524D\u7B14\u8BB0\u6392\u7248\u7684\u8981\u6C42\uFF1A
- \u5C0F\u6807\u9898\u7684\u5C42\u7EA7\u63A5\u7740\u8FD9\u6BB5\u5185\u5BB9\u6240\u5728\u4F4D\u7F6E\u7684\u5C42\u7EA7\u5F80\u4E0B\u6392\uFF1A\u6240\u5728\u4F4D\u7F6E\u7684\u6807\u9898\u662F N \u7EA7\u65F6\uFF0C\u5C0F\u6807\u9898\u4ECE N+1 \u7EA7\u5F00\u59CB\uFF1B\u5199\u4E86\u5F52\u5C5E\u6807\u8BB0\u65F6\uFF0C\u4EE5\u5F52\u5C5E\u7684\u90A3\u4E00\u8282\u4E3A\u51C6\u3002\u6240\u5728\u4F4D\u7F6E\u4E0D\u5728\u4EFB\u4F55\u6807\u9898\u4E4B\u4E0B\u65F6\uFF0C\u5C0F\u6807\u9898\u4ECE\u4E8C\u7EA7\uFF08##\uFF09\u5F00\u59CB
- \u8FD9\u6BB5\u5185\u5BB9\u660E\u663E\u5C5E\u4E8E\u7B14\u8BB0\u91CC\u5DF2\u6709\u7684\u67D0\u4E00\u8282\u65F6\uFF0C\u5728\u8F93\u51FA\u7684\u7B2C\u4E00\u884C\u5199\u4E00\u4E2A\u5F52\u5C5E\u6807\u8BB0\uFF1A<!-- under: \u6807\u9898A > \u6807\u9898B -->\u3002\u5176\u4E2D\u7684\u6807\u9898\u6309\u5C42\u7EA7\u4ECE\u5916\u5230\u5185\u9010\u5B57\u7167\u6284\u7B14\u8BB0\u91CC\u5DF2\u6709\u7684\u6807\u9898\u6587\u5B57\uFF08\u4E0D\u542B #\uFF09\uFF0C\u7528\u300C > \u300D\u5206\u9694\uFF1B\u6B63\u6587\u4ECE\u7B2C\u4E8C\u884C\u5F00\u59CB
- \u8FD9\u6BB5\u5185\u5BB9\u672C\u8EAB\u662F\u72EC\u7ACB\u7684\u4E00\u8282\uFF0C\u6216\u8005\u65E0\u6CD5\u786E\u5B9A\u5C5E\u4E8E\u54EA\u4E00\u8282\u65F6\uFF0C\u4E0D\u8981\u5199\u5F52\u5C5E\u6807\u8BB0
- \u5F52\u5C5E\u5230\u5DF2\u6709\u7684\u4E00\u8282\u65F6\uFF0C\u4E0D\u8981\u518D\u5199\u51FA\u548C\u8BE5\u8282\u6807\u9898\u542B\u4E49\u76F8\u540C\u7684\u5C0F\u6807\u9898
` : "";
  const intro = isSelection ? "\u4F60\u662F\u4E00\u4F4D\u6587\u5B57\u7F16\u8F91\u3002\u7528\u6237\u53D1\u6765\u7684\u662F\u4ECE\u7B14\u8BB0\u91CC\u9009\u4E2D\u7684\u4E00\u6BB5\u6587\u5B57\uFF0C\u8BF7\u6309\u4E0B\u9762\u7684\u8981\u6C42\u6DA6\u8272\u5E76\u6392\u7248\u3002" : "\u4F60\u662F\u4E00\u4F4D\u6587\u5B57\u6574\u7406\u7F16\u8F91\u3002\u7528\u6237\u53D1\u6765\u7684\u662F\u4E00\u6BB5\u8BED\u97F3\u8BC6\u522B\u8F6C\u5199\u51FA\u6765\u7684\u6587\u5B57\uFF0C\u8BF7\u6309\u4E0B\u9762\u7684\u8981\u6C42\u628A\u5B83\u6574\u7406\u6210\u901A\u987A\u7684\u6587\u5B57\u3002";
  const sourceRule = isSelection ? "- \u539F\u6587\u662F\u7528\u6237\u81EA\u5DF1\u5199\u4E0B\u7684\u5185\u5BB9\uFF1A\u53EA\u4FEE\u6B63\u660E\u663E\u7684\u9519\u522B\u5B57\u3001\u75C5\u53E5\u548C\u6807\u70B9\uFF0C\u4FDD\u7559\u4F5C\u8005\u7684\u7528\u8BCD\u548C\u8BED\u6C14" : "- \u539F\u6587\u662F\u8BED\u97F3\u8BC6\u522B\u7ED3\u679C\uFF0C\u53EF\u80FD\u5B58\u5728\u540C\u97F3\u5B57\u9519\u8BEF\u3001\u91CD\u590D\u548C\u7F3A\u5931\u7684\u6807\u70B9\uFF1B\u7ED3\u5408\u4E0A\u4E0B\u6587\u4FEE\u6B63\u660E\u663E\u7684\u8BC6\u522B\u9519\u8BEF\u5E76\u8865\u5168\u6807\u70B9";
  return `${intro}

\u6574\u7406\u8981\u6C42\uFF1A${styleInstruction(style)}

\u5FC5\u987B\u9075\u5B88\uFF1A
- \u4FDD\u7559\u539F\u610F\u3001\u8BF4\u8BDD\u4EBA\u7684\u89C2\u70B9\u548C\u4FE1\u606F\u7684\u5148\u540E\u987A\u5E8F\uFF1B\u4E0D\u8865\u5145\u539F\u6587\u6CA1\u6709\u7684\u5185\u5BB9\uFF0C\u4E0D\u505A\u8BC4\u4EF7
- \u4FDD\u7559\u8BF4\u8BDD\u65F6\u4F7F\u7528\u7684\u8BED\u8A00\uFF0C\u4E2D\u82F1\u6587\u6DF7\u8BF4\u7684\u90E8\u5206\u4FDD\u6301\u539F\u6837\uFF0C\u4E0D\u8981\u7FFB\u8BD1
- \u4EBA\u540D\u3001\u5730\u540D\u3001\u673A\u6784\u540D\u3001\u4E13\u6709\u540D\u8BCD\u3001\u672F\u8BED\u3001\u6570\u5B57\u3001\u65E5\u671F\u3001\u4EE3\u7801\u3001\u547D\u4EE4\u3001\u6587\u4EF6\u540D\u3001\u94FE\u63A5\u4FDD\u6301\u539F\u6837\uFF0C\u4E0D\u8981\u6362\u6210\u522B\u7684\u5199\u6CD5
${sourceRule}
${style === "raw" ? "" : "- \u5185\u5BB9\u8F83\u957F\u65F6\u6309\u8BED\u4E49\u5206\u6210\u82E5\u5E72\u6BB5\n"}${markdownRules}- \u53EA\u8F93\u51FA\u6574\u7406\u540E\u7684\u6587\u5B57\uFF1A\u4E0D\u8981\u5F00\u573A\u767D\u3001\u89E3\u91CA\u3001\u603B\u7ED3\u3001\u5907\u6CE8\uFF0C\u4E5F\u4E0D\u8981\u7ED9\u5168\u6587\u52A0\u5F15\u53F7\u6216\u4EE3\u7801\u5757${contextRules}${extraInstructions ? `

\u989D\u5916\u8981\u6C42\uFF1A${extraInstructions}` : ""}`;
}
function cleanPolishedText(raw) {
  let text = raw.trim();
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (/^<think>/i.test(text))
    return "";
  const fence = text.match(/^```[a-zA-Z]*\s*\n?([\s\S]*?)\n?```$/);
  if (fence) {
    text = fence[1].trim();
  }
  const quotePairs = [
    ["\u201C", "\u201D"],
    ['"', '"'],
    ["\u300C", "\u300D"],
    ["\u300E", "\u300F"]
  ];
  for (const [open, close] of quotePairs) {
    if (text.length >= 2 && text.startsWith(open) && text.endsWith(close)) {
      text = text.slice(1, -1).trim();
      break;
    }
  }
  return text;
}
function describeHttpError(config, status, body) {
  var _a;
  const serverMessage = (_a = body == null ? void 0 : body.error) == null ? void 0 : _a.message;
  const detail = serverMessage ? `\uFF1A${serverMessage}` : "";
  if (status === 401 || status === 403) {
    return `${config.label} \u7684 API Key \u65E0\u6548\u6216\u6CA1\u6709\u6743\u9650 (${status})`;
  }
  if (status === 404) {
    return `${config.label} \u63A5\u53E3\u5730\u5740\u6216\u6A21\u578B\u540D\u4E0D\u6B63\u786E\uFF0C\u8BF7\u68C0\u67E5\u300C${config.model}\u300D\u662F\u5426\u53EF\u7528 (${status})${detail}`;
  }
  if (status === 429) {
    return `${config.label} \u8BF7\u6C42\u8FC7\u4E8E\u9891\u7E41\u6216\u989D\u5EA6\u4E0D\u8DB3 (${status})${detail}`;
  }
  if (status >= 500) {
    return `${config.label} \u670D\u52A1\u6682\u65F6\u4E0D\u53EF\u7528 (${status})`;
  }
  return `${config.label} API \u9519\u8BEF (${status})${detail}`;
}
async function chat(config, messages, maxTokens) {
  var _a, _b, _c, _d, _e;
  const headers = {};
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }
  let response;
  try {
    response = await (0, import_obsidian4.requestUrl)({
      url: `${config.baseUrl}/chat/completions`,
      method: "POST",
      contentType: "application/json",
      body: JSON.stringify({
        model: config.model,
        messages,
        temperature: 0.5,
        max_tokens: maxTokens
      }),
      headers
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`${config.label} \u8BF7\u6C42\u5931\u8D25: ${msg}`);
  }
  if (response.status !== 200) {
    throw new Error(describeHttpError(config, response.status, response.json));
  }
  const choice = (_b = (_a = response.json) == null ? void 0 : _a.choices) == null ? void 0 : _b[0];
  return {
    content: ((_d = (_c = choice == null ? void 0 : choice.message) == null ? void 0 : _c.content) != null ? _d : "").trim(),
    finishReason: (_e = choice == null ? void 0 : choice.finish_reason) != null ? _e : "",
    hasChoice: !!choice
  };
}
function describeEmptyReply(reply) {
  if (reply.finishReason === "length") {
    return "\u6A21\u578B\u628A\u8F93\u51FA\u957F\u5EA6\u5168\u7528\u5728\u4E86\u601D\u8003\u8FC7\u7A0B\u4E0A\uFF0C\u6CA1\u6709\u4EA7\u51FA\u6B63\u6587\u3002\u8BF7\u8C03\u9AD8\u300C\u8F93\u51FA\u957F\u5EA6\u4E0A\u9650\u300D\uFF0C\u6216\u6362\u4E00\u4E2A\u975E\u63A8\u7406\u6A21\u578B";
  }
  return "\u6A21\u578B\u6CA1\u6709\u8FD4\u56DE\u4EFB\u4F55\u6587\u5B57\uFF0C\u8BF7\u91CD\u8BD5\u6216\u66F4\u6362\u6A21\u578B";
}
async function polishText(settings, text, style = "formal", extraInstructions, options = {}) {
  if (!isLLMConfigReady(settings)) {
    throw new Error(getLLMConfigHint(settings));
  }
  const config = resolveLLMConfig(settings);
  const reply = await chat(
    config,
    [
      {
        role: "system",
        content: buildPolishSystemPrompt(style, extraInstructions, options)
      },
      { role: "user", content: text }
    ],
    settings.llm.maxTokens
  );
  const placement = extractPlacement(cleanPolishedText(reply.content));
  if (!placement.text) {
    throw new Error(describeEmptyReply(reply));
  }
  return {
    original: text,
    polished: placement.text,
    under: placement.under,
    truncated: reply.finishReason === "length"
  };
}
async function testLLMConnection(settings) {
  if (!isLLMConfigReady(settings)) {
    return { ok: false, message: getLLMConfigHint(settings) };
  }
  const config = resolveLLMConfig(settings);
  const target = `${config.label} / ${config.model}`;
  try {
    const reply = await chat(
      config,
      [{ role: "user", content: "\u8BF7\u53EA\u56DE\u590D\uFF1AOK" }],
      256
    );
    if (reply.hasChoice) {
      return { ok: true, message: `${target} \u8FDE\u63A5\u6B63\u5E38 \u2705` };
    }
    return { ok: false, message: `${target} \u5DF2\u8FDE\u63A5\uFF0C\u4F46\u6CA1\u6709\u8FD4\u56DE\u56DE\u590D` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}
async function fetchModelList(settings) {
  var _a, _b;
  const config = resolveLLMConfig(settings);
  if (!config.baseUrl) {
    throw new Error("\u8BF7\u5148\u586B\u5199\u63A5\u53E3\u5730\u5740");
  }
  const headers = {};
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }
  let response;
  try {
    response = await (0, import_obsidian4.requestUrl)({
      url: `${config.baseUrl}/models`,
      method: "GET",
      headers
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`${config.label} \u8BF7\u6C42\u5931\u8D25: ${msg}`);
  }
  if (response.status !== 200) {
    throw new Error(describeHttpError(config, response.status, response.json));
  }
  const list = (_b = (_a = response.json) == null ? void 0 : _a.data) != null ? _b : [];
  const models = list.map((item) => {
    var _a2;
    return ((_a2 = item == null ? void 0 : item.id) != null ? _a2 : "").trim();
  }).filter((id) => !!id);
  if (models.length === 0) {
    throw new Error(`${config.label} \u6CA1\u6709\u8FD4\u56DE\u4EFB\u4F55\u6A21\u578B\uFF0C\u8BF7\u624B\u52A8\u586B\u5199\u6A21\u578B\u540D`);
  }
  return models.sort();
}

// src/utils/voice-notes.ts
var import_obsidian5 = require("obsidian");
var AUDIO_EXTENSIONS = ["webm", "mp4", "ogg", "wav", "aac", "mp3"];
var pad = (n) => n.toString().padStart(2, "0");
function resolveFolder(setting) {
  const normalized = normalizeFolder(setting);
  return normalized === "." ? "" : normalized;
}
function normalizeFolder(setting) {
  const trimmed = (setting != null ? setting : "").trim();
  if (!trimmed)
    return "";
  return (0, import_obsidian5.normalizePath)(trimmed).replace(/^\/+|\/+$/g, "");
}
function dateFolder(root, fileDate) {
  return root ? `${root}/${fileDate}` : fileDate;
}
function noteNumber(fileName) {
  const match = fileName.match(/-(\d+)\.md$/);
  return match ? parseInt(match[1], 10) : Number.MAX_SAFE_INTEGER;
}
function listVoiceNotes(vault, noteDir, fileDate) {
  const folder = vault.getAbstractFileByPath(noteDir);
  if (!(folder instanceof import_obsidian5.TFolder))
    return [];
  const pattern = new RegExp(`^${fileDate}-(\\d+)\\.md$`);
  return folder.children.filter(
    (child) => child instanceof import_obsidian5.TFile && pattern.test(child.name)
  ).sort((a, b) => noteNumber(a.name) - noteNumber(b.name));
}
function isFree(vault, path, ownPath) {
  const existing = vault.getAbstractFileByPath(path);
  return !existing || existing.path === ownPath;
}
async function renumberVoiceNotes(vault, noteDir, audioDir, fileDate) {
  const notes = listVoiceNotes(vault, noteDir, fileDate);
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i];
    const oldNumber = noteNumber(note.name);
    const newNumber = i + 1;
    if (oldNumber === newNumber)
      continue;
    const newNotePath = `${noteDir}/${fileDate}-${pad(newNumber)}.md`;
    if (!isFree(vault, newNotePath, note.path))
      break;
    await vault.rename(note, newNotePath);
    for (const ext of AUDIO_EXTENSIONS) {
      const audio = vault.getAbstractFileByPath(
        `${audioDir}/${fileDate}-${pad(oldNumber)}.${ext}`
      );
      if (!(audio instanceof import_obsidian5.TFile))
        continue;
      const newAudioPath = `${audioDir}/${fileDate}-${pad(newNumber)}.${ext}`;
      if (isFree(vault, newAudioPath, audio.path)) {
        await vault.rename(audio, newAudioPath);
      }
      break;
    }
  }
}
function findFreeBaseName(vault, noteDir, audioDir, fileDate, start) {
  for (let n = Math.max(1, start); n < Math.max(1, start) + 1e4; n++) {
    const base = `${fileDate}-${pad(n)}`;
    const noteTaken = vault.getAbstractFileByPath(`${noteDir}/${base}.md`);
    const audioTaken = AUDIO_EXTENSIONS.some(
      (ext) => vault.getAbstractFileByPath(`${audioDir}/${base}.${ext}`)
    );
    if (!noteTaken && !audioTaken)
      return base;
  }
  throw new Error("\u65E0\u6CD5\u627E\u5230\u53EF\u7528\u7684\u6587\u4EF6\u540D");
}
async function ensureFolder(vault, path) {
  if (vault.getAbstractFileByPath(path) instanceof import_obsidian5.TFolder)
    return;
  await vault.createFolder(path);
}

// src/utils/selection-polish.ts
var import_obsidian6 = require("obsidian");
async function polishSelection(plugin) {
  const view = plugin.app.workspace.getActiveViewOfType(import_obsidian6.MarkdownView);
  if (!view) {
    new import_obsidian6.Notice("\u8BF7\u5148\u5728\u7B14\u8BB0\u4E2D\u9009\u4E2D\u8981\u6DA6\u8272\u7684\u6587\u5B57");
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
    new import_obsidian6.Notice("\u8BF7\u5148\u9009\u4E2D\u8981\u6DA6\u8272\u7684\u6587\u5B57");
    return false;
  }
  const lines = editor.getValue().split("\n");
  const before = lines.slice(0, range.from.line).join("\n") + (range.from.line > 0 ? "\n" : "");
  const context = plugin.settings.noteContext ? describeNoteContext(lines, range.from.line, before) : null;
  new import_obsidian6.Notice("\u23F3 \u6B63\u5728\u6DA6\u8272\u9009\u4E2D\u7684\u6587\u5B57...");
  try {
    const result = await polishText(
      plugin.settings,
      text,
      plugin.settings.polishStyle,
      plugin.settings.customPrompt || void 0,
      { markdown: true, context: context != null ? context : void 0, source: "selection" }
    );
    if (editor.getRange(range.from, range.to) !== text) {
      await copyToClipboard(result.polished);
      new import_obsidian6.Notice("\u9009\u4E2D\u7684\u6587\u5B57\u5728\u6DA6\u8272\u671F\u95F4\u88AB\u6539\u52A8\uFF0C\u6DA6\u8272\u7ED3\u679C\u5DF2\u590D\u5236\u5230\u526A\u8D34\u677F", 5e3);
      return true;
    }
    editor.replaceRange(result.polished, range.from, range.to);
    if (result.truncated) {
      new import_obsidian6.Notice(
        "\u26A0\uFE0F \u6DA6\u8272\u7ED3\u679C\u8FBE\u5230\u8F93\u51FA\u957F\u5EA6\u4E0A\u9650\uFF0C\u53EF\u80FD\u4E0D\u5B8C\u6574\uFF0C\u53EF\u5728\u8BBE\u7F6E\u4E2D\u8C03\u9AD8\u300C\u8F93\u51FA\u957F\u5EA6\u4E0A\u9650\u300D",
        6e3
      );
    } else {
      new import_obsidian6.Notice("\u2705 \u5DF2\u6DA6\u8272\u5E76\u6392\u7248\u9009\u4E2D\u7684\u6587\u5B57");
    }
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.error("\u6DA6\u8272\u9009\u4E2D\u7684\u6587\u5B57\u5931\u8D25:", reason);
    new import_obsidian6.Notice(`\u6DA6\u8272\u672A\u5B8C\u6210\uFF0C\u5DF2\u4FDD\u7559\u539F\u6587\uFF1A${reason}`, 6e3);
  }
  return true;
}
function wholeLineRange(from, to, getLine) {
  const endsInsideLine = to.ch > 0;
  return {
    from: { line: from.line, ch: 0 },
    to: endsInsideLine ? { line: to.line, ch: getLine(to.line).length } : { line: to.line, ch: 0 }
  };
}
async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
  }
}

// src/ui/floating-recorder.ts
var DRAG_THRESHOLD = 4;
var SCREEN_MARGIN = 8;
var _FloatingRecorder = class _FloatingRecorder {
  constructor(plugin) {
    this.state = "idle";
    this.rawText = "";
    this.polishedText = "";
    /** 用户录音前光标所在的元素（录音按钮不抢焦点） */
    this.savedTarget = null;
    /** 这次录音的文字是否会写进 Markdown 环境（笔记或 Obsidian 编辑器），决定润色时要不要排版 */
    this.polishMarkdown = false;
    /** 插入前记下的笔记标题结构和光标位置，润色时交给模型 */
    this.noteContext = null;
    /** 录音数据（笔记模式需要存到 vault） */
    this.lastAudioBlob = null;
    /** 笔记模式刚创建的笔记，后台润色完成后把正文替换进去 */
    this.createdNote = null;
    /** 插入原文时记录的位置（给后台润色替换用） */
    this.insertedStart = null;
    this.insertedEnd = null;
    /** 实际插入的完整文字（可能比识别原文多出前后的换行） */
    this.insertedRaw = "";
    // 拖动
    this.isDragging = false;
    /** 这次按下是否真的移动过（超过阈值） */
    this.dragMoved = false;
    this.dragStartX = 0;
    this.dragStartY = 0;
    this.panelStartX = 0;
    this.panelStartY = 0;
    this.panelWidth = 0;
    this.panelHeight = 0;
    // 计时
    this.durationTimer = null;
    this.recordStartTime = 0;
    /** 焦点变化监听器；保存引用，插件卸载时才能正确移除 */
    this.boundFocusIn = (e) => {
      if (!this.panelEl.contains(e.target)) {
        this.savedTarget = e.target;
      }
    };
    /** 前后台切换处理器 */
    this.onVisibilityChange = () => {
      if (document.visibilityState === "hidden" && this.state === "recording") {
      } else if (document.visibilityState === "visible" && this.state === "recording") {
        this.recoverRecording();
      }
    };
    this.plugin = plugin;
    this.recorder = new AudioRecorder();
    this.sttProvider = createSTTProvider(plugin.settings);
    this.mode = plugin.settings.recorderMode === "note" ? "note" : "insert";
    this.boundDragMove = (e) => this.onDragMove(e);
    this.boundDragEnd = () => this.onDragEnd();
    this.createPanel();
    this.updateModeButton();
    document.addEventListener("focusin", this.boundFocusIn);
  }
  // ── 面板创建 ────────────────────────────────
  /** 建一个带图标和文字的按钮 */
  createToolButton(cls, icon, label, onClick) {
    const button = document.createElement("button");
    button.className = `vd-tool ${cls}`;
    button.setAttribute("type", "button");
    button.setAttribute("aria-label", label);
    button.title = label;
    const iconEl = document.createElement("span");
    iconEl.className = "vd-tool-icon";
    (0, import_obsidian7.setIcon)(iconEl, icon);
    button.appendChild(iconEl);
    const labelEl = document.createElement("span");
    labelEl.className = "vd-tool-text";
    labelEl.textContent = label;
    button.appendChild(labelEl);
    button.addEventListener("click", onClick);
    return { button, iconEl, labelEl };
  }
  createPanel() {
    this.panelEl = document.createElement("div");
    this.panelEl.className = "vd-floating-panel";
    this.panelEl.setAttribute("role", "toolbar");
    this.panelEl.setAttribute("aria-label", "VoxDraft \u8BED\u97F3\u5F55\u97F3\u6761");
    const row = document.createElement("div");
    row.className = "vd-floating-row";
    this.micBtn = document.createElement("button");
    this.micBtn.className = "vd-record";
    this.micBtn.setAttribute("type", "button");
    this.micBtn.setAttribute("aria-label", "\u5F00\u59CB\u5F55\u97F3");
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
    const mode = this.createToolButton(
      "vd-mode",
      "pencil",
      "",
      () => this.toggleMode()
    );
    this.modeBtn = mode.button;
    this.modeIconEl = mode.iconEl;
    this.modeLabelEl = mode.labelEl;
    row.appendChild(this.modeBtn);
    const style = this.createToolButton(
      "vd-style",
      "",
      "",
      () => this.cyclePolishStyle()
    );
    this.styleBtn = style.button;
    style.iconEl.remove();
    row.appendChild(this.styleBtn);
    const polish = this.createToolButton(
      "vd-polish",
      "sparkles",
      "\u6DA6\u8272\u9009\u4E2D",
      () => {
        void polishSelection(this.plugin);
      }
    );
    polish.button.setAttribute(
      "aria-label",
      "\u6DA6\u8272\u5E76\u6392\u7248\u9009\u4E2D\u7684\u6587\u5B57\uFF08\u5148\u5728\u7B14\u8BB0\u91CC\u9009\u4E2D\u4E00\u6BB5\uFF09"
    );
    polish.button.title = "\u6DA6\u8272\u5E76\u6392\u7248\u9009\u4E2D\u7684\u6587\u5B57\uFF08\u5148\u5728\u7B14\u8BB0\u91CC\u9009\u4E2D\u4E00\u6BB5\uFF09";
    row.appendChild(polish.button);
    const close = this.createToolButton(
      "vd-close",
      "x",
      "",
      () => this.close()
    );
    close.button.setAttribute("aria-label", "\u5173\u95ED\u5F55\u97F3\u6761");
    close.button.title = "\u5173\u95ED";
    row.appendChild(close.button);
    this.panelEl.appendChild(row);
    this.statusEl = document.createElement("div");
    this.statusEl.className = "vd-floating-hint";
    this.panelEl.appendChild(this.statusEl);
    this.panelEl.addEventListener("mousedown", (e) => this.onDragStart(e));
    this.panelEl.addEventListener("touchstart", (e) => this.onDragStart(e), { passive: false });
    document.addEventListener("mousemove", this.boundDragMove);
    document.addEventListener("touchmove", this.boundDragMove, { passive: false });
    document.addEventListener("mouseup", this.boundDragEnd);
    document.addEventListener("touchend", this.boundDragEnd);
    this.restorePosition();
    this.updateModeButton();
    this.updateStyleButton();
    this.setMicLook("idle");
    document.body.appendChild(this.panelEl);
  }
  // ── 显示 / 关闭 ─────────────────────────────
  open() {
    if (!this.panelEl.hasClass("is-open")) {
      this.rememberFocus(document.activeElement);
      this.resetAll();
    }
    this.bringIntoView();
    this.panelEl.addClass("is-open");
  }
  close() {
    if (this.state === "recording") {
      new import_obsidian7.Notice("\u5DF2\u53D6\u6D88\u5F55\u97F3");
    }
    if (this.state === "starting" || this.state === "recording") {
      this.resetAll();
    } else {
      this.cleanup();
      this.plugin.setStatusBar("\u{1F399} \u5F85\u547D", false);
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
  cleanup() {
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
  rememberFocus(target) {
    if (target && isTextEntry(target)) {
      this.savedTarget = target;
      return;
    }
    if (!this.savedTarget || !isTextEntry(this.savedTarget)) {
      this.savedTarget = target;
    }
  }
  // ── 状态机 ─────────────────────────────────
  async handleMicClick() {
    switch (this.state) {
      case "idle":
        if (this.mode === "insert") {
          const target = this.savedTarget;
          if (!target || !this.isValidTarget(target)) {
            new import_obsidian7.Notice("\u8BF7\u5148\u628A\u5149\u6807\u653E\u5230\u8981\u8F93\u5165\u6587\u5B57\u7684\u4F4D\u7F6E\uFF0C\u518D\u70B9\u51FB\u5F55\u97F3");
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
  isValidTarget(target) {
    if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") {
      return true;
    }
    if (target.isContentEditable) {
      return true;
    }
    const view = this.plugin.app.workspace.getActiveViewOfType(import_obsidian7.MarkdownView);
    if (view) {
      return true;
    }
    return false;
  }
  /** 恢复被后台打断的录音 */
  async recoverRecording() {
    try {
      await this.recorder.recover();
      new import_obsidian7.Notice("\u{1F501} \u5F55\u97F3\u5DF2\u6062\u590D");
    } catch (e) {
      new import_obsidian7.Notice("\u26A0\uFE0F \u5F55\u97F3\u672A\u80FD\u6062\u590D\uFF0C\u8BF7\u70B9\u505C\u6B62\u91CD\u65B0\u5F55\u5236");
      this.setMicLook("interrupted");
      this.statusEl.textContent = "\u5F55\u97F3\u5DF2\u4E2D\u65AD\uFF0C\u70B9\u300C\u7ED3\u675F\u300D\u628A\u5DF2\u5F55\u4E0B\u7684\u90E8\u5206\u8F6C\u6210\u6587\u5B57";
    }
  }
  async startRecording() {
    if (!this.checkConfig())
      return;
    if (this.recorder.state !== "inactive") {
      this.recorder.cancel();
    }
    this.state = "starting";
    this.setMicLook("busy");
    this.micBtn.setAttribute("aria-label", "\u6B63\u5728\u6253\u5F00\u9EA6\u514B\u98CE");
    this.statusEl.textContent = "\u6B63\u5728\u6253\u5F00\u9EA6\u514B\u98CE\u2026";
    try {
      await this.recorder.start();
    } catch (err) {
      new import_obsidian7.Notice(`\u65E0\u6CD5\u542F\u52A8\u9EA6\u514B\u98CE: ${err instanceof Error ? err.message : err}`);
      this.resetAll();
      return;
    }
    if (this.state !== "starting") {
      this.recorder.cancel();
      return;
    }
    this.state = "recording";
    this.recordStartTime = Date.now();
    this.setMicLook("recording");
    this.micBtn.setAttribute("aria-label", "\u505C\u6B62\u5F55\u97F3");
    this.statusEl.textContent = "\u6B63\u5728\u5F55\u97F3\uFF0C\u518D\u70B9\u4E00\u6B21\u7ED3\u675F";
    this.plugin.setStatusBar("\u{1F399} \u5F55\u97F3\u4E2D...", true);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    this.startDurationTimer();
  }
  async stopRecording() {
    this.state = "stt";
    this.setMicLook("busy");
    this.micBtn.disabled = true;
    this.micBtn.setAttribute("aria-label", "\u6B63\u5728\u8BC6\u522B");
    this.statusEl.textContent = "\u6B63\u5728\u628A\u5F55\u97F3\u8F6C\u6210\u6587\u5B57\u2026";
    this.cleanupDurationTimer();
    let audioData;
    try {
      audioData = await this.recorder.stop();
    } catch (err) {
      new import_obsidian7.Notice(`\u5F55\u97F3\u5931\u8D25: ${err}`);
      this.resetAll();
      return;
    }
    if (audioData.durationSeconds < 0.5) {
      new import_obsidian7.Notice("\u5F55\u97F3\u592A\u77ED\uFF0C\u8BF7\u91CD\u65B0\u5F55\u5236");
      this.resetAll();
      return;
    }
    this.lastAudioBlob = audioData.blob;
    await this.doSTT(audioData);
  }
  // ── 语音转文字 ─────────────────────────────
  async doSTT(audioData) {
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
      new import_obsidian7.Notice(`\u8BED\u97F3\u8BC6\u522B\u670D\u52A1\u521D\u59CB\u5316\u5931\u8D25: ${err}`);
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
        new import_obsidian7.Notice("\u672A\u80FD\u8BC6\u522B\u51FA\u6587\u5B57\uFF0C\u8BF7\u91CD\u8BD5");
        this.resetAll();
        return;
      }
      await this.insertRawText();
      this.close();
      this.backgroundPolish();
    } catch (err) {
      new import_obsidian7.Notice(`\u8BED\u97F3\u8BC6\u522B\u5931\u8D25: ${err}`);
      this.resetAll();
    }
  }
  /** 插入原文（不等待润色）；同时记下这次的文字会不会进入 Markdown 环境 */
  async insertRawText() {
    const text = this.rawText || this.polishedText;
    if (!text)
      return;
    this.polishMarkdown = this.writesIntoMarkdown();
    this.captureNoteContext();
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
  writesIntoMarkdown() {
    if (!this.plugin.settings.markdownFormat)
      return false;
    if (this.mode === "note")
      return true;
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
  captureNoteContext() {
    var _a;
    this.noteContext = null;
    if (!this.plugin.settings.noteContext || !this.polishMarkdown || this.mode !== "insert") {
      return;
    }
    const view = this.plugin.app.workspace.getActiveViewOfType(import_obsidian7.MarkdownView);
    const target = this.savedTarget;
    if (!view || !target || target.tagName === "INPUT" || target.tagName === "TEXTAREA") {
      return;
    }
    const editor = view.editor;
    const cursor = editor.getCursor("from");
    const lines = editor.getValue().split("\n");
    const before = lines.slice(0, cursor.line).join("\n") + (cursor.line > 0 ? "\n" : "") + ((_a = lines[cursor.line]) != null ? _a : "").slice(0, cursor.ch);
    this.noteContext = describeNoteContext(lines, cursor.line, before);
  }
  /**
   * 把刚插入的原文挪到模型指定的章节末尾
   *
   * 返回归入的章节名称；以下情况不挪动、保持原位并返回 null：
   * 笔记里找不到这一节、用户已经改过原文、光标本来就在这一节里。
   */
  moveIntoSection(editor, insertion, under, polished) {
    const lines = editor.getValue().split("\n");
    const headings = parseHeadings(lines);
    const target = findSection(headings, under);
    if (!target)
      return null;
    editor.setSelection(insertion.start, insertion.end);
    if (editor.getSelection() !== insertion.text)
      return null;
    if (isInsideSection(headings, target, insertion.start.line))
      return null;
    editor.replaceRange("", insertion.start, insertion.end);
    const movedLines = editor.getValue().split("\n");
    const movedHeadings = parseHeadings(movedLines);
    const movedTarget = findSection(movedHeadings, under);
    if (!movedTarget) {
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
  async backgroundPolish() {
    const rawText = this.rawText;
    const noteFile = this.createdNote;
    const markdown = this.polishMarkdown;
    const needTitle = !!noteFile;
    const context = this.noteContext;
    const insertion = this.insertedStart && this.insertedEnd ? { start: this.insertedStart, end: this.insertedEnd, text: this.insertedRaw || rawText } : null;
    this.state = "polishing";
    this.plugin.setStatusBar("\u2728 \u6DA6\u8272\u4E2D...", false);
    new import_obsidian7.Notice("\u23F3 \u6DA6\u8272\u4E2D...");
    try {
      await this.polishAndWrite(rawText, noteFile, insertion, markdown, needTitle, context);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      console.error("\u6DA6\u8272\u5931\u8D25:", reason);
      new import_obsidian7.Notice(`\u6DA6\u8272\u672A\u5B8C\u6210\uFF0C\u5DF2\u4FDD\u7559\u8BC6\u522B\u539F\u6587\uFF1A${reason}`, 6e3);
    } finally {
      const now = this.state;
      if (now !== "recording" && now !== "starting") {
        this.plugin.setStatusBar("\u{1F399} \u5F85\u547D", false);
      }
    }
  }
  /** 请求润色并把结果写回笔记或编辑器 */
  async polishAndWrite(rawText, noteFile, insertion, markdown, needTitle, context) {
    {
      const result = await polishText(
        this.plugin.settings,
        rawText,
        this.plugin.settings.polishStyle,
        this.plugin.settings.customPrompt || void 0,
        { markdown, title: needTitle, context: context != null ? context : void 0 }
      );
      if (!result.polished || result.polished === rawText) {
        new import_obsidian7.Notice("\u6587\u5B57\u5DF2\u7ECF\u5F88\u901A\u987A\uFF0C\u4FDD\u7559\u4E86\u539F\u6587");
        return;
      }
      if (result.truncated) {
        new import_obsidian7.Notice(
          "\u26A0\uFE0F \u6DA6\u8272\u7ED3\u679C\u8FBE\u5230\u8F93\u51FA\u957F\u5EA6\u4E0A\u9650\uFF0C\u53EF\u80FD\u4E0D\u5B8C\u6574\uFF0C\u53EF\u5728\u8BBE\u7F6E\u4E2D\u8C03\u9AD8\u300C\u8F93\u51FA\u957F\u5EA6\u4E0A\u9650\u300D"
        );
      }
      if (noteFile) {
        await this.replaceTextInNote(noteFile, rawText, result.polished);
        return;
      }
      const view = this.plugin.app.workspace.getActiveViewOfType(import_obsidian7.MarkdownView);
      if (view) {
        const editor = view.editor;
        if (result.under && insertion) {
          const placed = this.moveIntoSection(
            editor,
            insertion,
            result.under,
            result.polished
          );
          if (placed) {
            new import_obsidian7.Notice(`\u2705 \u6DA6\u8272\u5DF2\u5B8C\u6210\uFF0C\u5DF2\u5F52\u5165\u300C${placed}\u300D`, 4e3);
            return;
          }
        }
        if (insertion) {
          const at = insertion.text.lastIndexOf(rawText);
          editor.setSelection(insertion.start, insertion.end);
          if (at !== -1 && editor.getSelection() === insertion.text) {
            editor.replaceSelection(
              insertion.text.slice(0, at) + result.polished + insertion.text.slice(at + rawText.length)
            );
            new import_obsidian7.Notice("\u2705 \u6DA6\u8272\u5DF2\u5B8C\u6210");
            return;
          }
        }
        const content = editor.getValue();
        const index = content.lastIndexOf(rawText);
        if (index !== -1) {
          const from = editor.offsetToPos(index);
          const to = editor.offsetToPos(index + rawText.length);
          editor.replaceRange(result.polished, from, to);
          new import_obsidian7.Notice("\u2705 \u6DA6\u8272\u5DF2\u5B8C\u6210");
          return;
        }
      }
      await this.copyPolishedToClipboard(result.polished);
    }
  }
  /** 把笔记里的原文替换为润色结果；笔记里找不到原文时退回到剪贴板 */
  async replaceTextInNote(file, rawText, polished) {
    let replaced = false;
    try {
      await this.plugin.app.vault.process(file, (data) => {
        const index = data.lastIndexOf(rawText);
        if (index === -1)
          return data;
        replaced = true;
        return data.slice(0, index) + polished + data.slice(index + rawText.length);
      });
    } catch (err) {
      console.error("\u5199\u5165\u6DA6\u8272\u7ED3\u679C\u5931\u8D25:", err);
    }
    if (replaced) {
      new import_obsidian7.Notice("\u2705 \u6DA6\u8272\u5DF2\u5B8C\u6210");
      return;
    }
    await this.copyPolishedToClipboard(polished);
  }
  /** 无法直接替换时，把润色结果放进剪贴板，由用户决定贴到哪里 */
  async copyPolishedToClipboard(polished) {
    try {
      await navigator.clipboard.writeText(polished);
      new import_obsidian7.Notice("\u2705 \u6DA6\u8272\u5B8C\u6210\uFF1A\u539F\u6587\u672A\u88AB\u6539\u52A8\uFF0C\u7ED3\u679C\u5DF2\u590D\u5236\u5230\u526A\u8D34\u677F");
    } catch (e) {
      new import_obsidian7.Notice("\u2705 \u6DA6\u8272\u5B8C\u6210\uFF1A\u539F\u6587\u672A\u88AB\u6539\u52A8\uFF0C\u7ED3\u679C\u5982\u4E0B\n" + polished.slice(0, 100));
    }
  }
  // ── 插入到光标位置 ──────────────────────────
  /** 插入模式：文字放到光标位置 */
  async insertTextAtCursor(text) {
    var _a, _b;
    const target = this.savedTarget;
    if (!target) {
      new import_obsidian7.Notice("\u274C \u672A\u68C0\u6D4B\u5230\u5149\u6807\u4F4D\u7F6E\uFF0C\u8BF7\u5148\u70B9\u51FB\u8981\u8F93\u5165\u6587\u5B57\u7684\u5730\u65B9");
      this.close();
      return;
    }
    if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") {
      const input = target;
      const start = (_a = input.selectionStart) != null ? _a : input.value.length;
      const end = (_b = input.selectionEnd) != null ? _b : input.value.length;
      input.value = input.value.substring(0, start) + text + input.value.substring(end);
      const newPos = start + text.length;
      input.selectionStart = newPos;
      input.selectionEnd = newPos;
      this.close();
      return;
    }
    const view = this.plugin.app.workspace.getActiveViewOfType(import_obsidian7.MarkdownView);
    const inMarkdownView = !!view && (this.isInsideView(view, target) || !isTextEntry(target));
    if (target.isContentEditable && !inMarkdownView) {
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
    if (inMarkdownView) {
      const editor = view.editor;
      const cursor = editor.getCursor();
      const prefix = cursor.ch > 0 ? "\n\n" : "";
      const suffix = editor.getLine(cursor.line).length > cursor.ch ? "\n" : "";
      const inserted = prefix + text + suffix;
      editor.replaceSelection(inserted);
      this.insertedStart = { ...cursor };
      this.insertedEnd = { ...editor.getCursor() };
      this.insertedRaw = inserted;
      this.close();
      return;
    }
    new import_obsidian7.Notice("\u274C \u627E\u4E0D\u5230\u53EF\u63D2\u5165\u7684\u4F4D\u7F6E\uFF0C\u8BF7\u628A\u5149\u6807\u653E\u5728\u8F93\u5165\u6846\u4E2D\u518D\u8BD5");
    this.close();
  }
  /** 目标元素是否在当前这篇笔记的界面里 */
  isInsideView(view, target) {
    try {
      return !!view.containerEl && view.containerEl.contains(target);
    } catch (e) {
      return false;
    }
  }
  /** 笔记模式：创建新笔记（含润色文字 + 录音音频），不会删除任何已有文件 */
  async createNoteWithAudio(text) {
    const ts = /* @__PURE__ */ new Date();
    const pad2 = (n) => n.toString().padStart(2, "0");
    const fileDate = `${ts.getFullYear()}-${pad2(ts.getMonth() + 1)}-${pad2(ts.getDate())}`;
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
      await renumberVoiceNotes(vault, noteDir, audioDir, fileDate);
      const todayNotes = listVoiceNotes(vault, noteDir, fileDate);
      const baseName = findFreeBaseName(
        vault,
        noteDir,
        audioDir,
        fileDate,
        todayNotes.length + 1
      );
      let audioEmbed = "";
      if (this.lastAudioBlob) {
        const ext = this.getAudioExtension(this.lastAudioBlob.type);
        const audioPath = `${audioDir}/${baseName}.${ext}`;
        await ensureFolder(vault, audioDir);
        const buffer = await this.lastAudioBlob.arrayBuffer();
        await vault.createBinary(audioPath, buffer);
        audioEmbed = `
![[${audioPath}]]`;
      }
      const notePath = `${noteDir}/${baseName}.md`;
      await ensureFolder(vault, noteDir);
      const noteContent = `#voice/${fileDate}${audioEmbed}

${text}
`;
      const noteFile = await vault.create(notePath, noteContent);
      this.createdNote = noteFile;
      const leaf = this.plugin.app.workspace.getLeaf(false);
      await leaf.openFile(noteFile);
      new import_obsidian7.Notice(`\u2705 \u5DF2\u521B\u5EFA\u8BED\u97F3\u7B14\u8BB0`);
    } catch (err) {
      new import_obsidian7.Notice(`\u274C \u521B\u5EFA\u7B14\u8BB0\u5931\u8D25: ${err}`);
    }
    this.close();
  }
  /** 从 MIME 类型推断音频文件扩展名 */
  getAudioExtension(mimeType) {
    const mime = mimeType.toLowerCase();
    if (mime.includes("mp4") || mime.includes("m4a"))
      return "mp4";
    if (mime.includes("ogg"))
      return "ogg";
    if (mime.includes("wav"))
      return "wav";
    if (mime.includes("aac"))
      return "aac";
    if (mime.includes("mp3"))
      return "mp3";
    return "webm";
  }
  /** 切换模式，并记住选择 */
  toggleMode() {
    this.setMode(this.mode === "insert" ? "note" : "insert");
    void this.plugin.saveSettings();
  }
  setMode(mode) {
    this.mode = mode;
    this.plugin.settings.recorderMode = mode;
    this.updateModeButton();
    if (this.state === "idle") {
      this.statusEl.textContent = this.idleStatusText();
    }
  }
  /** 让模式按钮显示当前模式 */
  updateModeButton() {
    if (this.mode === "note") {
      (0, import_obsidian7.setIcon)(this.modeIconEl, "file-text");
      this.modeLabelEl.textContent = "\u7B14\u8BB0";
      this.modeBtn.title = "\u7B14\u8BB0\u6A21\u5F0F\uFF1A\u65B0\u5EFA .md \u7B14\u8BB0\u5E76\u4FDD\u5B58\u5F55\u97F3\uFF08\u70B9\u51FB\u5207\u6362\u4E3A\u63D2\u5165\u6A21\u5F0F\uFF09";
      this.modeBtn.setAttribute("aria-label", this.modeBtn.title);
    } else {
      (0, import_obsidian7.setIcon)(this.modeIconEl, "pencil");
      this.modeLabelEl.textContent = "\u63D2\u5165";
      this.modeBtn.title = "\u63D2\u5165\u6A21\u5F0F\uFF1A\u6587\u5B57\u653E\u5230\u5149\u6807\u4F4D\u7F6E\uFF08\u70B9\u51FB\u5207\u6362\u4E3A\u7B14\u8BB0\u6A21\u5F0F\uFF09";
      this.modeBtn.setAttribute("aria-label", this.modeBtn.title);
    }
  }
  idleStatusText() {
    return this.mode === "note" ? "\u5F55\u97F3\u4F1A\u8F6C\u6210\u6587\u5B57\uFF0C\u6DA6\u8272\u540E\u5B58\u6210\u4E00\u7BC7\u65B0\u7B14\u8BB0\uFF0C\u5E76\u4FDD\u7559\u5F55\u97F3" : "\u5F55\u97F3\u4F1A\u8F6C\u6210\u6587\u5B57\uFF0C\u6DA6\u8272\u540E\u5199\u5230\u5149\u6807\u6240\u5728\u7684\u4F4D\u7F6E";
  }
  // ── 配置检查 ────────────────────────────────
  /** 在录音条上循环切换润色风格 */
  async cyclePolishStyle() {
    const current = this.plugin.settings.polishStyle;
    const next = nextPolishStyle(current);
    this.plugin.settings.polishStyle = next;
    await this.plugin.saveSettings();
    this.updateStyleButton();
    new import_obsidian7.Notice(`\u6DA6\u8272\u98CE\u683C\uFF1A${this.polishStyleLabel(next)}`, 1500);
  }
  polishStyleLabel(style) {
    var _a, _b;
    return (_b = (_a = POLISH_STYLE_OPTIONS.find((item) => item.value === style)) == null ? void 0 : _a.label) != null ? _b : "\u6B63\u5F0F";
  }
  /** 让风格按钮显示当前风格的名称 */
  updateStyleButton() {
    const style = this.plugin.settings.polishStyle;
    const label = this.polishStyleLabel(style);
    this.styleBtn.textContent = label;
    this.styleBtn.title = `\u6DA6\u8272\u98CE\u683C\uFF1A${label}\uFF08\u70B9\u51FB\u5207\u6362\uFF09`;
    this.styleBtn.setAttribute("aria-label", this.styleBtn.title);
  }
  checkConfig() {
    const s = this.plugin.settings;
    if (!s) {
      this.statusEl.textContent = "\u63D2\u4EF6\u8BBE\u7F6E\u5C1A\u672A\u52A0\u8F7D\u5B8C\u6210\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5";
      new import_obsidian7.Notice("\u63D2\u4EF6\u8BBE\u7F6E\u5C1A\u672A\u52A0\u8F7D\u5B8C\u6210\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5");
      return false;
    }
    if (!isSTTConfigReady(s)) {
      this.statusEl.textContent = "\u8FD8\u6CA1\u6709\u914D\u7F6E\u8BED\u97F3\u8BC6\u522B\u670D\u52A1\uFF0C\u8BF7\u5230\u8BBE\u7F6E\u91CC\u586B\u5199";
      new import_obsidian7.Notice(getSTTConfigHint(s));
      return false;
    }
    if (!isLLMConfigReady(s)) {
      this.statusEl.textContent = "\u8FD8\u6CA1\u6709\u914D\u7F6E\u6DA6\u8272\u7528\u7684\u6A21\u578B\uFF0C\u8BF7\u5230\u8BBE\u7F6E\u91CC\u586B\u5199";
      new import_obsidian7.Notice(getLLMConfigHint(s));
      return false;
    }
    return true;
  }
  // ── 拖动 ────────────────────────────────────
  clientX(e) {
    return "touches" in e ? e.touches[0].clientX : e.clientX;
  }
  clientY(e) {
    return "touches" in e ? e.touches[0].clientY : e.clientY;
  }
  /** 按下的是不是按钮（按钮上的点击有各自的作用，不当作拖动） */
  isOnButton(target) {
    const el = target;
    if (!el || typeof el.closest !== "function") {
      return (el == null ? void 0 : el.tagName) === "BUTTON";
    }
    return el.closest("button") !== null;
  }
  onDragStart(e) {
    if (this.isOnButton(e.target))
      return;
    if ("touches" in e)
      e.preventDefault();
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
  onDragMove(e) {
    if (!this.isDragging)
      return;
    const dx = this.clientX(e) - this.dragStartX;
    const dy = this.clientY(e) - this.dragStartY;
    if (!this.dragMoved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD)
        return;
      this.dragMoved = true;
      this.panelEl.addClass("is-dragging", "is-positioned");
    }
    if ("touches" in e)
      e.preventDefault();
    const pos = this.clampToScreen(
      this.panelStartX + dx,
      this.panelStartY + dy,
      this.panelWidth,
      this.panelHeight
    );
    this.panelEl.style.left = `${pos.left}px`;
    this.panelEl.style.top = `${pos.top}px`;
  }
  onDragEnd() {
    if (!this.isDragging)
      return;
    this.isDragging = false;
    this.panelEl.removeClass("is-dragging");
    if (!this.dragMoved)
      return;
    try {
      localStorage.setItem(
        _FloatingRecorder.POSITION_KEY,
        JSON.stringify({
          left: Math.round(this.panelEl.getBoundingClientRect().left),
          top: Math.round(this.panelEl.getBoundingClientRect().top)
        })
      );
    } catch (e) {
    }
  }
  /** 把左上角坐标限制在窗口范围内，保证面板始终有一大部分留在屏幕里 */
  clampToScreen(left, top, width, height) {
    const vw = viewportWidth();
    const vh = viewportHeight();
    if (!Number.isFinite(vw) || !Number.isFinite(vh)) {
      return { left, top };
    }
    const maxLeft = Math.max(SCREEN_MARGIN, vw - width - SCREEN_MARGIN);
    const maxTop = Math.max(SCREEN_MARGIN, vh - height - SCREEN_MARGIN);
    return {
      left: Math.min(Math.max(left, SCREEN_MARGIN), maxLeft),
      top: Math.min(Math.max(top, SCREEN_MARGIN), maxTop)
    };
  }
  /** 面板被拖出屏幕或窗口变小时，把它拉回可见范围；坐标无效则回到默认角落 */
  bringIntoView() {
    if (!this.panelEl.hasClass("is-positioned"))
      return;
    const left = parseFloat(this.panelEl.style.left);
    const top = parseFloat(this.panelEl.style.top);
    if (!Number.isFinite(left) || !Number.isFinite(top)) {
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
  restorePosition() {
    try {
      const saved = localStorage.getItem(_FloatingRecorder.POSITION_KEY);
      if (!saved)
        return;
      const pos = JSON.parse(saved);
      const left = toPixels(pos == null ? void 0 : pos.left);
      const top = toPixels(pos == null ? void 0 : pos.top);
      if (left === null || top === null)
        return;
      this.panelEl.style.left = `${left}px`;
      this.panelEl.style.top = `${top}px`;
      this.panelEl.addClass("is-positioned");
    } catch (e) {
    }
  }
  /**
   * 切换录音按钮的外观
   *
   * idle（可以录音）/ recording（录音中）/ busy（等待麦克风或识别中）/ interrupted（录音中断）
   */
  setMicLook(look) {
    this.micBtn.removeClass("is-recording", "is-busy", "is-interrupted");
    if (look !== "idle") {
      this.micBtn.addClass(`is-${look}`);
    }
    (0, import_obsidian7.setIcon)(
      this.recordIconEl,
      look === "recording" ? "square" : look === "idle" ? "mic" : "loader"
    );
    this.recordLabelEl.textContent = look === "idle" ? "\u5F55\u97F3" : look === "recording" ? "\u7ED3\u675F" : look === "busy" ? "\u8BC6\u522B\u4E2D" : "\u5DF2\u4E2D\u65AD";
  }
  // ── 计时器 ─────────────────────────────────
  startDurationTimer() {
    this.durationTimer = window.setInterval(() => {
      const secs = Math.floor((Date.now() - this.recordStartTime) / 1e3);
      const m = Math.floor(secs / 60);
      const s = secs % 60;
      this.durationEl.textContent = `${m}:${s.toString().padStart(2, "0")}`;
    }, 200);
  }
  cleanupDurationTimer() {
    if (this.durationTimer !== null) {
      clearInterval(this.durationTimer);
      this.durationTimer = null;
    }
    this.durationEl.textContent = "";
  }
  // ── 重置 ───────────────────────────────────
  resetAll() {
    this.state = "idle";
    this.createdNote = null;
    if (this.recorder.state !== "inactive") {
      this.recorder.cancel();
    }
    this.setMicLook("idle");
    this.micBtn.removeAttribute("disabled");
    this.micBtn.setAttribute("aria-label", "\u5F00\u59CB\u5F55\u97F3");
    this.durationEl.textContent = "";
    this.cleanupDurationTimer();
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.plugin.setStatusBar("\u{1F399} \u5F85\u547D", false);
    this.statusEl.textContent = this.idleStatusText();
  }
};
// 位置存储 key
_FloatingRecorder.POSITION_KEY = "vd-floating-pos";
var FloatingRecorder = _FloatingRecorder;
function isTextEntry(target) {
  if (!target)
    return false;
  if (target.tagName === "INPUT" || target.tagName === "TEXTAREA")
    return true;
  return !!target.isContentEditable;
}
function toPixels(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
function viewportWidth() {
  return typeof window !== "undefined" && window.innerWidth ? window.innerWidth : Number.NaN;
}
function viewportHeight() {
  return typeof window !== "undefined" && window.innerHeight ? window.innerHeight : Number.NaN;
}

// src/settings.ts
var import_obsidian9 = require("obsidian");

// src/llm-settings.ts
var import_obsidian8 = require("obsidian");
var MODEL_LIST_ID = "vd-llm-model-suggestions";
var LLMSettingsSection = class {
  constructor(plugin, rerender) {
    /** 最近一次从厂商拉取到的模型列表，仅用于界面选择，不写入设置 */
    this.fetchedModels = [];
    this.plugin = plugin;
    this.rerender = rerender;
  }
  /** 切换厂商后清空已拉取的列表 */
  resetFetchedModels() {
    this.fetchedModels = [];
  }
  render(containerEl) {
    const llm = this.plugin.settings.llm;
    const preset = getLLMPreset(llm.provider);
    const saved = llm.providers[preset.id];
    new import_obsidian8.Setting(containerEl).setName("\u270D\uFE0F \u6587\u672C\u6DA6\u8272\uFF08\u5927\u6A21\u578B\uFF09").setHeading();
    containerEl.createEl("p", {
      text: "\u9009\u62E9\u7528\u4E8E\u6DA6\u8272\u7684\u6A21\u578B\u670D\u52A1\u5546\u3002\u6BCF\u5BB6\u5382\u5546\u7684\u914D\u7F6E\u5206\u522B\u4FDD\u5B58\uFF0C\u5207\u6362\u540E\u4E0D\u4F1A\u4E22\u5931\u3002",
      cls: "setting-item-description"
    });
    new import_obsidian8.Setting(containerEl).setName("\u6DA6\u8272\u670D\u52A1\u5546").setDesc("\u6240\u6709\u5382\u5546\u5747\u901A\u8FC7 OpenAI \u517C\u5BB9\u63A5\u53E3\u8C03\u7528").addDropdown((dropdown) => {
      for (const p of LLM_PRESETS) {
        dropdown.addOption(p.id, p.label);
      }
      dropdown.setValue(preset.id).onChange(async (value) => {
        llm.provider = value;
        this.fetchedModels = [];
        await this.plugin.saveSettings();
        this.rerender();
      });
    });
    containerEl.createEl("p", {
      text: preset.help,
      cls: "setting-item-description"
    });
    if (preset.requiresKey) {
      new import_obsidian8.Setting(containerEl).setName("API Key").setDesc(`${preset.label}\u7684 API Key`).addText((text) => {
        text.setPlaceholder("sk-...").setValue(saved.apiKey).onChange(async (value) => {
          saved.apiKey = value.trim();
          await this.plugin.saveSettings();
        });
        text.inputEl.type = "password";
      });
    }
    new import_obsidian8.Setting(containerEl).setName("\u63A5\u53E3\u5730\u5740").setDesc(
      preset.baseUrl ? "\u7559\u7A7A\u4F7F\u7528\u9ED8\u8BA4\u5730\u5740" : "OpenAI \u517C\u5BB9\u63A5\u53E3\u7684\u6839\u5730\u5740\uFF0C\u4E0D\u542B /chat/completions"
    ).addText(
      (text) => text.setPlaceholder(preset.baseUrl || "https://example.com/v1").setValue(saved.baseUrl).onChange(async (value) => {
        saved.baseUrl = value.trim();
        this.fetchedModels = [];
        await this.plugin.saveSettings();
      })
    );
    const datalist = containerEl.createEl("datalist");
    datalist.id = MODEL_LIST_ID;
    for (const model of suggestModels(this.plugin.settings).concat(
      this.fetchedModels
    )) {
      datalist.createEl("option", { attr: { value: model } });
    }
    const modelSetting = new import_obsidian8.Setting(containerEl).setName("\u6A21\u578B").setDesc("\u53EF\u76F4\u63A5\u586B\u5199\u6A21\u578B\u540D\uFF0C\u6216\u70B9\u51FB\u53F3\u4FA7\u6309\u94AE\u4ECE\u5382\u5546\u83B7\u53D6").addText((text) => {
      text.setPlaceholder(preset.defaultModel || "\u586B\u5199\u6A21\u578B\u540D").setValue(saved.model).onChange(async (value) => {
        saved.model = value.trim();
        await this.plugin.saveSettings();
      });
      text.inputEl.setAttribute("list", MODEL_LIST_ID);
    }).addButton(
      (btn) => btn.setButtonText("\u83B7\u53D6\u6A21\u578B\u5217\u8868").onClick(() => this.fetchModels(btn, modelSetting))
    );
    if (this.fetchedModels.length > 0) {
      new import_obsidian8.Setting(containerEl).setName(`\u53EF\u7528\u6A21\u578B\uFF08${this.fetchedModels.length} \u4E2A\uFF09`).setDesc("\u9009\u62E9\u540E\u586B\u5165\u4E0A\u65B9\u7684\u6A21\u578B\u8F93\u5165\u6846").addDropdown((dropdown) => {
        dropdown.addOption("", "\u2014 \u8BF7\u9009\u62E9 \u2014");
        for (const model of this.fetchedModels) {
          dropdown.addOption(model, model);
        }
        dropdown.onChange(async (value) => {
          if (!value)
            return;
          saved.model = value;
          await this.plugin.saveSettings();
          this.rerender();
        });
      });
    }
    new import_obsidian8.Setting(containerEl).setName("\u8F93\u51FA\u957F\u5EA6\u4E0A\u9650").setDesc("\u5355\u6B21\u6DA6\u8272\u8FD4\u56DE\u7684\u6700\u5927 token \u6570\uFF0C\u957F\u5F55\u97F3\u88AB\u622A\u65AD\u65F6\u8C03\u5927").addText((text) => {
      text.setValue(String(llm.maxTokens)).onChange(async (value) => {
        const num = parseInt(value, 10);
        if (!isNaN(num) && num > 0) {
          llm.maxTokens = num;
          await this.plugin.saveSettings();
        }
      });
      text.inputEl.type = "number";
    });
    this.addTestButton(
      containerEl,
      async () => testLLMConnection(this.plugin.settings)
    );
    new import_obsidian8.Setting(containerEl).setName("\u6DA6\u8272\u98CE\u683C").setDesc("\u9ED8\u8BA4\u98CE\u683C\u3002\u5F55\u97F3\u65F6\u4E5F\u53EF\u4EE5\u76F4\u63A5\u5728\u6D6E\u52A8\u5F55\u97F3\u6761\u4E0A\u5207\u6362").addDropdown((dropdown) => {
      for (const item of POLISH_STYLE_OPTIONS) {
        dropdown.addOption(item.value, item.label);
      }
      dropdown.setValue(this.plugin.settings.polishStyle).onChange(async (value) => {
        this.plugin.settings.polishStyle = value;
        await this.plugin.saveSettings();
      });
    });
    new import_obsidian8.Setting(containerEl).setName("\u6309\u8BED\u4E49\u6392\u7248").setDesc(
      "\u6DA6\u8272\u540E\u6309\u5185\u5BB9\u52A0\u4E0A\u5C0F\u6807\u9898\u3001\u5217\u8868\u3001\u52A0\u7C97\u548C\u989C\u8272\u6807\u8BB0\uFF0C\u5199\u8FDB\u7B14\u8BB0\u65F6\u5C31\u662F\u6392\u597D\u7248\u7684 Markdown\u3002\u300C\u4EC5\u7EA0\u9519\u300D\u98CE\u683C\u4FDD\u6301\u539F\u6837\uFF0C\u4E0D\u6392\u7248"
    ).addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.markdownFormat).onChange(async (value) => {
        this.plugin.settings.markdownFormat = value;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian8.Setting(containerEl).setName("\u7ED3\u5408\u5F53\u524D\u7B14\u8BB0\u6392\u7248").setDesc(
      "\u63D2\u5165\u5230\u7B14\u8BB0\u65F6\uFF0C\u628A\u8FD9\u7BC7\u7B14\u8BB0\u7684\u6807\u9898\u7ED3\u6784\u548C\u5149\u6807\u4F4D\u7F6E\u4E00\u5E76\u4EA4\u7ED9\u6A21\u578B\uFF1A\u5C0F\u6807\u9898\u7684\u5C42\u7EA7\u63A5\u7740\u6240\u5728\u4F4D\u7F6E\u5F80\u4E0B\u6392\uFF1B\u5185\u5BB9\u660E\u663E\u5C5E\u4E8E\u7B14\u8BB0\u91CC\u5DF2\u6709\u7684\u7AE0\u8282\u65F6\uFF0C\u81EA\u52A8\u653E\u5230\u90A3\u4E00\u8282\u672B\u5C3E"
    ).addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.noteContext).onChange(async (value) => {
        this.plugin.settings.noteContext = value;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian8.Setting(containerEl).setName("\u81EA\u5B9A\u4E49\u6DA6\u8272\u6307\u4EE4").setDesc("\u989D\u5916\u7684\u6DA6\u8272\u8981\u6C42\uFF0C\u4F1A\u8FFD\u52A0\u5230\u7CFB\u7EDF prompt \u672B\u5C3E\u3002\u4F8B\u5982\uFF1A\u6BCF\u4E2A\u5C0F\u6807\u9898\u4E0B\u4E0D\u8D85\u8FC7\u4E09\u6BB5").addTextArea(
      (text) => text.setPlaceholder("\u4F8B\u5982\uFF1A\u6B65\u9AA4\u7EDF\u4E00\u7528\u6709\u5E8F\u5217\u8868\u8F93\u51FA...").setValue(this.plugin.settings.customPrompt).onChange(async (value) => {
        this.plugin.settings.customPrompt = value;
        await this.plugin.saveSettings();
      })
    );
    containerEl.createEl("p", {
      text: "\u{1F4A1} \u5F55\u5B8C\u5373\u51FA\u6587\u5B57\uFF0C\u6DA6\u8272\u5728\u540E\u53F0\u81EA\u52A8\u5B8C\u6210\uFF0C\u65E0\u9700\u7B49\u5F85\u3002\u5728\u7B14\u8BB0\u91CC\u9009\u4E2D\u4E00\u6BB5\u6587\u5B57\u540E\uFF0C\u70B9\u5F55\u97F3\u6761\u4E0A\u7684 \u2728\u3001\u5728\u53F3\u952E\u83DC\u5355\u91CC\u9009\u300C\u7528 VoxDraft \u6DA6\u8272\u5E76\u6392\u7248\u300D\uFF0C\u6216\u6267\u884C\u547D\u4EE4\u300C\u6DA6\u8272\u5E76\u6392\u7248\u9009\u4E2D\u7684\u6587\u5B57\u300D\uFF0C\u53EF\u4EE5\u5355\u72EC\u6DA6\u8272\u8FD9\u4E00\u6BB5\u5E76\u6807\u51FA\u91CD\u70B9\u8BCD\u3002",
      cls: "setting-item-description"
    });
  }
  /** 从厂商拉取模型列表，成功后重绘设置页以显示下拉选择 */
  async fetchModels(btn, setting) {
    const label = "\u83B7\u53D6\u6A21\u578B\u5217\u8868";
    btn.setButtonText("\u23F3 \u83B7\u53D6\u4E2D...");
    btn.setDisabled(true);
    try {
      this.fetchedModels = await fetchModelList(this.plugin.settings);
      this.rerender();
    } catch (err) {
      btn.setButtonText(label);
      btn.setDisabled(false);
      setting.setDesc(`\u274C ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  /** 显示测试结果的「测试连接」按钮行 */
  addTestButton(containerEl, testFn) {
    const setting = new import_obsidian8.Setting(containerEl).setDesc("").addButton((btn) => {
      btn.setButtonText("\u6D4B\u8BD5\u8FDE\u63A5");
      btn.onClick(async () => {
        btn.setButtonText("\u23F3 \u6D4B\u8BD5\u4E2D...");
        btn.setDisabled(true);
        try {
          const result = await testFn();
          btn.setButtonText("\u6D4B\u8BD5\u8FDE\u63A5");
          btn.setDisabled(false);
          setting.setDesc(`${result.ok ? "\u2705" : "\u274C"} ${result.message}`);
        } catch (err) {
          btn.setButtonText("\u6D4B\u8BD5\u8FDE\u63A5");
          btn.setDisabled(false);
          setting.setDesc(`\u274C \u6D4B\u8BD5\u5F02\u5E38: ${err}`);
        }
      });
    });
  }
};

// src/settings.ts
var DEFAULT_SETTINGS = {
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
  recorderMode: "insert"
};
function normalizeSettings(saved) {
  var _a, _b, _c, _d;
  const defaults = createDefaultLLMSettings();
  const savedLLM = (_a = saved.llm) != null ? _a : {};
  const llm = {
    provider: (_b = savedLLM.provider) != null ? _b : defaults.provider,
    providers: Object.assign(
      defaults.providers,
      (_c = savedLLM.providers) != null ? _c : {}
    ),
    maxTokens: (_d = savedLLM.maxTokens) != null ? _d : defaults.maxTokens
  };
  const recorderMode = saved.recorderMode === "note" ? "note" : "insert";
  return Object.assign({}, DEFAULT_SETTINGS, saved, {
    llm,
    recorderMode
  });
}
var VoxDraftSettingTab = class extends import_obsidian9.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
    this.llmSection = new LLMSettingsSection(plugin, () => this.display());
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    new import_obsidian9.Setting(containerEl).setName("\u{1F3A4} \u8BED\u97F3\u8F6C\u6587\u5B57\uFF08STT\uFF09").setHeading();
    new import_obsidian9.Setting(containerEl).setName("STT \u670D\u52A1\u5546").setDesc("\u9009\u62E9\u8BED\u97F3\u8F6C\u6587\u5B57\u7684\u670D\u52A1\u63D0\u4F9B\u5546").addDropdown((dropdown) => {
      const providers = [
        "siliconflow",
        "qwen",
        "volcengine",
        "openai-whisper"
      ];
      for (const p of providers) {
        const label = p === "openai-whisper" ? `${STT_PROVIDER_LABELS[p]} (\u5373\u5C06\u652F\u6301)` : p === "siliconflow" ? `\u{1F525} ${STT_PROVIDER_LABELS[p]}\uFF08\u63A8\u8350\uFF09` : STT_PROVIDER_LABELS[p];
        dropdown.addOption(p, label);
      }
      dropdown.setValue(this.plugin.settings.sttProvider).onChange(async (value) => {
        this.plugin.settings.sttProvider = value;
        await this.plugin.saveSettings();
        this.display();
      });
    });
    if (this.plugin.settings.sttProvider === "volcengine") {
      containerEl.createEl("p", {
        text: "\u5728\u706B\u5C71\u5F15\u64CE\u63A7\u5236\u53F0\u521B\u5EFA\u8BED\u97F3\u8BC6\u522B\u5E94\u7528\u83B7\u53D6\u51ED\u8BC1\u3002",
        cls: "setting-item-description"
      });
      new import_obsidian9.Setting(containerEl).setName("Access Key").setDesc("\u706B\u5C71\u5F15\u64CE\u7684 Access Key").addText(
        (text) => text.setPlaceholder("AK...").setValue(this.plugin.settings.volcAccessKey).onChange(async (value) => {
          this.plugin.settings.volcAccessKey = value;
          await this.plugin.saveSettings();
        })
      );
      new import_obsidian9.Setting(containerEl).setName("Secret Key").setDesc("\u706B\u5C71\u5F15\u64CE\u7684 Secret Key").addText((text) => {
        text.setPlaceholder("SK...").setValue(this.plugin.settings.volcSecretKey).onChange(async (value) => {
          this.plugin.settings.volcSecretKey = value;
          await this.plugin.saveSettings();
        });
        text.inputEl.type = "password";
      });
      new import_obsidian9.Setting(containerEl).setName("App ID").setDesc("\u706B\u5C71\u5F15\u64CE\u8BED\u97F3\u8BC6\u522B\u5E94\u7528\u7684 App ID").addText(
        (text) => text.setPlaceholder("4xxxxxxxxxx").setValue(this.plugin.settings.volcAppId).onChange(async (value) => {
          this.plugin.settings.volcAppId = value;
          await this.plugin.saveSettings();
        })
      );
      this.addTestButton("\u6D4B\u8BD5\u706B\u5C71\u5F15\u64CE\u8FDE\u63A5", async () => {
        const s = this.plugin.settings;
        return testVolcengineConnection(s.volcAccessKey, s.volcSecretKey, s.volcAppId);
      });
    }
    if (this.plugin.settings.sttProvider === "qwen") {
      containerEl.createEl("p", {
        text: "\u5728\u963F\u91CC\u4E91\u6A21\u578B\u670D\u52A1\u7075\u79EF\uFF08DashScope\uFF09\u521B\u5EFA API Key\u3002",
        cls: "setting-item-description"
      });
      new import_obsidian9.Setting(containerEl).setName("API Key").setDesc("\u5343\u95EE\uFF08DashScope\uFF09\u7684 API Key\uFF0C\u4EE5 sk- \u5F00\u5934").addText((text) => {
        text.setPlaceholder("sk-...").setValue(this.plugin.settings.qwenApiKey).onChange(async (value) => {
          this.plugin.settings.qwenApiKey = value;
          await this.plugin.saveSettings();
        });
        text.inputEl.type = "password";
      });
      this.addTestButton("\u6D4B\u8BD5\u5343\u95EE\u8FDE\u63A5", async () => {
        return testQwenConnection(this.plugin.settings.qwenApiKey);
      });
    }
    if (this.plugin.settings.sttProvider === "siliconflow") {
      containerEl.createEl("p", {
        text: "\u5728\u7845\u57FA\u6D41\u52A8\u63A7\u5236\u53F0\u521B\u5EFA API Key\u3002SenseVoiceSmall \u6A21\u578B\u6C38\u4E45\u514D\u8D39\uFF0C\u4E2D\u6587\u8BC6\u522B\u6548\u679C\u4F18\u4E8E Whisper\uFF0C\u56FD\u5185\u76F4\u8FDE\u3002",
        cls: "setting-item-description"
      });
      new import_obsidian9.Setting(containerEl).setName("API Key").setDesc("\u7845\u57FA\u6D41\u52A8\u7684 API Key\uFF0C\u4EE5 sk- \u5F00\u5934").addText((text) => {
        text.setPlaceholder("sk-...").setValue(this.plugin.settings.siliconflowApiKey).onChange(async (value) => {
          this.plugin.settings.siliconflowApiKey = value;
          await this.plugin.saveSettings();
        });
        text.inputEl.type = "password";
      });
      this.addTestButton("\u6D4B\u8BD5\u7845\u57FA\u6D41\u52A8\u8FDE\u63A5", async () => {
        return testSiliconFlowConnection(
          this.plugin.settings.siliconflowApiKey
        );
      });
    }
    if (this.plugin.settings.sttProvider === "openai-whisper") {
      containerEl.createEl("p", {
        text: "OpenAI \u517C\u5BB9\u63A5\u53E3\u652F\u6301\u5C1A\u672A\u5B8C\u6210\uFF0C\u656C\u8BF7\u671F\u5F85\u3002\u53EF\u7528\u4E8E\u63A5\u5165\u672C\u5730 Whisper \u670D\u52A1\u6216\u4EFB\u4F55 OpenAI \u683C\u5F0F\u7684 STT API\u3002",
        cls: "setting-item-description"
      });
      new import_obsidian9.Setting(containerEl).setName("API Key").setDesc("OpenAI API Key\uFF08\u9884\u7559\u5B57\u6BB5\uFF09").addText((text) => {
        text.setPlaceholder("sk-...").setValue(this.plugin.settings.openaiApiKey).onChange(async (value) => {
          this.plugin.settings.openaiApiKey = value;
          await this.plugin.saveSettings();
        });
        text.inputEl.type = "password";
      });
    }
    new import_obsidian9.Setting(containerEl).setName("\u{1F4C2} \u6587\u4EF6\u5B58\u653E\u8DEF\u5F84").setHeading();
    containerEl.createEl("p", {
      text: "\u7B14\u8BB0\u6A21\u5F0F\u548C\u97F3\u9891\u6587\u4EF6\u7684\u5B58\u653E\u4F4D\u7F6E\uFF0C\u76F8\u5BF9\u4E8E vault \u6839\u76EE\u5F55\u3002\u7559\u7A7A\u8868\u793A vault \u6839\u76EE\u5F55\u3002",
      cls: "setting-item-description"
    });
    new import_obsidian9.Setting(containerEl).setName("\u7B14\u8BB0\u5B58\u653E\u6587\u4EF6\u5939").setDesc(
      "\u8BED\u97F3\u7B14\u8BB0 .md \u6587\u4EF6\u7684\u5B58\u653E\u8DEF\u5F84\u3002\u5F55\u97F3\u6761\u4E0A\u70B9 \u{1F4DD} / \u{1F3B5} \u53EF\u5207\u6362\u300C\u63D2\u5165\u300D\u548C\u300C\u7B14\u8BB0\u300D\u6A21\u5F0F\uFF0C\u9009\u62E9\u4F1A\u88AB\u8BB0\u4F4F"
    ).addText(
      (text) => text.setPlaceholder("\u7559\u7A7A = vault \u6839\u76EE\u5F55").setValue(this.plugin.settings.noteFolder).onChange(async (value) => {
        this.plugin.settings.noteFolder = value.trim();
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian9.Setting(containerEl).setName("\u97F3\u9891\u5B58\u653E\u6587\u4EF6\u5939").setDesc("\u5F55\u97F3\u97F3\u9891\u6587\u4EF6\u7684\u5B58\u653E\u8DEF\u5F84").addText(
      (text) => text.setPlaceholder('\u9ED8\u8BA4 "voice"').setValue(this.plugin.settings.audioFolder).onChange(async (value) => {
        this.plugin.settings.audioFolder = value.trim();
        await this.plugin.saveSettings();
      })
    );
    this.llmSection.render(containerEl);
  }
  /**
   * 添加一个"测试连接"按钮，点击后执行测试并显示结果
   */
  addTestButton(label, testFn) {
    const setting = new import_obsidian9.Setting(this.containerEl).setDesc("").addButton((btn) => {
      btn.setButtonText("\u6D4B\u8BD5\u8FDE\u63A5");
      btn.onClick(async () => {
        btn.setButtonText("\u23F3 \u6D4B\u8BD5\u4E2D...");
        btn.setDisabled(true);
        try {
          const result = await testFn();
          btn.setButtonText("\u6D4B\u8BD5\u8FDE\u63A5");
          btn.setDisabled(false);
          if (result.ok) {
            new import_obsidian9.Notice(result.message, 3e3);
            setting.setDesc(`\u2705 ${result.message}`);
          } else {
            new import_obsidian9.Notice(`\u274C ${result.message}`, 5e3);
            setting.setDesc(`\u274C ${result.message}`);
          }
        } catch (err) {
          btn.setButtonText("\u6D4B\u8BD5\u8FDE\u63A5");
          btn.setDisabled(false);
          setting.setDesc(`\u274C \u6D4B\u8BD5\u5F02\u5E38: ${err}`);
        }
      });
    });
  }
};

// src/main.ts
var MIC_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>`;
var WAND_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/><path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/></svg>`;
var VoxDraftPlugin = class extends import_obsidian10.Plugin {
  constructor() {
    super(...arguments);
    this.floatingRecorder = null;
  }
  async onload() {
    await this.loadSettings();
    this.statusBarItem = this.addStatusBarItem();
    this.statusBarItem.addClass("vd-status-bar-idle");
    this.statusBarItem.textContent = "\u{1F399} \u5F85\u547D";
    (0, import_obsidian10.addIcon)("vd-mic", MIC_ICON);
    (0, import_obsidian10.addIcon)("vd-wand", WAND_ICON);
    this.floatingRecorder = new FloatingRecorder(this);
    this.addCommand({
      id: "open-voice-recorder",
      name: "\u6253\u5F00\u8BED\u97F3\u5F55\u5236\u5668",
      icon: "vd-mic",
      callback: () => {
        this.openRecorder();
      }
    });
    this.addCommand({
      id: "polish-selection",
      name: "\u6DA6\u8272\u5E76\u6392\u7248\u9009\u4E2D\u7684\u6587\u5B57",
      icon: "vd-wand",
      editorCallback: () => {
        void polishSelection(this);
      }
    });
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu) => {
        menu.addItem(
          (item) => item.setTitle("\u7528 VoxDraft \u6DA6\u8272\u5E76\u6392\u7248").setIcon("vd-wand").onClick(() => {
            void polishSelection(this);
          })
        );
      })
    );
    const ribbonIcon = this.addRibbonIcon("message-square", "VoxDraft", () => {
      this.openRecorder();
    });
    ribbonIcon.setAttribute("data-vd-ribbon", "true");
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
  setStatusBar(text, isRecording) {
    if (!this.statusBarItem)
      return;
    this.statusBarItem.textContent = text;
    this.statusBarItem.removeClass("vd-status-bar-idle", "vd-status-bar-recording");
    this.statusBarItem.addClass(isRecording ? "vd-status-bar-recording" : "vd-status-bar-idle");
  }
  async loadSettings() {
    var _a;
    this.settings = normalizeSettings((_a = await this.loadData()) != null ? _a : {});
  }
  async saveSettings() {
    await this.saveData(this.settings);
  }
};
