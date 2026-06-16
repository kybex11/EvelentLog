# EvelentLog

A fast, file-first logging library written in [EvelentScript](../README.md).

It is built for high write throughput: the log call only formats a string and
pushes it onto an in-memory batch, while a background writer coalesces batches
into a single `fs.write` per flush. On a typical machine it sustains **~650K
structured lines/sec end-to-end** (including the disk write) to NDJSON.

## Why it's fast

- **Integer level filtering.** Every level method (`trace`/`debug`/`info`/...)
  starts with a single numeric comparison and returns immediately when the
  level is disabled, before any object or string is built.
- **Lazy messages.** Pass a function as the message and it is only invoked when
  the level is enabled, so expensive interpolation is skipped for filtered logs.
- **Batched, serialized writes.** Lines are buffered and flushed when the batch
  reaches `flushBytes` or after `flushInterval` ms. Each flush is one combined
  `Buffer` written with a single syscall. Writes never overlap, so log order is
  preserved.
- **Bounded memory.** A `maxBufferBytes` guard drops (and counts) lines instead
  of growing without limit when the disk cannot keep up.
- **NDJSON by default for files.** One `JSON.stringify` per line, trivially
  parseable by log shippers (Loki, Elastic, Datadog, ...).

## Build

```bash
npm run build        # compiles src/*.es -> lib/*.js via the es compiler
npm run build:watch  # rebuild on change
```

## Usage

```coffee
EvelentLog = require 'evelentlog'

log = EvelentLog.createLogger
  level: 'debug'
  name: 'api'
  file:
    filename: 'logs/app.log'
    maxSize: 10 * 1024 * 1024   # rotate at 10 MiB
    maxFiles: 5                 # keep app.log.1 .. app.log.5
  console: true

log.info  'server started', {port: 8080}
log.warn  'cache miss',     {key: 'user:42'}
log.error 'request failed', {route: '/users', status: 500}

# Child loggers add structured context to every line they emit.
db = log.child name: 'db', bindings: {pool: 'primary'}
db.debug 'query executed', {ms: 4, rows: 12}

# Lazy message — the function only runs if 'trace' is enabled.
log.trace -> "state dump: #{JSON.stringify buildExpensiveSnapshot()}"
```

## API

### `EvelentLog.createLogger(options)`

| Option         | Default     | Description                                                            |
| -------------- | ----------- | ---------------------------------------------------------------------- |
| `level`        | `'info'`    | Minimum level to emit (name or number).                                |
| `name`         | `null`      | Logger name included on every record.                                  |
| `bindings`     | `null`      | Object of fields merged into every record.                             |
| `file`         | —           | File transport options (or a filename string). Enables file output.    |
| `console`      | auto        | `true`/options to enable console output. On by default if no sink set. |
| `stream`       | —           | A writable stream, or `StreamTransport` options.                       |
| `transports`   | —           | Provide your own transport instances (overrides the above).            |
| `handleExit`   | `true`      | Flush synchronously on `exit`/`SIGINT`/`SIGTERM`.                       |
| `timeProvider` | `Date.now`  | Custom timestamp source.                                               |

Returns a `Logger` with `trace`, `debug`, `info`, `warn`, `error`, `fatal`,
plus `log(level, msg, fields)`, `setLevel`, `isLevelEnabled`, `child`, `flush`,
`flushSync`, and `close(callback)`.

Each level method accepts `(message, fields)`:

```coffee
log.info 'order placed', {orderId: 7, total: 42.5}
log.info {orderId: 7}            # object-only: structured fields, no message
log.info -> "lazy #{compute()}"  # function: evaluated only if enabled
```

### Transports

- **`FileTransport`** — batched async writes, optional size-based rotation,
  backpressure guard, `flushSync` for shutdown.
- **`ConsoleTransport`** — colored text to stdout; errors and above to stderr.
- **`StreamTransport`** — write NDJSON to any Node writable (sockets, gzip,
  HTTP), honouring stream backpressure.

```coffee
{FileTransport, ConsoleTransport, jsonFormatter, textFormatter} = require 'evelentlog'

log = EvelentLog.createLogger
  level: 'info'
  transports: [
    new FileTransport filename: 'logs/app.log', format: jsonFormatter()
    new ConsoleTransport color: true, format: textFormatter(color: true)
  ]
```

### File transport options

| Option           | Default    | Description                                       |
| ---------------- | ---------- | ------------------------------------------------- |
| `filename`       | (required) | Path to the log file.                             |
| `format`         | NDJSON     | Formatter function `(entry) -> string`.           |
| `flushInterval`  | `1000` ms  | Max time before a non-full batch is flushed.      |
| `flushBytes`     | `65536`    | Flush once the pending batch reaches this size.   |
| `maxBufferBytes` | `16 MiB`   | Drop lines past this in-memory limit.             |
| `maxSize`        | `0`        | Rotate when the file exceeds this size (0 = off). |
| `maxFiles`       | `5`        | Number of rotated generations to retain.          |

Observe drops via `transport.droppedLines` / `transport.droppedBytes`.

## Examples & benchmark

```bash
node ../bin/es -c -o examples examples/*.es   # compile examples
node examples/basic.js
node examples/benchmark.js 500000             # throughput test
```
