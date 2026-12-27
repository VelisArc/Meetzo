# Privacy request operations

Members can submit access and portability requests in the web privacy center
or Android data export screen. Staff review requests in the governance console.
Assigning or escalating a request does not verify identity. Staff must explicitly
mark a request verified after checking the requester. The action records an
admin override in the verification method and the compliance audit log.

Verified, in-progress and completed access or portability requests can be
downloaded by their owner through
`GET /api/privacy/dsar/:id/download`. The endpoint streams a fresh export and
records its size and completion after the stream finishes. It does not create a
public file. JSON and CSV are supported.

An optional `scope.categories` array on submission selects names from the
account export collections, including `profile`. Unknown scope keys or names
are rejected. Older requests with unsupported formats or scopes require staff
review. The default scope includes all export collections. Authenticated clients
can retrieve the available names from `GET /api/privacy/export-categories`.

SLA escalation preserves the verification method. A request without a
verification method cannot move to processing or completion.
An expired or invalid verification also prevents downloads and processing.
Staff can explicitly verify the requester again to replace an expired method
with an audited admin override.
