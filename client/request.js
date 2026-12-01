globalThis.CodexRequest = Object.freeze({
  async json(route, { method = 'GET', data, headers = {}, raw } = {}) {
    const retryable = method === 'GET';
    const attempts = retryable ? 3 : 1;
    for (let attempt = 0; attempt < attempts; attempt++) {
      let response;
      try {
        response = await fetch(route, {
          method, headers: { ...(data ? { 'Content-Type': 'application/json' } : {}), ...headers },
          body: raw || (data ? JSON.stringify(data) : undefined)
        });
        let result;
        try { result = await response.json(); }
        catch { throw new Error('数据传输中断，请确认 Tailscale 已连接后重试'); }
        if (!response.ok) {
          const error = new Error(result.error || '请求未成功'); error.status = response.status; throw error;
        }
        return result;
      } catch (error) {
        const temporary = !error.status || [502, 503, 504].includes(error.status);
        if (!retryable || !temporary || attempt === attempts - 1) {
          if (!response) throw new Error('无法连接电脑，请确认手机 Tailscale 已连接后重试');
          throw error;
        }
        await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
      }
    }
  }
});
