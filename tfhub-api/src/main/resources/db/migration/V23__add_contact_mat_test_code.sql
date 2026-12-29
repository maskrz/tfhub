ALTER TABLE tests ADD COLUMN contact_mat_code VARCHAR(4);
ALTER TABLE tests ADD CONSTRAINT chk_tests_contact_mat_code
    CHECK (contact_mat_code IS NULL OR contact_mat_code IN ('CMJ', 'DJ', 'POGO'));
CREATE UNIQUE INDEX uq_tests_contact_mat_code ON tests (contact_mat_code);
