# Frontier News Widget: AI & Quantum Computing
Starter kit for insomniaatthefrontier.ai.

## Layout
- `backend-node/fetch-news.mjs`: calls the Perplexity Sonar API (`search_recency_filter: "day"`, optional `search_domain_filter`, JSON-schema output) and writes `data/news.json`
- `backend-node/server.mjs`: optional CORS JSON server that refreshes every 24h
- `backend-python/fetch_news.py`: same fetcher in Python
- `widget/news-widget.js`: embeddable widget with tabs (All/AI/Quantum), auto-refresh, responsive layout, dark theme, and HTML escaping
- `widget/demo.html`: local demo
- `.github-workflow-daily.yml`: free daily cron through GitHub Actions + Pages

## Quick start
    export PERPLEXITY_API_KEY=pplx-...
    cd backend-node && node fetch-news.mjs      # or: cd backend-python && python fetch_news.py
    cd .. && npx serve .                        # open /widget/demo.html

## Hosting (ChatGPT-built sites cannot run backend code)
Keep the API key off your site. Recommended setup:
1. Push this kit to a public GitHub repo. Add the `PERPLEXITY_API_KEY` secret, enable Pages, and move the workflow into `.github/workflows/`.
2. Your JSON is now at `https://<user>.github.io/<repo>/data/news.json` and the script at `.../widget/news-widget.js`. Both refresh daily.
3. In your site builder, add a custom HTML / embed block:

    <div id="frontier-news" data-src="https://<user>.github.io/<repo>/data/news.json" data-refresh="15"></div>
    <script src="https://<user>.github.io/<repo>/widget/news-widget.js" defer></script>

If the builder blocks scripts, host `demo.html` on Pages (point `data-src` at the JSON) and embed it with an `<iframe>`.
Alternatives: run `server.mjs` on Render, Fly, or AWS Lambda, or schedule a Lambda that writes to S3 behind CloudFront.

## Customize
- Add categories to `CATEGORIES` in either script; tabs are created automatically.
- Theme: edit the CSS variables `--bg --fg --acc --card` in the widget.
- Cost: 2 Sonar calls per day.

## Frontier Research Inbox deposit
After each successful `daily-news` run, `.github/workflows/inbox-deposit.yml` runs `backend-node/deposit-inbox.mjs`, which sends the fresh `data/news.json` and `data/signals-candidates.json` to the Frontier Research Inbox (the upload-only drop box the site-building agent reads). Titles start with `Frontier News · YYYY-MM-DD ·` and `Weak-Signal Radar · YYYY-MM-DD ·`; both are unreviewed bot output. The reviewed radar (`data/signals.json`) is not sent.
- Needs the repo secret `FRONTIER_INBOX_KEY`. The code is read from the environment only; never commit it.
- A snapshot older than six hours is skipped, so a failed collection is not deposited twice. To resend, run the `inbox-deposit` workflow manually with `force` ticked.
- The deposit runs as its own workflow, so a failed send cannot block the feed. Receipt numbers are printed in the workflow log.

## Candidate review ledger (proposal)
See [LEDGER.md](LEDGER.md) for the reconstructed persistent Weak-Signal Radar history, evidence/review semantics, test commands and approval-gated rollout. The original news and candidate interfaces and inbox deposit are retained.
