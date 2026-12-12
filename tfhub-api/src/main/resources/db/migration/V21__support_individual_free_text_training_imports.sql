ALTER TABLE training_imports
    ALTER COLUMN training_group_id DROP NOT NULL,
    ADD COLUMN athlete_id BIGINT,
    ADD CONSTRAINT fk_training_imports_athlete
        FOREIGN KEY (athlete_id) REFERENCES athletes (id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    ADD CONSTRAINT ck_training_imports_assignment
        CHECK (
            (training_group_id IS NOT NULL AND athlete_id IS NULL)
            OR (training_type = 'FREE_TEXT' AND training_group_id IS NULL AND athlete_id IS NOT NULL)
        );

CREATE INDEX idx_training_imports_athlete ON training_imports (athlete_id);
