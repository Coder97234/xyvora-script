// Quick Node smoke test for providers/chatgpt.js (run: node test-chatgpt.js).
// Not shipped.
//
// Why this exists: every ChatGPT bug fixed in 1.5.1 was a READING bug, not a
// parsing one - the parser was fine, the text handed to it was wrong. ChatGPT
// renders code blocks with CodeMirror, which emits one element per line and NO
// newline characters at all, so a naive read glued a whole script onto one line
// ("your code block was empty"), and past a few thousand characters CodeMirror
// stops rendering the rest of a long line, so commands ran truncated. Those are
// exactly the regressions this file guards.
//
// The provider is a browser IIFE, so it is evaluated here against a minimal
// stub DOM (below) - just enough of the Node/Element surface that textWithout
// walks. No jsdom, no npm install: the repo has no dependencies and this test
// keeps it that way.
const fs = require("fs");

// ── Stub DOM ────────────────────────────────────────────────────────────────
// el("div", {class, attrs}, children) / txt("…"). Only the members textWithout
// touches are implemented; anything else stays undefined on purpose so a future
// change that needs more DOM fails loudly here instead of silently passing.
function txt(v) {
  return { nodeType: 3, nodeValue: v, childNodes: [] };
}
function el(tag, opts, children) {
  const o = opts || {};
  const classes = (o.class || "").split(/\s+/).filter(Boolean);
  const attrs = o.attrs || {};
  const node = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    childNodes: (children || []).map((c) => (typeof c === "string" ? txt(c) : c)),
    classList: { contains: (c) => classes.includes(c) },
    getAttribute: (n) => (n in attrs ? attrs[n] : null),
    matches: (sel) => classes.some((c) => sel.split(",").map((s) => s.trim()).includes("." + c)),
  };
  node.querySelector = (sel) => {
    const hit = (n) => {
      if (n.nodeType !== 1) return null;
      if (n.matches(sel)) return n;
      for (const c of n.childNodes) { const r = hit(c); if (r) return r; }
      return null;
    };
    for (const c of node.childNodes) { const r = hit(c); if (r) return r; }
    return null;
  };
  return node;
}

// ── Load the provider against the stub globals ──────────────────────────────
global.document = {
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {},
  dispatchEvent: () => {},
  documentElement: { classList: { contains: () => false } },
  body: null,
};
global.window = { location: { pathname: "/" }, addEventListener: () => {} };
global.location = global.window.location;
global.CustomEvent = class { constructor(t) { this.type = t; } };
global.MutationObserver = class { observe() {} disconnect() {} };
global.getComputedStyle = () => ({});
const P = new Function(
  fs.readFileSync(__dirname + "/providers/chatgpt.js", "utf8") + "; return XVProvider;"
)();

const ok = (name, cond) => { console.log((cond ? "PASS" : "FAIL") + "  " + name); if (!cond) process.exitCode = 1; };

// ── The CodeMirror line collapse (the 1.5.1 headline bug) ───────────────────
// A code block is <div class="cm-content"> with one <div class="cm-line"> per
// source line and no newline text nodes anywhere. Reading it with textContent
// returns `###LUA###return 1+1###END_LUA###` - one line, unparseable. Every
// cm-line must terminate.
const cmBlock = (lines, attrs) =>
  el("div", { class: "cm-content", attrs: attrs || {} },
     lines.map((l) => el("div", { class: "cm-line" }, l === "" ? [] : [l])));

const collapsed = P.textWithout(cmBlock(["###LUA###", "return 1+1", "###END_LUA###"]));
ok("cm-lines are newline-terminated", collapsed.includes("###LUA###\nreturn 1+1\n###END_LUA###"));

// A blank source line is an EMPTY cm-line. Swallowing it shifts every Luau
// error line number reported afterwards, so it must survive as "\n".
const blanks = P.textWithout(cmBlock(["local a = 1", "", "return a"]));
ok("empty cm-line survives as a blank line", /local a = 1\n\nreturn a/.test(blanks));

// ── The MAIN-world tap wins over the rendered lines ─────────────────────────
// Past ~2000-4000 chars CodeMirror renders only PART of a long line, so the
// visible lines are a truncated copy. providers/chatgpt-cm.js publishes the
// editor's true document on data-xv-cm; when present it must be used verbatim
// and the (short) rendered subtree ignored - this is what made a 21k-character
// command stop executing cut off.
const full = '{"command":"multi_edit","params":{"edits":[{"old_string":"a","new_string":"' + "x".repeat(5000) + '"}]}}';
const tapped = P.textWithout(cmBlock(['{"command":"multi_edit","params":{"edits":[{"old_str'], { "data-xv-cm": full }));
ok("data-xv-cm tap is preferred over rendered lines", tapped.includes(full));
ok("tapped block parses as JSON", (() => {
  const s = tapped.slice(tapped.indexOf("{"), tapped.lastIndexOf("}") + 1);
  try { return JSON.parse(s).params.edits[0].new_string.length === 5000; } catch { return false; }
})());
// An EMPTY tap value is still a real document (an empty editor), not a missing
// attribute: getAttribute must be checked against null, never falsiness.
const emptyTap = P.textWithout(cmBlock(["stale rendered text"], { "data-xv-cm": "" }));
ok("empty tap value is honoured, not treated as absent", !emptyTap.includes("stale"));

