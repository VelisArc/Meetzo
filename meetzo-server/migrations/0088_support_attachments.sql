-- Store optional uploaded screenshot/photo URLs on support ticket messages.
ALTER TABLE support_ticket_messages ADD COLUMN attachments_json TEXT NOT NULL DEFAULT '[]';
