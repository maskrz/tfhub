-- Why a registered participant with accepted attempts has no test result after the session ended.
ALTER TABLE testing_participations
    ADD COLUMN result_omitted_reason VARCHAR(16),
    ADD CONSTRAINT chk_testing_result_omitted CHECK (
        result_omitted_reason IS NULL
        OR (result_omitted_reason IN ('NOT_TRAINED', 'INACTIVE')
            AND athlete_id IS NOT NULL AND final_value IS NOT NULL AND result_id IS NULL)
    );
