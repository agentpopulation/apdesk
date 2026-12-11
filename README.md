<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="app/images/banner-dark.webp"><img src="app/images/banner-light.webp" alt="AP Desk. Meet your super-intelligent digital twin: 30x your output, 365 days a year, privately on your PC. Three lives, one app: Business, Developer, Education." width="100%"></picture>
</p>

<h3 align="center">Meet your super-intelligent digital twin: 30x your output, 365 days a year, privately on your PC.</h3>

<p align="center"><b>Many lives. One app. It grows with you.</b><br>A private team of AI agents. Free, yours to keep, and nothing reaches a person without your yes.</p>

<p align="center">
  <a href="LICENSE"><img alt="Licence: Apache 2.0" src="https://img.shields.io/badge/licence-Apache_2.0-6366f1"></a>
  <img alt="Version 0.3.6" src="https://img.shields.io/badge/version-0.3.6-db2777">
  <img alt="Cost: free" src="https://img.shields.io/badge/cost-free-059669">
  <img alt="Runs on your PC" src="https://img.shields.io/badge/runs-on_your_PC-0284c7">
  <a href="https://x.com/agentpopulation"><img alt="@agentpopulation on X" src="https://img.shields.io/badge/X-%40agentpopulation-0f172a"></a>
</p>

<p align="center">
  <a href="https://agentpopulation.com"><b>Website</b></a> ·
  <a href="#-try-it-now"><b>Try it now</b></a> ·
  <a href="#-what-you-can-ask-on-day-one"><b>Day one</b></a> ·
  <a href="#-what-is-in-it-for-you"><b>What it does</b></a> ·
  <a href="#%EF%B8%8F-you-stay-in-charge"><b>Trust</b></a> ·
  <a href="#-what-is-new"><b>What is new</b></a>
</p>

**AP Desk** is the Apache 2.0 open-source desktop that turns any PC into a complete, private team of AI agents—built to outclass closed cloud assistants (Meta Muse, Grok Bot) and unattended CLI harnesses (Hermes, OpenClaw) with zero subscription, zero lock-in, and full human control.

You talk to it in plain words. It researches, finds leads, writes files, runs jobs on a timetable, and asks you before it does anything that matters.

| | One app, three lives | Ask it |
|---|---|---|
| 💼 | **Business.** A founder in Dubai | "Find five packaging suppliers in Jebel Ali and draft an intro mail." |
| 💻 | **Developer.** An engineer in London | "Write a Python script that cleans this CSV, then run it in the sandbox." |
| 🎓 | **Education.** A student in Singapore | "Research coral bleaching for my essay, with sources I can check." |

## 🚀 Try it now

**🪟 Windows 11** (x64 and ARM64)

1. Press the green **Code** button on this page, choose **Download ZIP**, and unpack it anywhere.
2. Double-click **`install.bat`**. The installer opens in your browser, brings its own Node.js 22 (checked against its published checksum), and puts **AP Desk** on your Desktop and in the Start menu.
3. The desk opens in its own window. Say hello. Close the window any time: AP Desk keeps working, and the icon by the clock brings it back.

It installs for you only, in the folder you choose, so no administrator prompt is expected. Windows may show its usual notice for a downloaded file that is not signed; you decide whether to continue.

