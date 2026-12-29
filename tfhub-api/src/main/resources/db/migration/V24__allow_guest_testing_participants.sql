ALTER TABLE testing_participations ALTER COLUMN athlete_id DROP NOT NULL;
ALTER TABLE testing_participations
    ADD CONSTRAINT chk_testing_guest_result CHECK (athlete_id IS NOT NULL OR result_id IS NULL);
