# Formatters turn a log `entry` into the string that a transport writes.
#
# An `entry` is a plain object created once per log call by the Logger:
#   { time, level, name, msg, bindings, fields }
# Keeping it flat and predictable lets V8 keep these objects monomorphic, which
# keeps formatting fast.

{levelName} = require './levels'

# --- helpers ----------------------------------------------------------------

# Cheap, allocation-light value stringifier for the text formatter.
formatValue = (value) ->
  switch typeof value
    when 'string' then value
    when 'number', 'boolean' then '' + value
    when 'undefined' then 'undefined'
    else
      return 'null' if value is null
      try
        JSON.stringify value
      catch error
        String value

# ANSI colors keyed by numeric level. Lookup is O(1).
COLORS =
  10: '\x1b[90m'  # trace  - bright black / grey
  20: '\x1b[34m'  # debug  - blue
  30: '\x1b[32m'  # info   - green
  40: '\x1b[33m'  # warn   - yellow
  50: '\x1b[31m'  # error  - red
  60: '\x1b[41m\x1b[97m'  # fatal - white on red
RESET = '\x1b[0m'

# --- JSON formatter ---------------------------------------------------------

# Newline-delimited JSON (NDJSON). This is the recommended default for files:
# it is a single `JSON.stringify` call per line and is trivially machine
# parseable by log shippers (Loki, Elastic, Datadog, ...).
jsonFormatter = (options = {}) ->
  newline = if options.newline is no then '' else '\n'
  timeKey = options.timeKey or 'time'
  (entry) ->
    record = {}
    record[timeKey] = entry.time
    record.level = entry.level
    record.name = entry.name if entry.name?
    record.msg = entry.msg if entry.msg?
    if entry.bindings?
      record[k] = v for own k, v of entry.bindings
    if entry.fields?
      record[k] = v for own k, v of entry.fields
    JSON.stringify(record) + newline

# --- text formatter ---------------------------------------------------------

# Human readable single-line text. Good for the console during development.
textFormatter = (options = {}) ->
  useColor = options.color is yes
  timeFn = options.time or ((ms) -> new Date(ms).toISOString())
  (entry) ->
    name = levelName(entry.level)
    upper = if typeof name is 'string' then name.toUpperCase() else name
    parts = [timeFn(entry.time), upper]
    parts.push "(#{entry.name})" if entry.name?
    parts.push entry.msg if entry.msg?

    if entry.bindings? or entry.fields?
      if entry.bindings?
        parts.push "#{k}=#{formatValue v}" for own k, v of entry.bindings
      if entry.fields?
        parts.push "#{k}=#{formatValue v}" for own k, v of entry.fields

    line = parts.join ' '
    if useColor
      color = COLORS[entry.level] or ''
      line = color + line + RESET if color
    line + '\n'

module.exports = {jsonFormatter, textFormatter, formatValue, COLORS, RESET}
