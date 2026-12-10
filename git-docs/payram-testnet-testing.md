# PayRam Testnet Testing

How to exercise the full wallet top-up flow (checkout → deposit → webhook →
wallet credit → receipt invoice → receipt email) with **zero real money**.

Vendor docs: <https://docs.payram.com> (mirror of `repo-docs/payram/`), faucet
<https://faucet.payram.com>.

## TL;DR

- PayRam testnet is a **separate instance**, not a toggle on the production one.
  Install it on its own box with `BLOCKCHAIN_NETWORK_TYPE="testnet"` (via the
  setup script's `--testnet` flag or the manual docker command in PayRam's
  Advanced Setup).
- The EVM test chain is **Sepolia**. PayRam also seeds a free public Bitcoin
  testnet node. Polygon/Tron testnet equivalents are not documented.
- **Cards cannot be tested on testnet** — the on-ramp providers will not
  complete testnet purchases (the checkout shows a testnet warning on the card
  section). Card testing = one small live transaction on mainnet, or PayRam's
  free on-ramp demo call.
- Card purchases enforce a **$12 provider minimum**; our `PAYRAM_MIN_TOPUP_USD`
  default ($20) clears it.

## 1. Stand up a testnet PayRam instance

```bash
bash <(curl -fsSL https://payram.com/setup_payram.sh) --testnet
```

Under the hood this runs the docker container with
`BLOCKCHAIN_NETWORK_TYPE="testnet"`, `SERVER="DEVELOPMENT"`, a built-in Postgres
and no SSL. Both mainnet and testnet containers bind port 80 and PayRam warns
against changing port mappings — **run it on a separate box** (a disposable
Linode Nanode is enough), never on the `payram.gvps.cloud` production host.

Generate a **fresh AES key and a fresh project API key** for the testnet
instance. PayRam's docs explicitly warn never to reuse keys between testnet and
mainnet.

## 2. Fund MetaMask with Sepolia ETH

Add the Sepolia network to MetaMask:

| Field | Value |
| --- | --- |
| Network name | Sepolia |
| RPC URL | `https://rpc.sepolia.org` (or `https://ethereum-sepolia-rpc.publicnode.com`) |
| Chain ID | `11155111` |
| Symbol | `ETH` |
| Explorer | `https://sepolia.etherscan.io` |

Get test ETH from a faucet:

- **PayRam's faucet** (<https://faucet.payram.com>) — 0.05 Sepolia ETH per
  claim. Tweet-gated (the tweet URL is the claim ticket), 3 claims/day per
  wallet, 5-minute cooldown, and the claiming wallet must already hold
  ≥ 0.0025 ETH on mainnet (anti-abuse).
- Alternatives without the tweet/mainnet requirements: Google Cloud Faucet,
  Alchemy, or Infura Sepolia faucets.

A $10 test top-up only needs "$10 worth" of test ETH — PayRam still prices via
live USD tickers — so a single 0.05 ETH claim is plenty. For a USDC test,
Circle's faucet mints USDC on Sepolia; verify the token contract the checkout
displays matches what the faucet issued before sending.

## 3. Point SkyPanel at the testnet instance

In your local `.env`:

```bash
PAYRAM_BASE_URL=https://<testnet-instance-url>
PAYRAM_API_KEY=<testnet-project-api-key>
STARTUP_SIDE_EFFECTS_ENABLED=false   # repo convention for local dev
```

Both vars must target the **same testnet project**: the API key also keys the
webhook HMAC (`X-Payram-Signature`), so create/status/poll/webhook stay
consistent. The `https://`-only validation on `PAYRAM_BASE_URL` fires only in
production, so an `http://<ip>` testnet instance is fine for local dev.

Webhook reachability: PayRam must POST `https://<your-panel>/api/payments/payram/webhook`,
so a localhost dev server needs a tunnel (cloudflared/ngrok) or use a staging
deployment. Register the webhook URL in the PayRam dashboard
(Settings → Webhook) and mark it active.

## 4. Run the flow and what to expect

1. Billing → Add funds → pick/create an amount ≥ `PAYRAM_MIN_TOPUP_USD`.
2. Continue to checkout → the PayRam hosted page opens; choose ETH on Sepolia.
3. Send test ETH from MetaMask to the displayed deposit address.
4. Confirmations accrue (visible in the dialog via intent polling).
5. On `FILLED`: PayRam webhook → `applyPaymentStatus` credits the wallet at the
   actual received USD, creates the `payment_transactions` row, auto-creates the
   paid `INV-TXN-…` receipt invoice, and sends the `payment_received` email.
6. Wallet Transactions tab shows the credit; the row's Invoice button reflects
   the auto-created receipt (idempotent — clicking it again returns the
   existing one).

Status semantics (`GET /api/v1/payment/reference/{id}` → `paymentState`):
`OPEN` → `PARTIALLY_FILLED` (progress) → `FILLED` / `OVER_FILLED`;
`CANCELLED` when the link expires (partial funds on expiry are still credited).

## 5. Other testing levers

- **Checkout test mode** (PayRam Core ≥ 3.6.1): appending `&test=true` to any
  checkout URL forces test mode (it is automatic on testnet installs). Useful
  for checkout-UI testing without a testnet instance; verify what it simulates
  on your PayRam version before relying on it.
- **Reconciliation**: `GET /api/payments/payram/intents/latest` and
  `…/intents/:referenceId/status` also reconcile stale intents server-side —
  polling is UX-only, the signed webhook is the source of truth.
- **Limits**: `PAYRAM_MIN_TOPUP_USD` (default 20), `PAYRAM_MAX_TOPUP_USD`
  (default 500), `PAYRAM_FIRST_TOPUP_MAX_USD` (default 250 — first top-up per
  org is capped until one payment clears; 0 disables). Server messages derive
  from config automatically.

## 6. Cards (fiat on-ramp) — mainnet only

Enable on the **production** PayRam instance (Core ≥ 3.4.0, run the update
script first): Dashboard → Settings → Payment Channels → **Activate** beside
Cards. The Card option then appears automatically on every hosted checkout
(toggle per project under Settings → Account → Project → Payment Options).
No SkyPanel code changes are required — a card-settled payment produces the
same `FILLED` webhook with `filled_amount_in_usd`.

Facts that matter to us: merchants need no KYC; customers do a one-time basic
KYC with the provider; PayRam adds no markup (provider fees apply); card
purchases have a $12 minimum; settlement arrives as USDC/ETH on Base (PayRam
Wallet rail), Ethereum (Changelly), or Ethereum/Base/Polygon (Wert) — all
networks our webhook already handles.
