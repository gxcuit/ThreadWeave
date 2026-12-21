# <img src="./public/icon/128.png" width="32" height="32" align="absmiddle" alt="ThreadWeave" /> ThreadWeave (语织) — Curate & Export Multi-Turn AI Chats as Structured Markdown

English | [简体中文](./README.zh-CN.md)

> Weave messy multi-turn AI conversations into clean, structured Markdown notes.

A browser extension built for **ChatGPT** and **Google Gemini** long conversations (powered by **WXT + React + TypeScript + Manifest V3**). It solves the biggest pain points of exporting linear AI chats: **follow-up questions detached from the paragraphs they refer to**, **off-track or hallucinated turns cluttering the thread**, and **corrections buried at the bottom of the conversation**.

## What's new in v0.4.0

- Selecting text and choosing **Add to Export** now leaves a yellow background and underline in the original answer.
- Highlight locations are saved locally with clips and restored after refresh or when unchanged content is mounted again. Removing or clearing clips also removes their highlights.
- Changed or ambiguous answers are skipped rather than highlighted incorrectly. Re-select an older clip to add its highlight; Markdown export stays unchanged.

[View the v0.4.0 release and download](https://github.com/gxcuit/ThreadWeave/releases/tag/v0.4.0)

### Previous: v0.3.0

- The conversation outline remembers questions and answer headings as you browse. Choose **Top** to load earlier entries.
- The curation studio docks beside the original chat (or below it on narrow screens) and shows individual turn details on demand.
- Improved long-chat reading on ChatGPT and older-message loading on Gemini. The popup and in-page controls support English, Simplified Chinese, and Traditional Chinese.

[View the v0.3.0 release and download](https://github.com/gxcuit/ThreadWeave/releases/tag/v0.3.0)

## Visual Walkthrough

The screenshots below use the built-in Playground's sample conversation. Some Studio controls are not yet translated.

### Jump with the conversation outline

Open **Outline** at the bottom right. It starts with the latest loaded questions and headings without moving the chat. Choose **Top** to load earlier entries, including those in the middle of a long chat. **Bottom** returns to the newest message without clearing the outline. Click any entry to jump back to it. Reloading the page or switching chats clears the outline.

![Conversation outline with Top and Bottom controls](./docs/screenshots/conversation-outline.png)

### 1. In-Page Quote Follow-Up & Block-Level Clipping
Highlight any text in an AI response to reveal the floating **"Follow up on this | Add to Export"** pill, or hover to the left of any paragraph, list item, or code block to click `+` and collect key blocks on the fly.

After **Add to Export**, the selected passage stays highlighted in the original answer. Open **Selected Clips Only** to review or remove it. The screenshot below predates persistent highlights.

![In-Page Selection & Block Clipping](./docs/screenshots/in-page-clipping.png)

### 2. Docked Curation Studio

Open the workbench from the small bottom-right icon (`Alt+Shift+E`). On wide screens the original conversation stays scrollable and selectable on the left. The dock shows a list of turns, not a second copy of the answers. Click a question to locate its loaded answer, or open one turn to edit paragraphs or attach follow-ups. The dock moves to the bottom in narrow windows.

![Docked curation studio beside the original conversation](./docs/screenshots/curation-studio.png)

### 3. Selective Clips Export ("Selected Clips Only")
Skip exporting an entire marathon chat when you only need a few answers—switch to **Selected Clips Only** to review your highlighted snippets and blocks with YAML Frontmatter and live Markdown rendering, then copy or download `.md`.

![Selective Clips Export](./docs/screenshots/selective-clips.png)

### 4. On-Demand "✨ AI Prune & Restructure"
By default, the prompt asks the model to group notes by topic, keep the original explanations, code, and examples, and place follow-ups alongside the passages they clarify. It asks the model to apply corrections established in the conversation and flag unresolved questions for review. Choose **Concise notes by topic** for a shorter version.

![AI Prune & Restructure](./docs/screenshots/ai-restructure.png)

---

## Key Features

1. **High-Fidelity Parsing & Full Virtualized Long-Chat Extraction (ChatGPT & Gemini)**
   - Open the conversation using the site's own sidebar and choose **Curate and export** to scan ChatGPT's virtualized turns or load older Gemini messages. The export covers only what the site can load in the current conversation.
   - Cleanly preserves headings, fenced code blocks (stripping UI noise such as `Copy code` buttons), Markdown tables, and KaTeX / `data-math` equations (`$...$` / `$$...$$`), while filtering out citation badges and collapsed chain-of-thought panels.
2. **Selective Clipping & Export (Text Selection & Hover `+` Handle)**
   - **Select-to-Clip**: Highlight any text in an AI response and click **"Add to Export"** right next to **"Follow up on this"**, preserving bold text, inline code, math formulas, and code blocks.
   - **Persistent selection highlights**: Adding a selection to export leaves a yellow underline highlight in the original answer. Highlights are stored locally and restored when the unchanged answer is mounted again; removing or clearing clips removes them. Changed or ambiguous answers are not guessed. Older clips gain highlights when selected again. Markdown export remains unchanged; unsupported browsers still support clipping without the visual highlight.
   - **Block-Level Hover Handle**: Hover to the left of any paragraph, list item, code block, or math block to reveal a `+` button (toggleable in the extension popup; turns into `✓` once clipped, click again to remove).
   - **Unified Export Studio**: Switch seamlessly between **"Full Session Curation"** and **"Selected Clips Only (N)"**, then copy or download as `.md` in one click.
3. **Dual Paragraph-Level Follow-Up Anchoring**
   - **Proactive Selection Anchoring**: Highlight any AI text and click **"💬 Follow up on this"** to auto-fill the quote into the chat composer while recording an exact paragraph fingerprint locally.
   - **Retroactive History Matching**: Automatically detects native quote chips or `>` blockquotes in existing conversations and anchors follow-ups directly underneath the corresponding paragraph or list item (`1. / 2. / 3.`).
4. **Docked Curation Studio (keeps the original chat visible)**
   - One-click toggle to exclude **"🚫 Off-Track / Wrong"** turns from export.
   - Choose a target turn and paragraph to attach a follow-up.
   - Choose how a mounted turn integrates: **Nested Follow-Up**, **Correction Callout**, or **In-Place Replacement** (with one-click restore to the original text at any time).
5. **On-Demand "✨ AI Prune & Restructure"**
   - **Direct API / Local LLM**: Connect via the Background Service Worker to OpenAI / DeepSeek / OpenRouter / local Ollama or Google Gemini API to generate editable Markdown notes.
   - **Keyless Web Prompt Pack**: No API key required—copy or auto-fill a curated restructuring prompt straight into your current ChatGPT/Gemini tab.
6. **Obsidian / GitHub / Notion Friendly Markdown Export**
   - The outline and Markdown exports use the same hierarchy: questions are level 1 (`#`), and answer sections start at level 2 (`##`). Answers that open with text instead of a heading start with **AI answer**.
   - Live-switch between `> [!NOTE]` Callouts, `<details>` collapsible blocks, and standard `>` blockquotes (with automatic indentation alignment inside numbered lists so list numbering never breaks), plus one-click copy or `.md` download.

The popup and in-page launch buttons follow the browser UI language (English, simplified Chinese or traditional Chinese). Studio controls and export templates are not yet fully translated.

## Install in Chrome or Edge

1. Download the ZIP from [GitHub Releases](https://github.com/gxcuit/ThreadWeave/releases/latest) and extract it.
2. Open `chrome://extensions` or `edge://extensions`, enable **Developer mode**, and select **Load unpacked**. Choose the folder containing `manifest.json`.
3. Open ChatGPT or Gemini and select **Outline** or **Curate and export** at the bottom right. You can also open the **Playground** from the extension popup.

## Local Development

```bash
# Install dependencies
npm ci

# Run type-check and unit tests
npm run compile
npm test

# Build the Chrome / Edge MV3 extension bundle
npm run build
```

To load a local build, select `.output/chrome-mv3` in **Load unpacked**.

## 致谢

感谢 [LINUX DO 社区](https://linux.do/) 的开放交流与技术分享。
