// Console transport.

// Writes formatted lines to stdout/stderr. Errors (and above) go to stderr so
// that normal output and diagnostics can be redirected independently. Defaults
// to the colored text formatter for readable local development.
var ConsoleTransport, textFormatter;

({textFormatter} = require('../formatters'));

ConsoleTransport = class ConsoleTransport {
  constructor(options = {}) {
    var ref, ref1;
    this.stream = options.stream || process.stdout;
    this.errorStream = options.errorStream || process.stderr;
    this.errorLevel = (ref = options.errorLevel) != null ? ref : 50; // error and above -> stderr
    this.format = options.format || textFormatter({
      color: (ref1 = options.color) != null ? ref1 : true
    });
  }

  write(entry) {
    var line;
    line = this.format(entry);
    if (entry.level >= this.errorLevel) {
      this.errorStream.write(line);
    } else {
      this.stream.write(line);
    }
    return true;
  }

  // stdout/stderr are unbuffered from our perspective; nothing to do.
  flush() {}

  flushSync() {}

  close(callback) {
    return typeof callback === "function" ? callback() : void 0;
  }

};

module.exports = {ConsoleTransport};