**🍎 Mac and 🐧 Linux** (Node.js 22.13 or newer from [nodejs.org](https://nodejs.org)). Paste this into Terminal:

```bash
curl -L https://github.com/agentpopulation/apdesk/archive/refs/heads/main.tar.gz | tar -xz && cd apdesk-main && ./start.sh
```

The desk opens in your browser at `http://127.0.0.1:3445`. No account, no key, no build step. The first start sets up its packages once, so keep the internet on. On a Mac, confirm the file the first time and you are in.

| Your computer | Start | Stop |
|---|---|---|
| 🪟 **Windows** | **AP Desk** on the Desktop or in the Start menu | **Stop AP Desk** on the Desktop, or right-click the icon by the clock |
| 🍎 **Mac** | Double-click `start.command` in the `setup` folder | Double-click `stop.command` in the `setup` folder |
| 🐧 **Linux** | Run `sh setup/install.sh` once (or just `./start.sh`), then double-click **AP Desk** on the Desktop | Right-click the launcher and choose Stop AP Desk, or run `./setup/stop.sh` |

<details>
<summary><b>More install options</b></summary>

- **Windows from the command line:** open Command Prompt and paste the line below. The desk runs in that window until you close it.

  ```bat
  curl -L -o apdesk.zip https://github.com/agentpopulation/apdesk/archive/refs/heads/main.zip && tar -xf apdesk.zip && cd apdesk-main && setup\start.bat
  ```

- **The installer in a console:** run `install.bat /console` and it asks the same questions in the window. Press Enter for `%LOCALAPPDATA%\Programs\AP Desk`, or type another folder.
- **Running it again** keeps your `data` and `backups` as they are.
- **Removing it:** Settings › Apps (if you ticked that box), or **Uninstall AP Desk** in the Start menu. It asks before deleting your data.
- **Port in use?** The desk takes the next free port and tells you.
</details>

**Your first five minutes**

1. Say hello in **Chat**. The built-in Free API answers with no key and no sign-in.
2. Open **Models** to add your own keys, download a model to run on your PC, or connect [Ollama](https://ollama.com) or LM Studio if you already use them.
3. Open **Settings › Modules** and switch on what you want: Mail, Calendar, Voice, Telegram and more.
4. Try **Research** on a topic you know well, and check the sources it gives you.

## 💬 What you can ask on day one

Start with the three asks at the top of this page, then try these:

```text
Every morning at 8, brief me on my tasks and what changed overnight.
Compare three laptops into a table file.
Ask the Council: should we open a second office this year?
Draft an email to the first shop on the list. I will approve it before it goes.
```

**It fits where you are.** On a fresh desk, AP Desk reads your country, currency and time zone from your PC: a PC set to the UAE works in dirhams (AED), the UK in pounds (GBP), Singapore in Singapore dollars (SGD). On first start it shows what it found and asks "Is this right?", schedules run on your clock, and you can change all three any time in Settings › General.

## 👋 How it works

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="app/images/how-it-works-dark.webp"><img src="app/images/how-it-works-light.webp" alt="How it works: you ask in plain words, your agents work, you approve what goes out, and it all stays on your PC" width="100%"></picture>
</p>

Most AI tools are a chat box on someone else's server. AP Desk is a small office on your PC.

- **A team, not one bot.** A Manager takes your message and hands the work to the agent that owns it: the Researcher, the Sales expert, the Operations expert for the browser and long jobs, and the Coder for files and tables. Hire ten more roles, from AI Co-founder and Finance expert to Recruiter and Data analyst, and give any agent your own name for it: "Kent · Secretary".
- **At home.** One folder, one database file, one address only your own computer can open: `http://127.0.0.1:3445`.
- **Free first.** Free models answer from the first minute, and the desk never spends money unless you switch that on.
- **You are the boss.** Nothing reaches a person without your click, and a red **Panic** button on every screen stops everything at once.

## 🏆 Why AP Desk

- **Why it beats Meta Muse & Grok Bot:** Cloud agents trap your files, habits, and workflows on a vendor's virtual machine under closed terms and paid plans. AP Desk runs 100% locally on your own hardware (`127.0.0.1`), starts free with built-in free LLM access and local `llama.cpp` inference, works completely Offline, and keeps every byte in one portable SQLite + workspace folder you own forever.
- **Why it beats Hermes & OpenClaw:** Developer harnesses optimize for unattended autonomy—leaving you exposed to silent errors, hallucinated claims, and prompt-injection risks. AP Desk delivers a complete ready-to-run business and personal desk (Sales CRM, Company intelligence, Mail, Excel/Word/PDF, Deep Research, Schedules, Council, Pocket TTS) backed by unbreakable guardrails: word-for-word quote verification (`"not checked"` when unverified), `Keep`/`Drop` memory, mandatory approval on exact outbound text, and a global Panic stop.

Offline is one switch away, and you can see [exactly where a chat message goes](#-models-free-first-your-choice-always) when you use the free models.

## 🎁 What is in it for you

| | You get | What it means |
|---|---|---|
| 🔎 | **Research you can check** | Deep research with numbered sources. A source is kept only when its quoted words are found on the page that was read. |
| 📈 | **Sales that waits for you** | Leads with the page each came from, a four-stage pipeline, and outreach drafts that go out only when you approve that exact text. |
| 🏢 | **Company intelligence** | A brief from a company's own pages, its people and news, and each engagement from first talk to NDA, MoU, proposal and signing. |
| ✉️ | **Mail and scans as text** | Your inbox, attachments and scanned papers read on your PC. Gmail, Outlook / Microsoft 365, Yahoo, iCloud, Zoho and any IMAP mailbox. |
| 🗂️ | **Real files** | Excel and CSV tables, Word, PDF and Markdown documents, saved in your workspace folder. |
| ⏰ | **Work while you are away** | Schedules, a morning brief, playbooks such as a weekly competitor watch, and While away, which reviews its own work while the PC is idle. |
| 🏛️ | **A Council** | Three seats answer one question, rank each other without names, and give one Verdict. |
| 🧠 | **A desk that learns you** | It remembers what you teach it, tidies its memory at night, asks before it keeps a standing instruction, and shows you everything it kept on the Memory page. |
| 🧩 | **41 modules** | 22 on from the first run and 19 more one switch away in the Module Store. Add your own from a zip, or build one with the module kit. |

<details>
<summary><b>All 41 modules</b></summary>

**On from the first run**

| Module | What it does |
|---|---|
| Chat | Chats with one agent or a group. The Manager answers, uses tools and hands work to the agent that owns it. |
| Models | Which models answer right now, the router, keys, a model per agent, local models and a hardware scan. |
| Search | One web search and one page reader for every agent. Keyless first; Serper, Brave, Tavily, Exa or Jina when you add a key. |
| Research | Deep research with numbered sources that were read and checked, and a swarm of agents working in parallel. |
| Browser | Each agent has its own browser with its own profile. Watch it work, take over, hand back. |
| Files | The workspace explorer, the Bin, folders you open on this PC, and the Knowledge folder agents read. |
| Office | Tables as Excel or CSV, and documents as Word, PDF or Markdown. |
| Agents | Hire and retire agents, their profile, skills and which tools each may use. |
| Memory | What the agents remember about you, lessons you teach them, and a nightly tidy. |
| Council | Three seats answer, rank each other without names, and give one Verdict. |
| Tasks | Everything running, waiting for you and done. Tasks keep working when the browser is closed. |
| Schedules | Schedules that run on time in your zone, the morning brief, and chains of agents. |
| Sales | Leads with sources, a four-stage pipeline, outreach drafts that wait for you, and Companies with their people, papers, news and mail. |
| Safety | The security level, auto-approve, the waiting list, and the guard for hidden instructions. |
| Backup | Back up the database and workspace into one file, sealed with a password if you set one, restore it, and read the activity log. |
| Module Store | Every module as a card. Add a module from a zip or build your own; it waits for the Admin's yes. |
| Add more | One page of what you can add when you want: a model, a search key, your mailbox and more. |
| Check-up | One button checks the desk: models, keys, the internet, disk space, updates and your switches. |
| Playbooks | One-click jobs for a small business: a weekly competitor watch, chasing unpaid invoices, a Monday pipeline review. |
| Scorecard | A weekly record for each agent: work done, your ratings, cost and which model answered. |
| Meeting notes | Record or paste a meeting; get notes, tasks and follow-up drafts that wait for your approval. |
| Your company | Your company's site, competitors and market, learned on this PC, each line with its source. |

**One switch away**

| Module | What it does |
|---|---|
| Mail | Your whole inbox and its attachments as text, and replies drafted in the thread. Nothing is sent without you. |
| Calendar | Month, week, day and list, with `.ics` import and export. Agents ask before adding. |
| Social | Posts for six networks, each approved by you before it goes out. |
| Channels | Talk to your desk from Telegram, and get a push on ntfy when a job finishes. |
| Voice | Talk to the desk and hear it read aloud. |
| Vault | One place for keys and for site logins you save for agents' browsers. |
| Lock | A screen lock with a PIN and optional two-step codes. |
| Payments | Spend limits and a log of every spend request. |
| Code | Run a short JavaScript or Python program in a sandbox folder. Always asks first. |
| Outside tools | Add MCP servers. Their tools become tools your agents can use, when you tick them. |
| Network | Speed test, devices on your network, and public lookups for a domain. |
| Everyday | Weather, a day plan for a trip with its sources, and exchange rates. |
| Studio | Make pictures, clips, speech and music; build a small one-page website from a brief; compare two models on a saved question. |
| While away | While you are away, the desk reviews its own work and looks up your market, then leaves you a note. |
| Wide search | A second search, with a private library of every page read that you can search while Offline. |
| Public data | Public data addresses from the AgentPopulation packs, fetched only when you press Get. |
| Table watch | Watch a list on a public page, such as an event's attendee list, and keep your customer list up to date. |
| Study | Study guides and flashcards from a PDF in Knowledge; every card names its page. |
| Desktop | An agent uses one program window you allow, for one goal and one time limit, on Windows and macOS. You allow each session at the desk; Panic stops it. |

</details>

## 🤖 Models: free first, your choice always

Every model call in the desk goes through one door, so one place decides what is used and what it may cost.

| Source | What it is | Cost |
|---|---|---|
| **Free API by Agent Population Desk** | Built in. Free models that need no sign-in. | Free |
| **On your PC** | Models downloaded into the desk's own engine, your own `.gguf` files, Ollama and LM Studio. | Free, on your hardware |
| **Your own keys** | OpenRouter, OpenAI, Anthropic, Groq, Gemini, or any OpenAI-compatible address. Several keys per provider, used in the order you choose. | Yours to decide |

**You know exactly where a chat message goes.** With the Free API, your message goes to OVHcloud AI Endpoints (`oai.endpoints.kepler.ai.cloud.ovh.net`) or Pollinations (`text.pollinations.ai`); a third free host, LLM7 (`api.llm7.io`), stays off until you switch it on. The desk sends no key or sign-in of its own, so those hosts see only the words sent and your connection's address. While the desk is online, the Free API is next in line after a model on your PC, and with a small local model, research, plans and tool calls go to the Free API first. **To keep everything on your PC, switch Online off:** Offline never calls the Free API.

OpenRouter uses **free models only** until you switch on "Paid models" beside its keys, and only you can switch it, from the desk's own window.

## 🛡️ You stay in charge

- **Nothing reaches a person without you.** Mail, messages and posts wait for your click on that exact item. If the text changes after you looked, it asks again.
- **Panic** sits at the top right of every screen. One click stops every agent, job and browser until you press Resume.
- **Three security levels:** Open, Careful and Strict, changed only in Settings › Security. No chat message and no agent can change them.
- **Spending follows your limits,** per item, per day and per month, starting at sensible round amounts for your currency (AED, GBP, SGD and many more), or at zero, so every spend asks, until you set your own. The desk never pays by itself.
- **Offline means offline.** Switch Online off and the desk refuses every outside call: search, browsing, mail and online models.
- **A guard for hidden instructions.** Text from web pages and files is marked as untrusted before a model sees it, so a page cannot quietly give orders to your agents.
- **Your browser only.** A browser is paired by the AP Desk icon you click or by a six-digit code shown in the desk's own window.
- **Open to read.** All of AP Desk's own code is here under Apache 2.0, and every project it builds on is listed in [`ATTRIBUTION.md`](ATTRIBUTION.md).

## ✨ What is new

This is version **0.3.6**.

| New in 0.3.6 | What you get |
|---|---|
| 🎨 **Studio makes media** | Pictures, edits, clips, speech and music as tabs in Studio. Use ComfyUI on your PC, a free allowance, or your own keys. The cost shows before you press, and paid calls stay off until you turn them on. |
| 🔑 **Keys that take turns** | With several keys for one provider, choose how they are used: one key only, next key at a limit, take turns, least used today, or free keys first. |
| 🛡️ **A careful start** | A new desk starts at Careful: agents ask once per job before they act. Pages are checked for paste-and-run tricks, and a real human check is handed to you. |
| 🚫 **Never contact** | A list of addresses and domains Sales and Mail will not write to, a daily cap, and a send check before each approved mail. |
| 📡 **Event data and your own API** | Table watch reads a page's own data feed and watches it for changes. Coding writes a small client for your own API, and your key is used only after your yes. |
| 🔭 **Find more models** | Search Hugging Face inside Models, with each result's licence, size and whether it fits your PC. A starter set picks chat, scan reading and voice models with one yes, and "Try it on this PC" shows the speed you really get. |
| 🧰 **Browse skills** | Skills from the public sources of OpenAI, Anthropic, Hugging Face and NVIDIA, inside the Module Store, each checked by the desk and approved by the Admin. |
| 🔊 **A voice on your PC** | Pocket TTS reads aloud in six languages with nothing sent to a cloud. Make a voice from your own clip, with your consent tick. |
| 📁 **My own models** | Drop a `.gguf` file into the "my-models" folder and press "Use this model". The desk runs it where it lies. |
| 🤝 **Ollama and LM Studio** | Already have them? The desk finds them and offers their models with one button. |
| 🏢 **A sharper company look-up** | Choose which model writes your market lines, keep the competitors you care about, and send them to the weekly competitor watch in one press. |
| 🌊 **Rest screen and Write by hand** | An underwater scene when the desk is idle, and short notes in handwriting. |
| 🤖 **For models and coding agents** | [`llms.txt`](llms.txt) tells a model what AP Desk is in one page. [`AGENTS.md`](AGENTS.md) tells a coding agent how to run it and build a module. |

## 🖥️ Where it runs

| Platform | How |
|---|---|
| 🪟 Windows 11 x64 | The main target. Download, double-click `install.bat`, and the desk opens. |
| 🪟 Windows 11 on ARM64 | The same installer fetches the ARM64 build of Node.js 22. |
| 🐧 Linux x64 | One line in the terminal, then `./start.sh`. |
| 🍎 macOS | The same line, or double-click `start.command` in the `setup` folder. |

The agents' browser uses the Edge or Chrome already on your computer.

## 🌐 More from AgentPopulation

| Project | What it is |
|---|---|
| 🌍 [agentpopulation.com](https://agentpopulation.com) | The home of everything we build for AI agents. |
| 📦 [Road to 10M open API endpoints for AI agents](https://github.com/agentpopulation/10m-open-apis-for-ai-agents) | 7,072,562 public API endpoints have passed a keyless data call so far, and 4,362,881 of them are already published in 50 free packs (CC BY 4.0) for agent and app builders: weather, transit, maps, health, energy and more. |

## 📜 Licence

AP Desk is **open source** under the [Apache License 2.0](LICENSE). Copyright 2026 AgentPopulation. It stands on many open-source projects, each listed with its licence in [`ATTRIBUTION.md`](ATTRIBUTION.md). Thank you to all of them.

## 💬 Contact

[@agentpopulation on X](https://x.com/agentpopulation). Questions, ideas and bug reports are all welcome there.
