# DataShadow

**A zero-trust privacy layer for web apps.** Your data is stored and processed in the browser. Only the minimum answer leaves, and you can verify exactly what the server received.

- Live demo: https://datashadow-snh26.vercel.app/
- Track: Web Development, problem SNH-WD-03 (Zero-Trust Personal Data Architecture)
- Demo video: add link here
- Participant: Ayushi (individual entry)

## The problem
Most web apps send a user's whole profile to the server because that is how they were built. A loan app only needs an income band and a ratio to pre-check eligibility, yet it usually uploads name, phone, PAN, city and exact figures. Anything the server holds can be leaked, breached or misused.

## Who it is for
- **Web developers and small teams** who want privacy by default without writing custom filtering for every form.
- **End users** of loan, health, banking and shopping apps, whose personal details stay on their own device.
- **Companies**, who store less personal data and so carry less breach and compliance risk.

## What it does
1. **Classifies** every field (PII / sensitive / derived / aggregated / public). Declared classes are combined with value scanning, so a phone number typed into a "notes" field is escalated automatically.
2. **Decides** where each task runs. Anything needing restricted data stays local. A task goes remote only if every field in its payload is permitted by policy.
3. **Minimizes** before sending: exact income becomes a band, a date of birth becomes a 10-year age band, transactions become category totals.
4. **Guards** the actual outgoing payload (allowlist, policy, content scan), so a buggy `minimize()` cannot leak.
5. **Request guard**: wraps `fetch`, `XMLHttpRequest` and `sendBeacon` for the whole page and checks every request for the user's own values, even from code that ignores the SDK.
6. **Local vault**: records live in the browser's IndexedDB and survive a refresh with zero network requests.
7. **Offline**: remote work is queued as the already-minimized payload and sent on reconnect. Raw data is never queued.
8. **Proof**: the server reports back exactly what it received, shown field by field next to what the user typed.

## Try it in 2 minutes
1. Open the **Loan form**. It starts blank. Type your own details, load a file with **Fill from a file**, or press **Try sample data**.
2. Press **Submit**. The table shows what you typed on the left and what the lender received on the right.
3. Refresh the page. Your data is still there (restored from IndexedDB, 0 requests).
4. Click **Compare with a normal app**. The server receives everything and the network monitor shows LEAKED.
5. Click **Run a rogue analytics script**. The request guard blocks it before it leaves the page.
6. Click **Go offline**, submit, then reconnect. The minimized payload is sent on reconnect.
7. Open DevTools, Network tab, filter Fetch/XHR. Only the allowed requests appear, and the response lists what the server received.

The **Banking** (CSV upload), **Healthcare** and **E-commerce** tabs run the same SDK with only a different configuration.

## Architecture
```
Browser
  Form / CSV  ->  Local vault (IndexedDB)
        |
  DataShadow SDK:  classifier -> policy -> router -> minimize -> guard
        |                                                         |
  Request guard (fetch / XHR / beacon, page-wide)  ------------>  Server (/api/*)
        |                                              validates allowlist, never logs bodies,
  Network monitor + decision log (names and redacted previews only)   reports what it received
```
- `packages/sdk`: classifier, policy engine, execution router, transmission guard, offline queue, request guard, privacy-safe logger.
- `apps/playground`: the demo app, four scenarios, local vault, network monitor.
- `apps/playground/api`: serverless endpoints. Each holds data the browser lacks (lender policy, peer averages, reference ranges, catalog), which is why those tasks run remotely. They reject any unexpected field.

## Tests
```
npx tsx packages/sdk/test/milestone.test.ts   # 9 tests: classification, escalation, guard, offline queue, logs
npx tsx packages/sdk/test/firewall.test.mts   # 16 tests: request guard, redaction, Request/Blob/file/header bodies
npx tsx packages/sdk/test/xhr.test.mts        # 3 tests: XHR bodies and headers
npx tsx apps/playground/test/scenarios.test.mts  # 13 tests: all four scenarios end to end against the real handlers
```
Testing found and fixed three real leaks: PII used as a JSON key, reformatted phone numbers appearing in logs, and a blocked XHR that never reported failure.

## Honest limitations
- The request guard protects in-page JavaScript traffic. It cannot see browser extensions, image or form navigations, or WebSockets, and it is not a replacement for a network firewall.
- Detection is rule-based (patterns plus the user's own values), not ML. It can miss unusual formats.
- IndexedDB is persistence, not encryption. Any script on the same origin could read it. DataShadow controls what leaves the device, not the device itself.
- Binned and aggregated data can still be re-identifying in small populations. Group-size thresholds and differential privacy are future work.
- Demo servers are stateless and store nothing. The healthcare and loan outputs are indicative demos, not advice.

## Tech and disclosure
React, TypeScript, Vite, Tailwind CSS, Vercel (hosting and serverless functions). No external APIs, no analytics, no web fonts, no LLM at runtime. The project was built with AI-assisted development (Claude, by Anthropic) for code and design help; I reviewed and tested the code and can explain every module. All demo data is synthetic. No credentials, API keys or environment files are used or stored in this repository.

## Run locally
```
cd apps/playground
npm install
npm run dev
```
