/* Render untrusted answer text using the locally bundled markdown-it parser. */
globalThis.CodexMarkdown = (() => {
  const md = globalThis.markdownit({ html: false, linkify: true, breaks: true });
  const escape = md.utils.escapeHtml;
  const fence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, index, options, env, renderer) => {
    const language = tokens[index].info.trim().split(/\s+/)[0] || '代码';
    return '<div class="code-block"><div class="code-toolbar"><span>' + escape(language) +
      '</span><button class="copy-code" type="button" aria-label="复制代码">复制代码</button></div>' +
      fence(tokens, index, options, env, renderer) + '</div>\n';
  };
  md.renderer.rules.table_open = () => '<div class="markdown-table" role="region" aria-label="表格，可横向滚动" tabindex="0"><table>\n';
  md.renderer.rules.table_close = () => '</table></div>\n';
  // markdown-it emits inline alignment styles, which this app's strict CSP blocks.
  md.renderer.rules.th_open = md.renderer.rules.td_open = (tokens, index, options, env, renderer) => {
    const token = tokens[index];
    const alignment = token.attrGet('style')?.match(/^text-align:(left|center|right)$/)?.[1];
    if (alignment) {
      token.attrs = token.attrs.filter(([name]) => name !== 'style');
      token.attrJoin('class', 'align-' + alignment);
    }
    return renderer.renderToken(tokens, index, options);
  };
  md.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
    tokens[index].attrSet('target', '_blank');
    tokens[index].attrSet('rel', 'noopener noreferrer');
    return renderer.renderToken(tokens, index, options);
  };
  const image = md.renderer.rules.image;
  md.renderer.rules.image = (tokens, index, options, env, renderer) => {
    const token = tokens[index], src = token.attrGet('src') || '';
    if (/^\/api\/(?:history-)?images\/[a-f0-9]{32}(?:\?|$)/i.test(src) || /^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(src)) {
      token.attrSet('loading', 'lazy');
      return image(tokens, index, options, env, renderer);
    }
    // External images are explicit links; they do not load while reading a chat.
    const label = escape(renderer.renderInlineAsText(token.children || [], options, env) || '查看图片');
    return '<a class="markdown-image-link" href="' + escape(src) + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
  };
  return Object.freeze({ render: text => md.render(String(text ?? '')) });
})();
