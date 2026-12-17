# 02 — Create a Cloudflare account

## Goal

Create a free Cloudflare account to host the Worker and the D1 database. This guide is only for a **new infrastructure**. A new device that connects to an existing instance can skip it.

## Prerequisites

- Valid email address.
- Up-to-date browser.

## Steps

1. Open <https://dash.cloudflare.com/sign-up>.
2. Sign up with email and password; confirm the verification email.
3. Sign in to the Cloudflare dashboard.
4. Check that the account is on the **Free** plan (Workers and D1 do not need a credit card on the free plan).
5. Do not create paid domains or services. BuffyMind does not need them.

## Commands

No commands. Use the browser.

## Expected result

- The Cloudflare dashboard shows the active account.
- **Workers & Pages** and **Storage & Databases → D1** are available.

## Common errors

- Verification email missing: check spam or use another email provider.
- Account locked before verification: complete email verification first.

## Rollback

Do not delete the account if it holds the BuffyMind instance. To remove only the resources, see guide 18.
