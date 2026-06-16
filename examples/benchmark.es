# Throughput benchmark for the file transport.
# Build first (`npm run build`), then run: node examples/benchmark.js

EvelentLog = require '../lib/index'

N = parseInt(process.argv[2], 10) or 500000

log = EvelentLog.createLogger
  level: 'info'
  name: 'bench'
  file:
    filename: 'logs/bench.log'
    flushBytes: 256 * 1024
    flushInterval: 1000
  console: false
  handleExit: false

start = process.hrtime.bigint()
for i in [0...N]
  log.info 'request handled', {id: i, ms: i % 50, ok: true}
enqueueNs = Number(process.hrtime.bigint() - start)

# Drain everything to disk before reporting.
log.close ->
  totalNs = Number(process.hrtime.bigint() - start)
  enqueueMs = enqueueNs / 1e6
  totalMs = totalNs / 1e6
  console.log "lines:           #{N}"
  console.log "enqueue time:    #{enqueueMs.toFixed(1)} ms"
  console.log "enqueue rate:    #{Math.round(N / (enqueueMs / 1000)).toLocaleString()} lines/sec"
  console.log "total (w/ disk): #{totalMs.toFixed(1)} ms"
  console.log "end-to-end rate: #{Math.round(N / (totalMs / 1000)).toLocaleString()} lines/sec"
