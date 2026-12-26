-- PRD-600: how many postings the adapter extracted in this check, new or already known.
-- NULL means nothing was extracted by design: no adapter, HTTP 304, a failed check, or a row older than this column.
ALTER TABLE source_check_logs ADD COLUMN extracted_count INTEGER;
