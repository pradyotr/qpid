-- What a push points at, such as the notebook that has a new entry. It is a random id, never a name or text.
ALTER TABLE outbox ADD COLUMN ref text;
