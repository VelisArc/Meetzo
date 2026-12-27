# Private media lifecycle

Account erasure enumerates every owned upload namespace. It also removes
couple-memory and time-capsule objects whose shared database rows will be
deleted when either participant's account is erased. Storage failures stop
account erasure so the operation can be retried.

Replacing, removing or cancelling a sealed capsule photo records a
`media_delete` job in the same database batch as the reference change.
Profile voice introduction replacement and removal use the same queue and
compare the previous URL before updating the profile.
Profile photo saves enqueue old owned images for cleanup. The worker checks
all profile photo and verification references before removing an object.
Explicit photo deletion returns a conflict while a reference remains.

Verification uploads use a private `verification-selfies` namespace. The
authenticated retrieval route permits the owner or a moderator with
`users.moderate` permission. Responses use `private, no-store`. The public
photo routes reject private objects. Legacy owned verification images are
copied to private storage when an authorized reviewer accesses them. The
original remains if a profile still references it as a public photo. Older
external URLs cannot be migrated from local storage.
The ecosystem worker retries physical deletion with backoff and checks for a
remaining capsule reference before deleting. Operators can inspect and rerun
the `media_delete` worker through the ecosystem operations interface. Dead jobs
require investigation and replay after the storage problem is repaired.

The local bucket adapter treats an absent object as already deleted and
propagates other filesystem errors. Media upload and database commit span two
storage systems, so a crash during upload can still leave an unreferenced object.
Account erasure removes such objects in the owner's namespace.

The media deletion worker also reconciles verification uploads in pages of
100. It waits at least 48 hours before queuing an unreferenced object, checks
the profile again before deletion, and persists its cursor and lease in the
database. A completed scan repeats daily. A partial scan resumes after five
minutes. Reconciliation failures mark the worker degraded while existing
deletion jobs continue to run.
Active legal holds preserve verification media and defer its deletion until
the hold is released.

The local storage adapter writes access metadata before publishing an object.
Metadata read errors propagate, and public media routes reject private
namespaces directly. Prefix listings skip unrelated directories and propagate
storage errors so erasure can retry. Run `npm run test:storage-lifecycle` to
check these behaviors against a temporary local bucket.
