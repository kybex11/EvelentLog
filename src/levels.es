# Severity levels for EvelentLog.
#
# Levels are plain integers so that the hot-path comparison in the logger is a
# single numeric `<` check (the fastest possible filter). Higher number means
# higher severity. `silent` is a sentinel that disables every level.

LEVELS =
  trace:  10
  debug:  20
  info:   30
  warn:   40
  error:  50
  fatal:  60
  silent: 100

# Reverse lookup (number -> name), built once at load time.
LEVEL_NAMES = {}
LEVEL_NAMES[value] = name for own name, value of LEVELS

# Accept either a level name ("info") or a raw number (30) and return the
# numeric value. Throws on an unknown name so configuration mistakes surface
# immediately instead of silently swallowing logs.
normalizeLevel = (level) ->
  return level if typeof level is 'number'
  value = LEVELS[String(level).toLowerCase()]
  unless value?
    throw new Error "EvelentLog: unknown log level '#{level}'"
  value

# Human readable name for a numeric level (falls back to the number).
levelName = (value) ->
  LEVEL_NAMES[value] or value

module.exports = {LEVELS, LEVEL_NAMES, normalizeLevel, levelName}
