# Editing Payout Limits

<figure><img src="https://3861722996-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2Fwm1DIvbGMREWT1TdLPtz%2Fuploads%2FOWai7VNaCT4UnssyLPYE%2Fpayram-payout-editing.png?alt=media&amp;token=c3c6119d-99af-4f77-a15b-0763e79715c4" alt=""><figcaption></figcaption></figure>

***

Payout limits decide whether a new payout is sent, held for approval, or rejected (see [Limits and approval](/api-integration/payouts-apis/create-payouts.md#limits-and-approval)). Set them per project in the dashboard: **Settings → Projects → your project → Payout Limits**. All amounts are in **USD** and are set per project. The daily and hourly totals count what one account has paid out in the project: the API key's account for API payouts, the signed-in user for dashboard payouts.

| Setting               | Effect                                                                               | `0` means             |
| --------------------- | ------------------------------------------------------------------------------------ | --------------------- |
| Auto-approve (on/off) | Off holds every payout for approval.                                                 | —                     |
| Auto-approve amount   | Payouts above it are held for approval.                                              | Every payout is held. |
| Daily limit           | A payout that would take that account’s total for the last 24 hours over it is held. | No limit.             |
| Hourly limit          | Same, for the last 60 minutes.                                                       | No limit.             |
| Minimum amount        | Payouts below it are rejected.                                                       | No minimum.           |

A blank field inherits the installation default. To clear every override, use **Reset**. Changes apply to payouts created afterwards.

The dashboard uses `GET` / `PUT` / `DELETE /api/v1/project/{projectId}/payout-config`; it accepts dashboard logins only (not API keys). A `PUT` with every field empty is rejected — use `DELETE` (Reset) instead. A negative amount or limit is refused with `400 PROJECT_PAYOUT_CONFIG_INVALID_VALUE`, and nothing is saved.
