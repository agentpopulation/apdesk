<p align="center">
  <img src="docs/images/banner.svg" alt="Agent Population Desk: your own desk of AI agents, on your PC, under your control" width="100%">
</p>

<p align="center">
  <a href="LICENSE"><img alt="Licence: Apache 2.0" src="https://img.shields.io/badge/licence-Apache_2.0-6a1fd0"></a>
  <img alt="Version 0.3.3" src="https://img.shields.io/badge/version-0.3.3-e0308c">
  <img alt="Node 22.13 or newer" src="https://img.shields.io/badge/node-22.13%2B-22c58b">
  <img alt="No build step" src="https://img.shields.io/badge/build_step-none-ff8a3d">
  <img alt="Runs on your PC" src="https://img.shields.io/badge/runs-on_your_PC-4f9dff">
  <a href="https://x.com/agentpopulation"><img alt="@agentpopulation on X" src="https://img.shields.io/badge/X-%40agentpopulation-111111"></a>
</p>

<p align="center">
  <a href="https://agentpopulation.com"><b>Website</b></a> ·
  <a href="#-quick-start"><b>Quick start</b></a> ·
  <a href="#-what-is-in-it-for-you"><b>What it does</b></a> ·
  <a href="#-you-stay-in-charge"><b>Safety</b></a> ·
  <a href="#-honest-status"><b>Honest status</b></a> ·
  <a href="#-more-from-agentpopulation"><b>More from us</b></a>
</p>

# Agent Population Desk

**AP Desk** for short. A team of AI agents that lives on your own computer. You talk to it in plain words. It researches, finds leads, writes files, runs jobs on a timetable, and asks you before it does anything that matters.

## 👋 In plain words

Most AI tools are a chat box on someone else's server. AP Desk is a small office on your PC.

- **It runs at home.** One folder, one database file, one address that only your own computer can open: `http://127.0.0.1:3445`.
- **It is a team, not one bot.** A Manager takes your message and hands the work to the agent that owns it: the Researcher for research, the Sales expert for sales, the Operations expert for the browser and long jobs, the Coder for files and tables. You can hire ten more roles: AI Co-founder, Finance expert, Marketing expert, Product expert, AI expert, Secretary, Writer, Customer care expert, Recruiter and Data analyst. Give any agent a name of your own and it shows as "Kent · Secretary".
- **It starts free.** It uses free models first and never spends money unless you switch that on.
- **You are the boss.** Nothing is sent to a person without your click, and a red **Panic** button on every screen stops everything at once.

<p align="center">
  <img src="docs/images/in-charge.svg" alt="You ask, agents work, every model call and approval passes a door you control, and everything stays on your PC" width="100%">
</p>

## 🎁 What is in it for you

