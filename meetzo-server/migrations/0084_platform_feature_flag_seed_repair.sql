-- Repair platform feature-flag seeds that were skipped by migration 0039 on
-- schemas requiring `name`, while supporting the legacy schema without it.
-- Both migration runners call the shared schema-aware seed helper.

