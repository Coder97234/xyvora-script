// SPDX-License-Identifier: GPL-3.0-or-later
// providers/1min.js - the 1min.AI (app.1min.ai) provider.
// Exports the same XVProvider interface as providers/deepseek.js and
// providers/chatgpt.js; the core (core/main.js) is provider-agnostic.
// To DISABLE 1min.AI support, remove this file from manifest.json (and its URL
// from background.js PROVIDER_URLS + manifest host_permissions + popup.js
// SUPPORTED_HOSTS + main.js AI_SITES).
//
// What 1min.AI is: a MULTI-MODEL aggregator ("every AI in one app"). One chat
// can run GPT, Claude, Gemini, Grok, Llama, Mistral, Qwen, DeepSeek and a large
// catalogue of image/video/audio models, and the model is picked in the
// composer, not by the URL - the SAME chat id is reused across models.
//
// DOM notes (structure-only; the signed-in app requires an account, so this
// file is written as a LAYERED heuristic, not a single brittle selector set):
//  - React SPA under app.1min.ai. Routes: /chat-with-ai/<uuid> for a chat,
//    /chat-with-ai for a new one. The chat id in the URL is stable, which is
//    what conversationKey uses.
//  - The composer is a textarea or a contenteditable div inside a <form>; we
//    accept both. sendCharBudget stays conservative (the free plan caps input
//    length per model) and the provider truncates politely.
//  - Assistant turns are plain markdown blocks with a copy button; there is no
//    per-message role attribute we can rely on, so turns are classified by
//    structure: a turn that echoes the composer's submitted text and carries no
//    markdown body is the user's, everything else with a body is the answer.
//  - Generation state: a stop button (aria-label "Stop"/"Cancel"), or the send
//    button flipping to a spinner/disabled state, plus stream growth.
//
// EVERY selector here is a fallback chain. If 1min.AI redesigns, the provider
// degrades to growth-based detection (which needs no selectors at all) instead
// of silently doing nothing.
// eslint-disable-next-line no-unused-vars
const XVProvider = (() => {
  "use strict";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let diag = () => {}; // injected by core via init()

  // ── Selector chains (most specific first) ─────────────────────────────────
  const SEL = {
    // The scrollable message list. Used only as a boundary for turn discovery.
    list: [
      "[data-testid*='chat-message-list']",
      "[data-testid*='message-list']",
      "[class*='message-list']",
      "[class*='chat-history']",
      "[class*='chat-container']",
    ],
    // Assistant markdown bodies.
    body: [
      "[data-testid*='assistant-message']",
      "[class*='markdown']",
      "[class*='prose']",
      "[class*='message-content']",
      "[class*='answer']",
    ],
    // A whole turn (user or assistant).
    turn: [
      "[data-testid*='message']",
      "[data-message-id]",
      "[class*='message-item']",
      "[class*='message-row']",
      "[class*='chat-message']",
    ],
    // Composer.
    editor: [
      "textarea[placeholder]",
      "form textarea",
      "div[contenteditable='true'][role='textbox']",
      "div[contenteditable='true']",
      "textarea",
    ],
    // Send / stop / new chat.
    send: [
      "form button[type='submit']",
      "button[data-testid*='send']",
      "button[aria-label*='Send']",
      "button[aria-label*='send']",
      "button[title*='Send']",
    ],
    stop: [
      "button[data-testid*='stop']",
      "button[aria-label*='Stop']",
      "button[aria-label*='stop']",
      "button[aria-label*='Cancel']",
      "button[title*='Stop']",
    ],
    newChat: [
      "a[href='/chat-with-ai']",
      "button[data-testid*='new-chat']",
      "button[aria-label*='New chat']",
      "button[aria-label*='New Chat']",
      "a[href*='chat-with-ai']",
    ],
    file: ["input[type='file']"],
    errors: [
      "[role='alert']",
      "[class*='error']",
      "[class*='toast']",
      "[class*='notification']",
    ],
  };

  const first = (sels, root) => {
    const scope = root || document;
    for (const s of sels) {
      try {
        const n = scope.querySelector(s);
        if (n && n.offsetParent !== null) return n;
      } catch {}
    }
    return null;
  };
  const allOf = (sels, root) => {
    const scope = root || document;
    const out = [];
    for (const s of sels) {
      try {
        for (const n of scope.querySelectorAll(s)) if (!out.includes(n)) out.push(n);
      } catch {}
    }
    return out;
  };

  const RE = {
    contextLimit:
      /context.{0,20}(length|limit|exceeded)|too many tokens|maximum.{0,20}(context|length)|message.{0,20}too long|token.{0,15}limit|input.{0,20}too long|reduce.{0,20}(the )?(length|size)/i,
    tooLong: /message.{0,20}too long|input.{0,20}too long|context.{0,20}(length|limit)/i,
    busy: /rate limit|too many requests|try again later|temporarily unavailable|something went wrong|quota|insufficient (credits|balance)|out of credits/i,
    continueBtn: /^(continue|continue generating|keep going|resume)$/i,
  };

  const timings = {
    GEN_IDLE_MS: 1800,
    REASON_IDLE_MS: 12000,
    WARMUP_MS: 45000,
    REASON_NOREPLY_MS: 120000,
    STABLE_MS: 9000,
    RESPONSE_TIMEOUT_MS: 300000,
  };

  // ── Text extraction ───────────────────────────────────────────────────────
  const BLOCK_TAGS = /^(?:P|DIV|PRE|LI|UL|OL|BLOCKQUOTE|H[1-6]|TABLE|TR|SECTION|ARTICLE|HR|CODE)$/;
  function textWithout(root, excludeSel) {
    if (!root) return "";
    let t = "";
    const breakLine = () => { if (t && !t.endsWith("\n")) t += "\n"; };
    const walk = (n) => {
      if (n.nodeType === 3) { t += n.nodeValue; return; }
      if (n.nodeType !== 1) return;
      if (excludeSel && n.matches && n.matches(excludeSel)) return;
      if (n.tagName === "BR") { t += "\n"; return; }
      // A <textarea> mirror (some editors keep one) is placeholder text.
      if (n.tagName === "TEXTAREA" || n.tagName === "SCRIPT" || n.tagName === "STYLE") return;
      // Code blocks: keep one line per rendered line, plus the <pre> boundary.
      if (n.tagName === "PRE") {
        breakLine();
        for (const c of n.childNodes) walk(c);
        breakLine();
        return;
      }
      const isBlock = BLOCK_TAGS.test(n.tagName);
      if (isBlock) breakLine();
      for (const c of n.childNodes) walk(c);
      if (isBlock) breakLine();
    };
    walk(root);
    return t;
  }

  // ── Turn discovery ────────────────────────────────────────────────────────
  // Without a reliable role attribute, a turn is classified by shape:
  //   • a body (markdown/prose) inside it  -> assistant
  //   • otherwise, if it is the LAST turn and its text matches what we sent
  //     (the core knows; we expose the element and let text decide) -> user
  // We therefore return BOTH lists and let itemText/firstUserTurn decide. To
  // stay deterministic we mark assistant turns by the presence of a body and
  // user turns by the absence of one.
  const bodyOf = (item) => first(SEL.body, item) || null;

  const allItems = () => {
    const list = first(SEL.list) || document.body;
    const nodes = allOf(SEL.turn, list).filter((n) => {
      // Keep only nodes that actually hold conversation text, and only the
      // OUTERMOST match of each nested cluster (same rule as chatgpt.js).
      const txt = (n.textContent || "").trim();
      if (txt.length < 1) return false;
      if (bodyOf(n) === n) return false;
      return true;
    });
    const out = [];
    for (const n of nodes) {
      let nested = false;
      for (const k of out) { try { if (k !== n && k.contains(n)) { nested = true; break; } } catch {} }
      if (!nested) out.push(n);
    }
    return out;
  };

  const isAssistantItem = (item) => !!item && !!bodyOf(item);
  const isUserItem = (item) => !!item && !bodyOf(item);
  const assistantItems = () => allItems().filter(isAssistantItem);
  const assistantCount = () => assistantItems().length;
  const userCount = () => allItems().filter(isUserItem).length;
  const lastAssistant = () => {
    const it = assistantItems();
    return it.length ? it[it.length - 1] : null;
  };
  const itemKey = (item) => {
    if (!item) return null;
    return (
      item.getAttribute("data-message-id") ||
      item.getAttribute("data-id") ||
      item.id ||
      null
    );
  };
  const lastAssistantId = () => itemKey(lastAssistant());

  function itemText(item) {
    if (!item) return "";
    const b = bodyOf(item);
    return textWithout(b || item);
  }
  function classifyText(item, excludeSel) {
    if (!item) return "";
    const b = bodyOf(item);
    return textWithout(b || item, excludeSel);
  }

  // ── Composer ──────────────────────────────────────────────────────────────
  const getEditor = () => first(SEL.editor);
  const editorText = () => {
    const e = getEditor();
    if (!e) return "";
    return e.tagName === "TEXTAREA" ? (e.value || "") : (e.textContent || "");
  };
  const chatIsEmpty = () => assistantItems().length === 0 && userCount() === 0;
  const isFreshChat = () => chatIsEmpty() && !!getEditor();

  const composerFrame = () => {
    const ed = getEditor();
    if (!ed) return null;
    return ed.closest("form") || ed.parentElement;
  };
  // The bar sits INSIDE the composer card so it never covers the model picker:
  // mount it just above the editor inside the same surface.
  function barMount() {
    const ed = getEditor();
    if (!ed) return null;
    const box = ed.closest("form") || ed.parentElement;
    if (!box) return null;
    let before = box.firstElementChild;
    if (before && before.id === "xv-bar") before = before.nextElementSibling;
    return { parent: box, before, inside: true };
  }
  const coverTarget = () => {
    const ed = getEditor();
    if (!ed) return null;
    return ed.closest("form") || ed.parentElement || ed;
  };

  // ── Send / stop ───────────────────────────────────────────────────────────
  const isStopBtn = (b) =>
    !!b && (b.matches(SEL.stop.join(",")) || SEL.stop.some((s) => { try { return b.matches(s); } catch { return false; } }));
  const submitButton = () => {
    const b = first(SEL.send);
    return b;
  };
  const sendButton = () => {
    const b = submitButton();
    return b && !isStopBtn(b) ? b : null;
  };
  const stopButton = () => first(SEL.stop);

  // ── Generation detection ──────────────────────────────────────────────────
  function streamText(item) {
    return item ? textWithout(bodyOf(item) || item, ".xv-chip") : "";
  }
  const streamLen = (item) => streamText(item === undefined ? lastAssistant() : item).length;

  let _streamMax = -1, _streamAt = 0, _streamItem = null;
  function sampleStream() {
    const item = lastAssistant();
    const len = streamText(item).length;
    const now = Date.now();
    if (item !== _streamItem || len < _streamMax - 400) {
      _streamItem = item; _streamMax = len; _streamAt = now; return;
    }
    if (len > _streamMax) { _streamMax = len; _streamAt = now; }
  }
  const grewWithin = (ms) => _streamMax > 1 && Date.now() - _streamAt < ms;

  let _stopSince = 0;
  function genActive() {
    sampleStream();
    const stop = !!stopButton();
    const now = Date.now();
    if (stop) {
      if (!_stopSince) _stopSince = now;
      return (now - _streamAt < 10000) || (now - _stopSince < 2500);
    }
    _stopSince = 0;
    // No stop control exposed: a disabled send button while the reply grows is
    // the fallback signal; otherwise trust growth alone.
    const send = sendButton();
    if (send && send.disabled && grewWithin(timings.GEN_IDLE_MS)) return true;
    return grewWithin(timings.GEN_IDLE_MS);
  }
  const isGenerating = genActive;
  const isBusyNow = genActive;
  const isHardGenerating = genActive;

  const turnHalted = () => false;

  function findContinueBtn() {
    for (const b of document.querySelectorAll("button")) {
      if (b.offsetParent === null) continue;
      if (RE.continueBtn.test((b.innerText || "").trim())) return b;
    }
    return null;
  }
  function clickContinueBtn() {
    const b = findContinueBtn();
    if (!b) return false;
    try { b.click(); return true; } catch { return false; }
  }

  function snapshot() {
    try {
      const it = lastAssistant();
      if (!it) return { th: 0, rp: 0 };
      return { th: 0, rp: (bodyOf(it) ? bodyOf(it).textContent || "" : "").length };
    } catch { return {}; }
  }

  function readAssistant() {
    const item = lastAssistant();
    if (!item) return { present: false, reply: "", thinking: "", item: null };
    return {
      present: true,
      reply: textWithout(bodyOf(item) || item, ".xv-chip").trim(),
      thinking: "",
      item,
    };
  }

  async function waitFor(pred, timeout) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      let v = false;
      try { v = pred(); } catch {}
      if (v) return true;
      await sleep(120);
    }
    return false;
  }

  // ── Typing ────────────────────────────────────────────────────────────────
  // Free plans cap the prompt length per model, so injected text (the system
  // prompt) is trimmed rather than bounced back as an error.
  const SEND_CAP = 30000;
  function truncateForSend(text) {
    const s = String(text || "");
    if (s.length <= SEND_CAP) return s;
    diag("send.truncated", { from: s.length, to: SEND_CAP });
    return s.slice(0, SEND_CAP - 80) + "\n\n[…truncated to fit 1min.AI's input limit]";
  }

  function setTextareaValue(ta, text) {
    ta.focus();
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype, "value"
    );
    if (setter && setter.set) setter.set.call(ta, text);
    else ta.value = text;
    // React only notices a controlled input through a real event.
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    ta.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function selectAll(ed) {
    ed.focus();
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(ed);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  async function typeEditorText(ed, text) {
    if (ed.tagName === "TEXTAREA") { setTextareaValue(ed, text); return; }
    selectAll(ed);
    const lines = String(text).split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (lines[i]) document.execCommand("insertText", false, lines[i]);
      if (i < lines.length - 1) document.execCommand("insertLineBreak");
      if (i && i % 40 === 0) await sleep(0);
    }
    try {
      ed.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, inputType: "insertText" }));
    } catch {
      try { ed.dispatchEvent(new Event("input", { bubbles: true })); } catch {}
    }
  }

  async function typeAndSend(text, images) {
    const ed = getEditor();
    if (!ed) throw new Error("1min.AI input box not found");
    text = truncateForSend(text);
    await typeEditorText(ed, text);
    if (images && images.length) {
      try { await attachImages(images); } catch {}
      await waitFor(() => editorText().trim() === "" || !!stopButton(), 25000);
      return;
    }
    await waitFor(() => !!sendButton(), 2000);
    const btn = sendButton();
    if (btn && !btn.disabled) { try { btn.click(); return; } catch {} }
    // Enter sends when the button is missing or disabled.
    const o = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
    ed.dispatchEvent(new KeyboardEvent("keydown", o));
    ed.dispatchEvent(new KeyboardEvent("keyup", o));
  }

  function stopGeneration() {
    const b = stopButton();
    if (b) try { b.click(); } catch {}
  }

  // Nothing to enforce beyond having a composer. 1min.AI's model picker is the
  // user's choice: unlike Arena there is no "battle" mode that breaks the loop,
  // but a media model (image/video generator) DOES break it - see modeWarning.
  function enforceComposer() { return { ready: true }; }
  async function ensureComposerReady(reason) {
    diag("mode_ready", { reason, provider: "1min" });
    return { ready: !!getEditor() };
  }

  // Warn (do not block) when the selected model is a media generator: those
  // have no chat replies, so the agent would wait forever for a message that
  // cannot exist. Detected from the model chip's text.
  const MEDIA_RE = /\b(dall[- ]?e|stable diffusion|midjourney|flux|sd ?xl|image|video|audio|music|speech|tts|whisper|veo|sora|runway|kling|suno|elevenlabs)\b/i;
  function modeWarning() {
    try {
      const chip = document.querySelector(
        "[data-testid*='model'], [class*='model-select'], [class*='model-picker'], [class*='current-model']"
      );
      const label = chip ? (chip.innerText || chip.textContent || "").trim() : "";
      if (label && MEDIA_RE.test(label)) {
        return `1min.AI is set to <b>${label.replace(/[<>&]/g, "")}</b>, which generates media instead of chatting. Pick a chat model (e.g. GPT, Claude, Gemini, DeepSeek) for the agent to work.`;
      }
    } catch {}
    return "";
  }

  function pausedNotice() {
    for (const el of document.querySelectorAll("div,p,section")) {
      if (el.offsetParent === null || el.children.length > 6) continue;
      const t = (el.innerText || "").trim();
      if (t.length > 12 && t.length < 400 && RE.busy.test(t)) return t.slice(0, 240);
    }
    return null;
  }

  function scanError() {
    try {
      for (const el of document.querySelectorAll(SEL.errors.join(","))) {
        if (el.offsetParent === null) continue;
        if (el.closest("[class*='message']")) continue; // model text, not chrome
        const t = (el.innerText || "").trim();
        if (t.length > 8 && t.length < 600 && RE.contextLimit.test(t)) return t.slice(0, 240);
      }
      return pausedNotice();
    } catch { return null; }
  }
  const isTooLongMsg = (text) => RE.tooLong.test(text);
  const isBusyMsg = (text) => RE.busy.test(text);

  // ── Images (model-dependent; best effort) ─────────────────────────────────
  function fileFromImage(img, i) {
    try {
      const b64 = String(img.dataUrl || img.url || "").split(",")[1] || "";
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
      const ext = (img.mime || "image/png").split("/")[1] || "png";
      return new File([arr], `xyvora_${Date.now()}_${i}.${ext}`, { type: img.mime || "image/png" });
    } catch { return null; }
  }
  async function attachImages(images) {
    const input = first(SEL.file);
    if (!input || !images || !images.length) return false;
    try {
      const dt = new DataTransfer();
      images.map(fileFromImage).filter(Boolean).forEach((f) => dt.items.add(f));
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    } catch { return false; }
  }
  function clearAttachments() {}

  // ── Session plumbing ──────────────────────────────────────────────────────
  function findNewChatButton() { return first(SEL.newChat); }
  async function openNewChat() {
    const b = findNewChatButton();
    if (!b) return false;
    try { b.click(); return true; } catch { return false; }
  }
  // The chat id in the URL is the conversation identity; a brand-new chat has
  // no id yet, which reads as "".
  const conversationKey = () => {
    const m = location.pathname.match(/\/chat-with-ai\/([0-9a-f-]{8,})/i);
    return m ? "/chat-with-ai/" + m[1] : "";
  };

  function installSendHooks(handlers) {
    document.addEventListener(
      "keydown",
      (e) => {
        if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
        const ed = getEditor();
        if (!ed || !ed.contains(e.target)) return;
        if (!editorText().trim()) return;
        if (handlers.isBlocked()) return;
        if (!handlers.isStarted()) {
          if (!chatIsEmpty()) return;
          handlers.onBlockedAttempt();
          return;
        }
        handlers.onUserMessage(assistantCount());
      },
      true
    );
    document.addEventListener(
      "click",
      (e) => {
        if (!getEditor()) return;
        const btn = e.target && e.target.closest && e.target.closest("button");
        if (!btn) return;
        if (isStopBtn(btn)) { handlers.onNativeStop(); return; }
        const isSend = SEL.send.some((s) => { try { return btn.matches(s); } catch { return false; } });
        if (!isSend) return;
        if (btn.disabled) return;
        if (handlers.isBlocked()) return;
        if (!handlers.isStarted()) {
          if (!chatIsEmpty()) return;
          handlers.onBlockedAttempt();
          return;
        }
        handlers.onUserMessage(assistantCount());
      },
      true
    );
  }

  // Hide the raw command: find the smallest block that holds the markers.
  function findToolBlockSpot(item, chip) {
    const roots = item.querySelectorAll("pre, p, li, div");
    let a = null, b = null;
    for (const n of roots) {
      const t = n.textContent || "";
      if (a === null && t.includes("###LUA###")) a = n;
      if (t.includes("###END_LUA###")) { b = n; break; }
    }
    if (a && b) {
      let n = a;
      let guard = 0;
      while (n && n !== item && guard++ < 500) {
        n.classList.add("xv-tool-hide");
        if (n === b) break;
        n = n.nextElementSibling;
      }
      return { parent: a.parentElement, ref: a };
    }
    // JSON command block: hide the <pre>-ish node that carries it.
    for (const n of roots) {
      const t = n.textContent || "";
      if (/"command"\s*:/.test(t) && t.length < 20000) {
        n.classList.add("xv-tool-hide");
        return { parent: n.parentElement, ref: n };
      }
    }
    return null;
  }

  return {
    id: "onemin",
    displayName: "1min.AI",
    // Vision depends on the selected model, so screenshots are always offered;
    // a text-only model simply refuses the attachment.
    supportsVision: true,
    timings,
    // The turn list re-renders as the reply streams, so anchor chips at the turn
    // element (outside the markdown body) like Meta does.
    chipAtItemLevel: true,
    chipAppend: true,
    // No stable per-turn id and no virtualization contract: keep the core's
    // count-based watcher (it re-checks by text as well).
    reliableCounts: false,
    init({ diag: d } = {}) {
      if (d) diag = d;
      try { document.documentElement.setAttribute("data-xv-1min-ver", "2026-11_heuristic"); } catch {}
    },
    // turns
    allItems, isUserItem, isAssistantItem, itemText, classifyText,
    assistantCount, userCount, lastAssistant, lastAssistantId, itemKey, readAssistant,
    streamLen, snapshot,
    // composer / state
    getEditor, editorText, chatIsEmpty, isFreshChat, composerFrame, barMount,
    coverTarget, coverMaxH: 280,
    setInputLock(on) {
      const ed = getEditor();
      if (ed) { try { ed.setAttribute("contenteditable", on ? "false" : "true"); } catch {} }
    },
    typeAndSend, stopGeneration,
    isGenerating, isBusyNow, isHardGenerating,
    genDebug: () => ({ stop: !!stopButton(), grew: grewWithin(timings.GEN_IDLE_MS) }),
    enforceComposer, ensureComposerReady, modeWarning,
    turnHalted, findContinueBtn, clickContinueBtn,
    scanError, isTooLongMsg, isBusyMsg,
    // actions
    attachImages, clearAttachments, conversationKey, openNewChat,
    installSendHooks, findToolBlockSpot,
  };
})();
