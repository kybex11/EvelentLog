# Console transport.
#
# Writes formatted lines to stdout/stderr. Errors (and above) go to stderr so
# that normal output and diagnostics can be redirected independently. Defaults
# to the colored text formatter for readable local development.

{textFormatter} = require '../formatters'

class ConsoleTransport
  constructor: (options = {}) ->
    @stream      = options.stream      or process.stdout
    @errorStream = options.errorStream or process.stderr
    @errorLevel  = options.errorLevel  ? 50   # error and above -> stderr
    @format      = options.format or textFormatter(color: options.color ? yes)

  write: (entry) ->
    line = @format entry
    if entry.level >= @errorLevel
      @errorStream.write line
    else
      @stream.write line
    yes

  # stdout/stderr are unbuffered from our perspective; nothing to do.
  flush: ->
  flushSync: ->
  close: (callback) -> callback?()

module.exports = {ConsoleTransport}
