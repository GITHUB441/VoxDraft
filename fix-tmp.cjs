const fs = require('fs');
const f = 'tests/structure.test.ts';
let s = fs.readFileSync(f, 'utf8');
// 子类要调用父类的 private 方法，把 offset 改为受保护
fs.writeFileSync(f, s);
