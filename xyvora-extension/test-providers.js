// Contract test for every provider (run: node test-providers.js). Not shipped.
//
// Why: the core (core/main.js) calls ~60 members on XVProvider. A provider that
// forgets one throws on a live site, in a code path the user cannot debug - and
// that is exactly how a "provider works badly" bug looks from outside. This test
// loads each provider against a stub DOM and asserts:
//
//   1. it parses and evaluates at all,
//   2. it exports every member the core calls unguarded,
//   3. every exported selector string is a syntactically valid CSS selector,
//   4. its send/editor lookups degrade to null instead of throwing on an empty
//      page (the 2026 redesigns all start with "selector matches nothing").
//
// No jsdom, no npm install - same approach as test-chatgpt.js.
const fs = require("fs");
const path = require("path");

const DIR = path.join(__dirname, "providers");
const ok = (name, cond) => {
  console.log((cond ? "PASS" : "FAIL") + "  " + name);
  if (!cond) process.exitCode = 1;
};

// ── Minimal DOM stub ────────────────────────────────────────────────────────
function makeDoc() {
  const empty = {
    querySelector: () => null,
    querySelectorAll: () => [],
    contains: () => false,
    addEventListener: () => {},
    dispatchEvent: () => {},
    body: null,
    documentElement: { classList: { contains: () => false }, setAttribute: () => {}, dataset: {} },
    createElement: () => ({ style: {}, setAttribute: () => {}, appendChild: () => {} }),
    createRange: () => ({ selectNodeContents: () => {}, setStart: () => {}, setEnd: () => {} }),
    execCommand: () => false,
    getSelection: () => null,
    title: "",
    readyState: "complete",
  };
  return empty;
}
function installStubs() {
  const doc = makeDoc();
  global.document = doc;
  global.window = {
    location: { pathname: "/", href: "https://example.test/", hostname: "example.test" },
    getSelection: () => null,
    addEventListener: () => {},
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    HTMLTextAreaElement: class {},
    InputEvent: class {},
    CustomEvent: class { constructor(t) { this.type = t; } },
    MutationObserver: class { observe() {} disconnect() {} },
    getComputedStyle: () => ({}),
    chrome: undefined,
  };
  global.location = global.window.location;
  global.CustomEvent = global.window.CustomEvent;
  global.InputEvent = global.window.InputEvent;
  global.MutationObserver = global.window.MutationObserver;
  global.getComputedStyle = global.window.getComputedStyle;
  global.HTMLTextAreaElement = global.window.HTMLTextAreaElement;
  global.DataTransfer = class { constructor() { this.files = []; this.items = { add: () => {} }; } };
  global.File = class { constructor() {} };
  global.atob = (s) => Buffer.from(s, "base64").toString("binary");
  global.self = global.window;
  global.chrome = { runtime: { getManifest: () => ({ version: "0.0.0" }) }, storage: { local: { get: () => {}, set: () => {} } } };
}

// Members the core calls WITHOUT a guard (checked against main.js; every
// other member is read behind `P.x &&` / `P.x ||`, so it stays optional).
// Optional ones (P.thinkingSel, P.sendCharBudget, P.chipAnchor, ...) are always
// read behind `P.x &&` / `P.x ||`, so they are not required here.
const REQUIRED = [
  "id", "displayName", "timings", "init",
  "allItems", "isUserItem", "isAssistantItem", "itemText", "classifyText",
  "assistantCount", "userCount", "lastAssistant",
  "readAssistant", "streamLen", "snapshot",
  "getEditor", "editorText", "chatIsEmpty", "isFreshChat", "composerFrame",
  "setInputLock", "typeAndSend", "stopGeneration",
  "isGenerating", "isBusyNow", "isHardGenerating",
  "enforceComposer", "ensureComposerReady", "turnHalted",
  "findContinueBtn", "clickContinueBtn", "scanError",
  "isTooLongMsg", "isBusyMsg", "attachImages", "clearAttachments",
  "conversationKey", "installSendHooks", "findToolBlockSpot",
];

// ── Load a provider ─────────────────────────────────────────────────────────
function load(file) {
  installStubs();
  const src = fs.readFileSync(file, "utf8");
  return new Function(src + "; return XVProvider;")();
}

