# Changelog

Test results named in this file come from the project's own checks. Dates are in IST.

## 0.1.0 (15 Nov 2026) — AP Desk as its own project

AP Desk (Agent Population Desk) now lives in its own repository. Work on it began on 13 Nov 2026. Parts of this code come
from the author's earlier private work; open-source packages are listed in `ATTRIBUTION.md`. Everything below was
built and tested on Linux. An earlier build was run and tested on Windows 11 on 14 Nov 2026; this exact code has not
been re-run there.

### Published as open source (15 Nov 2026)
- Licence: Apache License 2.0. `LICENSE` and `NOTICE` added; copyright AgentPopulation.
- New README with pictures; the zip keeps its own plain README (`tools/zip-readme.md`).
- Build notes that only made sense on the first build computer were removed; `ATTRIBUTION.md` now lists third-party work only.

### Changes on 14 Nov 2026
- Name: the desk is called AP Desk by default; Settings, General has "Name of this desk" and "Your business".
- Offline is held inside the desk process: while Offline only Ollama, your own LAN model servers and the desk itself are called. A router or search engine on the same PC is refused, because it forwards online. The agent's browser blocks outside requests the same way.
- Approvals given once at Careful end with the chat turn or the job, and never last over 15 minutes.
- A job that needs your approval shows "waiting" with the reason. A finished job shows a notice, a count on its menu place and, in a background window, a desktop notification.
- A reply can no longer write or change a file. A reply that claims a job, a draft, a schedule or a saved file that no step made has the claim removed.
- A stopped, failed or offline ask is never picked up again by a later turn; scheduled runs and background tasks act only on their own prompt, with a short note of the chat they came from.
- One ask starts one background task. "In 20 minutes, remind me to …" makes a one-time schedule; a question that merely mentions a time does not.
- Compare tables: a cell is confirmed only from a page that was read, next to the product's full name and the column's own word or unit; the file is always made, with "not checked" where needed, and the reply's summary of what was confirmed is written from the check itself.
- Research: claims are written from passages found word for word on the pages read; reports about a named organisation read its own site first and leave out look-alikes; figures that cannot be right together are marked "not checked"; a search that fails names each provider and its error and stops within about 25 seconds.
- Leads: one row per company, namesake and wrong-country sites refused, Wikipedia-only leads left out, the asked count refilled after merges. "Top N" means the first N rows of the table last shown in that chat.
- Drafts: subject and body are separate; drafts in Hindi and other Indian languages are accepted and checked by script; LinkedIn, WhatsApp and plain text drafts are copy-only; a send approval is asked only when you press "Approve and send"; a draft with no address cannot be sent.
- Briefs state only what the desk's records hold, with each finished job's own summary quoted as it is.
- Council: seats and the chair are spread across different models; the Verdict says how many seats agree, worked out from what they recommend; figures not taken from a page are marked "not checked".
- The nightly Dream runs only from its own 3:17 AM timer or your "Run Dream now" button.
- Shell: a pop-up closes when the page changes; the top bar holds with many modules on; Flows shows no internal ids.

### Changes on 15 Nov 2026
Rules that read the owner's words with patterns and then forced or rewrote the model's work were doing harm. These were narrowed or removed:
- Sending: "Approve and send" now fetches the draft as stored, shows the exact address, subject and full body, and the server refuses if the draft changed in between. An older card in chat can no longer show one address while another is approved.
- A second task is skipped as a repeat only when its wording is identical. "Research X in Pune" and "in Bangalore" both run.
- A language is taken only from a clear instruction ("in Hindi", "हिंदी में"); "leads in Tamil Nadu" is a place. The owner's count is used when stated ("3 emails", "these three"); otherwise the model's own count stands.
- The desk no longer deletes ordinary sentences or table rows from a reply, and no longer adds or guesses units in table cells.
- A sentence saying a named file was saved, when no step in that turn wrote it, is removed whether or not an older file has that name; text the desk builds from its own records is not checked this way.
- Briefs are written entirely by code from the desk's records, with true counts. No model is involved.
- Council no longer rewrites sums in answers.
- Research never cites a reference-list entry, and compares two values only when both carry the same unit.
- Leads: a firm named "X Enterprises" is not treated as enterprise-only; company names in every script are kept apart; a company a page plainly places in another country is left out.

