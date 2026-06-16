# The Logger: the object applications hold and call.
#
# Performance notes:
#   * Level methods (trace/debug/info/...) are defined on the prototype, so they
#     are shared across every logger instance (no per-instance closures).
#   * Each method's first action is a single integer comparison. When a level is
#     disabled the call returns immediately, before any object/string is built.
#   * A message can be a function; it is only invoked when the level is enabled,
#     so expensive interpolation is skipped for filtered-out logs.

{LEVELS, normalizeLevel} = require './levels'

class Logger
  constructor: (options = {}) ->
    @level        = normalizeLevel(options.level ? 'info')
    @name         = options.name or null
    @bindings     = options.bindings or null
    @transports   = options.transports or []
    @_now         = options.timeProvider or Date.now

  # --- level control --------------------------------------------------------

  setLevel: (level) ->
    @level = normalizeLevel level
    this

  isLevelEnabled: (level) ->
    normalizeLevel(level) >= @level

  # --- core ----------------------------------------------------------------

  _log: (level, msg, fields) ->
    # Hot path: cheapest possible early-out for filtered levels.
    return if level < @level

    msg = msg() if typeof msg is 'function'

    # Allow `log.info({userId: 1}, 'message')`-style or object-only calls.
    if msg? and typeof msg is 'object'
      fields = msg
      msg = fields.msg ? ''

    entry =
      time:     @_now()
      level:    level
      name:     @name
      msg:      msg
      bindings: @bindings
      fields:   fields or null

    transport.write entry for transport in @transports
    return

  log: (level, msg, fields) -> @_log normalizeLevel(level), msg, fields

  trace: (msg, fields) -> @_log 10, msg, fields
  debug: (msg, fields) -> @_log 20, msg, fields
  info:  (msg, fields) -> @_log 30, msg, fields
  warn:  (msg, fields) -> @_log 40, msg, fields
  error: (msg, fields) -> @_log 50, msg, fields
  fatal: (msg, fields) -> @_log 60, msg, fields

  # --- child loggers --------------------------------------------------------

  # Create a logger that shares transports but carries additional structured
  # context (bindings) merged onto every record. Cheap to create.
  child: (options = {}) ->
    bindings = null
    if @bindings? or options.bindings?
      bindings = {}
      bindings[k] = v for own k, v of @bindings if @bindings?
      bindings[k] = v for own k, v of options.bindings if options.bindings?

    new Logger
      level:        options.level ? @level
      name:         options.name ? @name
      bindings:     bindings
      transports:   options.transports or @transports
      timeProvider: @_now

  # --- lifecycle ------------------------------------------------------------

  flush: ->
    transport.flush?() for transport in @transports
    return

  flushSync: ->
    transport.flushSync?() for transport in @transports
    return

  close: (callback) ->
    remaining = @transports.length
    if remaining is 0
      callback?()
      return
    done = -> callback?() if --remaining is 0
    for transport in @transports
      if transport.close? then transport.close done else done()
    return

module.exports = {Logger}
