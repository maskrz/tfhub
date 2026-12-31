-- Trainers who train every group of a session can run it. Existing sessions have no group and stay with their owner.
CREATE TABLE testing_session_groups (
    session_id BIGINT NOT NULL REFERENCES testing_sessions(id) ON DELETE CASCADE,
    training_group_id BIGINT NOT NULL REFERENCES training_groups(id) ON DELETE RESTRICT,
    PRIMARY KEY (session_id, training_group_id)
);
CREATE INDEX idx_testing_session_groups_group ON testing_session_groups(training_group_id);
