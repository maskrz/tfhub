CREATE TABLE user_roles (
    user_id BIGINT NOT NULL,
    role VARCHAR(20) NOT NULL,
    CONSTRAINT pk_user_roles PRIMARY KEY (user_id, role),
    CONSTRAINT fk_user_roles_user
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT chk_user_roles_role CHECK (role IN ('ADMIN', 'COACH', 'ATHLETE'))
);

CREATE INDEX idx_user_roles_role ON user_roles (role, user_id);

INSERT INTO user_roles (user_id, role)
SELECT id, role FROM users;

-- Administrators used to have every trainer function, so they keep the trainer role.
INSERT INTO user_roles (user_id, role)
SELECT id, 'COACH' FROM users WHERE role = 'ADMIN';

ALTER TABLE users
    DROP COLUMN role,
    ADD COLUMN first_name VARCHAR(100),
    ADD COLUMN last_name VARCHAR(100);

ALTER TABLE training_groups ADD COLUMN main_trainer_id BIGINT;

-- The first active administrator takes over groups that have no active trainer.
INSERT INTO user_training_group (user_id, training_group_id)
SELECT administrator.id, g.id
FROM training_groups g
CROSS JOIN (
    SELECT MIN(u.id) AS id
    FROM users u
    JOIN user_roles r ON r.user_id = u.id AND r.role = 'ADMIN'
    WHERE u.active
) administrator
WHERE administrator.id IS NOT NULL
  AND NOT EXISTS (
      SELECT 1
      FROM user_training_group ug
      JOIN users u ON u.id = ug.user_id AND u.active
      JOIN user_roles r ON r.user_id = u.id AND r.role = 'COACH'
      WHERE ug.training_group_id = g.id
  )
ON CONFLICT DO NOTHING;

UPDATE training_groups g
SET main_trainer_id = (
    SELECT MIN(ug.user_id)
    FROM user_training_group ug
    JOIN users u ON u.id = ug.user_id AND u.active
    JOIN user_roles r ON r.user_id = u.id AND r.role = 'COACH'
    WHERE ug.training_group_id = g.id
);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM training_groups WHERE main_trainer_id IS NULL) THEN
        RAISE EXCEPTION 'Every training group needs an active trainer or an active administrator';
    END IF;
END $$;

-- The main trainer must be one of the group's trainers. The check is deferred because
-- a new group and its trainer assignments reference each other.
ALTER TABLE training_groups
    ALTER COLUMN main_trainer_id SET NOT NULL,
    DROP COLUMN coach_name,
    ADD CONSTRAINT fk_training_groups_main_trainer
        FOREIGN KEY (main_trainer_id, id)
        REFERENCES user_training_group (user_id, training_group_id)
        DEFERRABLE INITIALLY DEFERRED;
