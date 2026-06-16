// Generic writable-stream transport.

// Adapts any Node.js Writable (a TCP socket, a gzip stream, an HTTP request,
// a third-party transport, ...) into an EvelentLog transport. Useful for
// shipping logs to network collectors or compressing on the fly.

// Respects stream backpressure: when `stream.write` returns false we pause and
// resume buffering on 'drain', dropping lines only past `maxBufferLines`.
var StreamTransport, jsonFormatter;

({jsonFormatter} = require('../formatters'));

StreamTransport = class StreamTransport {
  constructor(options = {}) {
    var ref, ref1;
    this.stream = options.stream;
    if (!((this.stream != null) && typeof this.stream.write === 'function')) {
      throw new Error('EvelentLog StreamTransport: a writable "stream" is required');
    }
    this.format = options.format || jsonFormatter();
    this.maxBufferLines = (ref = options.maxBufferLines) != null ? ref : 10000;
    this.endOnClose = (ref1 = options.endOnClose) != null ? ref1 : false;
    this._buffer = [];
    this._draining = false;
    this.droppedLines = 0;
    this.stream.on('drain', () => {
      this._draining = false;
      return this._flushBuffer();
    });
  }

  write(entry) {
    var line, ok;
    line = this.format(entry);
    if (this._draining) {
      if (this._buffer.length >= this.maxBufferLines) {
        this.droppedLines += 1;
        return false;
      }
      this._buffer.push(line);
      return true;
    }
    ok = this.stream.write(line);
    this._draining = !ok;
    return true;
  }

  _flushBuffer() {
    var ok;
    while (this._buffer.length > 0 && !this._draining) {
      ok = this.stream.write(this._buffer.shift());
      this._draining = !ok;
    }
  }

  flush() {
    return this._flushBuffer();
  }

  flushSync() {
    return this._flushBuffer();
  }

  close(callback) {
    this._flushBuffer();
    if (this.endOnClose && typeof this.stream.end === 'function') {
      this.stream.end(callback);
    } else {
      if (typeof callback === "function") {
        callback();
      }
    }
  }

};

module.exports = {StreamTransport};