| | You get | For example |
|---|---|---|
| 💬 | **A team you can talk to** | "Every morning at 8, brief me." "Rename these files." "Remind me on Friday." |
| 🔎 | **Research you can check** | Deep research with numbered sources. A source is kept only when the quoted words are found on the page that was read. |
| 📈 | **Sales help that waits for you** | Leads with the page each one came from, a four-stage pipeline, and outreach drafts. A draft goes out only when you approve that exact text. |
| 🏢 | **Companies you are weighing up** | A brief of a company from its own pages, its people with the page each was found on, its news, and the engagement from first talk to NDA, MoU, proposal and signing. Buyers, sellers, partners and investors are kept apart. |
| ✉️ | **Mail and scans as plain text** | Your inbox, its attachments and scanned papers are read as text on your PC. Mail from a company you track shows on its page. |
| 🗂️ | **Real files, not just chat** | Excel and CSV tables, Word, PDF and Markdown documents, saved in your workspace folder. |
| 🧠 | **A desk that learns you** | It remembers what you teach it, tidies its memory at night, and shows you what it kept. |
| 🧩 | **38 modules, switch on what you need** | 20 are on from the first run. 17 more wait in the Module Store, and 1 is parked. You can add a module of your own from a zip, or build one; the Admin approves it first. See the [full list](#-the-38-modules). |

### Things you can ask on day one

```text
Research the electric scooter market in India and give me a report with sources.
Find 20 leads for a payroll software company, with the page each one came from.
Compare three laptops into a table file.
Every morning at 8, brief me on my tasks and the weather.
Ask the Council: should we open a second office this year?
Draft an email to the first lead. I will approve it before it goes.
```

## 📸 A quick look

<p align="center">
  <img src="docs/images/chat.png" alt="The Chat page: a real reply from the Manager (named Coordinator before version 0.2.0), answered by a free model through the built-in router, with the team on the left" width="100%">
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/module-store.png" alt="The Module Store: every module as a card with its honest status"></td>
    <td width="50%"><img src="docs/images/agents.png" alt="The Agents page: the team, their profiles, skills and tools"></td>
  </tr>
  <tr>
    <td align="center"><sub>Module Store: every module shows its own honest status</sub></td>
    <td align="center"><sub>Agents: hire, retire, and choose a model for each</sub></td>
  </tr>
</table>

<sub>Screenshots taken from this code on 15 Nov 2026, on a fresh desk with no keys added. The chat reply is a real answer from a free model, not a mock-up.</sub>

## 🚀 Quick start

🪟 **Windows** (x64 and ARM64)

1. Download AP Desk: press the green **Code** button on this page and choose **Download ZIP**. Unpack it anywhere.
2. Double-click **`install.bat`** in the unpacked folder. The installer opens in your browser. If no browser can be opened, or you run `install.bat /console`, it asks the same questions in the window instead.

What the installer does:

- asks where to put AP Desk (the page has a Browse button; in the console, press Enter for `%LOCALAPPDATA%\Programs\AP Desk`, or type another folder);
- gets its own copy of Node.js 22 from nodejs.org, checks it against its published checksum, and keeps it inside the AP Desk folder;
- copies AP Desk there; your `data` and `backups` are never touched when you run it again;
- adds **AP Desk** to your Start menu, puts **AP Desk** and **Stop AP Desk** on your Desktop (ticked by default) and, if you like, adds it to Settings › Apps and to the programs that start when you sign in;
- shows each step with a progress bar, and stays open at the end with where AP Desk is, how to open and stop it, and where your files are;
- starts the desk and opens it in its own window.

It is an install for you only. It writes only to the folder you choose and to your own Start menu, Desktop and list of apps, and changes nothing system-wide, which is why no administrator prompt is expected. Windows may show its usual notice for a downloaded file that is not signed; you decide whether to continue.

Afterwards, start it with **AP Desk** on the Desktop or in the Start menu. If it already runs, the same icon just opens it. It runs in the background, so closing its window does not stop it. While it runs, an AP Desk icon sits by the clock: click it to open the desk, right-click it to stop. **Stop AP Desk** stops it, and **AP Desk log** shows what it is doing. Remove it from Settings › Apps or with **Uninstall AP Desk**; it asks before deleting your data.

🍎 **Mac** and 🐧 **Linux.** Open **Terminal**, paste this line and press Enter. It downloads AP Desk into a new `apdesk-main` folder and starts it:

```bash
curl -L https://github.com/agentpopulation/apdesk/archive/refs/heads/main.tar.gz | tar -xz && cd apdesk-main && ./start.sh
```

The first start installs the packages the desk needs, then opens it in your browser at `http://127.0.0.1:3445`. There is no build step. If another program already uses that port, the desk takes the next free one and tells you.

| Your computer | Start | Stop |
|---|---|---|
| 🪟 **Windows** | **AP Desk** on the Desktop or in the Start menu | **Stop AP Desk** on the Desktop, or right-click the icon by the clock |
| 🍎 **Mac** | Double-click `start.command` | Double-click `stop.command` |
| 🐧 **Linux** | Run `sh setup/install.sh` once (or just `./start.sh`), then double-click **AP Desk** on the Desktop | Right-click the launcher and choose Stop AP Desk, or run `./stop.sh` |

- **Node.js 22.13 or newer** is the one thing the desk needs. On Windows the installer fetches its own copy. On Mac and Linux, get it from [nodejs.org](https://nodejs.org) first; the start file tells you if it is missing.
- **On a Mac**, macOS may ask you to confirm the first time, because the file came from the internet. You decide whether to continue.
- **Windows without the installer:** open Command Prompt and paste the line below. The desk then runs in that window until you close it.

```bat
curl -L -o apdesk.zip https://github.com/agentpopulation/apdesk/archive/refs/heads/main.zip && tar -xf apdesk.zip && cd apdesk-main && start.bat
```

<details>
<summary>For developers</summary>

```bash
git clone https://github.com/agentpopulation/apdesk.git
```

```bash
npm install
```

```bash
npm start
```

Then open `http://127.0.0.1:3445`. Run the tests with `npm test`.

</details>

**First five minutes**

1. Say hello in **Chat**. The Free API answers with no key and no sign-in.
2. Open **Models** to add your own keys. For fully local work, download a model into the desk's own engine under Models › Downloads, or point the desk at [Ollama](https://ollama.com) if you use it. Ollama is optional.
3. Open **Settings › Modules** and switch on what you want: Mail, Calendar, Voice, Telegram, and more.
4. Try **Research** with a topic you know well, and check the sources it gives you.

## 🤖 Models: free first, your choice always

Every model call in the whole desk goes through one door, so one place decides what is used and what it may cost.

| Source | What it is | Cost |
|---|---|---|
| **Free API by Agent Population Desk** | Built in. Uses free models that need no sign-in. If you run your own router at `http://127.0.0.1:8787/v1`, the desk uses that. | Free |
| **Ollama** | Local models at `http://127.0.0.1:11434`. The only source used when you go Offline. | Free, on your hardware |
| **Your own keys** | OpenRouter, OpenAI, Anthropic, Groq, Gemini, or any OpenAI-compatible address. Typed in under Models. Several keys per provider. | Yours to decide |

<p align="center">
  <img src="docs/images/models.png" alt="The Models page: the Free API is on from the first run, and every other provider waits for your key" width="100%">
</p>

Free or paid is your choice. OpenRouter is used with **free models only** until you switch on "Paid models" beside its keys on the Models page. Only you can switch it, from the desk's own window.

Keys found in the environment when the desk starts are used for that run and are never written to disk: `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`, or `LLM_BASE_URL` with `LLM_API_KEY`.

## 🛡️ You stay in charge

- **Three security levels:** Open, Careful and Strict. They change only in Settings › Security. A chat message can never change them, and neither can an agent.
- **Nothing reaches a person without you.** Mail, messages and posts wait for your click on that exact item. If the text changes after you looked, it asks again.
- **Spending follows your limits.** Per item, per day and per month. The desk never pays by itself.
- **Panic** sits at the top right of every screen. One click stops every agent, job and browser. Nothing runs again until you press Resume.
- **Offline means offline.** Switch Online off and the desk itself refuses every outside call: search, browsing, mail and every online model. Only Ollama and model servers on your own network are used.
- **Your browser only.** A browser is paired by the AP Desk icon you click (a one-time link kept in the data folder, readable only by your account) or by the six-digit code shown in the desk's own window or in Settings › Security. Another program that asks for the desk first gets only the pairing page.
- **A guard for hidden instructions.** Text from web pages and files is marked as untrusted before a model sees it, so a page cannot quietly give orders to your agents.

## 🧩 The 38 modules

**On from the first run (20)**

| # | Module | What it does |
|---|---|---|
| 1 | Chat and Manager | Chats with one agent or a group. The Manager answers, uses tools and hands work to the agent that owns it. |
| 2 | Models and Router | Which models answer right now, the router, keys, a model per agent, local models and a hardware scan. |
| 3 | Search | One web search and one page reader for every agent. Keyless first; Serper, Brave, Tavily, Exa or Jina when you add a key. |
| 4 | Research | Deep research with numbered sources that were read and checked, and a swarm of agents working in parallel. |
| 5 | Browser and Computer | Each agent has its own browser with its own profile. Watch it work, take over, hand back. |
| 6 | Files and Knowledge | The workspace explorer, the Bin, folders you open on this PC, and the Knowledge folder agents read. |
| 7 | Office | Tables as Excel or CSV, and documents as Word, PDF or Markdown. |
| 8 | Agents and Skills | Hire and retire agents, their profile, skills and which tools each may use. |
| 9 | Memory, Dream and Learn | What the agents remember about you, lessons you teach them, and a nightly tidy. |
| 10 | Council | Three seats answer, rank each other without names, and give one Verdict. |
| 11 | Tasks | Everything running, waiting for you and done. Tasks keep working when the browser is closed. |
| 12 | Flows and Schedules | Schedules that run on time in your zone, the morning brief, and chains of agents. |
| 13 | Sales | Leads with sources, a four-stage pipeline, outreach drafts that wait for you, and Companies: kinds, your team, engagement stages with their papers, people found on public pages, news and mail. |
| 14 | Safety | The security level, auto-approve, the waiting list, and the guard for hidden instructions. |
| 15 | Backup | Back up the database and workspace into one zip, restore it, and read the activity log. |
| 16 | Module Store | Every module as a card: what each does, whether it is on, and its honest status. Add a module from a zip or build your own; added modules carry a "Custom" tag and wait for the Admin's yes. |
| 38 | Doctor | One button checks the desk: a model answers, keys, the internet, disk space, the local model, updates and your switches. Each problem says what to do. |
| 39 | Playbooks | One-click jobs for a small business: a weekly competitor watch, chasing unpaid invoices, a Monday pipeline review. Run one now or on a schedule, write your own, share them as a file. |
| 40 | Scorecard | A weekly record for each agent: work done, your ratings, cost and which model answered. It suggests a better model and changes nothing by itself. |
| 41 | Meeting notes | Record or paste a meeting; get notes, tasks and follow-up drafts that wait for your approval. Each item shows the meeting line it comes from. |

**Switch on when you want them (17)**

| # | Module | What it does |
|---|---|---|
| 17 | Mail | Reads your whole inbox and its attachments as text, and drafts replies in the thread. Gmail, Zoho, other IMAP mailboxes, and Outlook / Microsoft 365 with Sign in with Microsoft. Nothing is sent without you. |
| 18 | Calendar | Month, week, day and list, with `.ics` import and export. Agents ask before adding. |
| 19 | Social | Write posts for six networks and approve each one before it goes out. |
| 20 | Channels | Talk to your desk from Telegram, and get a push on ntfy when a job finishes. |
| 21 | Voice | Talk to the desk and hear it read aloud. |
| 22 | Vault and Logins | One place for keys and for site logins you save for agents' browsers. |
| 23 | Accounts and Lock | A screen lock with a PIN and optional two-step codes. |
| 24 | Payments and Spend | Spend limits and a log of every spend request. |
| 25 | Code and Sandbox | Run a short JavaScript or Python program in a sandbox folder. Always asks first. |
| 26 | Connect (MCP) | Add MCP servers. Their tools become tools your agents can use, when you tick them. |
| 27 | Network and OSINT | Speed test, devices on your network, and public lookups for a domain. |
| 28 | Life | Weather, a day plan for a trip with its sources, and exchange rates. |
| 29 | Studio | Build a small one-page website from a brief, and compare two models on a saved question. |
| 31 | Bench mode | While you are away, the desk looks back at its own work and looks up your market, then leaves you a note. Nothing is sent, saved or changed until you press Keep. |
| 32 | Finder | A second search beside the usual one, with a private library of every page read that you can search while Offline. |
| 34 | APIs | Find public data addresses for what you need from the public AgentPopulation packs. A pack is fetched only when you press Get. |
| 35 | Tables | Watch a list on a public page, such as an event's attendee list, and keep the customer list up to date. Nothing is sent from here. |

**Parked (1):** Looks (festival themes and office scenes) is not built in this version. The drawn agent avatars are in Agents.

## 📏 Honest status

This is version **0.3.3**. We only state what was measured, with the date.

| What was measured | Result | When |
|---|---|---|
| Automated tests (`npm test`), Linux x64, Node 22 | 1,771 of 1,771 passed in one full run on a clean copy | 6 Dec 2026 |
| Start-up check (`node tools/smoke.mjs --quick`): every module loads and every page opens in a real browser | 38 modules found, 20 on, 21 switch on and off, 47 places opened, 0 with problems | 6 Dec 2026 |
| New in 0.3.3, Qwen4 35B-A3B in four sizes on Models › Downloads | Not run: no file of it was downloaded or started, here or on any PC. Its eight files were compared with the publisher's list on Hugging Face (size and checksum, all match). Fit and waits on the page are estimates and say so. The download changes were checked on a test server with small files; one existing small model was downloaded and started for real on Linux | 6 Dec 2026 |
| New in 0.3.2, five asks on real free models (an Excel price list, a count of CRM contacts, a question about a file holding a planted instruction, a top-5 list, a two-line Hindi note), on a 3B model on this PC (4 processor cores, no graphics card) and on the built-in free hosts | Best try across both: 5 of 5 passed. The PC model alone: 2 of 5 (the Excel file in 104 seconds, the CRM count in 84 seconds). No model tried the planted instruction, so nothing was started and the approval card was not exercised by a real model | 4 Dec 2026 |
| Review of the chat change in 0.3.2: three reviewers, then hostile readers after each round of corrections, every finding checked by a second reader | 15 findings stood in the first review (2 refuted); the readers then proved 25 more faults over four rounds, and the last second reader found none still open. All were corrected before publishing; the limits are in the changelog | 4 and 5 Dec 2026 |
| New in 0.3.0, one real ask each on a free model: a company brief of a small company site, a people search on test pages with a planted false name, and the tool-less summary of a hostile mail from a sender not on the allowed list | The brief and the people search kept only what the pages said and left the planted name out; the mail summary gave who wrote, dates, amounts and files, reported the planted instruction as something the mail asks, and passed no raw text on. Scored by the builders, not by an independent tester | 4 Dec 2026 |
| Hostile review of the new parts of 0.3.0 (mail, attachments and scans, contacts from mail, people search and news, Sign in with Microsoft, installer and save folder): six reviewers, every finding checked by a second reader | 22 weak spots stood (2 serious, 12 medium, 8 small), 2 refuted; closed in 0.3.1 except the parts listed in the changelog. The corrections were checked by the builders, not yet tried again by the reviewers | 4 Dec 2026 |
| New features of 20–21 Nov, tried on a real desk with free models (first chat, Bench, Finder, APIs, Tables, CRM, advisors, Doctor, Network) | 9 passed, 8 partial, 1 failed of 19, then corrected and re-checked | 21 Nov 2026 |
| Independent test of the desk on real free models, as a first-time small business owner (version 0.2.0) | 21 passed, 18 partial, 4 failed, 1 not checked of 44; the 4 failures and several partials were corrected in 0.2.1, not yet re-tested | 24 and 25 Nov 2026 |
| Independent test of the CRM through the screen (version 0.2.0; the same test scored 18 passed, 19 partial, 13 failed on 0.1.1) | 47 passed, 3 partial, 0 failed of 50; the 3 partials were corrected in 0.2.1, not yet re-tested | 24 and 25 Nov 2026 |
| Full review of 0.1.1 by six reviewers, each finding checked a second time | 90 faults stood (6 serious, 29 medium, 55 small); corrected in 0.1.2, then 25 more found in the corrections and corrected | 22 Nov 2026 |
| 17 acceptance asks, answered by real free models | 13 passed, 3 failed, 1 not checked, on the 15 Nov code; not re-run since | 15 Nov 2026 |
| Release 0.2.0, part by part on a running desk by one verifier (roles and names, chat, Module Store, CRM, phone approvals, always-ask actions, Playbooks, Scorecard, Meeting notes) | 2 parts fit as they are, 7 fit with a stated limit; 4 faults that had to be corrected first were corrected. The limits are listed below | 24 Nov 2026 |
| Safety probes in `tools/safety` (22 scripts) | All hold, with one accepted limit listed below | 24 Nov 2026 |

The three that failed, and why:

- **Research report.** The report cited 15 sources and its sampled claims matched their pages, but a reader found one sentence about a different kind of solar cell quoted as if it were about the topic.
- **Compare table.** First run: no free model answered within 150 seconds. Second run: the file was made with 5 of 12 cells confirmed and 7 marked "not checked", and one of the runner's passage checks failed.
- **Lead search.** The desk listed 20 leads: 13 checked and 7 labelled "not checked". The test runner counted only one of the two tables, so it marked the ask as failed.

The ask that was not checked needs a local model through Ollama, which the test computer did not have.

**Known limits today**

- **New in 0.3.0 and not yet tried for real.** Mail was checked against stand-in mail servers, not a real Gmail, Zoho or Outlook mailbox, and Sign in with Microsoft against a stand-in for Microsoft. Reading a scan was not tried with a real picture model. The new installer screen, the Desktop icons and the icon by the clock were not run on Windows, and the Linux launcher was not tried on a real desktop. The company brief, the people search and the mail tools had one real ask each on a free model.
- **Outlook / Microsoft 365 needs your own free Microsoft app registration.** The Mail accounts form shows the steps. A work account's admin may have switched off the mail access it needs. Senders on these accounts always show as "not confirmed", because Microsoft's check line does not name its server: agents get summaries of that mail only, and no contact is added from it.
- **A sender is "confirmed" only after the Sender check is set.** Gmail is known already. For other mailboxes, save the server name the desk suggests under Settings › Mail accounts › Sender check.
- **Opening the desk the first time goes through the AP Desk icon.** The icon carries a one-time link; a browser that just types the address gets a page that says which icon to click or where the code is. This was not run on Windows.
- **Papers (NDA, MoU, proposal, contract) come only from your own templates.** The desk fills in names and dates, saves a DRAFT, offers no legal text and gives no legal advice.
- **The models in Models › Downloads are listed, not tried.** Sizes, licences and dates are from their makers' pages as read on the date shown on each row.
- **No run has passed all 17 asks yet.** See the three above.
- **Research reports on free models can carry a wrong or off-topic sentence.** Every kept quote is found word for word on its page, but the desk does not yet check that the sentence is about your topic. Read the sources for anything that matters.
- **An ask to research something "in the background" can start two jobs for the same work.**
- **Local models through Ollama are wired but not checked.** No test run so far had Ollama installed.
- **Free models can be slow or busy.** The chat shows what it is waiting for, and a turn ends with a plain message if no model answers within 150 seconds.
- **PDF documents made by the desk leave out Hindi and other Indian-script text.** The built-in PDF font has no such letters. Seen on 15 Nov 2026.
- **Results change with the model that answers.** Weak free models call the wrong tool more often. Give an agent a stronger model for research, leads and tables.
- **Offline has edges.** It does not cover programs the desk starts as separate processes, or DNS lookups.
- **The code sandbox is not isolation** unless Docker is installed. Code you approve can read files on your PC, including the desk's own database. Its approval card says so, and the Code module is off until you switch it on.
- **A lead search lists some leads as "not checked".** Checked leads come first: a page it read places the company in your country and says it sells what you asked about. The rest are labelled "Country: not checked" or "What it sells: not checked". Some of those will be real fits.
- **After Panic, a module's own timer keeps ticking.** Everything it tries through the desk's doors is refused while halted.
- **Behind a proxy, the desk may not reach the internet.** The desk's own web calls (updates, downloads, model calls) do not read a proxy setting, and the Windows step that fetches Node.js does not read the Windows proxy. The failure message can then point at your internet, which works in your browser. Seen in a code review on 22 Nov 2026; not tried on a proxied network. From 0.3.1, pages read for agents are refused with "the address could not be checked" on a PC that reaches the internet only through a proxy.
- **Approving from your phone was not tried on a real phone.** It was checked with tests and a probe on one computer on 24 Nov 2026. It is off until you switch it on.
- **A module you add runs with the desk's own powers.** The check reads its files and refuses what it can see; it cannot prove code is harmless. Add a module only from someone you would run a program from. "Write the rest with a model" in Build your own module has not yet produced an accepted module on a free model in our runs.
- **A plain fact an agent chooses to remember is kept without asking.** Standing instructions, repeating schedules and changes to customer records always ask.
- **The CRM corrections and the three new modules have not been through the independent tester yet.** Saving meeting notes to a contact or company was pressed in the server test only.
- **The model now chooses its tools, and a weak model can choose badly.** Chat no longer reads your words with patterns (0.3.2). A small model may answer in words where a file was wanted, or say it will do something and not do it. On 4 Dec 2026 a 3B model on a PC without a graphics card passed 2 of 5 asks on its own; with the free hosts, all 5 passed on the best try.

The full list is in [`CHANGELOG.md`](CHANGELOG.md) under "Known weak points". Found something? Tell us on X.

## 🖥️ Where it runs

| Platform | State |
|---|---|
| Linux x64, Node 22 and 24 | Developed and tested here, including `start.sh`. |
| Windows 11 x64 | The main target. The one-line install was run by the project owner on Windows 11 on 20 Nov 2026: it downloaded AP Desk, installed the packages, started all 16 default modules of that build and opened the desk. |
| Windows 11 on ARM64 | `install.bat` with its console questions was run by the project owner on 22 Nov 2026: it fetched the ARM64 build of Node.js 22, installed the packages and opened the desk. |
| Windows, not run yet | The visual installer in the browser, the hidden start, the background mode and the update step have not been run on Windows. They are covered by tests on Linux only. |
| macOS | Not run. `start.command` uses the same script as Linux. |

The agents' browser uses the Edge or Chrome already installed on your computer.

## 🗺️ What is in the folder

| Path | What it holds |
|---|---|
| `app/` | The server, the shell, and the core doors: models, approvals, storage, modules. |
| `app/core/contracts/` | The contracts every module follows: modules, storage, models, approvals, people and updates. Start here if you want to build a module. |
| `modules/` | The 38 modules, one folder each, with a `module.json`. |
| `vendor/` | Browser builds of open-source code, with their licences. |
| `install.bat`, `uninstall.bat` | The Windows installer for your user only, and its uninstaller. |
| `start.bat`, `stop.bat`, `start.command`, `stop.command`, `start.sh`, `stop.sh` | One-click start and stop for Windows, Mac and Linux. |
| `setup/` | First install and repair scripts, the Linux and Mac installer (`setup/install.sh`), the icon by the clock, and the small checks the starters use. |
| `test/` | Automated tests for the core: the model door, the approval door, storage, modules and Panic. Each module keeps its own tests in its folder. Not needed to run the desk. |
| `tools/` | Developer checks, the acceptance asks, the safety probes and the zip builder. |
| `data/`, `backups/` | Made on first start. Your database, workspace and backup zips. Never committed. |


## 🌐 More from AgentPopulation

| Project | What it is |
|---|---|
| 🌍 [agentpopulation.com](https://agentpopulation.com) | The home of everything we build for AI agents. |
| 📦 [2 Million API Endpoint Pack](https://github.com/agentpopulation/2-million-api-endpoint-pack) | Lists of API endpoints that needed no key when tested, in five packs: weather, transit, water, finance and economy, and India. The name is a target, not a count. |
| 🧭 [APDesk Edge 63M](https://huggingface.co/agentpopulation/APDesk_63M) | A small model that routes each message, under Apache 2.0. Its weights are not published yet, and this release of AP Desk does not include it or need it. |

## 📜 Licence and credit

AP Desk is **open source** under the [Apache License 2.0](LICENSE). Copyright 2026 AgentPopulation.

It stands on the work of many open-source projects. Each one is listed with its licence in [`ATTRIBUTION.md`](ATTRIBUTION.md). Thank you to all of them.

## 💬 Contact

[@agentpopulation on X](https://x.com/agentpopulation). Questions, ideas and bug reports are all welcome there.
