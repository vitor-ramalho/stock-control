// Columns are `timestamp` (no zone): TypeORM writes JS Dates in the process zone while DB defaults
// (now()) use the server zone. Pinning both to UTC keeps every timestamp in one frame.
// Must be imported before anything that creates Dates.
process.env.TZ = 'UTC';
