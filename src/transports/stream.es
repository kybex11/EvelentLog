# Generic writable-stream transport.
#
# Adapts any Node.js Writable (a TCP socket, a gzip stream, an HTTP request,
# a third-party transport, ...) into an EvelentLog transport. Useful for
# shipping logs to network collectors or compressing on the fly.
#
# Respects stream backpressure: when `stream.write` returns false we pause and
# resume buffering on 'drain', dropping lines only past `maxBufferLines`.

{jsonFormatter} = require '../formatters'

class StreamTransport
  constructor: (options = {}) ->
    @stream = options.stream
    unless @stream? and typeof @stream.write is 'function'
      throw new Error 'EvelentLog StreamTransport: a writable "stream" is required'

    @format         = options.format or jsonFormatter()
    @maxBufferLines = options.maxBufferLines ? 10000
    @endOnClose     = options.endOnClose ? no

    @_buffer   = []
    @_draining = no
    @droppedLines = 0

    @stream.on 'drain', =>
      @_draining = no
      @_flushBuffer()

  write: (entry) ->
    line = @format entry
    if @_draining
      if @_buffer.length >= @maxBufferLines
        @droppedLines += 1
        return no
      @_buffer.push line
      return yes
    ok = @stream.write line
    @_draining = not ok
    yes

  _flushBuffer: ->
    while @_buffer.length > 0 and not @_draining
      ok = @stream.write @_buffer.shift()
      @_draining = not ok
    return

  flush: -> @_flushBuffer()
  flushSync: -> @_flushBuffer()

  close: (callback) ->
    @_flushBuffer()
    if @endOnClose and typeof @stream.end is 'function'
      @stream.end callback
    else
      callback?()
    return

module.exports = {StreamTransport}
