  // Severity levels for EvelentLog.

  // Levels are plain integers so that the hot-path comparison in the logger is a
  // single numeric `<` check (the fastest possible filter). Higher number means
  // higher severity. `silent` is a sentinel that disables every level.
var LEVELS, LEVEL_NAMES, levelName, name, normalizeLevel, value,
  hasProp = {}.hasOwnProperty;

LEVELS = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  fatal: 60,
  silent: 100
};

// Reverse lookup (number -> name), built once at load time.
LEVEL_NAMES = {};

for (name in LEVELS) {
  if (!hasProp.call(LEVELS, name)) continue;
  value = LEVELS[name];
  LEVEL_NAMES[value] = name;
}

// Accept either a level name ("info") or a raw number (30) and return the
// numeric value. Throws on an unknown name so configuration mistakes surface
// immediately instead of silently swallowing logs.
normalizeLevel = function(level) {
  if (typeof level === 'number') {
    return level;
  }
  value = LEVELS[String(level).toLowerCase()];
  if (value == null) {
    throw new Error(`EvelentLog: unknown log level '${level}'`);
  }
  return value;
};

// Human readable name for a numeric level (falls back to the number).
levelName = function(value) {
  return LEVEL_NAMES[value] || value;
};

module.exports = {LEVELS, LEVEL_NAMES, normalizeLevel, levelName};
