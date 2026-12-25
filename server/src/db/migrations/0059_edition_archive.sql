ALTER TABLE edition_history ADD COLUMN period TEXT;
ALTER TABLE edition_history ADD COLUMN title TEXT;
ALTER TABLE edition_history ADD COLUMN summary TEXT;
ALTER TABLE edition_history ADD COLUMN overview TEXT;
ALTER TABLE edition_history ADD COLUMN layout TEXT;

UPDATE edition_history
SET period = (SELECT e.period FROM editions e WHERE e.user_id = edition_history.user_id AND e.edition_id = edition_history.edition_id),
    title = (SELECT e.title FROM editions e WHERE e.user_id = edition_history.user_id AND e.edition_id = edition_history.edition_id),
    summary = (SELECT e.summary FROM editions e WHERE e.user_id = edition_history.user_id AND e.edition_id = edition_history.edition_id),
    overview = (SELECT e.overview FROM editions e WHERE e.user_id = edition_history.user_id AND e.edition_id = edition_history.edition_id),
    layout = (SELECT e.layout FROM editions e WHERE e.user_id = edition_history.user_id AND e.edition_id = edition_history.edition_id)
WHERE EXISTS (
  SELECT 1 FROM editions e WHERE e.user_id = edition_history.user_id AND e.edition_id = edition_history.edition_id
);
