# High-throughput file transport.
#
# Design goals (this is the "make it fast" part):
#
#   * The log call only does string formatting + an array push. No syscalls on
#     the hot path.
#   * Lines are batched in memory and flushed either when the batch reaches
#     `flushBytes` or after `flushInterval` ms, whichever comes first. Each
#     flush is a single `fs.write` of one combined Buffer => few syscalls.
#   * Writes are serialized (one in-flight at a time) so log order is preserved
#     and we never overlap writes to the same fd.
#   * A bounded in-memory buffer (`maxBufferBytes`) protects against unbounded
#     memory growth when the disk cannot keep up; excess is dropped and counted.
#   * Optional size-based rotation with retained generations.

fs   = require 'fs'
path = require 'path'

{jsonFormatter} = require '../formatters'

class FileTransport
  constructor: (options = {}) ->
    @filename = options.filename or options.path
    unless @filename
      throw new Error 'EvelentLog FileTransport: a "filename" option is required'

    @format         = options.format or jsonFormatter()
    @encoding       = options.encoding or 'utf8'
    @flushInterval  = options.flushInterval ? 1000          # ms; 0 disables timer
    @flushBytes     = options.flushBytes    ? 64 * 1024     # 64 KiB batch target
    @maxBufferBytes = options.maxBufferBytes ? 16 * 1024 * 1024  # 16 MiB guard

    # Rotation (disabled when maxSize is 0).
    @maxSize  = options.maxSize  ? 0
    @maxFiles = options.maxFiles ? 5

    @onError = options.onError or (err) ->
      process.stderr.write "EvelentLog FileTransport error: #{err?.stack or err}\n"

    @_buffer        = []   # pending log lines (strings) not yet flushed
    @_bufferBytes   = 0
    @_queue         = []   # Buffers handed off to the writer, awaiting fs.write
    @_writing       = no
    @_closed        = no
    @_timer         = null
    @_idleCallbacks = []
    @droppedBytes   = 0
    @droppedLines   = 0

    @_open()

  _open: ->
    dir = path.dirname @filename
    fs.mkdirSync dir, recursive: yes unless fs.existsSync dir
    @_fd = fs.openSync @filename, 'a'
    try
      @_writtenBytes = fs.fstatSync(@_fd).size
    catch error
      @_writtenBytes = 0
    return

  # Called by the Logger for every record. Keep this lean.
  write: (entry) ->
    return no if @_closed
    line = @format entry
    bytes = Buffer.byteLength line, @encoding

    # Backpressure: if we are already holding the maximum allowed in memory,
    # drop the line rather than risk an OOM. Counters let callers observe loss.
    if @_bufferBytes + @_queuedBytes() >= @maxBufferBytes
      @droppedBytes += bytes
      @droppedLines += 1
      return no

    @_buffer.push line
    @_bufferBytes += bytes

    if @_bufferBytes >= @flushBytes
      @flush()
    else
      @_scheduleFlush()
    yes

  _queuedBytes: ->
    total = 0
    total += buf.length for buf in @_queue
    total

  _scheduleFlush: ->
    return if @_timer? or @flushInterval <= 0
    @_timer = setTimeout (=> @flush()), @flushInterval
    # Do not keep the process alive just for the flush timer.
    @_timer.unref?()
    return

  # Move the in-memory batch into the write queue and kick the writer.
  flush: ->
    if @_timer?
      clearTimeout @_timer
      @_timer = null
    return if @_buffer.length is 0
    chunk = Buffer.from @_buffer.join(''), @encoding
    @_buffer = []
    @_bufferBytes = 0
    @_queue.push chunk
    @_drain() unless @_writing
    return

  _drain: ->
    if @_queue.length is 0
      @_writing = no
      @_runIdleCallbacks()
      return

    @_writing = yes
    # Combine everything currently queued into one write to minimise syscalls.
    chunk = if @_queue.length is 1
      @_queue.pop()
    else
      combined = Buffer.concat @_queue
      @_queue = []
      combined

    @_writeChunk chunk
    return

  # Write a chunk, honouring size-based rotation. When rotation is disabled this
  # is a single fs.write. When enabled, the chunk is written up to the file's
  # remaining capacity; any remainder is re-queued and written after rotating,
  # which keeps rotation accurate even for large coalesced batches.
  _writeChunk: (chunk) ->
    length = chunk.length
    if @maxSize > 0
      remaining = @maxSize - @_writtenBytes
      if remaining <= 0 and @_writtenBytes > 0
        @_rotate()
        remaining = @maxSize
      length = remaining if length > remaining

    fs.write @_fd, chunk, 0, length, null, (err, written) =>
      if err?
        @_writing = no
        @onError err
        return
      @_writtenBytes += written
      if written < chunk.length
        # Partial / capacity-limited write: re-queue the remainder up front so
        # ordering is preserved, then continue draining.
        @_queue.unshift chunk.subarray written
      @_drain()
    return

  _runIdleCallbacks: ->
    return if @_idleCallbacks.length is 0
    callbacks = @_idleCallbacks
    @_idleCallbacks = []
    cb() for cb in callbacks
    return

  # Size-based rotation: app.log -> app.log.1 -> app.log.2 ... up to maxFiles.
  # Runs synchronously; it is rare relative to writes so the simplicity wins.
  _rotate: ->
    try
      fs.closeSync @_fd if @_fd?
      if @maxFiles > 0
        oldest = "#{@filename}.#{@maxFiles}"
        fs.unlinkSync oldest if fs.existsSync oldest
        for i in [@maxFiles - 1 .. 1] by -1
          src = "#{@filename}.#{i}"
          if fs.existsSync src
            fs.renameSync src, "#{@filename}.#{i + 1}"
        fs.renameSync @filename, "#{@filename}.1" if fs.existsSync @filename
      else
        fs.unlinkSync @filename if fs.existsSync @filename
      @_fd = fs.openSync @filename, 'a'
      @_writtenBytes = 0
    catch error
      @onError error
    return

  # Synchronous flush for shutdown / fatal paths: guarantees buffered data
  # reaches disk before the process exits.
  flushSync: ->
    return unless @_fd?
    if @_buffer.length > 0
      @_queue.push Buffer.from(@_buffer.join(''), @encoding)
      @_buffer = []
      @_bufferBytes = 0
    return if @_queue.length is 0
    chunk = Buffer.concat @_queue
    @_queue = []
    try
      offset = 0
      while offset < chunk.length
        length = chunk.length - offset
        if @maxSize > 0
          remaining = @maxSize - @_writtenBytes
          if remaining <= 0 and @_writtenBytes > 0
            @_rotate()
            remaining = @maxSize
          length = remaining if length > remaining
        written = fs.writeSync @_fd, chunk, offset, length
        @_writtenBytes += written
        offset += written
    catch error
      @onError error
    return

  # Flush remaining data asynchronously, then close the fd and call back.
  close: (callback) ->
    if @_closed
      callback?()
      return
    @_closed = yes
    @flush()
    done = =>
      try
        fs.closeSync @_fd if @_fd?
      catch error
        @onError error
      @_fd = null
      callback?()
    if @_writing or @_queue.length > 0
      @_idleCallbacks.push done
    else
      done()
    return

module.exports = {FileTransport}
