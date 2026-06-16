# EvelentLog: a fast, file-first logging library for EvelentScript.
#
# Public entry point. Typical usage:
#
#   EvelentLog = require 'evelentlog'
#
#   log = EvelentLog.createLogger
#     level: 'debug'
#     name: 'api'
#     file: { filename: 'logs/app.log', maxSize: 10 * 1024 * 1024, maxFiles: 5 }
#     console: true
#
#   log.info 'server started', { port: 8080 }
#   log.error 'request failed', { route: '/users', status: 500 }
#
#   child = log.child name: 'db', bindings: { pool: 'primary' }
#   child.debug 'query executed', { ms: 4 }

{Logger}            = require './logger'
{FileTransport}     = require './transports/file'
{ConsoleTransport}  = require './transports/console'
{StreamTransport}   = require './transports/stream'
formatters          = require './formatters'
levels              = require './levels'

# Build the default transport set from the friendly options shape.
buildDefaultTransports = (options) ->
  transports = []

  if options.file?
    fileOpts = if typeof options.file is 'string'
      {filename: options.file}
    else
      options.file
    transports.push new FileTransport fileOpts

  if options.stream?
    streamOpts = if options.stream.write? then {stream: options.stream} else options.stream
    transports.push new StreamTransport streamOpts

  # Console is on by default unless explicitly disabled, OR unless a file is the
  # only requested sink (keeps "file-only" setups quiet by being explicit).
  consoleWanted = options.console ? (not options.file? and not options.stream?)
  if consoleWanted
    consoleOpts = if options.console? and typeof options.console is 'object' then options.console else {}
    transports.push new ConsoleTransport consoleOpts

  transports

# Track loggers that asked us to flush on process exit so we only install the
# global handlers once.
exitLoggers = []
exitHandlersInstalled = no

installExitHandlers = ->
  return if exitHandlersInstalled
  exitHandlersInstalled = yes

  process.on 'exit', ->
    logger.flushSync() for logger in exitLoggers
    return

  for signal in ['SIGINT', 'SIGTERM']
    do (signal) ->
      process.on signal, ->
        logger.flushSync() for logger in exitLoggers
        process.exit if signal is 'SIGINT' then 130 else 143
  return

createLogger = (options = {}) ->
  transports = options.transports ? buildDefaultTransports(options)

  logger = new Logger
    level:        options.level ? 'info'
    name:         options.name
    bindings:     options.bindings
    transports:   transports
    timeProvider: options.timeProvider

  if (options.handleExit ? yes) and transports.length > 0
    exitLoggers.push logger
    installExitHandlers()

  logger

module.exports = {
  createLogger
  Logger
  FileTransport
  ConsoleTransport
  StreamTransport
  jsonFormatter: formatters.jsonFormatter
  textFormatter: formatters.textFormatter
  LEVELS: levels.LEVELS
}
