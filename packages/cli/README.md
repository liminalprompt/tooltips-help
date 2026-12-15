# tooltips-help

The command-line tool for [tooltips.help](https://tooltips.help). It crawls a website, generates a glossary and FAQs with Workers AI, opens a local review deck where you keep or skip each item, and deploys a Worker to your own Cloudflare account that serves the result as tooltips, glossary pages and a help center. Only items you keep in review are published.

Requires Node 18 or newer.

```bash
npm i -g tooltips-help
export CLOUDFLARE_API_TOKEN=...        # Workers AI, Workers KV, Workers Scripts, AI Search: edit; AI Search: run; Account Analytics: read
tooltips-help init https://example.com
# fill in cloudflare.accountId in tooltips-help.config.json
tooltips-help crawl
tooltips-help generate                 # add --quality for the paid copywriting model
tooltips-help review                   # opens http://localhost:4848
tooltips-help build
tooltips-help deploy
```

Run it from a folder of its own; it keeps its working state in `.tooltips-help/` and writes `dist/`.

Status: early preview. The crawl and the glossary have been run against a live site and work; the tooltips are built but not yet fully tested on a live site. See the project README for known gaps.

Source and docs: https://github.com/liminalprompt/tooltips-help

License: Apache-2.0
