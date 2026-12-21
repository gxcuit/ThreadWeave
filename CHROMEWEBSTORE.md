# Chrome Web Store listing — ThreadWeave (draft)

Last updated: 2026-12-21

## Listing

- Name: ThreadWeave — Curate & Export AI Chats to Markdown
- Short description: Navigate ChatGPT and Gemini chats with an outline. Clip passages, organize follow-ups, and export structured Markdown notes.
- Category: Productivity. Default locale: English.
- Single purpose: Turn selected AI conversations into structured Markdown notes.
- Description: Open a conversation in ChatGPT or Gemini. When exporting a long ChatGPT chat, ThreadWeave waits for earlier messages to load. Use the outline to jump to a question or answer heading. Choose Top to load earlier entries, then Bottom to return to the latest message without losing the outline. Clip useful passages and keep selected text highlighted in the original answer, attach follow-ups to the paragraphs they refer to, and copy or download the resulting note. The outline and exported notes show each question at the top level, with answer sections nested underneath. To restructure it with AI, choose your own provider or local model.

## Permissions and privacy

| Access | Use |
| --- | --- |
| `storage` | Keep editing state, clips, preferences and optional model credentials on this device. |
| `activeTab` | Route toolbar actions to the tab the user selected. |
| `clipboardWrite` | Copy the note or restructuring prompt when requested. |
| `https://chatgpt.com/*`, `https://chat.openai.com/*`, `https://gemini.google.com/*` | Show the page tools and extract the open conversation. |
| `https://*/*` | Connect to the user's chosen HTTPS model endpoint for optional AI restructuring. |
| `http://localhost/*`, `http://127.0.0.1/*` | Connect to a local model chosen by the user. |

Clips, selection highlight locations and curated documents are saved locally. Running AI restructuring separately sends the prompt and selected conversation material to the configured endpoint, with the configured credential where required.

## Assets and release notes

- Unreleased (2026-12-21): fixed missing early turns in long ChatGPT exports and preserved the full text of long nested follow-up questions.
- Unreleased (2026-12-21): questions are now level 1 and answer sections start at level 2 in the outline, full exports and selected clips.
- Unreleased (2026-12-21): the outline keeps visited questions and headings in memory for the open conversation. Top loads older entries on demand. Refresh the outline screenshot to show the updated hint.
- v0.4.0 (2026-12-11): selections added to export remain highlighted in the original answer, restore locally when unchanged content reappears, and disappear when clips are removed. No new permissions or network requests. Refresh the in-page clipping screenshot to show highlights.

- Icon: `public/icon/128.png`. README screenshots of the outline and docked studio are in `docs/screenshots/`. Prepare store-size versions before submission.
- v0.3.0 (2026-12-10): loaded-only outline navigation on both sites, older-turn loading on Gemini, localized popup and in-page controls (en/zh_CN/zh_TW), a compact studio next to the original chat, and faster repeat reads.
- Support: https://github.com/gxcuit/ThreadWeave/issues. Publisher details, privacy policy URL, distribution settings and disclosures still need owner review before submission.
