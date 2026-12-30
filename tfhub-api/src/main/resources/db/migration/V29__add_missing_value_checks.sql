-- Stops if a table contains any other value; correct such rows before deploying.
ALTER TABLE athletes
    ADD CONSTRAINT ck_athletes_gender CHECK (gender IN ('MALE', 'FEMALE'));

ALTER TABLE tests
    ADD CONSTRAINT ck_tests_category CHECK (category IN ('TIME', 'DISTANCE', 'SPEED'));

ALTER TABLE test_results
    ADD CONSTRAINT ck_test_results_type CHECK (type IN ('TRAINING', 'COMPETITION'));