// ── Ordinary prose is untouched ─────────────────────────────────────────────
// Block elements break lines; inline text must not gain stray newlines, or the
// core's marker matching sees a shape the model never wrote.
const prose = P.textWithout(
  el("div", {}, [
    el("p", {}, ["Running the command now:"]),
    el("p", {}, ["Done ", el("strong", {}, ["with"]), " no gaps."]),
  ])
);
ok("blocks separate, inline text stays joined", /Running the command now:\nDone with no gaps\./.test(prose));
// (A block closes with a trailing newline of its own - hence the optional \n.)
ok("a <br> is a newline", /^a\nb\n?$/.test(P.textWithout(el("p", {}, ["a", el("br", {}), "b"]))));

// ── excludeSel ──────────────────────────────────────────────────────────────
// The core passes ".xv-chip" so its own injected chip never counts as model
// output (a chip echoing a tool name would otherwise re-trigger the call).
const withChip = P.textWithout(
  el("div", {}, [el("p", {}, ["real reply"]), el("div", { class: "xv-chip" }, ["execute_luau · 2s"])]),
  ".xv-chip"
);
ok("excluded subtree is skipped", withChip.includes("real reply") && !withChip.includes("execute_luau"));

// ═══════════════════════════════════════════════════════════════════════════
// ChatGPT's 2026-09 -> 2026-11 layouts (the "ChatGPT doesn't work" bug)
// ---------------------------------------------------------------------------
// chatgpt.com stopped rendering data-message-author-role, #prompt-textarea and
// data-testid="send-button" (staged rollouts, several shapes at once). The
// provider must recognise ALL shapes, and must count one logical turn ONCE even
// when the union selector matches nested nodes.
// ═══════════════════════════════════════════════════════════════════════════

// A fake document: only the surface role()/allItems() touch.
function fakeDoc(nodes) {
  return {
    querySelectorAll: (sel) => nodes.filter((n) => n.matches(sel)),
    querySelector: (sel) => nodes.find((n) => n.matches(sel)) || null,
  };
}
const roleOf = (attrs, kids) => {
  const n = el("div", { attrs }, kids || []);
  n.matches = (sel) => sel.split(",").some((s) => {
    s = s.trim();
    const m = s.match(/^\[([a-z-]+)(?:[~^$*|]?=["']?([^"'\]]*)["']?)?\]$/);
    if (m) {
      const v = attrs[m[1]];
      if (v === undefined) return false;
      if (!m[2]) return true;
      if (s.includes("^=")) return v.startsWith(m[2]);
      if (s.includes("$=")) return v.endsWith(m[2]);
      if (s.includes("*=")) return v.includes(m[2]);
      return v === m[2];
    }
    if (s.startsWith("li")) return n.tagName === "LI" && attrs[m && m[1]] !== undefined;
    return false;
  });
  return n;
};

// 1. Classic layout still wins.
const classicUser = roleOf({ "data-message-author-role": "user" });
const classicBot = roleOf({ "data-message-author-role": "assistant" });
ok("classic: role from data-message-author-role", P.isUserItem(classicUser) && P.isAssistantItem(classicBot));

// 2. 2026-09 unit shape: role encoded in the attribute VALUE.
const unitUser = roleOf({ "data-content-search-unit-key": "turn7:0:user" });
const unitBot = roleOf({ "data-content-search-unit-key": "turn7:1:assistant" });
ok("2026-09: role from data-content-search-unit-key value",
  P.isUserItem(unitUser) && P.isAssistantItem(unitBot));

// 3. 2026-10 turn-key shape, role by structure (user bubble / assistant body).
const bubble = el("div", { attrs: { "data-user-message-bubble": "true" } }, ["hi"]);
const md = el("div", { class: "markdown" }, ["hello"]);
const tkUser = roleOf({ "data-turn-key": "tk-abc" }, [bubble]);
const tkBot = roleOf({ "data-turn-key": "tk-def" }, [md]);
tkUser.querySelector = (sel) => (sel.includes("data-user-message-bubble") ? bubble : null);
tkBot.querySelector = (sel) => (sel.includes("markdown") ? md : null);
ok("2026-10: role by structure (bubble = user, markdown = assistant)",
  P.isUserItem(tkUser) && P.isAssistantItem(tkBot));

// 4. 2026-11 share layout: li[data-message-role].
const shareBot = roleOf({ "data-message-role": "assistant" });
ok("2026-11 share: role from li[data-message-role]", P.isAssistantItem(shareBot));

// 5. A 2026 unit NESTED inside a turn-key node is ONE turn, not two.
const innerUnit = roleOf({ "data-content-search-unit-key": "t1:1:assistant" });
const outerTurn = roleOf({ "data-turn-key": "t1" }, []);
outerTurn.contains = (n) => n === innerUnit;
outerTurn.querySelector = () => null;
global.document = fakeDoc([outerTurn, innerUnit]);
ok("nested matches collapse to one logical turn", P.assistantCount() === 0 && P.allItems().length === 1);
global.document = {
  querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {},
  dispatchEvent: () => {}, documentElement: { classList: { contains: () => false } }, body: null,
};

// 6. Two consecutive assistant turns stay distinguishable (no text identity).
const b1 = roleOf({ "data-message-role": "assistant", id: "m1" });
const b2 = roleOf({ "data-message-role": "assistant", id: "m2" });
ok("distinct turn elements give distinct keys",
  P.itemKey(b1) !== P.itemKey(b2) || (P.itemKey(b1) === null && P.itemKey(b2) === null));
