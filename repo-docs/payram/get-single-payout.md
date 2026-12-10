# GET Single Payout

In this section, you’ll learn how to retrieve a single payout from your PayRam server, including its details and current status.

<figure><img src="https://3861722996-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2Fwm1DIvbGMREWT1TdLPtz%2Fuploads%2FVB9XHt1vRKLLTG29OIOS%2Fpayram-get-single-payouts.png?alt=media&amp;token=0bab443a-ad4f-4932-95a5-5c006f4aa11c" alt=""><figcaption></figcaption></figure>

Read one payout of your project by id — an API payout or a [dashboard payout](/api-integration/payouts-apis/overview.md#two-kinds-of-merchant-payout). Use it to poll status or to reconcile after a missed webhook.

***

### Endpoint

```
GET {BASE_URL}/api/v1/withdrawal/{id}/merchant
```

| Item      | Value                                                                                                                            |
| --------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `id`      | The payout id returned by [Create Payouts](/api-integration/payouts-apis/create-payouts.md) or sent in a webhook as `payout_id`. |
| `API-Key` | Header — your project API key.                                                                                                   |

Send **no query parameters**. Filters are applied on top of the id and can turn a real payout into a `404`.

### Example request

```bash
curl --location --request GET \
  '${BASE_URL}/api/v1/withdrawal/120/merchant' \
  --header 'API-Key: <API_KEY>'
```

### Example response

`200 OK` — one payout object:

```json
{
  "id": 120,
  "createdAt": "2026-06-19T13:14:41.806Z",
  "updatedAt": "2026-06-19T13:18:02.114Z",
  "blockchainCode": "ETH",
  "currencyCode": "USDC",
  "currencyType": "token",
  "amount": "100",
  "priceInUSD": "1",
  "amountInUSD": "100",
  "fee": "0.000412",
  "fromAddress": "0x21d4cF2E…EA8d45",
  "toAddress": "0x9F8E7D6C…65432",
  "tokenAddress": "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
  "recipientEmail": "test@test.com",
  "txHash": "0xabc123…def456",
  "status": "sent",
  "type": "payout_merchant",
  "attributes": null,
  "webhookStatus": "received",
  "createdBy": "user",
  "externalPlatform": { "…": "…" }
}
```

Fields are described in [GET All Payouts](/api-integration/payouts-apis/get-all-payouts.md#response-fields); statuses in [Status lifecycle](/api-integration/payouts-apis/overview.md#status-lifecycle). The nested `externalPlatform` object is your project and safe to ignore. (Before PayRam Core v3.9.0 a nested internal `member` object was also returned; it no longer is.)

### Polling

Poll every few seconds after creating a payout, then back off. **Stop at `sent`** (success) or at `failed`, `rejected` or `cancelled`. Do not wait for `processed`. A `pending-approval` payout stays there until an admin acts on it — see [Approving Held Payouts](/api-integration/payouts-apis/approving-held-payouts.md). [Webhooks](/api-integration/payouts-apis/payout-webhooks.md) avoid polling altogether.

### Errors

| HTTP  | When                                                                      |
| ----- | ------------------------------------------------------------------------- |
| `400` | `id` is not a number (`BAD_REQUEST`).                                     |
| `401` | Missing or invalid `API-Key`, or not a project key (`UNAUTHORIZED`).      |
| `403` | The key lacks payout read permission (`INSUFFICIENT_PERMISSIONS`).        |
| `404` | No payout with that id in your project. Body: `{"message": "not found"}`. |
