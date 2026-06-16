# Basic usage example for EvelentLog.
# Build first (`npm run build`), then run: node examples/basic.js

EvelentLog = require '../lib/index'

log = EvelentLog.createLogger
  level: 'debug'
  name: 'demo'
  file:
    filename: 'logs/app.log'
    maxSize: 5 * 1024 * 1024
    maxFiles: 3
  console: true

log.info 'service starting', {pid: process.pid}
log.debug 'config loaded', {env: 'development'}
log.warn 'cache miss', {key: 'user:42'}
log.error 'request failed', {route: '/users', status: 500}

# Child logger carries extra structured context on every line.
db = log.child name: 'db', bindings: {pool: 'primary'}
db.info 'query executed', {ms: 4, rows: 12}

# Lazy message: only built when the level is enabled.
log.trace -> "expensive #{Array(3).fill('x').join('-')}"  # filtered out at 'debug'

log.flush()
console.log 'wrote logs to logs/app.log'
