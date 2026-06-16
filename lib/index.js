// EvelentLog: a fast, file-first logging library for EvelentScript.

// Public entry point. Typical usage:

//   EvelentLog = require 'evelentlog'

//   log = EvelentLog.createLogger
//     level: 'debug'
//     name: 'api'
//     file: { filename: 'logs/app.log', maxSize: 10 * 1024 * 1024, maxFiles: 5 }
//     console: true

//   log.info 'server started', { port: 8080 }
//   log.error 'request failed', { route: '/users', status: 500 }

//   child = log.child name: 'db', bindings: { pool: 'primary' }
//   child.debug 'query executed', { ms: 4 }
var ConsoleTransport, FileTransport, Logger, StreamTransport, buildDefaultTransports, createLogger, exitHandlersInstalled, exitLoggers, formatters, installExitHandlers, levels;

({Logger} = require('./logger'));

({FileTransport} = require('./transports/file'));

({ConsoleTransport} = require('./transports/console'));

({StreamTransport} = require('./transports/stream'));

formatters = require('./formatters');

levels = require('./levels');

// Build the default transport set from the friendly options shape.
buildDefaultTransports = function(options) {
  var consoleOpts, consoleWanted, fileOpts, ref, streamOpts, transports;
  transports = [];
  if (options.file != null) {
    fileOpts = typeof options.file === 'string' ? {
      filename: options.file
    } : options.file;
    transports.push(new FileTransport(fileOpts));
  }
  if (options.stream != null) {
    streamOpts = options.stream.write != null ? {
      stream: options.stream
    } : options.stream;
    transports.push(new StreamTransport(streamOpts));
  }
  // Console is on by default unless explicitly disabled, OR unless a file is the
  // only requested sink (keeps "file-only" setups quiet by being explicit).
  consoleWanted = (ref = options.console) != null ? ref : (options.file == null) && (options.stream == null);
  if (consoleWanted) {
    consoleOpts = (options.console != null) && typeof options.console === 'object' ? options.console : {};
    transports.push(new ConsoleTransport(consoleOpts));
  }
  return transports;
};

// Track loggers that asked us to flush on process exit so we only install the
// global handlers once.
exitLoggers = [];

exitHandlersInstalled = false;

installExitHandlers = function() {
  var i, len, ref, signal;
  if (exitHandlersInstalled) {
    return;
  }
  exitHandlersInstalled = true;
  process.on('exit', function() {
    var i, len, logger;
    for (i = 0, len = exitLoggers.length; i < len; i++) {
      logger = exitLoggers[i];
      logger.flushSync();
    }
  });
  ref = ['SIGINT', 'SIGTERM'];
  for (i = 0, len = ref.length; i < len; i++) {
    signal = ref[i];
    (function(signal) {
      return process.on(signal, function() {
        var j, len1, logger;
        for (j = 0, len1 = exitLoggers.length; j < len1; j++) {
          logger = exitLoggers[j];
          logger.flushSync();
        }
        return process.exit(signal === 'SIGINT' ? 130 : 143);
      });
    })(signal);
  }
};

createLogger = function(options = {}) {
  var logger, ref, ref1, ref2, transports;
  transports = (ref = options.transports) != null ? ref : buildDefaultTransports(options);
  logger = new Logger({
    level: (ref1 = options.level) != null ? ref1 : 'info',
    name: options.name,
    bindings: options.bindings,
    transports: transports,
    timeProvider: options.timeProvider
  });
  if (((ref2 = options.handleExit) != null ? ref2 : true) && transports.length > 0) {
    exitLoggers.push(logger);
    installExitHandlers();
  }
  return logger;
};

module.exports = {
  createLogger,
  Logger,
  FileTransport,
  ConsoleTransport,
  StreamTransport,
  jsonFormatter: formatters.jsonFormatter,
  textFormatter: formatters.textFormatter,
  LEVELS: levels.LEVELS
};
