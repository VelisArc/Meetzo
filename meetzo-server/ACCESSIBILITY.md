# Accessibility preferences

The web runtime and Android settings use `/api/accessibility/preferences` as
the account preference store. Updates accept the existing snake-case fields
and supported client aliases. Boolean, numeric and enumerated settings are
validated before writing. Font scale accepts values from 0.75 through 2.5.
Presets are applied as partial updates, preserving unrelated choices.

Android applies the last confirmed contrast, motion and text-size settings
for the signed-in account immediately, then refreshes them from the server.
The text-size control preserves the full scale selected on web. Android
multiplies the account scale by the device font scale.

The accessibility preference endpoint is distinct from the legacy
`/api/accessibility/profile` API. New clients should use the preferences
endpoint. Platform support for the remaining preference fields varies.
