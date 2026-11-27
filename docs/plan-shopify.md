# Plan: tooltips.help for Shopify

Status: not started. Written 2026-11-27.

## Why a flavor at all

The tooltips already work on Shopify with one script tag, and the help center is always live on
the Worker's address. What Shopify blocks is the vanity URL: its storefront hostnames cannot be
proxied by anyone else, so the "folder on the main domain" route is impossible. A subdomain works
only when the shop's DNS is on Cloudflare (DNS-only records for the shop, the help subdomain
attached to the Worker).

Shopify has its own primitives for exactly these jobs, and using them gives a merchant a
no-DNS, no-theme-edit install.

## Shape: a thin Shopify app in front of the same Worker

1. **App embed block** (theme app extension). The merchant toggles it on in the theme editor. It
   adds the script tag and wires the client's hooks from Liquid:
   `knownCustomer` from `customer`, `cartState` from `cart.item_count`. No ScriptTag API (legacy).
2. **App proxy** at `/apps/help` (merchant-changeable). Shopify forwards requests to the Worker
   with a signed query string; the Worker verifies the HMAC, serves the help center, glossary and
   the agent files under that prefix, and answers with `Content-Type: application/liquid` so
   Shopify wraps the page in the store's theme. Search keeps calling the Worker directly (CORS
   already open). `basePath` for help and glossary becomes `/apps/help` and `/apps/help/glossary`.
3. **Redirects** for `/llms.txt` and `/llms-full.txt` to the proxied paths, created by the app via
   the Admin API `UrlRedirect` mutation. Shopify serves arbitrary root files from nowhere else.
4. **Shopify crawl source** (optional, strong). Products, collections, pages, blog articles and
   shop policies through the Admin GraphQL API instead of HTML fetches. Cleaner text, policy
   wording included, works on password-protected and pre-launch stores. Config:
   `site.source: "shopify"`.

## Worker changes

- OAuth install flow (`/shopify/auth`, `/shopify/callback`), offline token stored in KV per shop.
- App proxy signature check middleware on the proxied prefix.
- A `liquid` rendering mode in `render.ts`: same body, no `<html>` shell, theme does the rest.
- `crawl.ts`: a `shopify` provider yielding the same `CrawledPage` shape.
- Install page: a Shopify section showing the embed toggle deep link
  (`/admin/themes/current/editor?context=apps&activateAppId=...`) and the proxy URL.

## What does not change

Pipeline, review deck, publish, bundle, client, search, personalization, Analytics.

## Effort

- Custom app for one store (no App Store review): a few days.
- Public app: same code plus Shopify's app review and billing API; weeks of process.

## Open questions

- Does `application/liquid` wrapping keep the page's own stylesheet links? (Yes for `<link>` in the
  body in practice; verify on a dev store.)
- Rate limits on the Admin API for the crawl source on large catalogs; paginate by 250.
- App proxy caches nothing; the Worker's own cache headers still apply to the merchant's visitors.

## Order

1. Dev store, custom app, embed block only (tooltips on a Shopify theme in an hour).
2. App proxy with Liquid wrapping for the help center.
3. Redirects for the agent files.
4. Shopify crawl source.
