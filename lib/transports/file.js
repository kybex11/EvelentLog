// High-throughput file transport.

// Design goals (this is the "make it fast" part):

//   * The log call only does string formatting + an array push. No syscalls on
//     the hot path.
//   * Lines are batched in memory and flushed either when the batch reaches
//     `flushBytes` or after `flushInterval` ms, whichever comes first. Each
//     flush is a single `fs.write` of one combined Buffer => few syscalls.
//   * Writes are serialized (one in-flight at a time) so log order is preserved
//     and we never overlap writes to the same fd.
//   * A bounded in-memory buffer (`maxBufferBytes`) protects against unbounded
//     memory growth when the disk cannot keep up; excess is dropped and counted.
//   * Optional size-based rotation with retained generations.
var FileTransport, fs, jsonFormatter, path;

fs = require('fs');

path = require('path');

({jsonFormatter} = require('../formatters'));

FileTransport = class FileTransport {
  constructor(options = {}) {
    var ref, ref1, ref2, ref3, ref4;
    this.filename = options.filename || options.path;
    if (!this.filename) {
      throw new Error('EvelentLog FileTransport: a "filename" option is required');
    }
    this.format = options.format || jsonFormatter();
    this.encoding = options.encoding || 'utf8';
    this.flushInterval = (ref = options.flushInterval) != null ? ref : 1000; // ms; 0 disables timer
    this.flushBytes = (ref1 = options.flushBytes) != null ? ref1 : 64 * 1024; // 64 KiB batch target
    this.maxBufferBytes = (ref2 = options.maxBufferBytes) != null ? ref2 : 16 * 1024 * 1024; // 16 MiB guard
    
    // Rotation (disabled when maxSize is 0).
    this.maxSize = (ref3 = options.maxSize) != null ? ref3 : 0;
    this.maxFiles = (ref4 = options.maxFiles) != null ? ref4 : 5;
    this.onError = options.onError || function(err) {
      return process.stderr.write(`EvelentLog FileTransport error: ${(err != null ? err.stack : void 0) || err}\n`);
    };
    this._buffer = []; // pending log lines (strings) not yet flushed
    this._bufferBytes = 0;
    this._queue = []; // Buffers handed off to the writer, awaiting fs.write
    this._writing = false;
    this._closed = false;
    this._timer = null;
    this._idleCallbacks = [];
    this.droppedBytes = 0;
    this.droppedLines = 0;
    this._open();
  }

  _open() {
    var dir, error;
    dir = path.dirname(this.filename);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, {
        recursive: true
      });
    }
    this._fd = fs.openSync(this.filename, 'a');
    try {
      this._writtenBytes = fs.fstatSync(this._fd).size;
    } catch (error1) {
      error = error1;
      this._writtenBytes = 0;
    }
  }

  // Called by the Logger for every record. Keep this lean.
  write(entry) {
    var bytes, line;
    if (this._closed) {
      return false;
    }
    line = this.format(entry);
    bytes = Buffer.byteLength(line, this.encoding);
    // Backpressure: if we are already holding the maximum allowed in memory,
    // drop the line rather than risk an OOM. Counters let callers observe loss.
    if (this._bufferBytes + this._queuedBytes() >= this.maxBufferBytes) {
      this.droppedBytes += bytes;
      this.droppedLines += 1;
      return false;
    }
    this._buffer.push(line);
    this._bufferBytes += bytes;
    if (this._bufferBytes >= this.flushBytes) {
      this.flush();
    } else {
      this._scheduleFlush();
    }
    return true;
  }

  _queuedBytes() {
    var buf, j, len, ref, total;
    total = 0;
    ref = this._queue;
    for (j = 0, len = ref.length; j < len; j++) {
      buf = ref[j];
      total += buf.length;
    }
    return total;
  }

  _scheduleFlush() {
    var base;
    if ((this._timer != null) || this.flushInterval <= 0) {
      return;
    }
    this._timer = setTimeout((() => {
      return this.flush();
    }), this.flushInterval);
    if (typeof (base = this._timer).unref === "function") {
      base.unref();
    }
  }

  // Move the in-memory batch into the write queue and kick the writer.
  flush() {
    var chunk;
    if (this._timer != null) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    if (this._buffer.length === 0) {
      return;
    }
    chunk = Buffer.from(this._buffer.join(''), this.encoding);
    this._buffer = [];
    this._bufferBytes = 0;
    this._queue.push(chunk);
    if (!this._writing) {
      this._drain();
    }
  }

  _drain() {
    var chunk, combined;
    if (this._queue.length === 0) {
      this._writing = false;
      this._runIdleCallbacks();
      return;
    }
    this._writing = true;
    // Combine everything currently queued into one write to minimise syscalls.
    chunk = this._queue.length === 1 ? this._queue.pop() : (combined = Buffer.concat(this._queue), this._queue = [], combined);
    this._writeChunk(chunk);
  }

  // Write a chunk, honouring size-based rotation. When rotation is disabled this
  // is a single fs.write. When enabled, the chunk is written up to the file's
  // remaining capacity; any remainder is re-queued and written after rotating,
  // which keeps rotation accurate even for large coalesced batches.
  _writeChunk(chunk) {
    var length, remaining;
    length = chunk.length;
    if (this.maxSize > 0) {
      remaining = this.maxSize - this._writtenBytes;
      if (remaining <= 0 && this._writtenBytes > 0) {
        this._rotate();
        remaining = this.maxSize;
      }
      if (length > remaining) {
        length = remaining;
      }
    }
    fs.write(this._fd, chunk, 0, length, null, (err, written) => {
      if (err != null) {
        this._writing = false;
        this.onError(err);
        return;
      }
      this._writtenBytes += written;
      if (written < chunk.length) {
        // Partial / capacity-limited write: re-queue the remainder up front so
        // ordering is preserved, then continue draining.
        this._queue.unshift(chunk.subarray(written));
      }
      return this._drain();
    });
  }

  _runIdleCallbacks() {
    var callbacks, cb, j, len;
    if (this._idleCallbacks.length === 0) {
      return;
    }
    callbacks = this._idleCallbacks;
    this._idleCallbacks = [];
    for (j = 0, len = callbacks.length; j < len; j++) {
      cb = callbacks[j];
      cb();
    }
  }

  // Size-based rotation: app.log -> app.log.1 -> app.log.2 ... up to maxFiles.
  // Runs synchronously; it is rare relative to writes so the simplicity wins.
  _rotate() {
    var error, i, j, oldest, ref, src;
    try {
      if (this._fd != null) {
        fs.closeSync(this._fd);
      }
      if (this.maxFiles > 0) {
        oldest = `${this.filename}.${this.maxFiles}`;
        if (fs.existsSync(oldest)) {
          fs.unlinkSync(oldest);
        }
        for (i = j = ref = this.maxFiles - 1; j >= 1; i = j += -1) {
          src = `${this.filename}.${i}`;
          if (fs.existsSync(src)) {
            fs.renameSync(src, `${this.filename}.${i + 1}`);
          }
        }
        if (fs.existsSync(this.filename)) {
          fs.renameSync(this.filename, `${this.filename}.1`);
        }
      } else {
        if (fs.existsSync(this.filename)) {
          fs.unlinkSync(this.filename);
        }
      }
      this._fd = fs.openSync(this.filename, 'a');
      this._writtenBytes = 0;
    } catch (error1) {
      error = error1;
      this.onError(error);
    }
  }

  // Synchronous flush for shutdown / fatal paths: guarantees buffered data
  // reaches disk before the process exits.
  flushSync() {
    var chunk, error, length, offset, remaining, written;
    if (this._fd == null) {
      return;
    }
    if (this._buffer.length > 0) {
      this._queue.push(Buffer.from(this._buffer.join(''), this.encoding));
      this._buffer = [];
      this._bufferBytes = 0;
    }
    if (this._queue.length === 0) {
      return;
    }
    chunk = Buffer.concat(this._queue);
    this._queue = [];
    try {
      offset = 0;
      while (offset < chunk.length) {
        length = chunk.length - offset;
        if (this.maxSize > 0) {
          remaining = this.maxSize - this._writtenBytes;
          if (remaining <= 0 && this._writtenBytes > 0) {
            this._rotate();
            remaining = this.maxSize;
          }
          if (length > remaining) {
            length = remaining;
          }
        }
        written = fs.writeSync(this._fd, chunk, offset, length);
        this._writtenBytes += written;
        offset += written;
      }
    } catch (error1) {
      error = error1;
      this.onError(error);
    }
  }

  // Flush remaining data asynchronously, then close the fd and call back.
  close(callback) {
    var done;
    if (this._closed) {
      if (typeof callback === "function") {
        callback();
      }
      return;
    }
    this._closed = true;
    this.flush();
    done = () => {
      var error;
      try {
        if (this._fd != null) {
          fs.closeSync(this._fd);
        }
      } catch (error1) {
        error = error1;
        this.onError(error);
      }
      this._fd = null;
      return typeof callback === "function" ? callback() : void 0;
    };
    if (this._writing || this._queue.length > 0) {
      this._idleCallbacks.push(done);
    } else {
      done();
    }
  }

};

module.exports = {FileTransport};
