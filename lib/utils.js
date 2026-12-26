var fs = require('fs'),
    url = require('url'),
    stream = require('stream');

function resolve_url(href, base) {
  if (url.URL)
    return new url.URL(href, base);

  // older Node version (< v6.13). url.resolve() does not escape non-ASCII characters in the path.
  var resolved = base ? url.resolve(base, href) : href;
  return resolved.replace(/[^\x00-\x7f]+/g, encodeURIComponent);
}

// Node reads header values as latin1, but some servers send the Location header in UTF-8.
// returns the UTF-8 text if the bytes are valid UTF-8, otherwise the value as it came.
function decode_location(location) {
  var decoded = Buffer.from(location, 'binary').toString('utf8');
  return decoded.indexOf('\ufffd') == -1 ? decoded : location;
}

function host_and_ports_match(url1, url2) {
  if (url1.indexOf('http') < 0) url1 = 'http://' + url1;
  if (url2.indexOf('http') < 0) url2 = 'http://' + url2;
  var a, b;
  try {
    a = url.parse(url1), b = url.parse(url2);
  } catch (err) {
    return false; // url.parse() throws if the host is invalid
  }

  return a.host == b.host
    && String(a.port || (a.protocol == 'https:' ? 443 : 80))
    == String(b.port || (b.protocol == 'https:' ? 443 : 80));
}

function protocols_match(url1, url2) {
  if (url1.indexOf('http') < 0) url1 = 'http://' + url1;
  if (url2.indexOf('http') < 0) url2 = 'http://' + url2;

  return url.parse(url1).protocol == url.parse(url2).protocol;
}

// returns [user, pass] if the URL contains them. an @ can also be part of the path or query,
// and only the first colon is a separator, as passwords can contain colons too.
function get_url_auth(uri) {
  var auth = uri.indexOf('@') !== -1 && url.parse(uri).auth;
  if (!auth) return null;

  var colon = auth.indexOf(':');
  return colon === -1 ? [auth] : [auth.slice(0, colon), auth.slice(colon + 1)];
}

// returns false if a no_proxy host or pattern matches given url
function should_proxy_to(uri) {
  var no_proxy = get_env_var(['NO_PROXY'], true);
  if (!no_proxy) return true;

  // previous (naive, simple) strategy
  // var host, hosts = no_proxy.split(',');
  // for (var i in hosts) {
  //   host = hosts[i];
  //   if (host_and_ports_match(host, uri)) {
  //     return false;
  //   }
  // }

  var pattern, pattern_list = no_proxy.split(/[\s,]+/);
  for (var i in pattern_list) {
    pattern = pattern_list[i];
    if (pattern.trim().length == 0) continue;

    // replace leading dot by asterisk, escape dots and finally replace asterisk by .*
    var regex = new RegExp(pattern.replace(/^\./, "*").replace(/[.]/g, '\\$&').replace(/\*/g, '.*'))
    if (uri.match(regex)) return false;
  }

  return true;
}

function get_env_var(keys, try_lower) {
  var val, i = -1, env = process.env;
  while (!val && i < keys.length-1) {
    val = env[keys[++i]];
    if (!val && try_lower) {
      val = env[keys[i].toLowerCase()];
    }
  }
  return val;
}

function parse_content_type(header) {
  if (!header || header === '') return {};

  var found, charset = 'utf8', arr = header.split(';');

  // parameter names are case-insensitive, and charset isn't necessarily the first one.
  for (var i = 1; i < arr.length; i++) {
    if (found = arr[i].match(/^\s*charset\s*=\s*(.+)/i)) {
      charset = found[1].trim();
      break;
    }
  }

  return { type: arr[0].trim().toLowerCase(), charset: charset };
}

function is_stream(obj) {
  return typeof obj.pipe === 'function';
}

function get_stream_length(stream, given_length, cb) {
  if (given_length > 0)
    return cb(given_length);

  if (stream.end !== void 0 && stream.end !== Infinity && stream.start !== void 0)
    return cb((stream.end + 1) - (stream.start || 0));

  fs.stat(stream.path, function(err, stat) {
    cb(stat ? stat.size - (stream.start || 0) : null);
  });
}

function pump_streams(streams, cb) {
  var finished = false;
  function done(err) {
    if (finished) return;
    finished = true;
    cb && cb(err);
  }

  // node < 12 doesn't report a response that is cut short.
  streams[0].once('aborted', function() {
    done(new Error('Premature close'));
  })

  if (stream.pipeline)
    return stream.pipeline.apply(null, streams.concat(done));

  var tmp = streams.shift();
  while (streams.length) {
    tmp = tmp.pipe(streams.shift());
    tmp.once('error', done);
  }
}

module.exports = {
  resolve_url: resolve_url,
  decode_location: decode_location,
  get_env_var: get_env_var,
  host_and_ports_match: host_and_ports_match,
  protocols_match: protocols_match,
  get_url_auth: get_url_auth,
  should_proxy_to: should_proxy_to,
  parse_content_type: parse_content_type,
  is_stream: is_stream,
  get_stream_length: get_stream_length,
  pump_streams: pump_streams
}