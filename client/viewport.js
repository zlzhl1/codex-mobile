/* Keep the app shell inside Safari's visible viewport while its keyboard pans it. */
globalThis.CodexViewport = Object.freeze({
  install() {
    const root = document.documentElement;
    const visual = window.visualViewport;
    let frame = 0;
    function update() {
      frame = 0;
      // Leave native pinch zoom and panning intact for accessibility.
      if (visual && Math.abs((visual.scale || 1) - 1) > 0.01) return;
      const height = visual?.height > 0 ? visual.height : window.innerHeight;
      const layoutHeight = Math.max(root.clientHeight, window.innerHeight);
      const keyboardOpen = layoutHeight - height > 100;
      // iOS can retain an old offset after keyboard dismissal. Only compensate
      // for panning while the keyboard is actually reducing the visible area.
      const top = keyboardOpen ? Math.max(0, Math.min(visual?.offsetTop || 0, layoutHeight - height)) : 0;
      const messages = document.getElementById('messages');
      const atBottom = messages && messages.scrollHeight - messages.scrollTop - messages.clientHeight < 140;
      root.style.setProperty('--app-height', height + 'px');
      root.style.setProperty('--app-top', top + 'px');
      root.classList.toggle('keyboard-open', keyboardOpen);
      // Safari's focus scroll can survive a viewport resize even with overflow
      // hidden. The document never scrolls; messages and dialogs scroll inside it.
      if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
      if (atBottom) messages.scrollTop = messages.scrollHeight;
    }
    function schedule() {
      if (!frame) frame = window.requestAnimationFrame(update);
    }
    visual?.addEventListener('resize', schedule);
    visual?.addEventListener('scroll', schedule);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('orientationchange', schedule);
    document.addEventListener('focusin', schedule);
    document.addEventListener('focusout', schedule);
    update();
  }
});
