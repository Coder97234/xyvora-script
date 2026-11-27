# Xyvora Scripts - Free AI Agent for Roblox Studio

![Repo](https://img.shields.io/badge/repo-Coder97234%2Fxyvora--script-orange)
![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-lightgrey)
![License](https://img.shields.io/badge/license-GPL--3.0-blue)

**Xyvora Scripts** is a free browser extension that turns ChatGPT, DeepSeek, Gemini, Kimi, GLM, Qwen, Arena, Meta AI or 1min.AI into a Roblox Studio AI agent.
Control Roblox Studio with AI directly from your browser - read/edit scripts, run Luau, generate assets, all from a normal AI chat. No API key, no terminal, no coding needed.

> 🌐 **Repository: [github.com/Coder97234/xyvora-script](https://github.com/Coder97234/xyvora-script)** — setup guide, downloads and source. The free Lemonade.gg / Luamotion alternative for building Roblox games with AI.

Nine AI providers are supported: **DeepSeek** (chat.deepseek.com, recommended), **ChatGPT** (chatgpt.com), **Google Gemini** (gemini.google.com), **Kimi** (kimi.ai, Moonshot AI), **GLM** (chat.z.ai, Z.ai), **Qwen** (chat.qwen.ai), **Arena** (arena.ai, a multi-model playground), **Meta AI** (meta.ai) and **1min.AI** (app.1min.ai, an aggregator that runs GPT, Claude, Gemini, Grok, Llama, Qwen and DeepSeek in one chat). On 1min.AI, pick a CHAT model - the media generators (image/video/audio) cannot drive the agent. On ChatGPT, screenshots and image input are turned off on purpose: the free tier limits files and images on a separate quota from messages, so vision would only work part of the day. Gemini and Kimi can be unstable: Gemini tends to stop using the Roblox tools in long sessions, and Kimi sometimes uses its own native tools instead of the Roblox commands. On Arena, use **Direct** mode (Xyvora Scripts only supports Direct; it blocks Start in Battle / Side-by-Side / Agent modes). DeepSeek is the recommended provider.

> 💬 **Stuck? [Open an issue](https://github.com/Coder97234/xyvora-script/issues)** — bugs, setup problems and feature requests all live there.

> *Also known as: Xyvora Scripts Roblox, Xyvora Scripts free download, Roblox ChatGPT agent, Roblox DeepSeek agent, Roblox Gemini agent, Roblox Kimi agent, Roblox GLM agent, Roblox Qwen agent, Roblox Arena agent, Roblox Meta AI agent, Roblox Studio AI automation, Luau AI, MCP Roblox, lemonade alternative free, lemonade.gg alternative, free Roblox AI agent, free lemonade roblox alternative*

## ⚠️ Xyvora Scripts is Free and Open Source

Xyvora Scripts is 100% free and open-source under the GPL-3.0 licence. There is no paid version, no subscription, and no sign-in required to use the extension.

The only official source is this repository. If you come across a site or extension using the Xyvora Scripts name that asks for payment or account creation, it is **not** this project.

## How it works

```
AI chat (ChatGPT / DeepSeek / Gemini / Kimi / GLM / Qwen / Arena / Meta AI / 1min.AI, in your browser) -> Xyvora Scripts Extension -> Bridge (your PC) -> Roblox Studio
```

The extension runs inside the chat page (ChatGPT, DeepSeek, Gemini, Kimi, GLM, Qwen, Arena or Meta AI). When you type a request, it sends commands to the Bridge running on your PC, which drives Roblox Studio through the built-in MCP server.

## Setup

### 1. Download the project and install the extension

Grab the project from GitHub (**Code → Download ZIP**, or `git clone`) and extract it. The folder contains both the **Bridge** and the **`xyvora-extension`** folder.

To load the extension:

- Go to `edge://extensions` (Edge) or `chrome://extensions` (Chrome)
- Enable **Developer mode** (top right toggle)
- Click **Load unpacked**
- Select the `xyvora-extension` folder from the extracted zip

### 2. Start Roblox Studio and enable MCP

Open Studio and load a Place, then enable MCP (first time only):

- Click **Assistant AI** in the top bar
- Click **...** (top right of the Assistant panel)
- Click **Manage MCP Servers**
- Click **Enable Studio as MCP Server**

### 3. Run the Bridge

- **Windows:** double-click `start.bat` inside the extracted folder.
- **macOS:** double-click `MacOS_Start.command` inside the extracted folder. The first time, macOS will show a security warning ("could not verify... free of malware") - this is normal for any script downloaded outside the App Store, click **Done**, then go to **System Settings > Privacy & Security**, scroll to the bottom, and click **Open Anyway**. You only need to do this once.

A small window opens, that means the Bridge is running.

### 4. Start a session

Go to https://chat.deepseek.com (recommended), https://chatgpt.com, https://gemini.google.com, https://www.kimi.ai, https://chat.z.ai, https://chat.qwen.ai, https://arena.ai, https://www.meta.ai or https://app.1min.ai and open a new chat. The Xyvora Scripts bar appears above the input box. Click **Start session**. Type what you want to build.

> Only works on chat.deepseek.com, chatgpt.com, gemini.google.com, kimi.ai, chat.z.ai, chat.qwen.ai, arena.ai, meta.ai and app.1min.ai - it will not work on any other site.
> On Arena, keep the mode dropdown on **Direct** - Xyvora Scripts blocks Start in Battle / Side-by-Side / Agent modes (it only drives a single Direct reply).
> Gemini and Kimi can be unstable (model behavior, not the extension): Gemini may stop using the Roblox tools after a while, and Kimi may use its own native tools instead. If the AI starts answering in plain text instead of acting, remind it to use the commands or start a new session.

## What the AI can do

- Read and edit scripts
- Run Luau code directly in Studio
- Inspect the game tree and instances
- Generate meshes, materials, and models
- Browse and insert from the Creator Store
- Control play-testing
- **Remember your project across sessions** persistent project memory saved inside your place

## New in 1.7.0

- **ChatGPT works again.** chatgpt.com replaced its composer, its send button and its message markup in the September–October 2026 redesign: `#prompt-textarea`, `data-testid="send-button"` and `data-message-author-role` are all gone on signed-in accounts. Xyvora Scripts now recognises **every** layout ChatGPT ships (classic, 2026-09 search units, 2026-10 turn keys, 2026-11 share pages) and counts a nested turn once instead of twice. This is what made the bar sit on "waiting for reply" forever.
- **New provider: 1min.AI (app.1min.ai).** One chat, every model - GPT, Claude, Gemini, Grok, Llama, Qwen, DeepSeek. Written as a layered selector chain so it keeps working through redesigns; it warns you if a media generator is selected instead of a chat model.
- **DeepSeek: survives a contenteditable composer.** DeepSeek moved its input from a `<textarea>` to a Lexical contenteditable on its desktop client and some web accounts. The provider now types into either one (the old code wrote `.value` on a div and silently sent nothing).
- **Every provider hardened against a redesign.** Send buttons, composers and new-chat buttons now have fallback chains (Remix, Kimi, GLM, Meta, Gemini, Arena); before, one renamed selector left the agent unable to send at all. Arena also accepts a ProseMirror composer.
- **New contract test (`node test-providers.js`).** Loads all nine providers against a stub DOM and checks every member the core calls, that an empty page cannot throw, and that no selector string is malformed.

## New in 1.6.0

- **This is now Xyvora Scripts.** The name, icon, banner and in-page UI are all rebranded: the status bar reads **Xyvora**, and the panel, setup card, popup and manifest carry **Xyvora Scripts**. Nothing about how the agent works has changed.
- **New ember icon and banner.** The old zero-in-brackets mark is replaced by an X monogram in red-orange, so it is instantly recognisable in the toolbar.
- **Support links now point at this repository.** The panel's old tip section is now a **Project** section with links to the repository and its issue tracker, and the bar's link goes to GitHub instead of a Discord invite.
- **Upgrading from a ZeroScript build?** Your saved custom prompt and any extra MCP servers reset once, because they are stored under the renamed keys. Project memory inside your place lives at `game.ServerStorage.XyvoraScripts.Memory` now - copy the old `ZeroScript` folder across if you want to keep your notes.

## New in 1.5.5

- **DeepSeek: the agent starts again on the new unified model.** DeepSeek merged Instant, Expert and Vision into one model and removed the model picker, which left "Start Roblox agent" stuck on "DeepSeek mode not ready". Xyvora Scripts now recognises the new chat box, switches Search off and starts, with DeepThink left on.
- **DeepSeek: screenshots work on every chat.** Images no longer need the Vision tab (it is gone) - the unified model sees your Studio captures, one at a time or several in a row.

## New in 1.5.4

- **ChatGPT: the Xyvora Scripts bar is back above the composer.** ChatGPT redesigned its input box and renamed the layout slot the bar sits in. Xyvora Scripts kept asking for the old name, so the browser dropped the bar into a stray strip at the bottom right of the composer and squeezed the text field to nothing. The bar now takes the right row again, and it reads the layout live instead of trusting a fixed name, so the next redesign should not knock it out.
- **ChatGPT: long commands read cleanly on the new interface.** The same redesign replaced the code-block editor that used to hide line breaks and cut long lines off - the cause of the truncated commands fixed in 1.5.1. A 400-line block now reads back whole. If you are still on the old interface, the previous workaround is untouched.

## New in 1.5.3

- **Kimi moved to kimi.ai.** The old address, kimi.com, now asks for a Chinese phone number to sign in, which locked most people out. Open https://www.kimi.ai instead - the page is unchanged, the bar appears above the input box exactly as before. Reopen any Kimi tab you had on the old address.
- **DeepSeek: the Instant model can now run the agent.** Picking Instant used to leave "Start Roblox agent" spinning forever with no explanation, because only Expert and Vision were accepted. Choose Instant before starting and the session runs on it - much faster than Expert, without the reasoning pass. Images stay off on Instant just like on Expert; the Vision tab remains the only one that can see screenshots.
- **DeepSeek: a reply written in DeepSeek's own tool-call format no longer kills the turn.** DeepSeek occasionally answers with its internal markup instead of a Xyvora Scripts command. Nothing recognised it, so the tool never ran, the raw tags stayed on screen and the agent stopped dead with you waiting. It is now caught, hidden behind a tool chip like any other command, and DeepSeek is told to rewrite the call properly.
- **ChatGPT: the bar no longer clips into the composer's rounded corners.**

See [CHANGELOG.md](CHANGELOG.md) for older releases.

## Panel status

| Dot | Meaning |
|-----|---------|
| Green | Bridge + Studio ready (a place is open) |
| Yellow | Bridge OK, but Studio isn't usable yet - open Roblox Studio, load a place, or enable its MCP server (hover the dot for the exact reason) |
| Grey | Bridge offline - run start.bat (Windows) or MacOS_Start.command (macOS) |

## Supported AI sites

| Site | Composer | Notes |
|------|----------|-------|
| DeepSeek | textarea or contenteditable | recommended |
| ChatGPT | ProseMirror | screenshots off by design |
| Gemini | Quill | can stop using tools in long chats |
| Kimi | Lexical | may prefer its own tools |
| GLM (chat.z.ai) | textarea | — |
| Qwen | textarea | — |
| Arena | textarea / ProseMirror | Direct mode only |
| Meta AI | Lexical | — |
| 1min.AI | textarea or contenteditable | pick a chat model, not a media generator |

## Requirements

- Windows or macOS
- Roblox Studio (MCP support built-in)
- Microsoft Edge or Chrome
- Python 3.9+ (installed automatically on Windows, or install it yourself on macOS - see [python.org/downloads](https://www.python.org/downloads/))

## Support

Xyvora Scripts is free and open-source. If something is broken or missing, [open an issue](https://github.com/Coder97234/xyvora-script/issues) — that is the fastest way to get it fixed.

---

Credit: the idea for connecting other MCP servers (Blender, Sketchfab, etc.) alongside Roblox Studio came from [javnpa](https://github.com/javnpa).

Credit: macOS/Linux support contributed by [archivealf](https://github.com/archivealf).
