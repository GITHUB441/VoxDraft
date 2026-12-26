const fs = require('fs');
const f = 'src/services/ai-service.ts';
let s = fs.readFileSync(f, 'utf8');
const rep = (a, b) => { if (!s.includes(a)) throw new Error('missing: ' + a.slice(0, 60)); s = s.split(a).join(b); };

rep(`  /** 当前笔记的说明（标题结构、光标所在章节），需要同时开启 markdown */
  context?: string;
}`, `  /** 当前笔记的说明（标题结构、光标所在章节），需要同时开启 markdown */
  context?: string;
  /** 输入是用户在笔记里选中的文字：保留作者用词，并标出重点词 */
  source?: "selection";
}`);

rep(`  const useContext = useMarkdown && !!options.context;
  const markdownRules = useMarkdown
    ? \`- 用 Markdown 按语义排版：讲了几个不同主题时，给每个主题加小标题；并列的要点、条件写成无序列表，有先后顺序的步骤写成有序列表；关键术语、结论和重要数字用加粗标出`,
`  const useContext = useMarkdown && !!options.context;
  const isSelection = options.source === "selection";
  const boldRule = isSelection
    ? "用加粗标出重点词：关键术语、核心结论和重要数字都要加粗，每段挑最关键的几处，不要整句加粗"
    : "关键术语、结论和重要数字用加粗标出";
  const markdownRules = useMarkdown
    ? \`- 用 Markdown 按语义排版：讲了几个不同主题时，给每个主题加小标题；并列的要点、条件写成无序列表，有先后顺序的步骤写成有序列表；\${boldRule}`);

rep("  return `你是一位文字整理编辑。用户发来的是一段语音识别转写出来的文字，请按下面的要求把它整理成通顺的文字。",
"  const intro = isSelection\n    ? \"你是一位文字编辑。用户发来的是从笔记里选中的一段文字，请按下面的要求润色并排版。\"\n    : \"你是一位文字整理编辑。用户发来的是一段语音识别转写出来的文字，请按下面的要求把它整理成通顺的文字。\";\n  const sourceRule = isSelection\n    ? \"- 原文是用户自己写下的内容：只修正明显的错别字、病句和标点，保留作者的用词和语气\"\n    : \"- 原文是语音识别结果，可能存在同音字错误、重复和缺失的标点；结合上下文修正明显的识别错误并补全标点\";\n\n  return `\\${intro}");

rep("- 原文是语音识别结果，可能存在同音字错误、重复和缺失的标点；结合上下文修正明显的识别错误并补全标点\n${style === \"raw\"", "${sourceRule}\n${style === \"raw\"");

fs.writeFileSync(f, s);
console.log('ok');
