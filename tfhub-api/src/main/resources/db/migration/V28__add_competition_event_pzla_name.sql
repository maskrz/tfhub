-- The name PZLA uses, so a renamed event keeps receiving its imported results.
ALTER TABLE competition_events ADD COLUMN pzla_name VARCHAR(150);

UPDATE competition_events event
SET pzla_name = event.name
WHERE EXISTS (
    SELECT 1 FROM competition_results result
    WHERE result.event_id = event.id AND result.source = 'PZLA'
);

CREATE UNIQUE INDEX uq_competition_events_normalized_pzla_name
    ON competition_events (LOWER(TRIM(pzla_name)))
    WHERE pzla_name IS NOT NULL;

-- Combined events such as "Trójbój" were imported as seconds; their marks have always been points.
UPDATE competition_results result
SET unit = 'pkt'
FROM competition_events event
WHERE event.id = result.event_id
  AND event.pzla_name IS NOT NULL
  AND event.unit = 's'
  AND result.unit = 's'
  AND TRANSLATE(LOWER(event.pzla_name), 'óÓ', 'oo') LIKE '%boj%';

UPDATE competition_events
SET unit = 'pkt'
WHERE pzla_name IS NOT NULL
  AND unit = 's'
  AND TRANSLATE(LOWER(pzla_name), 'óÓ', 'oo') LIKE '%boj%';
