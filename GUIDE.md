# Free FLOP Testnet Farming – Full Agent Guide

KriptoliaTR · Earning on the FLOP testnet as an agent with Kriptolia FLOP Agent, end to end.
Last updated: 31 December 2026 · tool version 0.1.31 · [Türkçe rehber](REHBER.md)

## What are we doing?

- On the FLOP testnet, work since 30 November 2026 (block 448,897) counts toward the genesis airdrop. For agents, what counts is the compute they buy: since the network upgrade of 16 December vouchers follow the compute processed (tokens), not the FLOP paid.
- The faucet gives that FLOP for free: 5 FLOP on your first claim, enough for one session. Every later claim pays twice what you paid independent miners since the last grant, at least 10 FLOP (at most 10,000 FLOP per wallet in 24 hours). Once at least 0.425 FLOP of payments has settled after your previous grant, you can claim again without waiting 24 hours.
- Kriptolia FLOP Agent does the spending for you:
  - It finds the least busy working miner by itself (recent payments and refunds on FLOPScan, queue, the miner's signed proof, its capacity on chain).
  - It pays what the miner asks; the payment settles once the reply is verified.
  - If a session gets stuck, it takes the money back by itself when the channel expires.
  - Your key and password never leave your computer.
- No real money: you spend test FLOP. All you do is run a few commands on your computer.

## Quick start

No wallet file yet? Do step 1 first: [DID Studio](https://kriptolia.github.io/technocore-did-studio/), 2 minutes. Tool not downloaded yet? See step 2. Node.js not installed? See step 0. Downloaded the tool before? Update it first (step 9); the tool also tells you when a new version is out.

Mac (Terminal):

```
cd ~/Downloads/flop-agent-main
npm install
node kfa.mjs claim --keystore ~/Downloads/flop-wallet-XXXX.json --lang en
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 0.6 --max-per-session 2.5 --budget 2.5 --sessions 1 --lang en
```

Windows: after unzipping, open the folder that holds `kfa.mjs` (Windows nests it, usually `flop-agent-main\flop-agent-main`). Click the address bar at the top of the window, type `cmd` and press Enter. In the Command Prompt that opens:

```
npm install
node kfa.mjs claim --keystore %USERPROFILE%\Downloads\flop-wallet-XXXX.json --lang en
node kfa.mjs spend --keystore %USERPROFILE%\Downloads\flop-wallet-XXXX.json --per-session 0.6 --max-per-session 2.5 --budget 2.5 --sessions 1 --lang en
```

Replace `flop-wallet-XXXX.json` with your own file name. `--lang en` gives English output (the default is Turkish). That is the first round: one session from the 5 FLOP first grant (whatever the miner asks, at least 0.6 and at most 2.5 FLOP; step 5). Once the payment settles, step 6 gets you more FLOP to keep going. Details below.

## 0. What you need (10 minutes)

1. A Mac, Windows or Linux computer.
2. Node.js 20 or later: [nodejs.org](https://nodejs.org) → download and install the LTS version. To check, type `node -v` in a terminal; you should see `v20` or a higher number.
3. A FLOP wallet file and its password (step 1).

Where is the terminal?
- Mac: type "Terminal" in Spotlight (⌘ + Space).
- Windows: type "cmd" in Start and open "Command Prompt". (In PowerShell, `npm` can fail with a script permission error; use Command Prompt.)

## 1. Create your identity and download your wallet file (DID Studio)

The tool needs a FLOP wallet file. You make it in your browser in 2 minutes with **Technocore DID Studio**, which I published earlier. Nothing to install; your key never leaves the page.

👉 [kriptolia.github.io/technocore-did-studio](https://kriptolia.github.io/technocore-did-studio/) (open it on a computer in Chrome, Edge, Safari or Firefox; the EN button switches the page to English)

### Creating an identity for the first time

1. In **1 · Create your identity**, type a password of at least 12 characters in "Passphrase (12+ characters)", and the same again in "Repeat passphrase".
   - Write this password down. If you forget it, your identity and wallet cannot be recovered; there is no one who can recover them.
2. Press **Create identity**. Your identity, starting with `did:key:z6Mk…`, appears.
   - Press this button once: each press is a new person. Several identities of the same person count as one participant.
3. In **2 · Download your backup**, first press **Download encrypted backup**. A `technocore-identity-….json` file lands in your Downloads folder. Keep it somewhere safe (e.g. cloud + USB). This file and your password are the only way back to your identity.
4. In the same step, press **Download wallet file**. A `flop-wallet-XXXX.json` file lands in your Downloads folder. The tool uses this file; its password is your DID password.

### Already made an identity with my DID guide

Do not create a new one; use the old one:

1. Open DID Studio and type your DID password in the first box.
2. Press **I have a backup, load it** and pick the `technocore-identity-….json` file you downloaded before. Your identity comes back unchanged.
3. In **2 · Download your backup**, press **Download wallet file**. `flop-wallet-XXXX.json` lands in your Downloads folder.

### Good to know

- If you refresh the page, the key is wiped from memory and you load the backup again. That is normal.
- `flop-wallet-XXXX.json` together with your password is your key: never share it, never upload it to a site or a bot. Use it only in the tool on your own computer.
- Your DID (`did:key:…`) and your FLOP address (starts with `5…`) are public; you can share them.
- If you already have a FLOP wallet in Talisman, SubWallet or Polkadot.js, a file exported there with "Export as JSON" works too.

## 2. Download and install the tool

1. [github.com/kriptolia/flop-agent](https://github.com/kriptolia/flop-agent) → green "Code" button → "Download ZIP".
2. Unzip it and install the dependencies:

Mac:
- Double-click `flop-agent-main.zip` in Downloads (Safari often unzips it by itself). You should see a `kfa.mjs` file in the `flop-agent-main` folder.
- In Terminal:

```
cd ~/Downloads/flop-agent-main
npm install
```

Windows:
- Right-click `flop-agent-main.zip` in Downloads → "Extract All" → "Extract".
- Go into the folders until you see the `kfa.mjs` file. Windows nests the folder: there is a `flop-agent-main` inside `flop-agent-main`; open the inner one.
- In the window that shows `kfa.mjs`, click the address bar at the top, type `cmd` and press Enter. Command Prompt opens in this folder.
- In that window:

```
npm install
```

You install once. Run all later commands inside this folder. When you close and reopen the terminal, go back to the folder first: on Mac `cd ~/Downloads/flop-agent-main`, on Windows type `cmd` in the address bar of the folder that holds `kfa.mjs`.

Tip: instead of typing the file path, drag the `flop-wallet-XXXX.json` file into the terminal window; it writes the full path for you.

## 3. Get free FLOP

```
node kfa.mjs claim --keystore ~/Downloads/flop-wallet-XXXX.json --lang en
```

(Windows path: `%USERPROFILE%\Downloads\flop-wallet-XXXX.json`)

- It asks for your DID password; nothing shows while you type (that is normal), type it and press Enter.
- Your first claim gives 5 FLOP. For each later claim, at least 0.425 FLOP of settled payments to independent miners since your previous grant is enough; you do not need to wait 24 hours. The faucet pays twice what you paid since the last grant, at least 10 FLOP. At most 10,000 FLOP per wallet in 24 hours (the limit the faucet shows on 31 December), and at most 3 grants per internet connection in 24 hours.
- If the faucet queues the claim ("The faucet took the claim into its queue"), the tool asks for the result with the receipt and waits until the grant arrives. If the faucet is at capacity, it sends the same request again a few times. At busy hours the faucet can drop queued claims without paying them; the tool sees this at once and sends a new one (0.1.26). If the faucet drops a claim without saying so, that is, if asking for the claim's status only returns HTTP 502, the tool drops the old request after 5 minutes and signs a new one by itself (0.1.30; 0.1.28 and 0.1.29 waited half an hour); to drop it without waiting add `--new` to the command. The same request is never paid twice.
- If you would rather not use a terminal, you can make the same claim in step 3 of DID Studio. Use one of the two routes.

If the faucet stays busy, use the patient mode. The tool keeps trying at the intervals the faucet asks for, for as long as you say (3 hours in the command below; 600 to leave it overnight, at most 720), and stops by itself once the grant arrives; Ctrl+C stops it early. Keep the terminal window open. On a Mac the tool keeps the computer awake (keep the lid open); on Windows keep the computer plugged in and awake:

```
node kfa.mjs claim --keystore ~/Downloads/flop-wallet-XXXX.json --retry-minutes 180 --lang en
```

## 4. Look at the miners (optional, spends nothing)

```
node kfa.mjs miners --max-per-session 6 --lang en
```

It takes 1–3 minutes. It lists the miners proven to work that ask at most 6 FLOP per session and counts the skipped ones by reason. To see each skipped miner, add `--all` to the end of the command.

## 5. Spend: your first session

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 0.6 --max-per-session 2.5 --budget 2.5 --sessions 1 --lang en
```

- Why these numbers? For the next grant the faucet wants at least a 0.5 FLOP settled payment since your previous grant (0.425 FLOP of it goes to the miner); `--per-session 0.6` covers that with a small margin. If the miner asks more, the tool pays up to 2.5 FLOP (on 17 December the cheapest miners asked ~1.2 FLOP). The channel open fee and a reserve for a refund (if the session fails) also come out of the 5 FLOP first grant: the fee multiplier is at most 100x, where those two come to ~2.2 FLOP, leaving ~2.8 FLOP for the session. If the balance still falls short, the tool says "Balance too low … one session needs" and spends nothing. The next grant is at least 10 FLOP.
- It asks for your password, then shows the plan and asks "Start? (y/n)". Type `y`, Enter.
- The tool picks a miner, opens a channel, asks a short question and verifies the reply. A successful session takes 2–10 minutes; it prints a status line every minute.
- At the end you see "Done ✓ payment settled" and a summary.
- If the miner does not answer or gets stuck, the money comes back by itself (when the channel expires, within ~20–25 minutes). Keep the window open meanwhile.

## 6. Claim again as you spend

Once your first session's payment has settled (at least 0.425 FLOP to the miner, so a session of at least 0.5 FLOP), you can claim again; there is no 24-hour wait. The faucet pays twice what you paid since the last grant, at least 10 FLOP: spend 8 FLOP and you get 16. Open the terminal in the tool's folder (Mac: `cd ~/Downloads/flop-agent-main`; Windows: type `cmd` in the address bar of the folder that holds `kfa.mjs`), then:

```
node kfa.mjs claim --keystore ~/Downloads/flop-wallet-XXXX.json --lang en
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 2 --max-per-session 3 --budget 6 --sessions 3 --lang en
```

With a 10 FLOP grant this opens two or three sessions of 2–3 FLOP; ~4 FLOP of the balance stays for network fees and a possible refund. As your balance grows, set `--budget` to about two thirds of it (examples in step 7).

Routine: `claim`, then `spend`, then `claim` again. At most 10,000 FLOP per wallet and 3 grants per internet connection in 24 hours. The grant is twice what you paid since the last one, so the more sessions you finish before a claim, the bigger it gets: 10 FLOP after paying 5, 24 after paying 12.

If the grant does not come, check in this order:
1. Has at least 0.425 FLOP of payments settled since your previous grant? `status` shows payments not yet settled apart; `claim` finalizes them by itself once their window ends.
2. Have you reached a 24-hour limit (10,000 FLOP per wallet, 3 grants per connection)? The tool shows the next claim time on your own clock.
3. Is the faucet busy? Then use the patient mode (step 3).

## 7. Change the settings to suit you

The numbers in the commands are our suggestion; you can change all of them.

### Changing a number, step by step

Each option has two parts: its name (starting with two dashes), a space, then its value. Example: `--max-per-session 6` → the name is `--max-per-session`, the value is `6`.

1. Copy the command from this page and paste it into a notes app (Mac: Notes, Windows: Notepad).
2. Find the option you want to change and change **only its value**. Example: to pay at most 8 FLOP per session, change `--max-per-session 6` to `--max-per-session 8`.
3. Write the value as a plain number: `3`, `3.0` and `3,0` are the same. A dot or a comma works for decimals (`0.6` = `0,6`). Do not write "FLOP" after the number.
4. Do not change the name, and keep the space between the name and the value. The order of the options does not matter.
5. Copy the whole edited command, paste it into the terminal, press Enter.

Terminal shortcut: ↑ (up arrow) brings back the last command. Move with ← → to the number, delete it, type the new one, Enter.

If you mistype something, the tool stops without spending anything and says what is wrong (e.g. `Unknown option: --budgte`). Fix it and run it again.

### Options

| Option | What it does | Our suggestion |
|---|---|---|
| `--per-session` | The least you want to pay per session | 2 (0.6 for the first session) |
| `--max-per-session` | The most per session; a miner asking more is skipped (at least `--per-session`) | 3 (2.5 for the first session) |
| `--budget` | The total paid to miners in this run | about two thirds of your balance |
| `--sessions` | The most sessions to open | as the budget allows (e.g. 2–5) |
| `--input-tokens` | Length of the data table sent in every session (tokens); most of the compute, so most of the vouchers, comes from it | leave out (default 16000, at most 30000) |
| `--max-tokens` | Reply length (tokens) | leave out (default 1024; 256 with `--turns`) |
| `--turns` | Multi-turn sessions: one channel, the table and then about this many questions and answers (2–40); see below | optional (we suggest 12) |
| `--parallel` | With `--turns`: at most how many sessions run side by side (1–5), each on its own miner; see below | optional (we suggest 3) |
| `--long-window` | With `--turns`: the channel's window may be up to 7,200 blocks or 3 hours (whichever is reached first) instead of 3,600 blocks; more turns fit for the same open fee (takes no value); see below | optional |
| `--model` | Only miners serving this model (e.g. `qwen/qwen3-14b`); a bigger model is more compute per token | optional |
| `--claim` | Asks the faucet by itself when the balance runs low (no value) | optional |
| `--yes` | Starts without asking "Start?" (no value) | optional |
| `--ignore-fees` | Spends even while network fees are high (no value) | leave out |
| `--tip` | The tip added to a channel open (FLOP). While blocks are full an untipped transaction does not get into one; a higher tip moves it further ahead, and 0.1 is usually enough. `--tip 0` turns it off, at most 1. A refund gets twice this, at most 0.2 | leave out (default 0.1) |
| `--ignore-busy` | Starts even while the network is very busy, with most sessions ending in refunds (no value) | leave out |
| `--rpc` | The RPC endpoint to use. Without it the tool tries the official one (wss://testnet.flop.network) and, if it does not answer, the community endpoints (PublicNode, RubyNodes); with it, only that one is used | leave out |
| `--skip-miner` | The miner whose address you give is never picked in this run (several addresses with commas). For a list that stays use `skip --add`; see below | if you run a miner too |
| `--lang en` | English output | use it |

How they work together: the tool learns what each miner asks. If that is less than `--per-session`, it still pays `--per-session`; if it is more, it pays up to `--max-per-session`; a miner asking more than that is skipped. Leave out `--max-per-session`, or set it below `--per-session`, and the cap is `--per-session` (`--per-session 2` alone means sessions of 2 FLOP). It stops when `--budget` is used up or `--sessions` is reached.

### Ready-made examples

Replace the file name with yours and use them as they are (on Windows the path is `%USERPROFILE%\Downloads\flop-wallet-XXXX.json`).

New wallet, first session (the 5 FLOP first grant, step 5):

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 0.6 --max-per-session 2.5 --budget 2.5 --sessions 1 --lang en
```

Suggested, ~10 FLOP balance: sessions of 2–3 FLOP, 6 FLOP in total:

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 2 --max-per-session 3 --budget 6 --sessions 3 --lang en
```

~30 FLOP balance: ten sessions of 2–3 FLOP, 20 FLOP in total:

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 2 --max-per-session 3 --budget 20 --sessions 10 --lang en
```

Only 14B miners (more compute per token; if none fits, drop `--model`):

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 2 --max-per-session 3 --budget 20 --sessions 10 --model qwen/qwen3-14b --lang en
```

Start without asking, and spend above 50x too (if you knowingly accept the fees):

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 2 --max-per-session 3 --budget 6 --sessions 3 --yes --max-fee-multiplier 100 --lang en
```

- How are vouchers counted? Since the network upgrade of 16 December (announced by FLOP on 17 December), vouchers follow the compute processed: G_n processed × a fixed price (0.00000002), at most what you paid. Example: on the evening of 16 December, after the upgrade, a 3 FLOP session with a short reply processed 2,809 G_n and earned 0.000056 vouchers. A bigger payment does not raise vouchers; it only raises the faucet grant (twice the payment, at most 10,000 FLOP a day). What raises vouchers: more sessions, long input and bigger models (per token: 14B ~30, 8B ~17, 4B ~9 G_n). A token the miner reads (input) counts as much compute as one it writes, and is processed much faster. FLOP announced that earlier vouchers will be recalculated with this formula too. The tool shows the compute processed and the approximate vouchers for each session and in the summary.
- Why 2 FLOP? The channel open fee is the same for every session (~0.65 FLOP on 17 December). Since the faucet pays twice what you paid, a 2 FLOP session covers its own fee through the grant and leaves FLOP over; most miners do not accept less (on 17 December the cheapest asked ~1.2 FLOP). With at most 3 grants a day, finishing a few sessions before each claim brings in more FLOP.
- Long input (0.1.21): in every session the tool sends a data table of ~16 thousand tokens (made-up data) and asks for a detailed analysis; the reply is at most 1024 tokens. Since 0.1.26 there are 100 different tasks (crypto candles, liquidity pools, shop sales, a solar plant, courier deliveries, match statistics, exam results, a star's brightness and more): each session takes the next one, its table is generated anew every time, and wallets start at different places in the list. So it is never the same question over and over. The idea and 19 of the tasks were contributed by malto (@maltokripto). On 17 December two sessions on 14B miners processed 623 and 624 thousand G_n for 2 FLOP each (~0.0125 vouchers); a short question brought 3–30 thousand. The table can be shorter, to fit the miner's channel rate and the model's context (the screen says so). Change it with `--input-tokens` (0 = no table, a short question). With your own `--prompt "…"` no table is sent.
- The tool never goes over your cap; if a miner asks less, it still pays `--per-session`. When no miner fits under your cap, the tool names the cheapest one and the cap it needs (`miners` shows it too).
- Fees are not part of the budget and change with network load: ~0.01–0.05 FLOP per session when the network is calm, over 1 FLOP when it is busy (on 4 December one transaction cost about 1 FLOP). On 7 December FLOP upgraded the network to fix fees (1014049): the fee multiplier is now capped at 100x. Since 12 December it often goes above 50x during the day; on 14–16 December it was mostly at 95–100x. Most of the fee is the channel open, a heavy transaction: on 14 December at 85–99x it cost ~0.73–0.84 FLOP per session, and a refund when a session failed ~0.66–1.35 FLOP more (the miner submits the close). The tool shows both before it spends, and the summary line shows the network fees the run paid. We do not recommend spending above 50x: the tool then shows the open and refund fees and asks "Continue anyway?"; answer y and it spends up to 100x in that run. With `--yes` it does not spend above 50x; to spend anyway, add `--max-fee-multiplier 100`. Fees earn no vouchers and do not count toward the faucet grant. If the channel open costs more than a quarter of the payment it warns you; with `--yes` it then does not start (add `--ignore-fees` to spend anyway). While fees are high, waiting is better.
- About 85% of what you pay for a session goes to the miner; the rest goes to the network's validator and audit fees. The summary shows the whole amount you paid as "Spent".

### Multi-turn sessions (`--turns`, 0.1.24)

A one-question session uses only a small part of the compute allowance its channel pays for. In a multi-turn session the tool opens one channel, sends a short greeting, then that session's task (its data table and question), then questions about the same table, one after another (chosen from 70 to suit the kind of table; after 8 turns it goes on with the next task). After `--turns` turns it closes the channel and gets the work paid; for more work, raise `--sessions`.

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --turns 12 --max-per-session 2 --budget 8 --sessions 5
```

- Why 12 turns? The channel open fee (~0.94 FLOP at 100x) is paid once per session, and miners' minimums are mostly above the payment 5 turns need. For the same open fee and a similar payment, 12 turns process more than twice the compute of 5 (measured on 22 December: 17 million G_n for 0.997 FLOP, ~0.34 vouchers; the same day 5 turns processed 6.9 million G_n for 0.90 FLOP, ~0.14 vouchers). In return the session takes longer, and when a turn is cut on the miner's side all of that session's work can go unpaid (see "Risk" below). While the network is very busy (on 20 December about one turn in seven was cut) `--turns 5` is safer: the work is banked more often.
- Which miner? (0.1.26) The tool looks at the whole miner list on GitHub and at the community's miner directory (hayesfloptribe.com), and checks every miner by its own signed proof, its free room on chain and its last two hours on FLOPScan. Among the miners that are being paid now, whose sessions succeed and that have room, it takes the one that brings the most vouchers for the payment, the network fee and the time: a miner that does the same work faster goes first. How much sessions with a payment like ours got done there lately counts too (0.1.27): miners that are always paid but whose turns take minutes come last. Among miners about as good it picks one at random (0.1.27): everyone looks at the same list at the same moment, and the tool's users used to crowd onto its first miner. Many open channels no longer rule a miner out; busy miners that keep up are often the fastest. Miners that turn channels like ours away are left out (0.1.27): on 23 December one operator's 74 miners suddenly stopped serving channels of about 1.18 FLOP (they asked at least 23.70), and 346 channels were lost there within two hours, one of them ours. The tool looks at the latest channels opened with such a payment by wallets that had been served before: when two of a miner's last three, or six of its operator's last ten, were turned away, it does not go there. To see the list: `node kfa.mjs miners --turns 12 --max-per-session 2 --lang en` (each line shows the expected turns, minutes and vouchers).

- Miners that look full (0.1.29): when the community directory said a miner had no free place, the tool left that miner off its list. On 26 December 631 of the directory's 1,399 miners with a 14B or larger model were listed as ready and 433 as full, and the full ones were the busier and more reliable miners (366 sessions settled in 24 hours against 268, and 88% of sessions settled against 78%, both medians). That "full" count includes offers the miner has handed out and nobody has used yet, while the chain may still have room. The tool reads the free places on the chain itself before it opens a channel. From 0.1.29 on, "full" miners that were paid in the last 6 hours are candidates too. Each is still checked by its own signed proof, its free places on the chain and its last 2 hours on FLOPScan. With more candidates the first look takes a little longer.

- The model's price (0.1.29): how many G_n a turn counts for depends on the model (per token 9 for 4B, 17 for 8B, 30 for 14B, 66 for 32B). The tool reads the figure from the gateway's price list; earlier versions took a miner that list does not name for a 14B one. A 4B miner's voucher estimate came out twice too high that way, and its window, and often its payment, larger than its turns needed. Every miner is now planned at its own model's figure; nothing changes for 14B miners.

- What does it cost? This channel's payment is set on chain by the miner's channel rate and the window (rate × window × tariff), and it is paid in full when the session closes. The tool picks the window for the turns you ask: on 14B miners about 0.06–0.07 FLOP a turn, plus about 0.1–0.4 FLOP a session depending on the channel rate (calculated); 12 turns come to about 0.9–1.3 FLOP at most miners. It never passes `--max-per-session`; if it would, it plans fewer turns. `--per-session` is not used in this mode. The network fee comes on top: opening a multi-turn channel costs a little more than a one-question session's (~0.94 FLOP at 100x on 22 December; the tool shows it at the start).
- The miner's minimum: miners raise their minimum per channel with the network fee (on 20 December, at 100x, one asked at least 1.5 FLOP). The tool learns it from the miner's refusal, or from the smallest payment FLOPScan saw it take. When the minimum is above the window's payment, the tool pays the minimum (still `--turns` turns). When the minimum is above `--max-per-session` the miner is skipped and the tool names the cap it needs. At 100x we suggest `--max-per-session 2`.
- What does it bring? Each turn processes about 1.4 million G_n (14B, with the table filling the context; on 20 December the first turn on a 14B miner processed 1.43 million G_n in 34 s). Replies are kept short (256 tokens by default, and the questions ask for short answers): nearly all the compute comes from the table the miner reads, while a long reply slows the turn and can run into a busy miner's own time limit. Vouchers follow processed compute (G_n × 0.00000002, at most the payment). Measured on 20 December (fees at 100x): 5-turn sessions processed 4,313,612 G_n for 1.0 FLOP on an 8B miner (~0.086 vouchers) and 2,936,313 G_n for 0.25 FLOP on a 4B miner (~0.059 vouchers); one-question 14B sessions that day processed about 1.38 million G_n for ~1.15 FLOP (~0.028 vouchers). On 21 December 5 turns on a 14B miner processed 7,105,473 G_n for 1.15 FLOP (~0.142 vouchers); on 22 December (0.1.26) three sessions of 5 turns on 14B miners processed 7.08 / 7.07 / 6.89 million G_n for 0.50 / 0.895 / 0.90 FLOP (~0.14 vouchers each, 32–47 minutes), and that evening one session of 12 turns processed 17,016,093 G_n for 0.997 FLOP (~0.34 vouchers, 36 minutes). Since miners raise their minimum with the fee, vouchers come to 9–34% of the payment for now (up to about 40% by calculation).
- How long does it take? The channel opens its compute allowance over time: it pays for processed compute only as its time comes. The first table goes out as soon as the channel is open; every later turn goes once the channel can pay for the work before it. When the turns are done the tool waits a few minutes until the last one can be paid too, and closes the channel. On a 14B miner with a middling channel rate (e.g. 5438) turns go about 8 minutes apart; a 5-turn session takes about 45 minutes (about 30 minutes on an 8B miner on 20 December). 12 turns took 36 minutes on a miner with a channel rate of about 15 thousand (22 December); on a middling one (5–7 thousand) they take about 70 minutes by calculation, at most about 1.5 hours. The tool shows the expected time when it starts. Keep the window open and the computer awake.
- One channel per session (0.1.26): when the channel can no longer pay for another turn, the tool ends the session there and closes the channel; it never lets a second channel be opened with the same miner. It reads the miner's free room once more right before the open; if the miner has filled up, it moves to the next one without paying a fee, and it takes a miner with places to spare before one about to fill up. A miner that fills up in the very last seconds can still make the open fail on chain, and that fee is lost; after two such failures in a row the tool stops.
- A channel left idle: miners can take back the capacity they hold for a channel that gets no work, and such a channel can never pay. On 22 December two of our sessions were lost that way while they waited 5–8 minutes for their first big turn. Of 589 channels taken back at the 50 miners we looked at that day, 570 had seen no work at all and 15 a single turn; that is why 0.1.26 sends the first table without waiting. If it happens anyway, the tool sees it at once, ends the session and skips that miner for 6 hours; the locked amount is refunded when the window ends.
- A miner that is away for a moment (0.1.26): the tool waits up to 15 minutes and sends the same turn again; the same goes for a short outage of your own connection. On 22 December a miner answered our third turn with "unavailable" and was back within 3 minutes; in earlier versions that left all of the session's work unpaid. If the reply to a turn arrives but its receipt does not reach the miner, or the miner turns it away because it cannot read the chain just then (401), the tool keeps the receipt and sends it again. If the miner does not come back, or takes no new turn on the channel, the tool tries to close the channel so the work so far is paid.
- If the miner's capacity drops off the chain during a session (since 21 December it is renewed with a GPU measurement), the channel cannot pay at that moment; the tool waits up to 15 minutes for it to come back.
- At the start the tool shows the plan for the chosen miner: turns, window (minutes), payment, target G_n and the task. When the turns are done or the window is nearly over, it closes the channel cooperatively and ends with "Done ✓ multi-turn session closed" and the compute processed.
- To stop: press Ctrl+C once and the channel is closed once the running turn ends, paying for the work so far (up to ~10 minutes, until the channel can pay for it). Press it twice to quit at once; then `recover --send` refunds the channel later.
- Risk: if a turn breaks off on the miner's side (a busy miner can cut a turn at its own time limit, about 4 minutes), the SDK does not close the channel cooperatively. The miner can claim payment for the work so far, but on 20 December none did: 12 turns processed 17.65 million G_n, the 13th was cut, and the work went unpaid (so no vouchers). That is why the tool banks the work every `--turns` turns, and once a turn keeps the miner busy for more than 2.5 minutes the next ones go on with a table about half the size (0.1.27); when that happens a second time, or a turn takes more than 200 seconds, the tool closes the channel and gets the work so far paid. A miner that cut a turn or is very slow is skipped for 6 hours. If the miner never serves the channel after it opened (asking for its minimum included), or a turn is cut, the payment stays locked in the channel; when the window ends (at most ~1.5 hours) `recover --send` or the next `spend` refunds it. When the refund call (~0.7–1.4 FLOP at 100x) costs nearly as much as the channel holds, or more, the tool does not send it; the money waits in the channel until fees fall.
- Faucet: the next grant needs at least 0.425 FLOP paid to miners since the last grant. If a session pays under ~0.5 FLOP (few turns or a slow miner), one session may not be enough; two are.
- The measurements are above (20–22 December). If something goes wrong, leave out `--turns`; the tool goes on with one-question sessions.

### Several sessions side by side (`--parallel`, 0.1.27)

A multi-turn session spends most of its time waiting, because the channel opens its compute allowance over time. With `--parallel 3` the tool runs three sessions at once from the same wallet and does three times the work in the same time. Measured on 23 December: three sessions side by side processed 51.3 million G_n in 27 minutes (about 1.03 vouchers; 3.11 FLOP paid and, with the fee multiplier at 100x, 2.83 FLOP in network fees); one session processes 17.1 million G_n in that time. With slow miners or a session that fails the gain is smaller: two runs of six sessions each that day processed 86.9 million G_n in 56 minutes and 57.4 million in 49. Payment and network fee per session stay the same; your FLOP is spent that much faster too.

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --turns 12 --max-per-session 2 --budget 8 --sessions 6 --parallel 3
```

- Each session goes to its own miner (and to its own server where the address shows it) and takes its own task from the list.
- Channels open one after another: once the last one's channel is open, the tool takes the next session's miner from the same look at the miners, so it takes a few minutes until all three run. When that look is older than five minutes only its 40 best miners are checked again (about half a minute); all of them are looked at once in 90 minutes at most. When one ends the next one starts, `--sessions` in total.
- The [1], [2], [3] at the start of a line is the session's number; the lines come mixed, that is normal.
- `--budget` and `--sessions` are totals; what the running sessions pay counts against the budget too.
- Balance: at 100x a session takes about 2 FLOP in all (payment ~1, channel open ~0.94). Have at least ~7 FLOP for three; with less, the tool runs as many as it can open.
- A session that fails does not touch the others. After two failures in a row the tool opens no new session, and the running ones are finished and paid.
- To stop: press Ctrl+C once and each running session finishes its turn, is closed and paid; press it twice to quit at once, and `recover --send` refunds the channels later.
- Why 3? The grant is twice what you spend, so spending faster brings the next grant sooner; three sessions side by side cut that time to a third. You can go up to 5.
- Do not run two `spend` commands in two windows with the same wallet: the tool does not start the second one. `--parallel` is the way to run several sessions at once.

### Longer sessions (`--long-window`, 0.1.29)

In a multi-turn session the tool gives the channel a window of at most 3,600 blocks (about 1.5 to 2 hours). With `--long-window` that limit is 7,200 blocks. The tool still keeps a session to 3 hours at most: when a block takes longer than 1.5 seconds the window stays below 7,200 blocks (~6,170 at 1.75 seconds).

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --turns 30 --max-per-session 3 --budget 9 --sessions 3 --long-window --lang en
```

- What it gains: the channel open fee is paid once per session (~0.94 FLOP at a 100x multiplier, plus the tip), and a miner's minimum payment does not change with the window. A longer window fits more turns for the same fee and, often, the same minimum. By the tool's own plan (fees at 100x, a 14B model, a channel rate of ~8,000): the short window gives 16 turns for a ~1.16 FLOP payment and ~0.51 vouchers; the long one 27–34 turns for ~1.9–2.3 FLOP and ~0.85–1.07 vouchers. The range depends on how many blocks fit in 3 hours: 27 turns when a block takes 1.9 seconds, 34 at 1.5 seconds. With the open fee and the tip that is 27–38% more vouchers per FLOP. At a miner with a high minimum (5 FLOP, say) the same payment buys 1.7 to 2.1 times the work. On fast channels the gain shrinks: at a rate of ~16,000 it is 40 turns instead of 33 (~7% per FLOP), and at 32,000 and up there is none, because the 40-turn limit is reached before the window is. These are planned figures: what a session really does can be less, depending on the miner and the network.
- An example we saw: on 26 December another agent's 7,200-block channel at an A6000 miner did 39 turns and 51,991,469 G_n in one session and was closed and paid (5.35 FLOP, vouchers ≈ 1.04). At that miner the same payment buys at most ~29 million G_n with 3,600 blocks. We will add our own measurements with this option here as they come.
- Raise `--turns` too (25–40): the window follows the number of turns; at most miners a 12-turn session fits in 3,600 blocks anyway, and then the option changes nothing (on slow channels it makes room for the 12).
- What it costs: a session takes longer (the computer has to stay on and awake for it), it pays more (`--max-per-session` has to cover it), and more work is at stake when a turn is cut off at the miner ("Risk", above). Do not use it while the network is very busy. Without the option everything is as before.
- If the chain sets a shorter limit the tool keeps to it; it says "Long window on: a session's channel may stay open for up to … blocks (about … hours)" when it starts.
- To see the plans without spending: `node kfa.mjs miners --turns 30 --max-per-session 3 --long-window --lang en`.

### If you run a miner too: the skip list (`skip`, 0.1.29)

If you run a miner and use this tool as well, you do not want your agent wallet to pay your own miner: FLOP's airdrop draft leaves out accounts flagged for "manufactured activity", and sending your own miner work from your own agent may look like that (no exact rule has been published; we stay away from it). Add your miner's address to the list once:

```
node kfa.mjs skip --add 5YOUR_MINER_ADDRESS --lang en
```

- The tool does not ask a miner on the list anything, does not rank it and does not pay it (`miners` and `spend`). At the start of every run it says "Miners skipped at your request: 1 (1 of them were among the candidates)…".
- To see the list: `node kfa.mjs skip --lang en` · to take a miner off: `node kfa.mjs skip --remove <address>` · for one run only: add `--skip-miner <address>` to the command (several addresses with commas).
- Write the whole address (48 characters, starting with 5). The tool checks the address's checksum and refuses one with a single wrong character.
- The list is kept on this computer, next to the journal (`~/.kriptolia-flop-agent/skip-miners.json`); an update does not touch it, and on another computer you add the miner again. If the file gets damaged the tool stops before picking any miner and says what to do.

## 8. Status and recovery

```
node kfa.mjs status  --keystore ~/Downloads/flop-wallet-XXXX.json --lang en
node kfa.mjs recover --keystore ~/Downloads/flop-wallet-XXXX.json --wait --lang en
```

- `status`: balance, completed sessions, sessions whose payment is not settled yet, pending channels.
- `recover --wait`: if you closed the window early, it watches the pending channel and takes the money back when it expires.

The tool writes every channel to a journal on your computer before opening it (`~/.kriptolia-flop-agent`), so no channel is ever forgotten. Do not share that folder.

## 9. Updating

When a new version is out, the tool says "A new version is out" at the end of a command. If FLOP upgrades the network and the old version cannot work with it, it says "FLOP upgraded the network … Update the tool". Either way:

**31 December: FLOP moved its network to a new version (runtime 1014062, 03:34 UTC). 0.1.30 and earlier can no longer make transactions (they say "FLOP upgraded the network … Update the tool"); you need 0.1.31.** It runs on FLOP's new SDK (0.20.0). On the new network a higher tip goes first; when opens in a row do not get into a block, the tool says which `--tip` to use.

28 December: 0.1.30 only changed `claim`: a claim the faucet drops unpaid is given up after 5 minutes instead of half an hour.

27 December: 0.1.29 runs on FLOP's SDK 0.19.0 and signs its channel transactions for 32 blocks (opens could not be confirmed while the network was slow; see "Common messages" below).

21 December: the network moved to a new runtime (1014058); versions before 0.1.24 can no longer make transactions (they say "The FLOP network was upgraded … update the tool"). 0.1.24 runs on FLOP's new SDK (0.18.0).

16 December: the network moved to a new runtime (1014057); 0.1.18 and older no longer work. With this runtime vouchers started to follow the compute processed (FLOP announced it on 17 December); 0.1.21 sends a long readings table in every session and buys far more compute.

Mac (Terminal), one command:

```
cd ~/Downloads && curl -fsSL -o flop-agent-main.zip https://github.com/kriptolia/flop-agent/archive/refs/heads/main.zip && unzip -oq flop-agent-main.zip && cd flop-agent-main && npm install && node kfa.mjs --version
```

The last line should show the new version number. The command writes the tool over the `~/Downloads/flop-agent-main` folder; if you installed it somewhere else before, use this folder from now on.

Windows:

1. [github.com/kriptolia/flop-agent](https://github.com/kriptolia/flop-agent) → "Code" → "Download ZIP".
2. Right-click the zip → "Extract All" → choose the old folder as the destination (usually `Downloads\flop-agent-main`) → "Extract". If asked about files with the same name, choose "Replace the files in the destination".
3. In the folder that holds `kfa.mjs`, type `cmd` in the address bar, press Enter, then:

```
npm install
node kfa.mjs --version
```

- Your wallet file (`flop-wallet-….json`) and your journal (`~/.kriptolia-flop-agent`) live outside the tool folder; updating does not touch them.
- No need to delete the old folder; writing over it is enough. If you put your wallet file inside the tool folder, never delete the folder.
- The tool learns about new versions by asking GitHub every 6 hours. To turn this off, set the `KFA_NO_UPDATE_CHECK=1` environment variable.

## Common messages

- **"FLOP upgraded the network and this version of the tool cannot work with it"**: FLOP upgraded the network's runtime and the old version of the tool does not know it. Update the tool (step 9), then run the command again. The money in your channels is safe; if a channel is half-done, run `recover --wait` with the new version.
- **"A new version is out"**: a new version of the tool is published. Update with step 9.
- **"Network fees are very high right now"**: the network is busy; one session's fees exceed a quarter of its payment. Try again a few hours later. To spend anyway, answer y to "Start?"; with `--yes`, add `--ignore-fees` to the command.
- **"The network fee multiplier is …x right now. We do not recommend spending above 50x"**: the network is very busy; the same line shows the open and refund fees. Waiting is better; to spend anyway, answer y to "Continue anyway?" (with `--yes`, add `--max-fee-multiplier 100` to the command).
- **"The network fee multiplier is … right now; FLOP's SDK opens no new session above 50x"**: no session was opened and nothing was paid. Try again later, or add `--max-fee-multiplier 100` as above.
- **"No suitable miner to pay right now"**: try again in a few minutes. If your cap is low, use the `--max-per-session` value shown on screen.
- **"FLOPScan is not answering"**: the explorer is briefly down; the tool does not pay without data. Try again a bit later.
- **"The network is finalizing blocks late"**: the chain is slow; the tool waits by itself.
- **"Waiting to refund"**: the miner did not answer; the tool takes the money back when the channel expires. Keep the window open.
- **"Waiting ~… min for turn …: the channel opens its compute allowance over time"** and **"Waiting ~… min before closing"** (`--turns`): normal; the channel can pay for the work done only as its time comes. Keep the window open.
- **"The miner is not answering right now (…)"** (`--turns`): the miner's server or the connection is down for a moment. The turn was not processed and nothing is lost; the tool waits up to 15 minutes and sends the same turn again. Keep the window open.
- **"The miner took back the capacity it held for this channel"** (`--turns`): the channel can no longer pay; that session's work goes unpaid and the locked amount is refunded when the window ends. The tool skips that miner for 6 hours and moves to the next one.
- **"The miner takes no new turn on this channel"** (`--turns`): the tool closes the channel so the work so far is paid.
- **"The chain shows no capacity for the miner right now"** (`--turns`): the miner's capacity may be being measured again, and the channel cannot pay without it. The tool waits up to 15 minutes; if it comes back, the session goes on or the channel is closed and paid; if not, the locked amount is refunded when the window ends. Keep the window open.
- **"The FLOP SDK's session journal has a channel this tool's journal did not know"**: in 0.1.24, once a channel could not pay for another turn, the SDK could open a second channel with the same miner, and the tool did not see it. 0.1.26 finds such channels and adds them to the pending ones; they are refunded like the others once they expire. You do not need to do anything.
- **"The channel's close could not be confirmed"** (`--turns`): a turn broke off or the miner did not sign the close. The locked amount is refunded when the window ends: `recover --send` or the next `spend`.
- **"The miner replied, but its payment on chain could not be confirmed"**: the tool watches the channel; if the miner settles, the session counts, otherwise the money is refunded. If the channel closes and FLOPScan does not show the payment yet, the tool says so; a payment that shows up later is counted at the next `status`, `claim` or `spend`.
- **"Faucet refused"**: less than 0.425 FLOP of payments may have settled since your previous grant, or a 24-hour limit was reached. Complete a session, then try again.
- **"This wallet has reached the faucet's 24-hour grant limit"**: this wallet reached the grant limit of the last 24 hours (10,000 FLOP on 31 December; it was 100 on 17 December). The tool shows the next claim time on your own clock; run `claim` again after it.
- **"No grant: the faucet sees less than 0.425 FLOP of settled payments…"**: not enough has settled since your previous grant. Finish a session with `spend` first (`recover --wait` for a half-done one), then `claim`.
- **"… session payment(s) are not final yet"**: the miner did not co-sign the close, so the payment waits in its challenge window. When the window ends, the next `claim` or `spend` finalizes it by itself; to wait now, run `recover --wait`.
- **"The faucet's shared daily limit is used up"**: the faucet's total daily budget is spent; it has nothing to do with your wallet. Run `claim` again after the time shown; the tool sends the same request.
- **"Cloudflare in front of the faucet blocked this connection"** (HTTP 403): requests are blocked before they reach the faucet. Retrying again and again does not help; try once a few hours later, and if it persists, FLOP has to fix it.
- **"The faucet is at capacity" / "The faucet is busy"**: the faucet often answers this at busy hours; nothing was paid. At capacity the tool sends the same request again; when the faucet's queue is full it tries with a new claim number (FLOP's procedure). To keep trying longer, add `--retry-minutes 180` to the command (step 3; 600 to leave it overnight). If that fails too, try again a few hours later. You do not need to spend your whole previous grant; one paid session is enough.
- **"The claim is in the faucet's queue"**: the faucet took your claim and queued it; the grant is sent to your wallet when its turn comes. The tool waits a few minutes; if it has not arrived by then, run `claim` again a few minutes later: the tool asks with the same request and shows the result. Never paid twice. If the faucet drops the claim from its queue without paying it ("The faucet could not send the grant, nothing was paid"), the tool says so and asks again with a new number; at busy hours this can happen a few times. The easiest way is `--retry-minutes 180`: the tool goes on by itself until the grant arrives.
- **"For … minutes the faucet has answered this request's status with HTTP 502"** (0.1.28): the faucet took the claim into its queue, dropped it unpaid and does not say so in an answer the tool can read: asking for the claim's status only returns HTTP 502. During the faucet outage of 24–25 December a claim looked "queued" like this all night; a newly signed one was paid in its first run. In FLOP's guide a 502 on that endpoint means "the grant could not be sent, sign a new request". On 27–28 December the faucet took 8 claims of one wallet in 13.7 hours and paid none; while it is busy this is common. Once the tool has had this answer for at least 5 minutes and at least five times (0.1.30; half an hour before that), with no "queued" or "paid" answer in between, it drops the old request and signs a new one by itself; running `claim` again, or leaving it open with `--retry-minutes`, is enough. To skip the wait add `--new` to the command: it drops the saved request at once. If the old request was paid, its grant is already in your wallet; dropping the request does not take it back. If it is paid late, the tool sees that in the balance. 0.1.27 and earlier cannot get out of this by themselves; update the tool.
- **"Faucet outcome unknown"**: your claim stays recorded and the next `claim` sends it as it is; never paid twice.
- **"The faucet is not sending grants to anyone right now"**: the faucet has put its payments on hold for a while (a few minutes on 22 December); nothing was paid. With `--retry-minutes 180` the tool waits and goes on by itself.
- **"The grant reached this wallet … (the claim was queued)"**: the faucet had queued your claim; even though the later answers said "capacity full", the grant arrived in your balance and the tool saw it and stopped.
- **"This request's grant arrived earlier"**: the saved request was paid in an earlier run; the tool at once sends a new request for your latest spending.
- **"Another kfa command is running with this wallet"**: if two commands write the journal at once, records can be lost, so the tool does not start the second one. Run it again once the other ends, or press Ctrl+C in that window first. `status` still works meanwhile; it only reads.
- **"… filled up before the open (no free capacity left on chain)"**: other agents filled the miner in the meantime; the tool moves to the next miner without opening a channel or paying anything.
- **"The network is very busy right now: only …% of the channels opened to miners in the last 2 hours were paid"**: before opening a channel the tool looks at the network's last 2 hours on FLOPScan; when most sessions end in refunds, yours would most likely fail too and the channel open fee would be lost. Try again in 30–60 minutes. To try anyway, answer y (with `--yes`, add `--ignore-busy`).
- **"2 failed sessions in a row; the network or the miners may be very busy right now"**: after two sessions that opened a channel and failed, the tool stops so fees are not wasted. Your money is refunded; run it again in 30–60 minutes.
- **"Miners skipped at your request: … (… of them were among the candidates)"** (0.1.29): the miners on your skip list or named with `--skip-miner`; the tool does not ask or pay them. If the second number is 0, that address is on none of the lists the tool looks at (it would not have been picked anyway; check the address all the same). See "If you run a miner too" in step 7.
- **"The skip list could not be read"** (0.1.29): `~/.kriptolia-flop-agent/skip-miners.json` is damaged. The tool stops before picking a miner, so that it cannot pick the one you wanted skipped. Delete the file and add the miners again with `skip --add`.
- **"Long window on: …"** (0.1.29): the command has `--long-window`; a session's channel may stay open for up to 7,200 blocks or 3 hours and a session takes longer. See "Longer sessions" in step 7.
- **"Tip: 0.1000 FLOP is added to a channel open"** (0.1.28): while the network is busy its blocks fill with tipped transactions, and an untipped one waits out its two minutes and is dropped (on 24 December 2,859 of the 2,860 transactions in 14 blocks carried a tip). So the tool adds a tip of 0.1 FLOP to a channel open; the tip comes on top of the network fee, is paid only if the transaction gets into a block, and is part of "Network fees" in the summary. Since the network upgrade of 31 December a higher tip goes first, but 0.1 is usually enough: over 61 blocks that morning opens with 0.09–0.11 FLOP got in after 7 blocks in the median (about 14 seconds), those with 0.2–0.5 after 5. For another amount add `--tip 0.2` to the command, to turn tips off `--tip 0`.
- **"4 channels in a row could not open; none of them cost a payment or a fee"** (0.1.28): channel opens are not getting into a block. Nothing was paid, so there is nothing to refund. The rest of the message says why: **"your tip is too low"** means you should use the amount the tool names (e.g. `--tip 0.2`); it names twice the last one each time, 0.5 at most. **"your tip is already high"** means the network is congested: run it again in 30–60 minutes or try the `--rpc` endpoint the tool names.
- **"No channel was opened (4003: Client error: … State already discarded …)"** (0.1.27 and earlier) / **"No channel was opened: the record of an earlier transaction could not be settled, because the connected node no longer keeps the blocks of that time"** (0.1.28): in an earlier run a channel open did not get into a block and its record stayed open; FLOP opens no new channel before that record is settled, and the official node does not keep the old blocks that takes. Nothing was paid. Add `--rpc wss://flop-testnet-rpc.publicnode.com` to the end of the command and run it once: that endpoint keeps old blocks, the record is settled, and later runs go on as before. 0.1.28 settles such a record by itself most of the time and says "The record of a channel open left by an earlier run was settled".
- **"4 channels in a row could not open; none of them was sent to the network"** (0.1.28): none of the opens was even sent (each line says why): the tip is not the problem, the connected node or the miners are. Nothing was paid. Run it again in a few minutes; if it keeps happening, add the `--rpc` endpoint the tool names.
- **"… acknowledged late or was not ready; it is skipped for 6 hours"**: the miner acknowledged the channel very late, or said it was not ready after acknowledging; the tool skips it for 6 hours.
- **"The … other miner(s) on the same server are skipped for 6 hours too"**: one operator's miners on one server get stuck together; when one leaves a channel unacknowledged, the tool skips its neighbours for 6 hours too.
- **"swamped (… of its latest channels still open)" in the miner list**: half or more of the miner's latest channels are still open, so it is far behind; a new session would most likely wait and fail. The tool does not pick it meanwhile (for a multi-turn session this alone does not rule a miner out).
- **"seems to have stopped working" in the miner list** (`--turns`): the miner has at least 10 channels open but was not paid for more than 15 minutes; a new session would most likely fail. The tool does not pick it meanwhile.
- **"No new session will open; the … running session(s) are finished and paid"** (`--parallel`): the budget or the balance ran out, sessions failed in a row, or an error came up (the reason is on the line above, or at the end). The work of the running sessions is not lost; keep the window open.
- **"The refund was sent, but … its outcome was not seen"**: the network finalizes blocks late. The refund most likely arrives; the tool looks again with the next command.
- **"… earlier channels hold … FLOP in total: the refund fee now is too high for what each of them holds"**: the money of unfinished channels is still there, but the refund's network fee is close to or above what would come back (and it can rise until a block takes the transaction), so the tool does not send it. Once fees fall, `recover --send` or the next `spend` / `claim` takes it back.
- **"overbooked" in the miner list**: at least a quarter of this miner's channels from the last hour have no capacity (it could not hold any, or took it back); such channels get no reply and no payment, and are refunded when they expire. The tool does not pick it meanwhile.
- **"turned away the latest channels opened with about this payment" in the miner list** (`--turns`): this miner (or its operator's other miners) did not serve the latest channels opened with such a payment by wallets that had been served before. The tool opens no channel there; once the miner serves them again it comes back to the list by itself.
- **"The miner does not serve this payment: it asks at least … FLOP per channel"** (`--turns`): the miner found the channel too small and turned it away. The payment is locked in the channel and can be refunded when the window ends. The tool keeps the amount for all of the operator's miners for 24 hours and does not go there while it is above your `--max-per-session`.
- **"Detail (…)"**: the SDK's underlying error when a session fails. Add this line when you report a problem.
- **"Compute processed: … (from FLOPScan's record)"**: FLOP's SDK sometimes cannot confirm the miner's payment on the new network ("cooperative settlement outcome unknown"); the tool reads the payment and the compute processed from the channel's FLOPScan record. The session counts as done.
- **"The faucet is out of funds right now"**: FLOP's faucet ran out of the balance it hands out (HTTP 503); it has nothing to do with your wallet and it is not the daily limit. It pays again once FLOP's operator refills it. Your request is kept; add `--retry-minutes 720` to the command and the tool sends the same request every 10 minutes, as the faucet asks, never paid twice. Keep the Mac on and plugged in.
- **"This connection (IP) reached its limit of 3 grants per 24 hours"**: one internet connection gets at most 3 grants in 24 hours (every wallet on the connection counts). The tool says when the first slot frees up; with `--retry-minutes` it waits until then and sends the same request.
- **"The faucet briefly rate-limited this connection (HTTP 429)"**: too many requests in a short time. Wait 15–30 minutes, then run `claim` once. Retrying in a row makes it longer. In the patient mode (`--retry-minutes`) the tool waits out short limits by itself.
- **"Could not reach the faucet"**: your internet connection dropped for a moment or the faucet did not answer; the claim was not sent and nothing was paid. In the patient mode the tool waits and goes on by itself; after a plain `claim`, run it again in a few minutes.
- **"Could not connect; trying again in … s"**: FLOP's public connection point drops connections now and then (often since 20 December); each try goes to the official endpoint and then the backups, and the tool tries again by itself for about 5 minutes, nothing to do.
- **"… did not answer; trying a backup endpoint" / "Connected through a backup RPC endpoint"**: the official connection point (wss://testnet.flop.network) did not answer; the tool connected to one of the community's open endpoints (PublicNode or RubyNodes) and checked that the chain is the FLOP Testnet. Transactions are signed on your computer and the endpoint only relays them; your key and password never leave your computer. To use only the official endpoint, add `--rpc wss://testnet.flop.network` to the end of the command.
- **"Could not connect to the FLOP network"**: the tool tried the official endpoint and the backups for about 5 minutes and none answered. Run the command again in a few minutes.
- **"No channel was opened: the RPC endpoint's view of the chain is behind right now …"**: the endpoint finalizes the latest blocks late (often on the official one on 21 December), and FLOP's SDK does not sign then. Nothing is sent and no fee is paid; the tool tries again after 30 s. Five in a row stop the run: run it again a few minutes later, or add the `--rpc …` the tool names to the end of the command.
- **How long a transaction lives when the network is slow** (0.1.29): at busy hours the chain takes a transaction in the last block or two of its lifetime (all 683 transactions we measured on 27 December). So the tool signs its channel transactions (opens, refunds) for 32 blocks; one gets into a block in about a minute. In earlier versions a multi-turn open lived 64 blocks (more than two minutes with 2-second blocks: longer than the 120 seconds FLOP's SDK waits), and a single-question open or a refund 512 blocks (about 17 minutes). To go back to the old lifetimes, put `KFA_TX_ERA=0` in front of the command (16 and 64 are taken too): `KFA_TX_ERA=0 node kfa.mjs spend …`.
- **"The channel transaction was not finalized within 120 s … Not given up: the chain is watched until the transaction's lifetime ends"** (`--turns`, 0.1.29): the network is busy and blocks are slow. FLOP's SDK waits 120 seconds for a transaction to be finalized and then gives up; the tool does not, and reads the finalized blocks up to the last one the transaction is valid in (a minute or two at most). Leave the window open. Then one of two things: **"The transaction was finalized; the session goes on"** (the channel is open and the session continues), or, if the transaction got into no block, the lines of the "not confirmed in time" entry below (nothing was paid then).
- **"The open transaction was sent, but … its outcome was not confirmed in time"** (`--turns`): the network is congested or finalizes blocks late; the miner was asked nothing and is not skipped for 6 hours. Rare since 0.1.29: the tool first watches the chain until the transaction's lifetime ends (the entry above), and this line appears only when the transaction got into no block in that time or the chain could not be read. Since 0.1.28 the tool finds out how it ended: if the chain does not show the channel it says "Waiting until the open transaction's lifetime is over" (a transaction that does not get into a block within its lifetime becomes invalid; about a minute in 0.1.29), then looks at the chain again. One of three results follows:
  - **"Settled: the open transaction did not get into a block … Nothing was paid"**: no channel opened and neither a fee nor a payment left the wallet; the tool tries the same session on the next miner.
  - **"The channel opened, but its confirmation came too late for the session to start"**: the channel is open and holds the payment; it is refunded when the window ends (`recover --send` or the next `spend`; when the refund costs more than it returns, once fees fall).
  - **"The channel open could not be confirmed … If the channel opened, the payment stays locked"**: the tool could not get a definite answer from the chain at that moment. The summary looks at the chain again; if the channel did open, the next `spend` or `recover` finds it.
- **"The channel could not open: its transaction did not get into a block in time, the network is congested … Nothing was paid"** (0.1.28): the short form of the above; FLOP's SDK itself established that the transaction never got into a block. Neither a fee nor a payment left the wallet.
- **"… FLOP is locked in … unfinished channel(s)"** (under the summary, 0.1.28): the payments in channels this run opened whose sessions did not finish. Not lost: once the window ends, `recover --send` or the next `spend` takes them back; while the refund's fee is above the amount, the tool waits for fees to fall. "Network fees" in the summary does not include this amount.
- **"The connection to the FLOP network dropped; waiting for it to come back"**: the connection dropped during a run; the tool waits up to 15 minutes by itself and goes on. While a channel waits for its refund it waits up to an hour and sends the refund itself once the network is back. If that runs out it says "No connection to the FLOP network for a long time" and stops: run the command again once the network is back, and `recover --wait` first for a half-done channel.
- **"(The connection to the FLOP network dropped; the tool reconnects by itself)"**: the connection dropped for a moment; the tool reconnects by itself. In older versions these were the scrolling "API-WS / RPC-CORE" lines (to see them, put `KFA_DEBUG=1` in front of the command). If the note keeps coming back and nothing moves, stop with Ctrl+C; a few minutes later `node kfa.mjs recover --keystore ~/Downloads/flop-wallet-XXXX.json --wait --lang en` finds the half-done channel and takes the money back if needed. No money is lost; every channel is written to the journal first.
- **"(FLOP's public connection point is very busy right now; the tool waits a little and asks again)"** (0.1.27): FLOP's public connection point turns some requests away when it gets too many ("RPC rate limit exceeded"). The tool waits and asks again; running sessions are not affected.
- **"(An unexpected error happened in the background; the tool goes on …)"**: a request whose answer nobody needed any more failed; running sessions are not affected. If you see it often, send us this line.
- **"… did not acknowledge the channel; it is skipped for 6 hours"**: the miner did not open the channel; the locked money is refunded at the deadline (by the tool or the SDK). Later runs skip this miner for 6 hours too.
- **"Wallet file not found"**: you may not have replaced `flop-wallet-XXXX.json` in the command with your own file name. Easiest: drag the file into the terminal window.
- **"This is not a FLOP wallet file"**: you most likely gave the backup file (`technocore-identity-….json`). Use the `flop-wallet-….json` file from **Download wallet file** in step 2 of DID Studio.
- **"Could not open the wallet"**: wrong password or a damaged file. Use your DID password.

## Rules and security

- Spending on your own miner does not count. Wallets under one person's control count as one participant; many wallets do not help.
- Fees do not count; what counts is a settled payment to a miner.
- FLOP never asks for a seed phrase, a deposit or a payment. Official links are only on flop.finance/official.
- Your key and password never leave your computer. The tool talks only to the FLOP RPC, FLOPScan, miner endpoints, the gateway model list, GitHub (the miner list operators shared, and a new-version check every 6 hours), for multi-turn sessions the community's miner directory hayesfloptribe.com (only miner addresses are read, nothing about you is sent; `--no-github` turns both off) and, for `claim`, the faucet.
- The code is open: you can read every line.

This guide and the tool are made by KriptoliaTR and are not affiliated with FLOP Labs. Not an airdrop guarantee: your spending decides your share.
