# <img src="./public/icon/128.png" width="32" height="32" align="absmiddle" alt="ThreadWeave" /> ThreadWeave (语织) — Curate & Export Multi-Turn AI Chats as Structured Markdown

[English](./README.en.md) | [中文](./README.md)

> Weave messy multi-turn AI conversations into clean, structured Markdown notes.

A browser extension built for **ChatGPT** and **Google Gemini** long conversations (powered by **WXT + React + TypeScript + Manifest V3**). It solves the biggest pain points of exporting linear AI chats: **follow-up questions detached from the paragraphs they refer to**, **off-track or hallucinated turns cluttering the thread**, and **corrections buried at the bottom of the conversation**.

## Visual Walkthrough

### 1. In-Page Quote Follow-Up & Block-Level Clipping
Highlight any text in an AI response to reveal the floating **"Follow up on this | Add to Export"** pill, or hover to the left of any paragraph, list item, or code block to click `+` and collect key blocks on the fly.

![In-Page Selection & Block Clipping](./docs/screenshots/in-page-clipping.png)

### 2. Two-Column Visual Curation Studio (Auto-Anchoring + Off-Track Pruning + Corrections)
Open **Organize & Export** (`Alt+Shift+E`): quoted follow-ups and parameter corrections automatically nest under the exact paragraph or list item they reference. Mark tangent turns as **Off-Track** in one click or drag any Q&A card from the right stream onto a target paragraph on the left.

![Two-Column Curation Studio](./docs/screenshots/curation-studio.png)

### 3. Selective Clips Export ("Selected Clips Only")
Skip exporting an entire marathon chat when you only need a few answers—switch to **Selected Clips Only** to review your highlighted snippets and blocks with YAML Frontmatter and live Markdown rendering, then copy or download `.md`.

![Selective Clips Export](./docs/screenshots/selective-clips.png)

### 4. On-Demand "✨ AI Prune & Restructure"
Connect directly to your own OpenAI / DeepSeek / OpenRouter / Gemini API key or local **Ollama** model to prune tangents and merge corrections into a cohesive article—or use the **Keyless Web Prompt Pack** to copy/inject a structured restructuring prompt right into your active ChatGPT/Gemini tab.

![AI Prune & Restructure](./docs/screenshots/ai-restructure.png)

---

## Key Features

1. **High-Fidelity Parsing & Full Virtualized Long-Chat Extraction (ChatGPT & Gemini)**
   - Automatically traverses virtualized scrolling and pagination in long ChatGPT threads to capture **100% of turns from start to finish**.
   - Cleanly preserves headings, fenced code blocks (stripping UI noise such as `Copy code` buttons), Markdown tables, and KaTeX / `data-math` equations (`$...$` / `$$...$$`), while filtering out citation badges and collapsed chain-of-thought panels.
2. **Selective Clipping & Export (Text Selection & Hover `+` Handle)**
   - **Select-to-Clip**: Highlight any text in an AI response and click **"Add to Export"** right next to **"Follow up on this"**, preserving bold text, inline code, math formulas, and code blocks.
   - **Block-Level Hover Handle**: Hover to the left of any paragraph, list item, code block, or math block to reveal a `+` button (toggleable in the extension popup; turns into `✓` once clipped, click again to remove).
   - **Unified Export Studio**: Switch seamlessly between **"Full Session Curation"** and **"Selected Clips Only (N)"**, then copy or download as `.md` in one click.
3. **Dual Paragraph-Level Follow-Up Anchoring**
   - **Proactive Selection Anchoring**: Highlight any AI text and click **"💬 Follow up on this"** to auto-fill the quote into the chat composer while recording an exact paragraph fingerprint locally.
   - **Retroactive History Matching**: Automatically detects native quote chips or `>` blockquotes in existing conversations and anchors follow-ups directly underneath the corresponding paragraph or list item (`1. / 2. / 3.`).
4. **Two-Column Visual Curation Studio (Shadow DOM Isolated)**
   - One-click toggle to exclude **"🚫 Off-Track / Wrong"** turns from export.
   - **Drag-and-drop** or **click-to-mount** any later Q&A turn back under a target paragraph or bullet point.
   - Choose how a mounted turn integrates: **Nested Follow-Up**, **Correction Callout**, or **In-Place Replacement** (with one-click restore to the original text at any time).
5. **On-Demand "✨ AI Prune & Restructure"**
   - **Direct API / Local LLM**: Connect via the Background Service Worker to OpenAI / DeepSeek / OpenRouter / local Ollama or Google Gemini API to remove tangents and synthesize a clean structured document.
   - **Keyless Web Prompt Pack**: No API key required—copy or auto-fill a curated restructuring prompt straight into your current ChatGPT/Gemini tab.
6. **Obsidian / GitHub / Notion Friendly Markdown Export**
   - Live-switch between `> [!NOTE]` Callouts, `<details>` collapsible blocks, and standard `>` blockquotes (with automatic indentation alignment inside numbered lists so list numbering never breaks), plus one-click copy or `.md` download.

## Local Development & Loading

```bash
# Install dependencies
npm install

# Run type-check and unit tests
npm run compile
npm test

# Build the Chrome / Edge MV3 extension bundle
npm run build
```

### Load in Chrome / Edge

1. Open `chrome://extensions` (or `edge://extensions`) and enable **Developer mode** in the top-right corner.
2. Click **Load unpacked** and select the `.output/chrome-mv3` directory in this repository.
3. Click the **ThreadWeave** icon in your browser toolbar to try the **built-in interactive Playground**, or visit `https://chatgpt.com` / `https://gemini.google.com` and click **"Organize & Export"** in the bottom-right corner (shortcut: `Alt+Shift+E`).
