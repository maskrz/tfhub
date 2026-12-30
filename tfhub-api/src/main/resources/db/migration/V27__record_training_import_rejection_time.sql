ALTER TABLE training_imports ADD COLUMN rejected_at TIMESTAMPTZ;

-- The real rejection time is unknown, so the retention period of old imports starts now.
UPDATE training_imports SET rejected_at = CURRENT_TIMESTAMP WHERE status = 'REJECTED';

ALTER TABLE training_imports
    ADD CONSTRAINT ck_training_imports_rejected_at
        CHECK ((status = 'REJECTED') = (rejected_at IS NOT NULL));
