  // The Logger: the object applications hold and call.

  // Performance notes:
  //   * Level methods (trace/debug/info/...) are defined on the prototype, so they
  //     are shared across every logger instance (no per-instance closures).
  //   * Each method's first action is a single integer comparison. When a level is
  //     disabled the call returns immediately, before any object/string is built.
  //   * A message can be a function; it is only invoked when the level is enabled,
  //     so expensive interpolation is skipped for filtered-out logs.
var LEVELS, Logger, normalizeLevel,
  hasProp = {}.hasOwnProperty;

({LEVELS, normalizeLevel} = require('./levels'));

Logger = class Logger {
  constructor(options = {}) {
    var ref;
    this.level = normalizeLevel((ref = options.level) != null ? ref : 'info');
    this.name = options.name || null;
    this.bindings = options.bindings || null;
    this.transports = options.transports || [];
    this._now = options.timeProvider || Date.now;
  }

  // --- level control --------------------------------------------------------
  setLevel(level) {
    this.level = normalizeLevel(level);
    return this;
  }

  isLevelEnabled(level) {
    return normalizeLevel(level) >= this.level;
  }

  // --- core ----------------------------------------------------------------
  _log(level, msg, fields) {
    var entry, i, len, ref, ref1, transport;
    // Hot path: cheapest possible early-out for filtered levels.
    if (level < this.level) {
      return;
    }
    if (typeof msg === 'function') {
      msg = msg();
    }
    // Allow `log.info({userId: 1}, 'message')`-style or object-only calls.
    if ((msg != null) && typeof msg === 'object') {
      fields = msg;
      msg = (ref = fields.msg) != null ? ref : '';
    }
    entry = {
      time: this._now(),
      level: level,
      name: this.name,
      msg: msg,
      bindings: this.bindings,
      fields: fields || null
    };
    ref1 = this.transports;
    for (i = 0, len = ref1.length; i < len; i++) {
      transport = ref1[i];
      transport.write(entry);
    }
  }

  log(level, msg, fields) {
    return this._log(normalizeLevel(level), msg, fields);
  }

  trace(msg, fields) {
    return this._log(10, msg, fields);
  }

  debug(msg, fields) {
    return this._log(20, msg, fields);
  }

  info(msg, fields) {
    return this._log(30, msg, fields);
  }

  warn(msg, fields) {
    return this._log(40, msg, fields);
  }

  error(msg, fields) {
    return this._log(50, msg, fields);
  }

  fatal(msg, fields) {
    return this._log(60, msg, fields);
  }

  // --- child loggers --------------------------------------------------------

    // Create a logger that shares transports but carries additional structured
  // context (bindings) merged onto every record. Cheap to create.
  child(options = {}) {
    var bindings, k, ref, ref1, ref2, ref3, v;
    bindings = null;
    if ((this.bindings != null) || (options.bindings != null)) {
      bindings = {};
      if (this.bindings != null) {
        ref = this.bindings;
        for (k in ref) {
          if (!hasProp.call(ref, k)) continue;
          v = ref[k];
          bindings[k] = v;
        }
      }
      if (options.bindings != null) {
        ref1 = options.bindings;
        for (k in ref1) {
          if (!hasProp.call(ref1, k)) continue;
          v = ref1[k];
          bindings[k] = v;
        }
      }
    }
    return new Logger({
      level: (ref2 = options.level) != null ? ref2 : this.level,
      name: (ref3 = options.name) != null ? ref3 : this.name,
      bindings: bindings,
      transports: options.transports || this.transports,
      timeProvider: this._now
    });
  }

  // --- lifecycle ------------------------------------------------------------
  flush() {
    var i, len, ref, transport;
    ref = this.transports;
    for (i = 0, len = ref.length; i < len; i++) {
      transport = ref[i];
      if (typeof transport.flush === "function") {
        transport.flush();
      }
    }
  }

  flushSync() {
    var i, len, ref, transport;
    ref = this.transports;
    for (i = 0, len = ref.length; i < len; i++) {
      transport = ref[i];
      if (typeof transport.flushSync === "function") {
        transport.flushSync();
      }
    }
  }

  close(callback) {
    var done, i, len, ref, remaining, transport;
    remaining = this.transports.length;
    if (remaining === 0) {
      if (typeof callback === "function") {
        callback();
      }
      return;
    }
    done = function() {
      if (--remaining === 0) {
        return typeof callback === "function" ? callback() : void 0;
      }
    };
    ref = this.transports;
    for (i = 0, len = ref.length; i < len; i++) {
      transport = ref[i];
      if (transport.close != null) {
        transport.close(done);
      } else {
        done();
      }
    }
  }

};

module.exports = {Logger};
