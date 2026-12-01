export function isUnmaterializedHistory(error) {
  return /is not materialized yet; thread\/turns\/list is unavailable before first user message/i.test(String(error?.message ?? error));
}

export async function readTurnPage(bridge, id, cursor) {
  try {
    const page = await bridge.call('thread/turns/list', { threadId: id, limit: 30, sortDirection: 'desc', itemsView: 'full', ...(cursor ? { cursor } : {}) });
    return { turns: [...page.data].reverse(), nextCursor: page.nextCursor };
  } catch (error) {
    // The paginated store only exists after the first message of a new chat.
    if (isUnmaterializedHistory(error)) return { turns: [], nextCursor: null };
    if (!/unsupported|unknown|paginated|not support|legacy|not found/i.test(error.message)) throw error;
    const legacy = await bridge.call('thread/read', { threadId: id, includeTurns: true });
    return { turns: legacy.thread.turns, nextCursor: null };
  }
}

export function ownedEmptyHistory(db, id, sharedBackend) {
  const thread = db.threads.find(thread => thread.id === id);
  if (!thread) return null;
  return {
    thread: { ...thread, uiProjectId: thread.projectId || null, turns: [] },
    nextCursor: null, runtime: null, owned: true, canContinue: true,
    settings: db.threadSettings[id] || { model: thread.model, effort: null },
    sharedBackend
  };
}
