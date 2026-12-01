import { createHash, timingSafeEqual } from 'node:crypto';

export function hash(value) { return createHash('sha256').update(value).digest('hex'); }
export function equal(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function cookies(header = '') {
  return Object.fromEntries(header.split(';').map(s => s.trim().split('=')).filter(p => p.length === 2));
}
export function imageType(bytes) {
  if (bytes.length < 12) return null;
  if (bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return { mime: 'image/png', ext: 'png' };
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return { mime: 'image/jpeg', ext: 'jpg' };
  if (['GIF87a','GIF89a'].includes(bytes.toString('ascii', 0, 6))) return { mime: 'image/gif', ext: 'gif' };
  if (bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;
}
export function approvalResult(request, body) {
  const method = request.method;
  if (/^(item\/(commandExecution|fileChange)\/requestApproval)$/.test(method)) {
    if (!['accept','decline','cancel'].includes(body.decision)) throw new Error('无效的审批选项');
    const available = request.params?.availableDecisions;
    if (Array.isArray(available) && !available.includes(body.decision)) throw new Error('该选项不适用于这个审批');
    return { decision: body.decision };
  }
  if (method === 'item/permissions/requestApproval') {
    if (!['accept','decline'].includes(body.decision)) throw new Error('无效的权限审批');
    return { permissions: body.decision === 'accept' ? (request.params.permissions || {}) : {}, scope: 'turn' };
  }
  if (method === 'item/tool/requestUserInput') {
    const answers = {};
    for (const question of request.params.questions || []) {
      const text = body.answers?.[question.id];
      if (typeof text !== 'string' || !text.trim() || text.length > 12000) throw new Error('请回答所有问题');
      answers[question.id] = { answers: [text.trim()] };
    }
    return { answers };
  }
  if (method === 'mcpServer/elicitation/request') {
    if (body.decision === 'decline') return { action: 'decline', content: null };
    if (request.params.mode === 'url') throw new Error('请在相应服务完成验证后关闭提示');
    return { action: 'accept', content: body.content || {} };
  }
  if (method === 'item/tool/call') return { success: false, contentItems: [{ type: 'inputText', text: '此手机网页未接入该桌面专用工具，请在桌面端操作。' }] };
  throw new Error('此请求类型需要在桌面端处理');
}
