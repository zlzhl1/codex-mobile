globalThis.CodexNewChat = Object.freeze({
  flow({ create, register, select }) {
    let created = null, inFlight = null;
    return {
      reset() { if (!inFlight) created = null; },
      run(input) {
        if (inFlight) return inFlight;
        inFlight = (async () => {
          if (!created) { created = await create(input); register(created); }
          await select(created.id);
          const thread = created; created = null; return thread;
        })().finally(() => { inFlight = null; });
        return inFlight;
      }
    };
  }
});
