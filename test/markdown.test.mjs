import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const context = vm.createContext({});
for (const file of ['vendor/markdown-it/markdown-it.min.js', 'client/markdown.js']) {
  vm.runInContext(await readFile(new URL('../' + file, import.meta.url), 'utf8'), context);
}
const render = text => context.CodexMarkdown.render(text);

test('answers render headings, emphasis, lists, quotes, links and tables', () => {
  const html = render('# 标题\n\n**加粗**、*强调*、~~删除~~、`内联代码`\n\n- 第一项\n  - 子项\n\n1. 有序项\n\n> 引用\n\n[链接](https://example.com)\n\n| 左 | 中 | 右 |\n| :--- | :---: | ---: |\n| A | B | C |');
  for (const expected of ['<h1>标题</h1>', '<strong>加粗</strong>', '<em>强调</em>', '<s>删除</s>', '<code>内联代码</code>', '<ul>', '<ol>', '<blockquote>', 'class="markdown-table"', 'class="align-center"', 'class="align-right"', '<td class="align-right">C</td>']) assert.ok(html.includes(expected), expected);
  assert.match(html, /href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(html, / style=/);
});

test('fenced code preserves text, escapes markup and includes copy control', () => {
  const html = render('```html\n<div title="test">& hello</div>\n```');
  assert.match(html, /class="code-block"/);
  assert.match(html, /class="copy-code" type="button"/);
  assert.match(html, /<span>html<\/span>/);
  assert.match(html, /&lt;div title=&quot;test&quot;&gt;&amp; hello&lt;\/div&gt;\n<\/code>/);
  assert.doesNotMatch(html, /<div title=/);
  assert.match(render('```js\nconst x = 1;'), /<code class="language-js">const x = 1;/);
});

test('untrusted HTML, link protocols and fence metadata cannot inject markup', () => {
  const html = render('<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">\n\n[x](javascript:alert(1))\n\n![x](javascript:alert(1))\n\n```"><img/src=x/onerror=alert(1)>\nhello\n```');
  assert.doesNotMatch(html, /<(?:script|img)\b/i);
  assert.doesNotMatch(html, /href="javascript:/i);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&lt;img/);
});

test('images from outside the local image API stay explicit links', () => {
  const external = render('![远程图片](https://example.com/track.png)');
  assert.doesNotMatch(external, /<img/);
  assert.match(external, /<a class="markdown-image-link"/);
  assert.match(external, />远程图片<\/a>/);
  const local = render('![截图](/api/images/0123456789abcdef0123456789abcdef)');
  assert.match(local, /<img src="\/api\/images\//);
  assert.match(local, /loading="lazy"/);
});

test('empty text, CJK line breaks and incomplete streaming Markdown remain readable', () => {
  assert.equal(render(null), '');
  assert.match(render('第一行\n第二行'), /第一行<br>\n第二行/);
  for (const partial of ['**正在', '[文档](https://exa', '| A | B |\n| ---', '```python\nprint("你好")']) {
    const html = render(partial);
    assert.ok(html.length > 0);
    assert.doesNotMatch(html, /undefined|\[object Object\]/);
  }
});
