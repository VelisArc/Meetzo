# Billing fulfillment

Razorpay capture verification and webhook delivery share one fulfillment
transaction. The payment ledger, payment claim and profile entitlement update
commit together. A failed transaction leaves the payment eligible for retry.
Repeated captures do not add another term or consumable credit.

RevenueCat granting events likewise insert their event ledger and grant the
entitlement in one transaction. Store subscription expiry is preserved at the
later of the existing entitlement and the store expiry. Consumable events do
not change subscription expiry. Revocations commit the ledger and entitlement
change together. Cancellation preserves access until expiry.

Notification delivery is queued with the entitlement and retried by the worker.
An immediate delivery attempt and activity history run after the transaction.
Their failure does not roll back a successful purchase. Payment provider verification remains
at the webhook and checkout boundaries.

Run `npm --prefix meetzo-server run test:payment-fulfillment` for the local
rollback and replay check. Provider delivery and live checkout require configured
provider credentials and are outside this local check.

The staff Reliability console can inspect captured payments without claims,
claims without ledger entries and stale store claims. These findings require
provider and entitlement review. Historical discrepancies are never granted
automatically because a previous grant may have occurred without a ledger.
The administrator-only endpoint returns at most 100 rows per category.
# Subscription refund provenance

Each new subscription grant records its provider, payment ledger ID, expiry
and preceding active term in the same transaction as fulfillment. A refund
of the current grant restores the preceding term when that grant is still
captured. A refund of an older grant, an externally changed entitlement, or
a legacy term with unknown provenance requires review.

The billing reconciliation panel lists these cases. Administrators can check
the provider ledger and account state, use the existing entitlement controls
when appropriate, and record a review note. Marking a review complete does
not change access or issue a refund. Migration 0170 does not infer ownership
for historical subscriptions.
