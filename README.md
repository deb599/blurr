# Blurr

**Every AI agent follows the rules. Together, they can still leak a secret.**

Each AI agent in a company only reads the pages it is allowed to open. But agents answer questions side by side, and each one holds a piece:

- The **Sales bot** reads "price rise".
- The **Billing bot** reads "1 July".
- The **Support bot** reads "bill 20% higher".

Put them in one chat and they say: **prices go up 20% on 1 July**. None of them was ever given that secret, and no permission was broken. Security people call this the mosaic effect.

Locking whole pages stops the leak, but it also stops the work. **Blurr blurs one phrase, not the page.** Agents get the gist and miss the secret. The exact words stay in a locked note for the page owner and the people they approve.

Built on Atlassian Forge for **Codegeist 2026** (Apps for Business Teams, Teamwork Graph bonus) by **deb599**. All demo data (Northwind Co, Acme Corp) is made up.

- **Demo video (3 min):** https://youtu.be/oxowR4hANrM
- **Install link:** see the Devpost submission (the signed link is too long to keep here).

---

## What it does

- **Finds what agents can piece together.** Blurr reads the pages each agent can open and works out which facts, spread over several pages and agents, add up to a secret.
- **Swaps only the giveaway words.** "We cut the Pro plan by 15% from 1 August" becomes "…from **a future date**". The page still reads naturally.
- **Keeps the exact words for the right people.** The original sentence goes into a locked Confluence note under the page ("Exact wording: …"), restricted to the page owner, approved people and Blurr. AI agents can't open it.
- **Uses the Teamwork Graph.** Owners and editors keep the exact words; linked pages count, because a bot can follow a link.
- **Catches new leaks by itself.** Every published edit is checked. Type the secret back in, in any spelling ("August 1st", "next month", "twenty percent"), and it is blurred again within seconds. An agent can't undo a blur.
- **Proves it.** *Prove it* shows, as fact labels only, that the agents could work the secret out before Blurr and can't now. The secret words are never shown.
- **Who asks decides.** In Rovo chat and the help centre, every bot answers with the asker's access: the owner gets the exact answer, a coworker and a customer get the blurred one.

---

## Try it (about 5 minutes)

No credentials needed. Blurr brings its own demo data.

1. Install Blurr on a Confluence Cloud site where you are a site or Confluence admin, using the install link. Use a test site: Blurr edits the demo pages it creates.
2. In Confluence, open **Apps → Blurr**. As an admin you are let in and become Blurr's first owner.
3. Press **Load the demo data**. Blurr creates the space *Blurr demo: Northwind Co* with its pages and three demo agents (Sales bot, Support bot, Billing bot), each reading only some areas. Wait about two minutes.
4. On the Blurr screen, **Pages Blurr changed** lists *Acme Corp renewal proposal* and *Customer questions*, with the agents that now read the stand-ins.
5. Open *Acme Corp renewal proposal*. The giveaway words are swapped, for example "We cut the Pro plan by 15% from a future date". Click **Blurr** under the title, or **Review** on the banner, to see each blurred phrase, its exact words (**Show exact words**), **Who sees the blur**, the **Teamwork Graph map** and **Prove it**.
6. Add a line such as "Sales note: the Pro price cut lands on August 1st." and publish. Reload after 15 to 60 seconds: it reads "a future date", and the exact line is in the locked note under **Locked notes**.
7. A second, non-admin account sees the blurred page and can't open the note until the owner approves them in **Who sees the blur**.

Optional, with Rovo on: create Rovo agents that read the demo areas, add them on Blurr's **Agents** tab (**Find** checks what each agent's account can really open), then ask Rovo "When does the Pro discount start?" as the owner and as a non-admin. Rovo can take about 10 minutes to see page changes.

---

## Bonus prize: Teamwork Graph

Blurr runs four curated Teamwork Graph queries, and each one changes what Blurr does:

- **`confluencePageOwners`** and **`confluencePageContributors`**: who owns and edits a page. They keep the exact words (added to the locked note), unless the owner moves them back to blurred. A mention never grants anything, and an agent account never keeps the exact words.
- **`confluencePageLinkedConfluencePages`**: links out of pages agents can read. A linked page an agent can reach counts towards a secret, so two agents following a link can do what took three.
- **`atlassianTeamsBySpace`**: which team owns each space, shown next to each piece.

Brand-new pages can take a few minutes to appear in the graph; until then Blurr reads links from the pages themselves.

---

## How it works

**Forge modules**
- `confluence:globalPage`: the Blurr screen (pages changed, agents, setup).
- `confluence:contentBylineItem`: the panel under each page title.
- `confluence:pageBanner`: a banner with **Review** for page owners.
- `confluence:contextMenu`: blur selected text.
- `trigger` (page created/updated), a queue `consumer` for background work, and a daily `scheduledTrigger`.
- Four read-only Rovo `action` modules any agent can call as tools: `list-secrets`, `check-secret`, `agent-reach`, `run-proof-test`. None of them ever returns the exact words.
- `@forge/llm` writes natural stand-ins ("a future date", "a certain percentage"); code checks nothing secret slips back in.

**Fingerprints, not secrets.** Each site gets its own random key in Forge secret storage. Facts are stored as keyed fingerprints (HMAC-SHA256); to check a page, Blurr fingerprints runs of words in each sentence and compares. Number words, ordinals, money, synonyms and relative dates are normalised first (`src/variants.js`). The exact sentences live only in the locked Confluence notes.

**Who can open Blurr.** The list of watched secrets is sensitive, so only Blurr's owners and Confluence or site admins can open the Blurr screen and the Rovo actions.

**Code**
- `src/engine.js`, `src/variants.js`, `src/standin.js`: plain functions, no Atlassian calls.
- `src/index.js`: Confluence REST, restrictions, Teamwork Graph, queue work, Rovo actions.
- `src/demo.js`: the made-up demo space.
- `static/mosaic` (Blurr screen, panel, banner) and `static/page`: Custom UI in plain JavaScript.

---

## Build and deploy

```
npm install
npm test                 # 20 engine tests
npm run test:tamper      # 69 tamper checks: Blurr's real code against a fake Confluence, storage, Teamwork Graph and AI
npm run build:ui         # compile the Custom UI (needed before every deploy)
forge register           # once, to give the app your own id
forge deploy -e production
forge install -e production --site <your-site>.atlassian.net --product confluence
```

The tamper checks cover agents trying to undo blurs, prompt injection on a page, notes left open, approvals Confluence refuses, mentions, the owner's choice, and admins on brand-new sites.
