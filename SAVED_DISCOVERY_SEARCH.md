# Saved discovery searches

Web advanced search and the Android discovery sheet share the authenticated
`/api/search/filters` collection. Searches are named, limited to 20 per account,
and updated by name. Deletion uses the stable search ID.

Android stores its complete discovery state in `androidDiscovery` and also
provides common web fields such as age, gender, location, distance, interests,
height, verification, recent activity, countries, and preference tags. Both
clients can edit preference groups. Android identifies web searches containing
unsupported criteria instead of applying an incomplete filter set. Such
searches can still be deleted from either client.

Selecting an Android saved search loads it into the discovery sheet for review.
The member must press Apply to update the discovery deck. Saving captures the
current sheet values, including changes that have not yet been applied.

Advanced search supports newest, distance, recent activity, and popularity
ordering. Distance searches and discovery apply the great-circle radius before
pagination or ranking. Members who share only their country or hide their
location are excluded from precise distance results. Country filtering remains
available for members who share their country.

Run `npm --prefix meetzo-server run test:saved-discovery-search` for the
server ownership, capacity, and upsert checks. The Android codec tests cover
native round trips and supported web filters.
