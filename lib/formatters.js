  // Formatters turn a log `entry` into the string that a transport writes.

  // An `entry` is a plain object created once per log call by the Logger:
  //   { time, level, name, msg, bindings, fields }
  // Keeping it flat and predictable lets V8 keep these objects monomorphic, which
  // keeps formatting fast.
var COLORS, RESET, formatValue, jsonFormatter, levelName, textFormatter,
  hasProp = {}.hasOwnProperty;

({levelName} = require('./levels'));

// --- helpers ----------------------------------------------------------------

// Cheap, allocation-light value stringifier for the text formatter.
formatValue = function(value) {
  var error;
  switch (typeof value) {
    case 'string':
      return value;
    case 'number':
    case 'boolean':
      return '' + value;
    case 'undefined':
      return 'undefined';
    default:
      if (value === null) {
        return 'null';
      }
      try {
        return JSON.stringify(value);
      } catch (error1) {
        error = error1;
        return String(value);
      }
  }
};

// ANSI colors keyed by numeric level. Lookup is O(1).
COLORS = {
  10: '\x1b[90m', // trace  - bright black / grey
  20: '\x1b[34m', // debug  - blue
  30: '\x1b[32m', // info   - green
  40: '\x1b[33m', // warn   - yellow
  50: '\x1b[31m', // error  - red
  60: '\x1b[41m\x1b[97m' // fatal - white on red
};

RESET = '\x1b[0m';

// --- JSON formatter ---------------------------------------------------------

// Newline-delimited JSON (NDJSON). This is the recommended default for files:
// it is a single `JSON.stringify` call per line and is trivially machine
// parseable by log shippers (Loki, Elastic, Datadog, ...).
jsonFormatter = function(options = {}) {
  var newline, timeKey;
  newline = options.newline === false ? '' : '\n';
  timeKey = options.timeKey || 'time';
  return function(entry) {
    var k, record, ref, ref1, v;
    record = {};
    record[timeKey] = entry.time;
    record.level = entry.level;
    if (entry.name != null) {
      record.name = entry.name;
    }
    if (entry.msg != null) {
      record.msg = entry.msg;
    }
    if (entry.bindings != null) {
      ref = entry.bindings;
      for (k in ref) {
        if (!hasProp.call(ref, k)) continue;
        v = ref[k];
        record[k] = v;
      }
    }
    if (entry.fields != null) {
      ref1 = entry.fields;
      for (k in ref1) {
        if (!hasProp.call(ref1, k)) continue;
        v = ref1[k];
        record[k] = v;
      }
    }
    return JSON.stringify(record) + newline;
  };
};

// --- text formatter ---------------------------------------------------------

// Human readable single-line text. Good for the console during development.
textFormatter = function(options = {}) {
  var timeFn, useColor;
  useColor = options.color === true;
  timeFn = options.time || (function(ms) {
    return new Date(ms).toISOString();
  });
  return function(entry) {
    var color, k, line, name, parts, ref, ref1, upper, v;
    name = levelName(entry.level);
    upper = typeof name === 'string' ? name.toUpperCase() : name;
    parts = [timeFn(entry.time), upper];
    if (entry.name != null) {
      parts.push(`(${entry.name})`);
    }
    if (entry.msg != null) {
      parts.push(entry.msg);
    }
    if ((entry.bindings != null) || (entry.fields != null)) {
      if (entry.bindings != null) {
        ref = entry.bindings;
        for (k in ref) {
          if (!hasProp.call(ref, k)) continue;
          v = ref[k];
          parts.push(`${k}=${formatValue(v)}`);
        }
      }
      if (entry.fields != null) {
        ref1 = entry.fields;
        for (k in ref1) {
          if (!hasProp.call(ref1, k)) continue;
          v = ref1[k];
          parts.push(`${k}=${formatValue(v)}`);
        }
      }
    }
    line = parts.join(' ');
    if (useColor) {
      color = COLORS[entry.level] || '';
      if (color) {
        line = color + line + RESET;
      }
    }
    return line + '\n';
  };
};

module.exports = {jsonFormatter, textFormatter, formatValue, COLORS, RESET};
