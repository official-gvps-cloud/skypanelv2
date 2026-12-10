# Approving Held Payouts

<figure><img src="https://3861722996-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2Fwm1DIvbGMREWT1TdLPtz%2Fuploads%2Fuxr7rUZySL3kig3L72mU%2Fpayram-payout-approving.png?alt=media&amp;token=1dba0c21-4b3c-4687-a6ac-95504a548d6f" alt=""><figcaption></figcaption></figure>

A payout in `pending-approval` is approved or rejected in the **PayRam dashboard** (**Withdraw → Payouts**), not through the API.

| Action  | What happens                                                                                                                                                                                                                                                                                                                                     |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Approve | A 6-digit code, valid for 10 minutes, is emailed to the approving admin’s own address. The payout shows `pending-otp-verification` until the code is entered. **The approval takes effect only when the code is entered**: the payout then moves to `pending`, `payout.approved` is sent (PayRam Core v3.9.0 and later), and the payout is sent. |
| Reject  | The payout becomes `rejected` (final).                                                                                                                                                                                                                                                                                                           |

Who can approve a held payout (PayRam Core v3.9.0 and later):

* **Root and Admin** — any payout, including one they created.
* **Project Admin** — payouts of the projects they administer, including one they created.
* **Nobody else** — creating a payout never lets you approve it. Other members get an “insufficient permissions” error, and the payout stays awaiting approval.

Approving or rejecting a payout that is no longer awaiting approval (already queued, being sent, sent, rejected or cancelled) is refused with `409 PAYOUT_NOT_AWAITING_APPROVAL` and changes nothing. A wrong, expired or already-used code is refused with `400 INVALID_OTP`; the payout keeps waiting for the right code (PayRam Core v3.9.0 and later).

Track the result through [webhooks](/api-integration/payouts-apis/payout-webhooks.md) or [GET Single Payout](/api-integration/payouts-apis/get-single-payout.md).