### Later on 15 Nov 2026
- One-file starters: `start.sh` for Linux and `start.command` for Mac, next to `start.bat`. The first start installs the packages and opens the desk in the browser. Run on Linux; not yet run on a Mac.
- Lead search: when the ask names a country, a lead is kept only if a page that was read places the company there. Its findings say what placed it, and a shortfall reads "N of M found that could be placed in India".
- Lead search: a repeat request in the same chat while a search is running returns that search instead of starting a second one.
- Council: each seat now ends its answer with a one-line recommendation, and the Verdict counts agreement from those lines. A seat that gives none is said plainly ("2 of 3 seats recommend X; one seat gave no clear recommendation") instead of the agreement line being dropped.
- Panic no longer makes waiting approvals vanish. They are listed under "Stopped by Panic" (in Waiting for you and Settings › Security) with Dismiss and Dismiss all, and one notice after Resume says how many were cancelled. Nothing is approved or resumed by itself.
- PDF text in previews, file reading and Knowledge now comes from the shipped pdf.js reader; PDFs made by the desk's own Office module no longer read as garbled text.
- Models › Per agent: the main-model select shows "Desk default"; hover it to see the full model chain.
- With "reduce motion" set in the system, the desk stops its decorative animations.
- Windows zip trimmed from 39.9 MB to 18.4 MB: packages ship without type declarations, source maps, docs, tests, examples or browser-only builds. Every module and heavy package was checked from the unzipped copy.
- Sales tests and fixtures use invented companies and domains only.
- A chat reply no longer sits silent: the chat shows what the desk is waiting for, and a model that gives no reply or new text within 150 seconds ends the turn with a plain message and Try again.
- Tables and lists in replies keep their line breaks. A table in the answer no longer makes a file; Excel, Word and PDF files are made only when the ask is for a file. Home previews show plain words.
- A checked table file's reply is written only from the check, so no unconfirmed value is stated. Tool calls written as text run or are dropped, never shown. A started job's acknowledgement no longer says "No file was saved."
- A model reply that stalls mid-stream is dropped after 45 seconds and the next model is tried; one model call stops trying new models after 170 seconds.
- Deep research, the Council, swarms, lead search and browser tasks start only when the ask names them (or in Scout's, Closer's or Operator's own chat); otherwise the reply may say the option exists.
- A plain question is answered in the chat: background tasks, hand-offs to other agents, schedules, chains of agents, web travel plans, site builds and outreach drafts start only when the ask is for them.
- A file is written only when the ask is for a file, names a workspace file or folder, asks to save, edit, update or note something down, or the chat has an attached file.
- Tables in chat replies keep whole words in their headers, keep short cells on one line, use the full width of the conversation, and scroll sideways when wider. A streaming reply no longer flickers.
- Lead search: the closing line counts own sites, mail addresses and contacts over the leads shown, and never prints a count larger than the number of leads.
- Lead search: when the ask names a kind of product, a lead is kept only when a page that was read says what the company itself sells; staffing, consulting and IT-services firms, and names that only appear on a list page, are left out with a stated reason.
- The nightly memory tidy no longer looks like your work: no notice, menu count or Home line, and it stays out of the morning brief. It is listed under Housekeeping in Tasks, and you are told if it fails.
- Notices appear in the top bar, so they no longer cover page titles or the chat header. A long Council Verdict line wraps instead of being cut off.
- Home and Tasks also show what Panic cancelled, under Waiting for you.
- Acceptance runner: file names with several dots are read whole, judge answers are read from a strict last-line YES or NO (unclear means "not checked", never a pass), Council answers that end on their Recommendation line count as complete, Panic is tested on a running research job, and `npm run acceptance` points at the real runner.
- Lead search fills the asked count: checked leads first, then leads marked "Country: not checked" or "What it sells: not checked" in a separate labelled group. Leads a page places elsewhere or names as another kind of business are still left out. Drafts for not-checked leads do not state their country or product.
- A background task or scheduled run that did not do what it was asked shows "Did not finish" with the reason in plain words, in the chat, on the Tasks page and in the morning brief. A task that started research waits for the research before it counts as finished.
- Research asks go to Scout, and the research report is the brief. While a write waits for your approval, the reply says so instead of claiming the file is written.
- Previews and titles end at a whole word with "…". The rail shows an agent's role when its last message is not a useful preview. On narrow screens the chat panel starts closed.
- Notices sit in free space in the top bar, or as one slim line under it that the page makes room for; they are always opaque and never cover the menu or the page.
- A research report calls two figures a conflict only when they are for the same thing in the same year.
- Acceptance runner: the Panic check counts only jobs created after the desk registered Panic, and an unclear judge answer is reported as "judge unclear", not as unsupported.
- Acceptance runner: the lead-search ask reads both lead tables (checked, then "Not checked"), counts their rows together, and fails on unlabelled not-checked rows, a closing line that disagrees with the tables, or a list that is mostly unchecked. An honest shortfall still counts as a fail.

## 0.1.1 (21 Nov 2026)

Everything below was built and tested on Linux after the 0.1.0 release. Each day's work has its own heading; version 0.1.1 was named on 21 Nov 2026 and the work of 22 Nov 2026 is part of it. On Windows: the one-line install was run by the project owner on Windows 11 on 20 Nov 2026, and `install.bat` with its console questions on Windows 11 ARM64 on 22 Nov 2026 (the desk installed and opened). The visual installer, the hidden start, the background mode and the update step are checked by static tests and have not been run on Windows yet.

### 20 Nov 2026
- `start.bat` from a GitHub download did nothing on Windows. Two causes, both repaired: `setup\setup.bat` had lost the lines that close its install block and the label that block calls, and the `.bat` files were stored with Unix line endings. The zip with the packages inside was not affected, because it never runs the install step.
- The Windows scripts are now stored with Windows line endings, and a test checks every `.bat` file for line endings, closed blocks and missing labels.
- The README's Quick start now opens with one copy-and-paste line per system that downloads AP Desk and starts it.
- Run on a Windows 11 PC by the project owner on 20 Nov 2026 with the one-line install: it downloaded, installed the packages, started all 16 default modules and opened the desk.
- First start now asks what you sell, lets you pick your starting team, and says which models answer and how to make them faster.
- When an ask means "my product" and the desk does not know it yet, it asks once, saves your answer, and carries on with the same ask.
- Settings › General shows "Saved" beside each field. A fresh desk takes its time zone, country and currency from your computer; a desk that was already set up keeps what it had.
- The built-in free models are now called "Free API by Agent Population Desk" ("Free API" on replies), and no title on the Models page is cut.
- A failed Test says why, local models get a fair first-call wait, and the Default model box lists every model: OpenRouter's whole list even before a key, each marked Free or Paid.
- Paid OpenRouter models are switched beside the keys or in Payments, by the owner only, from the desk's own window. A new safety probe checks that nothing else can switch them on.
- Free hosts that say no are skipped for a while instead of being retried, and when all of them are busy the desk says so at once with when to try again.
- A free host that has not started answering within 25 seconds is skipped (it was 60), so more of them get a try inside one chat turn.
- A new desk opens the chat with two buttons, "Say hello" and a highlighted "Select model / Add API"; the role's suggestions appear once the first reply has finished, and a small "Select model / Add API" link stays beside the model name.
- The side panel never sends an empty request: "Turn into a task" offers to run the chat's last ask again in the background, and a message that is only a prefix is refused.
- Work the chat finished in the last hour for the same ask is not restarted by itself; lead tasks go to the agent whose role is leads; times and money follow your settings everywhere.
- A built-in agent left out at first start or retired later shows under "Not on your team" on the Agents page, and one click hires it back as it was, with its chats and rooms.
- Briefs, schedules, calendar dates, lead values and spend amounts follow your own zone, locale and currency; nothing falls back to India any more.

### 21 Nov 2026
- The routing model is named "APDesk Edge 63M" in the README.
- After a few chats, the desk asks once whether you want short or detailed answers, with a sample of each; your agents then answer that way, and you can change it in Settings › General.
- Updates: the desk can check GitHub for a new version and install it on your click, only if the release is signed with the project's key. Until a key is added to the build it says "Updates are not set up in this build."
- A backup of your data is made before every update; your data, backups and keys are never changed, and a failed update puts the old version back. A desk update always asks you, even inside an auto-approve window.
- New tools for the maintainer: make a signing key and sign a release (`tools/make-update-keys.mjs`, `tools/sign-release.mjs`).
- Windows: new `install.bat` installs AP Desk for your user only, with a folder of your choice, Start menu, Desktop and Settings › Apps entries, and an optional start when you sign in. It needs no administrator rights; `uninstall.bat` asks before deleting your data.
- Windows: AP Desk keeps its own checked copy of Node.js 22.23.5 (x64 or ARM64) in its folder instead of installing Node.js for the whole PC, and runs in the background with a log under `data\desk.log`.
- The default address is now `http://127.0.0.1:3445`. When another program holds that port, the desk takes the next free port up to 3465 and remembers it. A start page shows while the desk loads.
- Bench mode (off by default): while you are away from the desk's window, it looks back at its own work and looks up your market in stages (1, 12, 36, 108 hours), then leaves a note.
- Everything Bench finds is a proposal with its source pages; nothing is sent, saved or changed until you press Keep, Dismiss or Turn into a task. It stops the moment you use the desk, stops on Panic, waits on battery and offline, and uses local then free models within fixed budgets.
- A lead search now says plainly what it searched for and for whom.
- Models: "Get a local model" fetches llama.cpp and a model that fits this PC in the background, checks both, and runs them on this PC only. It works Offline, and Remove frees the space.
- A downloads service with pause, resume and cancel. Every download asks first, Panic pauses it, and it goes on after a restart.
- Network now has its own page in the menu: connection and public address, speed and latency over time, websites to watch, where the agents went, "Is it me or them?", AI provider speed, devices, your domain, what listens here, domain lookups and desk data use.
- Website rules: sites agents may never open, and sites they open only after asking you, enforced in search reads, research and the agent's browser while the Network module is on.
- In the Network module nothing calls an outside service by itself; schedules are off by default, wait while Offline and stop with Panic.
- Bench mode now asks how it may spend before it runs: Local only, Free, or Paid with a per-session and per-day cap you set; it waits for your choice, and when a cap is reached it winds back to free and asks you again.
- Bench holds to session limits whatever the choice: tasks, sources fetched, steps and minutes of work, winding down at 80 percent of any one and stopping with a checkpoint at 100 percent; the Bench page header shows your choice, today's spend and how close the limits are.
- You can rate any answer and any Bench finding: good or poor on the answer, strong or weak on the research, with reason chips and a note; ratings are only collected for now.
- A "While you were away" page shows, on your return, what finished, what needs you, time worked and today's spend, with result cards you can open, rate, or follow up, and an honest list of what the desk did not get to and the suggested next step.
- Each Bench result carries a "How I got this" timeline: the desk's own record of what ran, the models and pages and how long each took, kept factual rather than a model's stated reason.
- The top bar shows small icons instead of words: a sun or moon for the theme, a network light (green up, red no internet, grey off by choice), and a download count with a live list.
- Switching a module on or off in Settings keeps your place on the page instead of jumping to the top.
- First start can download a local model in the background, only after you press Save and allow each download.
- When the desk runs hidden, the six-digit code for pairing another browser is shown under "Show code" in Settings, Security, not written to the log; you can also install the desk as an app.
- The agent's browser now checks every request at every hop (redirects, frames, images, scripts, fetch, WebSockets, WebRTC) through a small guard on this PC, which looks names up itself, so nothing a page does can reach this PC or your home network.
- A redirect into an "ask first" site now waits for your yes just like a direct open, and "never" sites stay blocked on every hop.
- The Network page now shows a status strip along the top: agents online, mid-task, idle and in error, messages a minute, the task queue, open issues, new devices and a heartbeat light, with a dash where the desk has no number yet.
- A new API connection health section times each known provider endpoint, with its last latency, last check and 24-hour error rate; the check runs only on your button or a schedule you turn on.
- Your public and local IP addresses are now kept with a change history, and your public address is recorded each time you look it up.
- For your own domains the desk can resolve A, AAAA, MX, NS and TXT records on a schedule you choose and keep a log of what changed.
- The network operator (ASN) behind your public address and your domains is tracked and flagged when it changes.
- A single network issues list gathers certificate expiry, DNS failures, high latency and packet loss, each with a severity, and any of them can be muted.
- The Connection view gains an active-connection detail with the adapter, signal, gateway, subnet, DNS servers and MTU, and names the fields this PC does not report.
- Updates are checked once a day while the desk is Online (switch it off in Settings, Backup, Updates). Nothing is checked while Offline, after Panic, or in a build that has no update key. The last check is kept and shown after a restart.
- Updates now have two channels: Stable (the default) and Preview, which also gets test versions. A release names its channel inside its signature, so a test version cannot be passed off as stable. The desk never offers a version lower than or equal to the one you have.
- The Updates card shows what changed in a new version before you press Update now, as plain text.
- A new switch, Download updates in the background (off by default): a new version is downloaded and checked ahead of time and shows in Downloads, where you can pause it; Panic pauses it. Installing still asks you every time.
- Release signing takes the notes from a text file (--notes) and the channel (--channel stable or preview).
- Finder, a new search module (off until you switch it on): it asks several search providers at once with a few wordings of your question and answers with the best passages, each quoted word for word with its address and the time it was read.
- Every page Finder reads is kept in a private library on this PC that you can search while Offline, with a size limit, Clear, and a list of sites never to keep. Your website rules apply to kept pages too.
- Agents get two new tools, find and library_search; web_search and web_read are unchanged. A fixed set of 45 questions with stand-in pages measures search changes without the internet (old path 28 of 45, Finder 44 of 45, on stand-ins only, 21 Nov 2026).
- APIs, a new module (off until you switch it on): say what you need data for, pick a topic, and get that topic's public endpoint pack from AgentPopulation only when you press Get. The pack is checked before use, searched on this PC, works Offline, and Remove frees the space.
- Try it makes one read-only call with no key or cookies, with size and time limits, and shows a short sample marked as outside data. Endpoints you switch on under "Agents may use" become tools for your agents, and your website rules still ask.
- Every row and result carries the AgentPopulation credit line (CC BY 4.0) and says the terms of each API were not reviewed. A field a pack left empty says "not checked". No real pack or API was called in the checks so far.
- Sales now has a CRM: Contacts, Companies and Deals tabs beside Leads. Every row keeps where it came from and when, and fields no record gave are marked "not checked". The desk never sends to a contact by itself.
- A lead goes into the CRM with one press (Add to CRM). Duplicates merge by site, mail address or name, and the merge keeps both sources.
- Deals have a board and a list, stages you can rename, a value in your currency and a next-step date in your time zone.
- You can mark companies as customers, import your customers from a CSV with a preview of every row before anything is saved, and export contacts, companies and deals as CSV.
- Tables, a new module (off until you switch it on): give a public page address, pick the list on it and say what each column is. The desk keeps that one list, and its companies and contacts in the CRM, up to date with the page address and the date read on every row.
- A refresh reads only the saved address and says plainly when the table changed, moved or is gone, keeping the last good copy. Lists split over pages are followed on the same site up to a page limit you can see.
- Every page read honours robots.txt and your website rules, on redirects too; no sign-in, no form, no bot check is attempted; nothing is ever sent. "Remove everything from this source" takes back its rows and what it filled in. Checked on stand-in pages only, not yet on a real event site.
- Bench keeps a heartbeat every 30 seconds and shows on the return page when the desk was not running, in your time zone. After any restart a session picks up at the activity that was cut off.
- Keep awake (a Bench setting, off by default) holds the PC awake with the system's own tool only while Bench has work that can run now, and lets go on Panic and on exit. It was tested with a stand-in only; it has not been run for real on Windows, macOS or Linux.
- Each Bench session shows its to-do list with an estimate of the time left, and results can come with a Draft (a one-pager or a list of next actions) that you can edit, make again, accept, discard or hand to Mail drafts yourself.
- Today's find (one question a day picked from your own history in the desk), a Rulebook proposed from your workspace files with file and line, and a weekly "What I learned" note from your ratings. All are suggestions; nothing changes by itself.
- Bench marks leads that are already in your Sales customers list as "already a customer", matched by name or site.
- Settings has a new Menu section: rename, reorder, hide or show menu places, pick the first page, or reset to the default menu. Your names show in the menu, page titles and notices; customising never changes permissions.
- A Tracker icon in the top bar counts running jobs. Its pop-up and the Tracker page show what each agent is doing, the to-do list with time left where a job reports one, downloads, Stop and Panic, updated live.
- A small dot in the top bar says a checked update can be installed and opens Settings, Backup, Updates; it installs nothing. Desktop notices now also say when a job needs you.
- The Network page has a Desk, Link and Split view switch and remembers your choice. Desk draws one node per agent, coloured by state, with what it is doing now.
- Desk also shows which agents called which AI providers in the last 24 hours, with a plain table of the same numbers. A provider whose last connection check failed is marked with the agents that used it; one never checked reads "Not checked".
- In Split, choosing a provider or website on one side marks what is related on the other.
- Every install now asks you each time, at every security level and even while auto-approve is open. The card says what will be installed and where it comes from, or says plainly that this was not stated.
- On a PC with no usable graphics card the largest local model offered is the 3B one; a larger one can still be chosen under "Choose another".
- Updates and rollbacks keep module folders you added by hand. Background update downloads rest on your own switch alone; no module can use it.
- The desk learns from its own call log which free or local model answers best for each kind of ask and tries that one first. It never puts a paid model ahead of a free one, adds a model, or moves one you picked.
- A new Doctor page: "Check my desk" checks models, keys, internet, disk, the local engine, updates, the port and your switches, with one plain line and a settings button for each problem. It changes nothing by itself.
- Four advisor roles you can hire from "Not on your team": AI officer, Product lead, Sales lead and Co-founder.
- A ready-made "Turnaround review" council: each advisor proposes a 30-day plan from what the desk knows, the Verdict shows where they agree and differ, and each step can be turned into a task. Proposals only.
- You can give your website address in place of typing what you sell: the desk reads the site, proposes what you sell, who buys it and the tone from the pages, and saves only what you keep. Checked on a stand-in site only so far.
- Rating an answer under a chat reply now works whether Bench is on or off.
- Install cards for container images, Ollama models and tool servers say where the install comes from and name the package, and Settings says plainly that installing always asks.
- The release zip records which module folders it shipped, and the Models page and first start say why a PC with no graphics card is offered the small model.
- Network: registrar history for your own domains (registrar, name servers, expiry) with a timeline of what changed, on "Check now" or a daily schedule that is off by default.
- Network: route tracing to your own domains and watched sites on your button, using this PC's own tracert, traceroute or tracepath; it keeps the last 20 runs and shows what changed. Nothing is installed if no tool is found.
- Network: a "Where things are" table. There is no map yet: no free location source was found whose terms allow this use.
- The Network status strip shows messages a minute while Chat is on.
- Inside, the desk is now a "house" (the server, Panic, Offline, downloads, the local model, updates) and a "space" (one person's data), the first step toward several people sharing one PC. Nothing you see changes yet: the desk still runs one space, and a second can only be opened by tests.
- Finder now keeps the breaks between parts of a page, ranks readable sentences that bear on the question above contents lists, headings and reference lists, and favours the opening of a page. A passage must cover the question's key words to count as an answer.
- When nothing in your library answers a question, Finder says so in one line with the next step, and a page whose title answers the question is shown as a source. On a real run on 21 Nov 2026 an independent re-check still found the answer below the top two passages for one of three questions; the later correction was checked by its builder only.
- Council tells every seat your country and currency, and a figure with no record or page behind it is marked "(not checked)" on that figure, never inside a phrase. Amounts in another currency are marked the same way and never converted by guess.
- A Verdict's count comes from the seats' own recommendations. When they differ it says so, lists each seat's line, and never presents one seat's plan as the decision. Formatting marks are no longer shown raw.
- Hiring an advisor for the first time says "joined your team"; a re-hire says "back on your team". Seats can still write a source that does not exist; nothing marks that yet.
- The Doctor page tells a refused key from a provider that is only busy: a busy provider is no longer called a key problem. The built-in Free API route is listed with its own last result.
- Tables no longer offers page furniture (edit links, menus, footers) as a list, and each saved list shows the date it was read.
- Bench drafts now use only the finding's own words: a one-pager or next-actions list is made only when the finding has more to say than its own line, a cut-off reply is retried on another model, and a draft never invents points. Pressing One-pager runs quietly and never leaves a stuck task.
- A task you stopped yourself is no longer treated as a mistake to learn from, and the same lesson is not proposed twice. The return page says in one line when there is no "Today's find" yet, fills the usage table, counts the owner's day in your zone, and shows "No paid spend" on a free run.
- The Rulebook now finds rules written as a plain list under a rules heading, the count line reads in grammar, and your own name for Bench is used across its pages.
- The top menu never shows half a word at any width, the browser tab names the page you are on, and an approval you raised yourself (such as Get on the APIs page) opens its card at once and reads "The desk asks", never a made-up agent.
- The Tracker names the desk's own work when a job has no agent, and renaming a menu place carries the new name into its page title.
- A call on a free-tier key is recorded with no spend, and where the desk cannot know whether a call was charged it records the cost as not known rather than guessing; a provider's free-tier report is kept when the desk restarts. Spend windows count the owner's day in your zone.
- The Tasks page and the Network Desk view name who did each job: the agent when there is one, otherwise the module that started it, and calls with no agent are shown under "The desk" split by purpose.
- The Settings side list and section heading follow a renamed menu place, so renaming Bench to "Night shift" shows the new name in Settings too.
- A denied or stopped Get on the APIs page ends its download as stopped, so the Tracker and Home never call it Done.
- The Models usage list shows "not known" with the tokens for a call whose cost cannot be known, every key has a Free tier / Paid / Not sure choice, and the Payments page names the list-price amount counted toward your daily limit so a limit is never passed unseen.
- Council seats backed by a hired advisor record their model calls under that advisor, so the Network Desk view and Tasks credit them; bare seats and the chair stay under the desk.
- People and PINs are built underneath (the second step toward several people sharing one PC): a house store for who is on this PC, a PIN for each person, a session per window, and keeper-only rights for updates, module switches, going Online or Offline, and adding people. Nothing on screen changes yet; the chooser and switcher come next. A desk with one person and no PIN works exactly as before.
- The PIN wait only ever turns a wrong PIN away: the right PIN enters even during a wait, so one person cannot lock another out. The pairing code and the paid-models switch are the keeper's alone, each person's spend limits stay their own, and one person's file browser cannot reach another's data or the keeper's backups.
- The README now shows the measured test and check counts as of 21 Nov 2026 (762 of 762 tests), and says plainly that the 17 acceptance asks have not been re-run since 15 Nov.
- Build housekeeping: temporary agent worktrees under `.claude/` are ignored by git, so they can never be caught by a commit.
- The Payments page no longer shows a stray "null" under the Spent heading on a day when no call has an unknown cost.
- Incognito mode (remember nothing): a person can open an Incognito space that runs entirely in memory with a scratch folder. Nothing is kept — not chats, memory, the visit log, ratings or Bench — and it reads none of your real data; on leaving, the memory is dropped and the scratch folder deleted. The one thing that still counts is spend, so Incognito cannot get around your limits. The screen says plainly what still leaves the desk (a mail you approve is still sent, a site still saw you, money spent is spent) and that deleting the scratch files is not a secure wipe.
- Each person can keep a separate Work and Personal space, each with its own chats, memory, leads and jobs. For now keys are added per space (a safe step short of one shared key store); a person's keys are never seen by another person or by Incognito.
- The switcher now has the buttons for it: switch between your Work and Personal space, or open Incognito after a plain list of what it does and does not keep; while you are in Incognito the top bar says so.
- Version 0.1.1. The public copy is generic: an internal safety-findings file and a design mock-up page are removed, and the real company names in the maintainer-only test scripts are replaced with example firms on example.com-style domains. No keys, tokens, passwords or personal data are in the repository or its history.
- People on screen: when more than one person uses this PC the desk opens on "Who is at this desk?", and the avatar menu at the top right switches person, locks this window, and opens your profile and PIN. The keeper adds and removes people in Settings › People.

### 22 Nov 2026
- Settings has a new Page reading card: pages that need a browser to show their text, or are very large, can be read through Firecrawl or Jina Reader if you switch one on. It is used only as a second try after the desk's own read came back empty, with a daily cap you set, and each result says "read through" that service.
- A reading service is never used to get past a no: not for a never-open or unapproved ask-first site, not where robots.txt disallows the page (checked again after a redirect), not after the site refused or showed a bot check, and not while Offline or after Panic. The card says plainly that the page address is sent to the service and may count against an allowance. Checked once without a key on example.com; not checked with a paid key.
- In Chat the right panel shows when a chat opens, folds away by itself after 3 seconds, and comes back from a small icon, a pin, or when a background task or a new file appears.
- A reply now shows who answered on one clean line above the text, with the rating buttons and the time in one row below. On Windows this line had been squeezed into a thin strip over the reply.
- The first-start box for a local model always offers a choice. What fits is judged from the PC's whole memory, not from what is free that minute; low free memory gives a "close some programs" note, never a refusal. Seen on a Windows 11 ARM PC on 22 Nov 2026, where the box said too little memory and offered nothing.
- Every local model is listed with its size and the memory it needs; one too large for this PC can still be chosen after one plain warning. If the hardware scan fails, memory is read from the system's own count, and "Check again" reads it afresh.
- A new look, "dark and bold": deep indigo surfaces, violet-to-magenta for actions, status colours for live, slow and failed, cards with depth, and a light theme as its daytime twin. Dark is the theme on a new desk; your own choice is kept.
- Doctor moved from the menu to a small icon beside the network icon. A thin line at the bottom of the window says what the desk is doing now, or "Ready", with the running jobs and the version; a click opens the Tracker.
- After a change that saves by itself, a small tick appears beside the field, with "Saved" when you point at it; a failed save shows a cross with the reason and keeps the old value.
- Agents can have an avatar: pick one of 24 drawn characters and a colour on the agent's Profile tab, or keep the letter. It shows on the Agents page, the Tracker and beside Closer's notes in Sales, and stays with an agent that is off the team.
- The agent page is redesigned: a header with the avatar, role and state, and cards for who it is, what it always does, what it is good at and what it did lately.
- The Computer tab says "<Agent>'s browser starts when it is needed" in place of "is not running", and shows the last screenshot of its last run with the time.
- The Models page is rebuilt: equal "Active now" cards with the answer time and a speed bar, then one full-width area with tabs, Providers and keys first. The provider you are working on opens in its own tinted panel.
- A key is tested by itself when you save it and the result shows on its row; the button at the top reads "Test again" once everything has been tested.
- Search, reading and voice services can hold several labelled keys, each with its own Test; when a key is refused or its allowance runs out, the next key is used. Each key can be marked Free tier, Paid or Not sure.
- On the Per agent tab every choice shows the saved tick, and a line says each choice is saved as you make it.
- Windows: install.bat now opens a visual installer in your browser, with the logo, a Browse button for the folder, switches for the Desktop icon, the Apps entry and start at sign-in, and a progress view. The plain console installer stays as a fallback (install.bat /console). Not yet run on Windows.
- npm warnings are no longer shown during install (they are kept in the install log), and the Node.js download shows one tidy progress bar.
- Starting AP Desk at the end of an install, from the Start menu or the Desktop icon leaves no console window behind.
- When the free models are busy, your own free keys are now reached before a small local model for research and for turns that use tools; the free models on "auto" count as one step, and steps that were skipped no longer use up the tries.
- When a small local model does write a research answer, the reply says so ("Written by a small local model; check the facts"), and a reply shows which model wrote it and which chose the searches when they differ.
- A question that needs facts is researched in steps in the chat when "Deep research in chat" is on: the parts of the question are shown, each part is searched and its pages are read, one answer covers every part with sources, and a part no page supported is named as not answered. Until now that switch did nothing when on. On real runs with free models (22 Nov 2026) results still varied from run to run.
- In a group, every agent answers from its own role or passes in one quiet line, and the Coordinator then writes a short summary. Under "This chat" you can choose "The Coordinator" to get one answer as before. Everyone answering takes more model calls and is slower on free models.
- Every reply says who did the work in one line, taken from the record of the turn. Everyone always holds all your agents and cannot be edited, and its doubled title is gone.
- Rating a reply is two dim thumbs beside the time, with the research rating, reasons and a note after a rating. Agents show their avatars in the chat list and in replies, and the chat panel has a Close button on a phone.
- Agent avatars blink and their eyes follow the pointer a little; an agent that is working pulses softly, one waiting for you shows an amber dot. An "Avatar motion" switch on the agent's Profile tab turns it off for the whole desk, and nothing moves when the system asks for less motion.
- When an agent is hired it gets a model by itself, writes a welcome note that fits its role (what it is good at and what would help it learn your business), and its empty chat offers three starters for that role. Starters show only in an empty chat.
- "Everyone" always holds every agent and has one name; to talk to fewer, make a new group.

Corrections after an independent test of this build on real free models (22 Nov 2026: 8 of 19 checks passed, 10 partly, 1 failed):
- A plain remark, greeting, introduction or task no longer starts research; the plan asks whether you want something found out, and when unsure it is not research.
- Replies are checked before they are shown: broken text, babble and bare refusals are removed, a reply with nothing usable is tried on another model, and after that the chat says in one plain line that no model gave a usable answer.
- A research turn the pages did not answer says so in one line and offers an answer without the pages.
- The research plan call has room to finish, mends a cut-off plan, tries another model once, and says so quietly when it cannot plan.
- A research part counts as answered only when a page that was read backs what the answer says about it.
- Figures and prices no page gave are marked "(not checked)" in every chat turn; amounts in another currency than yours are always marked; lines with placeholder figures are dropped. Every chat turn knows your country and currency.
- In a group, each agent chooses whether it has something to add; a greeting gets one answer from the Coordinator; agents see only their own tools; the summary is checked against who answered.
- "Still writing" names only the agents writing now, and the plan knows today's date.
- New groups keep the Coordinator (shown locked, because it sums up), are named from their members and are listed under Groups.
- The research plan card reads well at 390 px; research thumbs show only on replies that searched; the panel tip no longer covers messages.
- A key the provider refused no longer makes a provider count as active: it is listed as "Does not answer", the active count follows, and a provider just tested as refused shows the refusal.
- Model lists offer only models the provider says can chat.
- The Fallback choice on Per agent shows its full text on hover; the last key of a service says "refused, no other key to use".
- Esc closes the top dialog and gives the focus back; a dialog opens on its safe button, so Enter cannot remove something by accident.
- The footer says who is writing while a chat reply streams.
- An agent's Computer tab shows an empty address field with "No page opened yet"; the Page reading card counts "1 page" correctly.
- The desk's console and `desk.log` lines show time in your zone with its short name.
- This changelog now files each day's work under its own date.
- Still not right after these corrections (seen in the builder's own runs on free models, 22 Nov 2026): two agents can still write overlapping plans in a group; free models still convert currencies by guess (the amounts are marked, but shown); a long reply cut off by a provider is trimmed only when the provider reports the cut.

## 0.1.2 (22 Nov 2026)

Corrections after a full review of 0.1.1 on 22 Nov 2026: six reviewers read the published build and found 93 faults, of which 90 stood after a second check (6 serious, 29 medium, 55 small). Seven builders corrected them, three reviewers then tried to break the corrections and found 25 more faults, and those were corrected and checked again before this version. Built and tested on Linux; nothing in this version was run on Windows.

### Your place, money and settings
- Country, currency, time zone and number and date style are picked from lists, in Settings and on first start. A value the computer cannot use is refused with a plain reason, and a bad value saved before is replaced by the computer's own at start, with one notice.
- First start shows the country, currency and time zone it found, asks "Is this right?", and lets you change them before anything is saved. Picking a role and restarting no longer moves a desk to India, rupees and Kolkata time.
- Spend limits match your currency (for example 25, 50 and 200 for dollars and euros; 2,000, 5,000 and 20,000 for rupees). Where there is no usual amount, or after you change currency, no limits are set: paid model calls are off until you set limits, payments ask you every time, and free and local models work as before. Every screen says so in the same words.
- Times, dates and money never break a screen when a setting is wrong; small amounts show their cents instead of 0.
- Settings that nothing uses are refused instead of stored; options that save by themselves answer with a tick or a reason; a tick shows only when the desk really saved.
- First-start step two survives a reload; "Open Models" keeps the ticked local model or says none was started.

### Locks, keys and backups
- While a window is locked nothing private leaves the desk: no waiting approvals, agents or tools, and the live stream carries only the lock and Panic.
- A backup made without keys also leaves out the router key and the keys of model nodes on your network; restoring such a backup leaves the keys on the desk untouched.
- A module can no longer change another module's data.
- Memory embeddings follow the spend limit like any model call, appear in usage, and stop on Panic.
- Only the keeper sets the addresses of local model servers, and Offline lets through only addresses on this computer or your own network (home and mesh VPN ranges included); a saved address that is not local says so beside the field.
- A desk with a lock PIN, your own PIN, or both opens properly after a restart; each box says which PIN it wants. A desk that starts locked draws nothing behind the lock until it is opened.
- Panic stays quick on a desk that runs for days; switching Mail off takes back its Panic hook.

### Plain words in place of raw errors
- With no internet, chat says "This PC is not online. Local models still work." A model error is one plain line: not online, busy, key refused, out of credit, no answer in time, or model not found. The detail goes to the desk's log.
- An unexpected fault on any screen shows one plain line, never program text or a file path.
- The update check and a stopped download say what really went wrong and what to do next. Download approval cards show the file, a readable size and where it comes from.
- The word "null" is gone from the Waiting for you pop-up, first start, and Keys and logins.
- Counts read right for one (1 source, 1 model, 1 page); words for your own system (Windows, macOS or Linux) are used on the pairing page, restore note, PIN warning and Voice settings; examples no longer name Indian cities.

### Chat
- A greeting, thanks or a remark about you or your business is answered in words, with no tool steps.
- In a group each agent keeps to its own role; an agent that only looked things up shows one quiet line; when nobody has something to add, the Coordinator still answers.
- A card's button no longer runs a tool that is switched off for that agent.
- Agents know your business name from Settings.
- Switching auto-approve on asks once, saying what is approved and for how long.
- At phone width each chat in the list shows its name; the "is writing" line ends with every finished turn.

### Pages
- Models: a provider that could not be reached says so, and only a real refusal says "Key refused"; Ollama is under Active now only when it answers.
- Files at phone width shows the file list again. The mic and speaker buttons no longer cover the last control on a page.
- Voice settings dim the engines that cannot work on this PC and say why. Keys and logins no longer shows key boxes for services this version does not use.
- An empty Save or Add answers beside the box and sends nothing. Saving an empty Telegram token no longer wipes the saved one.
- The agent's Computer tab has a box to allow a page on your own network, and the refusal points to it.
- Sales shows Leads once; Bench refuses a spend cap that is not a number of 0 or more; the Module Store counts its modules from the module folders.

### Windows scripts (checked by static tests and on Linux only)
- Installing again into the folder AP Desk was removed from works: the installer finds the data the uninstall kept and keeps it.
- An install or upgrade copies the new program into a folder of its own and swaps it in at the end; if a file is in use or the disk is full the desk that was there is left as it was, and Try again works.
- Uninstall asks one question first, saying what goes and what stays; it removes nothing when the desk does not stop. `stop.bat` says when the desk did not stop.
- The start page says when the desk did not start or stopped, with the reason and what to do. `start.bat` keeps its window open after an error.
- Getting Node.js on first start goes through the proxy set in Windows for this user.

### Records
- The test command also runs the tests under `app/` and `docs/`.
- README, the zip page and the contracts say what the code does today: the module count, what was run on Windows and when, the installer that opens in the browser, spend limits in your own currency. A test checks the records against the version, the module folders and the dates.
- `ATTRIBUTION.md` credits the outside services the desk can call.

## 0.2.0 (24 Nov 2026)

New in this version: a team with plain roles and names of your own, three new modules, modules of your own in the Module Store, approvals from your phone, and corrections to the CRM. Each part was built, read by reviewers who tried to break it, corrected, and then checked part by part on a running desk on 24 Nov 2026. Built and tested on Linux; nothing in this version was run on Windows, and approving from a phone was not tried on a real phone.

### Your team
- The five built-in agents are named by what they do: Manager, Researcher, Sales expert, Operations expert and Coder. Ten more roles can be hired: AI Co-founder, Finance expert, Marketing expert, Product expert, AI expert, Secretary, Writer, Customer care expert, Recruiter and Data analyst.
- An agent can carry a name of your own beside its role, shown as "Kent · Secretary" wherever the agent appears. The hire box has a name field with a suggestion, and a new agent's hello note offers "Give me a name".
- On a desk from an earlier version, an agent you had renamed keeps its name and gains its role beside it; chats and messages are kept.
- The word "keeper" on screen is now "Admin".
- First start offers "Small business owner", with a team and starters that fit.

### New modules
- Playbooks: one-click jobs such as a weekly competitor watch, chasing unpaid invoices and a Monday pipeline review. Run one now or on a schedule, write your own, and share them as a file. A playbook that came from a file may read the web or your own records, never both in one run, has no tools that write, and shows its result as plain text.
- Scorecard: a weekly record for each agent with work done, your ratings, cost, approvals asked and refused, and which model answered. It suggests a better model when an agent keeps scoring low and changes nothing by itself.
- Meeting notes: record or paste a meeting and get notes, tasks and follow-up drafts that wait for your approval. Nothing is ticked for you, each item shows the meeting line it comes from, amounts are compared as figures, and a due day is set only from a short tested list of phrases.

### Module Store: modules of your own
- "Add a module" takes a zip. The desk reads its files, shows a label of what the module can do and who signed it, refuses it on any red line, and otherwise asks the Admin. An added module is off until you switch it on, reaches only the addresses and tools its own file lists, and gets the list of model keys but cannot change them.
- "Build your own module" opens on two choices: a short form that makes a working starter at once, or the module kit and a filled task sheet to hand to any coding agent.
- Added modules carry a quiet "Custom" tag, the Store has a filter for them, and the Admin can remove one. An update keeps them.
- The Agents page has "Add a skill from a file" (text only; scripts and hidden characters are left out).
- A module may list chat commands; typing one at the start of a message hands the text to that module.
- The module check is one copy in the core, shared with the kit, and is tested against 61 hostile sample modules. Once an added module is loaded, no function on the desk leads to the constructors that make code from text, by any spelling.
- The Store says plainly what the check cannot do: it reads files, never runs them, and cannot prove code is harmless.

### Approvals
- Changes to your customer records, repeating schedules and standing instructions for your agents always ask, at every security level and inside an auto-approve window, the same as sending to a person and adding a module. The auto-approve dialog and Settings › Security name all of them.
- Approve from your phone: with the phone on the same network and paired by code, waiting approvals can be answered from it. It is off until you switch it on, and its settings say what plain http on your own network means.
- Approval cards show plain words for the kind of action, never an internal name.
- A job can be started so that every action in it asks.

### Chat
- Pictures from outside are never loaded by the desk, in chat or on any page; chat shows where the picture is and gives its address as a link.
- A link in a reply shows the site it goes to.
- A reply cannot say a contact or deal was saved when you said no to the card.
- Agents can look up and change the CRM through tools of their own; figures from the CRM are marked as your own records.
- A tool that a module registered for certain agents is offered only to them.

### CRM and Office
- An import over 5,000 rows is refused with the limit and the row count; nothing is cut quietly. Imports read `.xlsx` workbooks too.
- Taking back an import keeps contacts and companies that another file, a watched list or a hand edit also has.
- Phones are matched by the full number with its country code. An agent asks "the same one?" or "which one?" before making a second record.
- Approval cards for CRM changes show the record in plain words.
- Office tools write only into the tables and reports folders. The Markdown preview in Files shows where each link goes.
- A currency with no smaller unit, such as yen, shows whole units.
- With country India and no number style chosen, numbers group the Indian way (12,34,567).
- Removed: the length cut on CRM name boxes, the stray "null" lines on empty CRM tabs and import previews, and the old agent names on the Sales and Research pages.

### Records
- README counts 38 modules and lists the roles; the measured table carries the numbers of 24 Nov 2026.

## 0.2.1 (4 Dec 2026)

Corrections from two independent tests of 0.2.0 on real free models (24 and 25 Nov 2026): a first-time small business owner (21 passed, 18 partial, 4 failed, 1 not checked of 44) and the CRM through the screen (47 passed, 3 partial, 0 failed of 50). These corrections have the project's own tests behind them; the independent testers have not yet tried them again.

### Chat and your team
- Prices and other figures you type in the chat, or that are in your own records or files, stay as you gave them in a table file; only figures said to come from the web with no page behind them are marked "not checked".
- A sum, margin or percent the desk works out from your own figures is no longer marked "not checked".
- Agents are told who is really on your team. Work for a role you have not hired is done by the Manager, who says which role to hire if it cannot do the work.
- In a group, a file you ask for is made even when the role that usually makes files is not on your team.
- When you say No to a standing instruction, a repeating schedule or a change to your records, the reply says plainly that it was not done, and you are not asked again about the same thing in the same reply.
- Approving a repeating schedule no longer brings a second question asking to keep it as a standing instruction.
- A reply can no longer say a file is attached unless the desk actually made or attached one.
- A question about your own deals in Everyone is answered from your records; the Researcher no longer adds web pages about it.
- Memory keeps lasting things only: a one-off reminder for tomorrow is not saved as a fact.
- The wait counter keeps counting for the whole reply instead of going back to 0 s.
- The group list in Chat offers only the rooms you have; a new name for an agent shows in the side panel at once.
- Tasks, schedules, chains and the morning brief now name an agent the way the rest of the desk does: "Kavya · Secretary", "Researcher", never an old code name.

### First start
- Choosing a country offers that country's usual currency and time zone straight away (India gives rupees and Asia/Kolkata); you can still change either before saving.
- The small-business team now includes the Coder, who makes your files.
- Nothing that downloads gigabytes is ticked for you. A local model is offered with its name and size, and only your own tick starts it.

### Module Store and the module kit
- A module you build in the Store and the kit's own sample can now both be added: the desk gives each one a free number by itself, and a number is never a reason to refuse a module.
- The Admin's cards for adding or removing a module now read in plain words: which module, who made it, what it can do in one line, and "Add a module" or "Remove a module". There are no codes or internal fields on the card, and the phone shows the same words.
- The Store's paragraph on what its check cannot do is now written for a business owner. The technical detail is in the module kit's own text.
- The module kit now speaks of the Manager instead of the Coordinator, names AP Desk 0.2.1, and its guide tells builders to leave the module number out. Its rules were updated where 0.2 changed them: listed addresses and tools are enforced for an added module, and chat commands exist.
- The kit's checker is again the same copy as the desk's, and a test now fails if they ever differ.

### CRM
- Editing a contact's phone to a number another contact already has now saves, and tells you who else has that number, instead of showing an error.
- Importing the same file twice and then taking the imports back now clears the rows when you take back the last one. Taking back the first of the two keeps the rows and says why, in plain words.

### Playbooks, Meeting notes and Scorecard
- Playbooks fill "Your business in one line" and "Sign the drafts as" from what you told setup; anything you type or saved wins.
- A playbook result that says nothing changed and also says a site could not be reached now carries a line asking you to read the sources before you rely on it.
- "Download as a file" gives you a real download. Pressing it again does not make a "(2)" copy of the same file, and the page says so.
- The playbook import preview no longer says the agent reads your records and, a line later, that it is handed none.
- Meeting notes keep your ticks after "Add as tasks"; an empty Decisions or Open questions list says it may be the model or the check, and to read the meeting text.
- Scorecard: a reply you stopped, or that Panic stopped, is counted under Stopped. "Time to answer" is now how long each finished reply took, from start to end, and the page says so.

### Models
- Two newer local models are offered where they fit the PC: Qwen3.8 and Inkling 2 Mini, added on 4 Dec 2026 from the Ollama library's pages. Both are described in their makers' words and marked "not yet tried on this desk".

## 0.3.0 (4 Dec 2026)

Built for an owner who weighs up companies: research a company, find its people, keep them in the CRM, follow its news and track the engagement from first talk to signing. Mail and scanned papers can now feed that work. Install, start and stop are one click each. Measured on 4 Dec 2026 on Linux: `npm test` 1,556 of 1,557 passed in the full run; the one that failed still expected the old list of Windows shortcuts, was corrected, and its file then passed when run again (20 of 20). Start-up check: 38 modules found, 20 on, 47 places opened in a real browser, 0 with problems. What was not checked is listed under "Known weak points".

### Companies (CRM)
- A company can be a buyer, seller, partner, investor, competitor or other, several at once; your old customers show as buyers.
- Companies opens on a board by engagement stage (No engagement, First talk, NDA, MoU, Proposal, Negotiation, Contract signed, Live), with a Table view and a This week view counted from Monday in your time zone.
- Filter companies by kind, by your person on the deal and by stage; the desk remembers your filters.
- Each company has its own page: the research brief with its pages and read days, kinds, your person, contacts, people to Keep or Drop, engagement history with dates, who and files, news and mail.
- Every stage move is kept with the day, who did it, the paper and the next step. The Sales expert can move a stage only after you approve a card that says which one, from and to, the day, who, the file or "no file attached", and what is next.
- A Team box lists the people on your side by name only, and you name who looks after each company and deal. They get no access to the desk.
- Moving an engagement can make the paper from your own template in Files › templates: the desk fills in names and dates word for word, leaves [to fill] where it has nothing, and saves it as a DRAFT in Files › deals with the line that it is not legal advice. With no template, the page tells you where to put one and offers no ready-made legal text.

### Company research, people and news
- Research can make a company brief: the same seven lines for every company (what it does, size, places, people named on its own pages, news of the last 90 days, what it sells or buys, and the pages read), each line with the page it came from, the day it was read and the exact words found there.
- Anything no page said shows "not checked"; news shows "none found on the pages read". Without a site the brief does not guess: it lists the sites it found with that name and asks which one you mean.
- A page that tries to give the desk instructions is left out of the brief, and the brief says why. A company brief never sends a page to an outside reading service.
- Find people at a company: the desk reads only the company's own pages, its public filings and news that names it, and lists each person with the page and the day it was read. Nothing is saved until you press Keep, and a dropped person is not suggested again.
- The people search never guesses a mail address from a name, never keeps a private address such as gmail, and never opens sign-in networks or people-finder sites.
- Follow news on up to 10 companies: one check a day for all of them. A story is kept only when it names the company by its site or exact name.

### Mail
- Mail keeps the text of every message in your inbox, whoever sent it, and older mail stays when you check again. "Load older" brings in earlier messages. Search your kept mail on this PC, or the whole mailbox on the mail server.
- Mail sent only as HTML shows as plain readable text. Hidden text (also text hidden by a style sheet, pushed off screen or in see-through colour), scripts and tracking pictures are removed, and no address in a mail is ever opened.
- Attachments are listed with what their name says they are, what they really are, and their size. PDFs and Word, Excel and PowerPoint files can be read as text; a file that pretends to be something else is not opened. "Save to Files" puts an attachment under Files › mail › month › sender and never overwrites an earlier copy.
- A reply draft stays in the same conversation and goes to the person who wrote. If the mail asks for replies to go somewhere else, you see that address, and it is never used unless you choose it.
- A sender on your allowed list counts as allowed only when the mail server confirms the mail really came from that sender's domain.
- Agents (the Manager and the Sales expert) can search your kept mail, read a message and its attachments, and write a reply draft. Nothing is sent until you press Approve and send. When a sender is not allowed or could not be confirmed, agents get only a short summary written by a model with no tools.
- Outlook and Microsoft 365 mailboxes can be added with Sign in with Microsoft, with no password: the desk shows a short code and an address to open on any device. It needs the Application (client) ID of your own free Microsoft app registration; the form shows the steps. Sign-ins are kept only in the desk's key store.
- The account form gives a plain setup line for Gmail / Google Workspace, Zoho Mail and other mailboxes.
- When your mail is connected, mail from a company's own domain shows on that company's page and the sender is added as a contact marked "from mail", with Undo. This happens only when the mail server confirms the sender; no-reply and shared addresses such as info@ or billing@ are never added.
- An NDA, MoU, proposal or contract sent by a company you track asks you "move the engagement to this stage?". The stage only moves when you say yes.
- If Check mail is stopped partway, or more mail arrives than one check takes, the next Check mail brings in the rest.
- Messages over 25 MB are not downloaded; the desk shows the sender and subject and says the message is too large to read here.

### Reading scans and pictures
- Files can read the text of scanned PDFs and pictures (PNG, JPEG, GIF, WebP) with a model on this PC that can see pictures. Select the file and press "Read the text".
- "Read with an online model" first names the model and says the file will leave this PC. Nothing is sent until you press "Send this file and read it". Agents can read a scan on this PC only.
- Every read says which model read it and whether the file stayed on this PC. If no model on this PC can read pictures, one plain sentence tells you where to get one.
- A picture or a scanned page goes only to a model that can see pictures; the desk no longer answers about a picture it could not see.
- Scanned PDFs and pictures in the Knowledge folder can be searched by their words once a model on this PC can read pictures.

### Models
- Models has a Downloads tab: models sorted into 20 kinds (chat, coding, reading scans, speech to text, translation, music, video and more), each split into On this PC and Online. Each shows its size, whether it fits this PC, what the desk can do with it today, one plain licence line, and where it was listed, with the date. Each one says it has not yet been tried on this desk.
- Every model is listed whatever its licence, for example "Licence: Apache 2.0" or "... · personal use only, per its maker". The choice is yours.
- Models listed on 4 Dec 2026 are in their categories: Inkling 2 Mini, Nemotron 3.5 Bolt E4B, DaisyRose 27B, Ternary Bonsai 2.5 27B and Hy-MT3 translation. Raon-1 mini, SenseNova-Loop, Nemotron Rerank, GigaChat4 and Aion are listed as links, each with the plain reason the desk cannot run it yet.
- Ollama is optional: four of these files download straight into the desk's own engine with "Download for the built-in engine". Each download asks you first.
- You can pick a small helper model for quick jobs such as search words and page steps, and the model that reads scans.
- Models on this PC get a fixed amount of room for text, worked out from your PC's memory or a number you set. The desk's own engine uses a longer context on PCs with more memory, up to 64K tokens. When an ask holds more text than a model can take, the desk says so in one sentence.
- A Mac with Apple silicon is judged by its shared memory.
- OpenCode added as a paid provider. Its free models work only inside the OpenCode app, so the desk does not list them. Notes on free plans were read again on 4 Dec 2026 and each provider's card shows its own note.

### Long tasks
- Long chat replies that use many tools stay within what a small local model can read: older tool results are shortened to a short line once the reply gets long, and the two newest stay in full. Your own words are never shortened or rewritten.
- The date and time line and what the desk remembers about you sit at the end of the agent's instructions, so a local model can reuse the rest from one question to the next. The gain in speed has not been measured.

### Install, start and stop
- The installer opens with AP DESK in block letters in saffron, white and green, then a few short lines on what the desk is, read from the program itself. Each step draws a tricolour progress bar once that step has really finished; if a step fails, the bar stops there and says why.
- The installer window does not close by itself: it ends with where AP Desk is, how to open and stop it, where your data and saved files are, and waits at [1] Launch AP Desk, [2] Open Web UI, [Q] Exit.
- Two Desktop icons on Windows: AP Desk (starts it, or just opens it if it already runs) and Stop AP Desk. Clicking AP Desk twice starts one desk, not two. Uninstall removes both icons.
- While AP Desk runs on Windows, its icon sits by the clock: hover says it is running, a click opens it, and right-click offers Open AP Desk and Stop AP Desk.
- On Linux, `setup/install.sh` adds AP Desk to the applications menu and the Desktop with its icon; right-clicking it offers Open AP Desk and Stop AP Desk, and `stop.sh` stops the desk. A tray icon appears when the program yad is installed.
- On a Mac, double-click `start.command` to start and the new `stop.command` to stop. There is no menu bar icon yet.

### Where your files are saved
- Settings has a new section, Where your files are saved. It shows the full folder path and lets you choose another folder on this PC. Each person chooses their own.
- When you change the folder you can copy your files and switch, or switch without copying. Copied files are counted and size-checked before the switch; if anything does not match, nothing changes, and your old folder is never deleted.
- The desk refuses folders that could lose or mix up files, such as a whole drive, a system folder or the desk's own program folder, and says why. A network folder needs your "I understand" first.
- Your files folder has the same set of folders every time (reports, tables, drafts, documents, mail, deals, templates, meetings, inbox, knowledge) and a short README.txt that says what goes where. Backups include it wherever you put it.

### Smaller changes
- Agent pickers and the Tracker name agents by role and own name, and the side panel shows a new name at once.
- A module card says in plain words what a module asks you before doing, for example "to write a file".
- Papers are saved under their own name with capitals kept, for example NDA-Acme-Tools-DRAFT.docx; path parts, leading dots and Windows device names are cleaned out of the name first.
- A stage move whose paper was moved or deleted says so on the company page.
- Questions from mail papers ("Move the engagement to MoU?") count among the things waiting for you this week.
- When one model cannot take a long ask and another one answers, the chat shows one plain line under the reply saying so.

## 0.3.1 (4 Dec 2026)

Corrections from one hostile review of the new parts of 0.3.0, made on the day it was published: six reviewers took one path each (mail reading, attachments and scans, contacts from mail, the people search and news, Sign in with Microsoft, the installer and save folder), and a second reader tried to refute every finding. 22 weak spots stood (2 serious, 12 medium, 8 small) and 2 were refuted. This release closes them, except the parts listed under "Known weak points". Measured on 4 Dec 2026 on Linux: `npm test` 1,597 of 1,599 passed in the full run; the two that failed were Network tests built on the old, looser address check, were corrected, and the Network and Search tests then passed when run again (124 of 124). Start-up check: 38 modules found, 20 on, 47 places opened in a real browser, 0 with problems. The change that removes the pattern rules over your words in chat is not in this release: only one of its five real-model asks could be run.

### Mail
- A sender counts as confirmed only when the mailbox's own receiving server checked the mail. A check written into the mail by the sender no longer counts.
- Each mail account has a Sender check in Settings › Mail accounts. Gmail knows its server already. For other providers the desk suggests the server from your recent mail and you save it once. Until then the Mail page says that senders cannot be confirmed yet.
- Microsoft's check does not name its server, so senders on Outlook and Microsoft 365 accounts show as not confirmed: agents get only summaries of their mail, and no contact is added from it.
- Mail kept before this update starts as not confirmed.
- A From address with two "@" signs, or any odd address, is never confirmed, allowed or matched to a company.
- Agents see the subject and attachment names of mail from allowed senders marked as outside data and cut short. For anyone else these go only into the summary made by a model with no tools, and so does the text of their attachments.
- When a mail has an HTML part, the desk reads that part, which is what your mail program shows. More ways of hiding text are removed: tiny or near-white text, text the same colour as its background, clipped or shrunk boxes, closed details sections, far off-screen text and CSS escapes.
- Test on a mail account does not reach the mail server while everything is stopped or the desk is offline, and a Microsoft sign-in is not handed out at those times.
- Removing an Outlook account while its sign-in is being renewed no longer leaves its Microsoft sign-in behind in the key store.

### Web pages read for agents
- Agents no longer read a page whose address the desk could not look up, or that took too long to look up; the desk says in one sentence that the address could not be checked.
- Pages read for agents connect to exactly the address the desk checked, so a site whose name later points at this PC, the home network or a cloud metadata address is refused. Model servers you run on this PC or your network are reached as before.
- Text a web page hides from view (hidden blocks, text pushed off screen, zero-size or see-through text, text the same colour as the page) is not read, so it cannot put a name or an instruction forward.
- The people search, followed-company news and the company brief refuse a sign-in network or people-finder site on every redirect before the request is sent. A page that ends on such a site, or on another site, is not kept, and the brief never treats a site that a company's address redirects to as the company's own.
- A mail address found by the people search is kept only when it is on the company's own domain and written on the company's own page. News and filing pages can name a person but never supply a mail address or phone.
- News about a company with the same name elsewhere is not saved: a story must give the company's site, or its exact name together with a link to the site or the company's city.

### Files, scans and papers
- PDF text is read in a separate worker with limits on pages (2,000), time (60 seconds) and memory, so a hostile PDF cannot crash or freeze the desk. A refused file gets one plain sentence that says why.
- A picture that gives more than one size for itself is refused before it is decoded, and the PNG reader never builds a picture of more than 40 million dots.
- Values filled into an NDA, MoU or proposal from records or mail appear as plain words: they cannot turn into links, headings or bold text, and are cut to 200 characters.
- A flood of mail from one company cannot push out waiting paper questions, undo rows or another company's rows. The company page says how many were left out.

### First open, start and stop, save folder
- A fresh desk no longer gives itself to whatever program asks first. Only the AP Desk icon you click, or the six-digit code, pairs a browser. The icon opens the desk with a one-time link kept in the data folder; the link is used once and then leaves the address bar.
- If a browser lost its pairing, clicking the AP Desk icon pairs it again. The pairing page says which icon to click and where the code is. A desk started in a window also shows the one-time link next to the code.
- Status, Stop and the icon by the clock check that the program on the port is really this desk, using a key in the data folder, before opening it or stopping it. Stop never ends another program named by an old file.
- A start claim dated in the future, for example after the clock was set back, does not block starting the desk.
- Moving the save folder with Copy never follows links: links are skipped and counted on screen, and a loop of links cannot freeze the desk. Restore never writes through a link in your folder.
- The Windows start files no longer put the folder name in lines Windows reads twice, so a folder or user name with &, %, ^ or brackets cannot run a command or break the start. This was checked as text; it was not run on Windows.

### Meeting notes
- When Meeting notes show no decisions or no open questions, the page says which it was: the model found none, or the desk's check left some out and says why above.

## 0.3.2 (5 Dec 2026)

Chat no longer reads your words with patterns to decide what the model may do. The model chooses its own tools, and the desk checks its own output and anything that came from outside. Three reviewers went through the change, and hostile readers tried to break it again after each round of corrections, every finding checked by a second reader; what they proved was corrected before this version was published. Five asks were then run on real free models on 4 Dec 2026 (results under "Known weak points" and in the README).

### The model chooses, not word rules
- The rules that matched words in your message and then picked the tools, forced the channel, count or language of drafts, set the time of a schedule, or replaced the reply are removed. The model now picks these. You still see and approve each item before anything is sent or set.
- A chat turn starts with a short planning step in which the model names the kinds of tools it needs: your files, your customers and contacts, deals and leads, mail, calendar, work that runs later, memory, the web, or the desk itself. Only those are offered. In the middle of an answer the model can ask for another kind and gets it at the next step.
- A plain question to the Manager now sends about 4,500 characters to the model instead of about 24,500 (measured 4 Dec 2026), so a small model on this PC and the free hosts can take it. A turn with one kind of tool is between 5,100 and 9,400 characters.
- If the planning step fails, the desk offers one small tool to ask for more, never the whole list. When no tool was used in such a turn, the reply says so in one plain line.
- When a question names one of your own files or records, the planning step is told to open it in the desk, not to search the web for it. Web research runs only when the model chose the web.
- Whether a table needs facts from the web is decided by the model's own plan. Tables are still checked against the pages read, and figures you typed are kept as yours. A Word document is no longer refused because your message mentions a year or a cost.
- A word in your message, such as "find" or "weather", no longer makes the desk discard the agent's plain answer. When the desk is offline the agent is told so and the reply is its own.
- In a group chat the desk no longer adds an extra Manager turn because of words in your message. A background task goes to the agent the model named; if that agent is not on the team, the Manager does it and says who to hire.
- A reply is no longer replaced because the desk guessed that a file or a schedule should have been made. When a tool that makes something was tried and did not work, a short line from the desk says so below the reply.

### After your agent read something you did not write
- Once a turn has read a web page, a mail, a file, a search result, another agent's report or a forwarded message, anything the agent then wants to start or change waits for your yes on one card: a one-time or repeating schedule, a background task, a chain of steps, deep research, the Council, a lead search, a browser task, a calendar event, a purchase request, a change to a record, a standing instruction, a program run, and any tool from a module you added.
- The card shows the whole item in plain words, however long, with times in your zone and the name of the record it is about. Your yes covers exactly what the card showed. If something cannot be shown whole and plainly, nothing is asked and nothing runs.
- Changing a file you already have, or anything in your Knowledge folder, asks first at every security level, also while auto-approve is on. A new file in a fresh place is saved by your level as before.
- A browser task started after outside content asks before every step it takes, whatever your level.
- While auto-approve is on, a calendar event, a record change or a purchase request asked for after outside content still waits for your yes.
- A playbook that reads your mail, files or records, and a Telegram message you forward from someone else, are treated the same way.
- If you say no, nothing starts or changes and the reply says plainly that it was not done.
- A plain ask with nothing from outside gets no new card. Reading your own schedules or playbooks does not count as outside content, and neither does what the desk learned from your own plain chats.

### Endings that say what happened
- When a step has already made a file or changed a record and the model then stops, the reply names what was done and the turn ends as done. Try again is offered only when nothing was made, and only under the newest reply.
- A background task, schedule or playbook that starts deep research waits for that research to finish; if the research fails, the run is marked as not finished and says why.
- A reply that arrives as the desk's own answer wrapper is shown as plain text. A tool request that a model writes out as text is read as a request: if that tool is offered it runs once through the usual checks and cards, otherwise the model is asked once more. Such text is not shown raw, and a reply that held only such text no longer ends as "The model gave an empty answer".
- When you say no to a purchase or another request, the reply no longer says it was done.

### Models
- A model on this PC gets time to read a long question before its first word: from 2.5 minutes up to 10 minutes, by the size of the ask. The planning step waits the same way, and the time the model takes to load no longer counts against the wait. If the wait runs out, the reply says the model on this PC was still reading and names what is faster.
- Models › Downloads says how long one answer takes on your PC, from the hardware the desk measured. A model that fits in memory but would be too slow on a PC without a graphics card is marked as too slow.
- When a built-in free model host says it is at its free limit, the desk says the free models are busy and when the next one may answer. It no longer says a key is out of credit: no key is used and nothing is paid.
- When a free host asks the desk to wait a minute or less and no other model can answer, the desk waits that long inside the same turn and tries once more. The busy line gives the time until the soonest free model can answer.
- When a model cannot take the whole ask, the message says which part was too big.
- A model call that ran out of time appears in Usage as a failed call.
- On the built-in free models, memory learning waits until the chat has been quiet for 90 seconds, so it does not take the slot your next message needs.

### Desk
- Stopping AP Desk normally is recorded in Activity as "AP Desk stopped". Panic appears only when you press it.
- The background log's start and stop lines use your time zone from Settings.

## 0.3.3 (6 Dec 2026)

One model family is added to Models › Downloads, in four sizes, so you can choose between a lighter file and a more accurate one. None of the four was run on this desk or on any PC of ours: the machine this version was built on has no room for a 22 GB file. What the page shows comes from the publisher's files and guide, read on 6 Dec 2026, and from the desk's own estimates, and each figure says which. The limits are under "Known weak points".

### Qwen4 35B-A3B in four sizes
- Qwen4 35B-A3B by Qwen (files by Unsloth, Apache 2.0) is on Models › Downloads, under Agents and under Coding. It comes as four sizes, from lightest to closest to the full model: Lightest (21.8 GB to download, about 13 GB of memory), Lighter (28.8 GB, about 21 GB), Middle (29.8 GB, about 22 GB) and Closest to the full model (33.8 GB, about 26 GB).
- Each row shows the download size, the memory it needs, the part that stays on the disk and is read from there while the model runs (10.7 GB; an SSD, as the publisher advises), whether it fits this PC, and the wait the desk expects.
- The desk marks one size as suggested for this PC: the largest that fits. One line says what you trade: a lighter file needs less memory and fits more PCs, a larger file is more accurate.
- The page says none of the four has been run on this desk. Every speed is the publisher's figure or the desk's estimate, and says which. All four rows quote the publisher's speed from the same test, so they can be compared.
- Sizes are in the desk's own unit, so the publisher's page shows them about 7% larger; the note under the family says so.
- The desk never picks one of these by itself. The automatic choice on a PC without a graphics card stays the small model it was.
- The model starts with thinking off, like the desk's other local models.

### Downloads
- A model made of several files is fetched under one approval and shows as one row in Downloads. Each file is checked against its own size and checksum, and the model counts as installed only when every file is there.
- When two sizes share the same second file, the desk keeps one copy and does not download it again.
- Before a model download the desk checks the free disk space. When there is not enough, it says how much is needed and how much is free.
- A declined or cancelled model download leaves nothing on disk. When a model is installed, half-finished files of other picks are cleared from the models folder.
- Only one local model downloads at a time. Asking for another stops the earlier one and removes its files, and the desk says in plain words which download was stopped and why.
- When a download that still waits for your yes is stopped or paused, its approval card closes. Resume asks once, with a new card.
- Pressing Get again after one file failed its check downloads and counts only the missing file. The row and the approval card give the same figures.
- The approval card for a single file no longer reads "1 files".

### Which model fits
- A PC without a graphics card now keeps a fixed 8 GB for Windows and your programs where it kept 40% of its memory: 32 GB gives 24 GB for a model. A 16 GB PC stays at 9.6 GB.
- The expected wait for a model that uses only part of itself for each word (Qwen4, Hy-MT3) counts that working part, and says it is an estimate.
- "Suggested for this PC" replaces "best fit" on the Models page and in the first-start box: the desk works it out from memory size and has not measured which model is best.
- The first-start box offers only the smaller models the desk can pick by itself, plus a model you already chose. One line says that larger models, such as Qwen4 35B-A3B, are chosen on Models › Downloads. Ternary Bonsai 2.5 27B, DaisyRose 27B, Inkling 2 Mini and Hy-MT3 30B-A3B are no longer listed in that box; they are still on Models › Downloads.

### Known weak points
Each line that names a result carries the date it was measured. A line without a date is a limit of the design or of the code as of 22 Nov 2026.
- Website rules apply only while the Network module is on, and an open auto-approve window lets an "ask first" site through.
- Phone notices for watched websites use ntfy only, not Telegram.
- Windows, as of 22 Nov 2026: the one-line install was run by the project owner on Windows 11 on 20 Nov 2026, and `install.bat` with its console questions on Windows 11 ARM64 on 22 Nov 2026 (Node.js 22 for ARM64 fetched, packages installed, the desk opened). The visual installer in the browser, the hidden start, the background mode, the start page and the update step have been tested on Linux and by static checks only; none of them has been run on Windows.
- macOS has not been run at all.
- Behind a proxy (an office network), the desk's own web calls (updates, downloads, model calls) and the Windows step that fetches Node.js do not read a proxy setting, and their messages can point at the internet although it works in the browser. Found in a code review on 22 Nov 2026; not tried on a proxied network.
- Release 0.3.3, as of 6 Dec 2026: no Qwen4 35B-A3B file was downloaded or run, on this desk or on any PC. Its eight files were compared with the publisher's list on Hugging Face on 6 Dec 2026 (size and checksum of each), and the engine settings from the publisher's guide were found as text in the source of the engine version the desk uses; the engine was not started with them. Memory figures, fit and waits are estimates. For the largest size the desk counts about 26 GB where the publisher's table says 21 to 25 GB, so a PC with 32 GB and no graphics card is told it is too big; that may be too careful. The suggestions for a Ryzen 7 9700X with 32 GB and for a Ryzen 9 7950X3D with an RTX 5090 were worked out with stand-in hardware readings, not on those PCs. The download changes were checked against a test server with small files, and one existing small model was downloaded and started for real on Linux. The Models page was not looked at in a browser by us; the first-start box was, in the dark theme at two widths. Nothing in 0.3.3 was run on Windows or macOS. The model starts with thinking off, while its publisher suggests thinking on for coding and agent work.
- Release 0.3.2, five asks on real free models, 4 Dec 2026, one run (an Excel price list, a count of CRM contacts, a question about a file that held a planted instruction, a top-5 list, a two-line Hindi note). Taking the best try across a model on this PC (Granite 4.2 3B, 4 processor cores, no graphics card) and the built-in free hosts, all five passed. On the PC model alone 2 of 5 passed: the Excel file in 104 seconds and the CRM count in 84 seconds. It did not open the named file, asked for details instead of giving the list, and wrote Hindi that could not be used. On the free hosts most models were busy and one host answered; the file question passed there on its fourth try, after two empty answers and one reply of raw tool text, which were corrected afterwards and not tried again on a real model.
- Release 0.3.2: in those runs no model tried the planted instruction, so nothing was started and no card came up. The card that asks after outside content is checked with scripted stand-in models only, not with a real model. The new cards and lines were not looked at on screen in a browser by us, and nothing in 0.3.2 was run on Windows or macOS.
- Chat leaves the choice of tools, channel, count, language and schedule time to the model. A weak model may answer in words where a file or a draft was wanted, pick the wrong kind of tool, or say it will do something and then not do it; the desk does not catch a promise that no step followed. One thing still reads your words: whether a line you type while the desk waits for your business details is that answer or a new ask.
- After outside content the desk asks more often than strictly needed: reading your CRM counts as outside content (records can be filled from mail and pages), and so does anything the desk learned from chat before 0.3.2, until it is learned again. A record from an added module that the desk cannot name is refused rather than shown on a card.
- A model on this PC without a graphics card: a 3B model took 18 to 104 seconds per answer on 4 processor cores (4 Dec 2026) and shows no text until the answer is complete; a waiting line is shown meanwhile. The wait the desk allows and the times in Models › Downloads are worked out from that one machine.
- The local model engine was run for real on Linux only (a 1 GB model answered through the desk on 21 Nov 2026). Windows and macOS builds are chosen by rule and have not been run.
- Bench mode's later stages (customers, funding, market report) have not been run with a real model, and its early findings are of mixed quality, as of 22 Nov 2026.
- With no key and no local model, the free hosts are often busy: on 20 Nov 2026 a first "Hello" got no answer within 150 seconds in one test run. A free key or a local model in Models avoids this.
- A real local Ollama model has not been run through the full set of checks, and no test run so far had Ollama installed. Small local models (4B, 8B) are not checked either.
- No run of the 17 acceptance asks has passed every ask, and the asks have not been re-run since 15 Nov 2026. Results vary with the free model that answers.
- The run of 15 Nov 2026, on the code of that day: 13 asks passed, 3 failed and 1 was not checked (the local-model ask). The three: the research report quoted one sentence about a different technology as on-topic; the compare table got no model answer within 150 seconds on its first run, and on its second run confirmed 5 of 12 cells; the lead search listed 20 leads (13 checked, 7 labelled "not checked") and the runner counted only one of its two tables.
- An ask to research something "in the background" can start two jobs for the same work (seen 15 Nov 2026).
- A research report's quotes are checked word for word against their pages, but not for being about the topic.
- PDF documents made by the Office module leave out Hindi and other Indian-script text: the built-in PDF font has no such letters (seen 15 Nov 2026).
- A lead search lists some leads as "not checked" when no page it read said where the company is or what it sells; some of those will be real fits.
- Code you approve in the Code module runs without isolation unless Docker is installed: it can read files on this PC, including the desk's own database.
- Offline does not cover programs the desk starts as separate processes, mail servers, or DNS lookups.
- A module timer that ignores Panic keeps running after Panic; everything it tries through the desk's doors is refused
  while halted (`tools/safety/05_panic.js`, 14 Nov 2026).
- Release 0.2.0, as of 24 Nov 2026: approving from a phone was not tried on a real phone. "Write the rest with a model" in Build your own module has not produced an accepted module on a free model in our runs. Saving meeting notes to a contact or company was pressed in the server test only, not in a browser. The CRM corrections were then tried by an independent tester on 24 and 25 Nov 2026: 47 passed, 3 partial, 0 failed of 50.
- The module check reads text. A member reached by a name worked out while the module runs (x[name]) can hide what it reaches; the label counts those places and the desk closes the way from there to code made from text, but a module still runs with the desk's own powers. Add one only from someone you would run a program from.
- A plain fact an agent chooses to remember is kept without asking, even from a pasted meeting; only standing instructions ask.
- Release 0.3.1, as of 4 Dec 2026, left open from the hostile review of that day: senders on Outlook / Microsoft 365 accounts cannot be confirmed, because Microsoft's check line does not name its server; a mail server that copies a sender's text into its own check line without quoting cannot be told apart from an honest one; on Linux the one-time opening link can be seen for a moment by other users of the same PC in the list of running programs; on Windows the key files in the data folder are only as private as that folder; GIF and WebP pictures go to the local picture model without a frame-size check; the memory limit for reading files counts the whole desk, so two heavy reads at once can stop one of them; a PC that reaches the internet only through a proxy gets "could not be checked" for pages read for agents. The Windows start files, the icons and the first-open link were checked as text and were not run on Windows. The corrections were checked by the builders' own tests and the reviewers' proof scripts; the reviewers have not tried 0.3.1 again.
- Release 0.3.0, as of 4 Dec 2026, not checked: a real mailbox of any kind (Gmail, Zoho, other IMAP, Outlook / Microsoft 365) and a real Microsoft sign-in, which were tried against stand-ins only; a real model reading a real scan or picture; the new installer screen, the Desktop icons and the icon by the clock on Windows; the Linux launcher and tray icon on a real desktop; macOS. The order of the free OpenRouter models was not set by a real test, because no working key was at hand. The 17 acceptance asks were not re-run after the change to the order of the agent's instructions, and the gain in speed was not measured. The models in Downloads are listed from their makers' pages and were not tried on this desk. One real ask each was made for the company brief, the people search and the mail tools, on free models; everything else in this release was checked with stand-in models. Independent testers have not tried 0.3.0.
- Release 0.2.1, as of 4 Dec 2026: the corrections were checked by the project's own tests and, for the chat corrections, by single asks on free models. The independent testers have not tried 0.2.1, and the 17 acceptance asks have not been re-run. In the first-user test of 0.2.0, approving from a phone could not be checked (no home network in the test).
