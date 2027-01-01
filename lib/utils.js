var fs = require('fs'),
    url = require('url'),
    stream = require('stream');

// prepends http:// unless the URL starts with a protocol. 'http' can also be part of the host,
// the path or the query, so checking whether it's present isn't enough.
function ensure_protocol(uri) {
  return /^\s*https?:\/\//i.test(uri) ? uri : uri.replace(/^(\/\/)?/, 'http://');
}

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

  // match against the hostname only: an entry that merely appears in the
  // path, query string or userinfo must not bypass the proxy.
  var parsed;
  try {
    parsed = url.parse(uri.indexOf('://') == -1 ? 'http://' + uri : uri);
  } catch (err) {
    return true; // url.parse() throws if the host is invalid
  }
  if (!parsed.hostname) return true;

  var hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  var port = parsed.port || (parsed.protocol == 'https:' ? '443' : '80');

  var pattern_list = no_proxy.split(/[\s,]+/);
  for (var i in pattern_list) {
    var pattern = pattern_list[i].trim().toLowerCase();
    if (!pattern) continue;
    if (pattern == '*') return false;

    // entries are hostnames, but tolerate a scheme (and path) if present
    var scheme = pattern.match(/^[a-z][a-z0-9+.-]*:\/\//);
    if (scheme) pattern = pattern.slice(scheme[0].length).split('/')[0];

    // an entry may carry a port (host:port); without one it matches any port.
    // a bare IPv6 entry contains several colons and carries no port.
    var entry_port = pattern.match(/^\[(.+)\](?::(\d+))?$/) ||
                     (pattern.indexOf(':') == pattern.lastIndexOf(':') &&
                      pattern.match(/^(.+):(\d+)$/));
    if (entry_port) {
      if (entry_port[2] && entry_port[2] != port) continue;
      pattern = entry_port[1];
    }

    // ".example.com" and "*.example.com" match subdomains only, while a
    // bare "example.com" matches the host itself and its subdomains.
    var subdomains_only = pattern.indexOf('*.') == 0 || pattern[0] == '.';
    var domain = pattern.replace(/^\*?\./, '').replace(/\.$/, '');
    if (!domain) continue;

    if (hostname == domain && !subdomains_only) return false;
    if (hostname.length > domain.length &&
        hostname.slice(-domain.length - 1) == '.' + domain)
      return false;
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

// Older ReadStreams ignore an end with no start (nodejs/node#19329).
function supports_end_without_start() {
  var version = typeof process != 'undefined' && process.versions && process.versions.node;
  if (!version) return false;

  var v = version.split('.').map(Number);
  return v[0] > 9 ||
    (v[0] == 9 && v[1] >= 9) ||
    (v[0] == 8 && (v[1] > 11 || v[1] == 11 && v[2] >= 2)) ||
    (v[0] == 6 && (v[1] > 14 || v[1] == 14 && v[2] >= 2));
}

function get_stream_length(stream, given_length, cb) {
  if (given_length > 0)
    return cb(given_length);

  var file = typeof fs.ReadStream == 'function' && stream instanceof fs.ReadStream;
  var start = stream.start || 0;
  var end = Infinity;

  // The end is inclusive, but a file can run out of bytes before it.
  if (typeof stream.end == 'number' && stream.end !== Infinity &&
      (stream.start !== void 0 || file && supports_end_without_start()))
    end = stream.end + 1;

  if (!file && end !== Infinity)
    return cb(end - start);

  function on_stat(err, stat) {
    cb(stat ? Math.max(0, Math.min(stat.size, end) - start) : null);
  }

  if (file && typeof stream.fd == 'number')
    fs.fstat(stream.fd, on_stat);
  else if (stream.path)
    fs.stat(stream.path, on_stat);
  else
    cb(null);
}

// returns a new stream for the same part of the file, or nothing if it isn't a file stream.
function reopen_stream(stream) {
  if (!(stream instanceof fs.ReadStream) || !stream.path) return;

  var opts = { encoding: stream._readableState.encoding };
  if (stream.start !== void 0) opts.start = stream.start;
  if (stream.end !== void 0) opts.end = stream.end;

  var copy = fs.createReadStream(stream.path, opts);
  copy.reopened = true;
  return copy;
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
  ensure_protocol: ensure_protocol,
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
  reopen_stream: reopen_stream,
  pump_streams: pump_streams
}