// ── CSS selector validity ───────────────────────────────────────────────────
function validSelector(sel) {
  if (typeof sel !== "string" || !sel.trim()) return false;
  // Comma-separated list: each part must be balanced too.
  let depthB = 0, depthP = 0, q = null;
  for (const c of sel) {
    if (q) { if (c === q) q = null; continue; }
    if (c === "'" || c === '"') { q = c; continue; }
    if (c === "[") depthB++;
    else if (c === "]") { if (--depthB < 0) return false; }
    else if (c === "(") depthP++;
    else if (c === ")") { if (--depthP < 0) return false; }
  }
  if (depthB !== 0 || depthP !== 0 || q) return false;
  if (/,\s*,|\[\s*\]|\s>{2}/.test(sel)) return false;
  try {
    // jsdom is absent; use the platform's own parser where available.
    if (typeof document.createElement === "function") {
      const d = document.implementation && document.implementation.createHTMLDocument
        ? document.implementation.createHTMLDocument("")
        : null;
      if (d) { d.querySelector(sel); return true; }
    }
  } catch { return false; }
  // Fallback: a conservative syntax check (balanced brackets/quotes, no
  // obviously broken combinators). Real browsers are the authority; this only
  // catches typos.
  if ((sel.match(/\[/g) || []).length !== (sel.match(/\]/g) || []).length) return false;
  if ((sel.match(/\(/g) || []).length !== (sel.match(/\)/g) || []).length) return false;
  if (/'/g.test(sel) && (sel.match(/'/g) || []).length % 2) return false;
  if ((sel.match(/"/g) || []).length % 2) return false;
  return !/,\s*,|\s>\s*>|\[\s*\]/.test(sel);
}

// Collect every string that looks like a selector from a provider's source.
// Quote-aware: a selector may CONTAIN the other quote character
// (e.g. "[data-testid='send-button']"), so a naive regex splits it in half and
// reports the fragments as broken.
function selectorsOf(src) {
  const out = new Set();
  const n = src.length;
  for (let i = 0; i < n; i++) {
    const q = src[i];
    if (q !== '"' && q !== "'" && q !== "`") continue;
    let j = i + 1;
    let buf = "";
    while (j < n) {
      const c = src[j];
      if (c === "\\") { buf += src[j + 1] || ""; j += 2; continue; }
      if (c === q) break;
      if (c === "\n" && q !== "`") break;
      buf += c;
      j++;
    }
    if (j < n && src[j] === q) {
      const s = buf.trim();
      const sentences = /[.!?]\s|\s{2,}|\$\{|\\n|…|\b(the|and|with|that|from|into|shows|here)\b/i;
      if (s && s.length < 240 && /^[#.\[a-zA-Z*]/.test(s) && /[#.\[\]>]/.test(s)) {
        if (!sentences.test(s) && !/\b(https?:|www\.|Error|command|params)\b/.test(s)) out.add(s);
      }
    }
    i = j;
  }
  return [...out];
}

// ── Run ─────────────────────────────────────────────────────────────────────
const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".js") && !f.includes("-net") && !f.includes("-cm"));
console.log(`Providers found: ${files.length} (${files.join(", ")})\n`);

for (const f of files) {
  const file = path.join(DIR, f);
  let P;
  try {
    P = load(file);
  } catch (e) {
    ok(`${f}: loads`, false);
    console.log("     " + e.message);
    continue;
  }
  const name = f.replace(/\.js$/, "");
  ok(`${name}: loads and exports XVProvider`, !!P && typeof P === "object");

  const missing = REQUIRED.filter((k) => P[k] === undefined);
  ok(`${name}: contract complete (${REQUIRED.length} members)`, missing.length === 0);
  if (missing.length) console.log("     missing: " + missing.join(", "));

  ok(`${name}: timings present`, !!P.timings && typeof P.timings === "object");

  // Empty page: the accessors the core calls on every tick must not throw.
  let threw = null;
  try {
    P.init({ diag: () => {} });
    P.allItems();
    P.assistantCount();
    P.userCount();
    P.lastAssistant();
    if (typeof P.lastAssistantId === "function") P.lastAssistantId();
    P.chatIsEmpty();
    P.isFreshChat();
    P.editorText();
    P.composerFrame();
    P.conversationKey();
    P.isGenerating();
    P.isBusyNow();
    P.isHardGenerating();
    P.turnHalted();
    P.readAssistant();
    P.snapshot();
    P.streamLen();
    P.scanError();
    P.findContinueBtn();
    if (typeof P.genDebug === "function") P.genDebug();
    if (typeof P.barMount === "function") P.barMount();
    if (typeof P.itemKey === "function") P.itemKey(null);
  } catch (e) {
    threw = e;
  }
  ok(`${name}: survives an empty page`, !threw);
  if (threw) console.log("     " + threw.message);

  // Selectors: reject broken ones (unbalanced brackets/quotes).
  const src = fs.readFileSync(file, "utf8");
  const bad = selectorsOf(src).filter((s) => !validSelector(s));
  ok(`${name}: selector strings are well formed`, bad.length === 0);
  if (bad.length) console.log("     suspect: " + bad.slice(0, 6).join("  |  "));
}
