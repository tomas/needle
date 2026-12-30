//////////////////////////////////////////
// Needle -- HTTP Client for Node.js
// Written by Tomás Pollak <tomas@forkhq.com>
// (c) 2012-2023 - Fork Ltd.
// MIT Licensed
//////////////////////////////////////////

var fs          = require('fs'),
    net         = require('net'),
    http        = require('http'),
    https       = require('https'),
    url         = require('url'),
    stream      = require('stream'),
    debug       = require('util').debuglog('needle'),
    stringify   = require('./querystring').build,
    multipart   = require('./multipart'),
    auth        = require('./auth'),
    cookies     = require('./cookies'),
    parsers     = require('./parsers'),
    decoder     = require('./decoder'),
    utils       = require('./utils'),
    tunnel      = require('./tunnel'),
    randomBytes = require('crypto').randomBytes;

//////////////////////////////////////////
// variabilia

var version     = require('../package.json').version;

var user_agent  = 'Needle/' + version;
user_agent     += ' (Node.js ' + process.version + '; ' + process.platform + ' ' + process.arch + ')';

var tls_options = 'pfx key passphrase cert ca ciphers rejectUnauthorized secureProtocol checkServerIdentity family';

// older versions of node (< 0.11.4) prevent the runtime from exiting
// because of connections in keep-alive state. so if this is the case
// we'll default new requests to set a Connection: close header.
var close_by_default = !http.Agent || http.Agent.defaultMaxSockets != Infinity;

// see if we have Object.assign. otherwise fall back to util._extend
var extend = Object.assign ? Object.assign : require('util')._extend;

// these are the status codes that Needle interprets as redirects.
var redirect_codes = [301, 302, 303, 307, 308];

//////////////////////////////////////////
// decompressors for gzip/deflate/br bodies

function bind_opts(fn, options) {
  return fn.bind(null, options);
}

var decompressors = {};

try {

  var zlib = require('zlib');

  // Enable Z_SYNC_FLUSH to avoid Z_BUF_ERROR errors (Node PR #2595)
  var zlib_options = {
    flush: zlib.Z_SYNC_FLUSH,
    finishFlush: zlib.Z_SYNC_FLUSH
  };

  var br_options = {
    flush: zlib.BROTLI_OPERATION_FLUSH,
    finishFlush: zlib.BROTLI_OPERATION_FLUSH
  };

  decompressors['x-deflate'] = bind_opts(zlib.Inflate, zlib_options);
  decompressors['deflate']   = bind_opts(zlib.Inflate, zlib_options);
  decompressors['x-gzip']    = bind_opts(zlib.Gunzip, zlib_options);
  decompressors['gzip']      = bind_opts(zlib.Gunzip, zlib_options);
  if (typeof zlib.BrotliDecompress === 'function') {
    decompressors['br']      = bind_opts(zlib.BrotliDecompress, br_options);
  }

} catch(e) { /* zlib not available */ }

// ignore inherited keys, as the server picks them (e.g. 'constructor')
function lookup(table, key) {
  if (Object.prototype.hasOwnProperty.call(table, key)) return table[key];
}

//////////////////////////////////////////
// options and aliases

var defaults = {
  // data
  boundary                : '', // random per request
  encoding                : 'utf8',
  parse_response          : 'all', // same as true. valid options: 'json', 'xml' or false/null
  proxy                   : null,

  // agent & headers
  agent                   : null,
  headers                 : {},
  accept                  : '*/*',
  user_agent              : user_agent,

  // numbers
  open_timeout            : 10000,
  response_timeout        : 0,
  read_timeout            : 0,
  follow_max              : 0,
  stream_length           : -1,

  // custom redirect check
  follow_if               : null,

  // abort signal
  signal                  : null,

  // booleans
  compressed              : false,
  decode_response         : true,
  parse_cookies           : true,
  follow_set_cookies      : false,
  follow_set_referer      : false,
  follow_keep_method      : false,
  follow_if_same_host     : false,
  follow_if_same_protocol : false,
  follow_if_same_location : false,
  use_proxy_from_env_var  : true,
  proxy_tunnel            : true // CONNECT for https targets
}

var aliased = {
  options: {
    decode  : 'decode_response',
    parse   : 'parse_response',
    timeout : 'open_timeout',
    follow  : 'follow_max'
  },
  inverted: {}
}

// only once, invert aliased keys so we can get passed options.
Object.keys(aliased.options).map(function(k) {
  var value = aliased.options[k];
  aliased.inverted[value] = k;
});

//////////////////////////////////////////
// helpers

function keys_by_type(type) {
  return Object.keys(defaults).map(function(el) {
    if (defaults[el] !== null && defaults[el].constructor == type)
      return el;
  }).filter(function(el) { return el })
}

//////////////////////////////////////////
// the main act

function Needle(method, uri, data, options, callback) {
  // if (!(this instanceof Needle)) {
  //   return new Needle(method, uri, data, options, callback);
  // }

  if (typeof uri !== 'string')
    throw new TypeError('URL must be a string, not ' + uri);

  this.method   = method.toLowerCase();
  this.uri      = uri;
  this.data     = data;

  if (typeof options == 'function') {
    this.callback = options;
    this.options  = {};
  } else {
    this.callback = callback;
    this.options  = options;
  }

}

Needle.prototype.setup = function(uri, options) {

  function get_option(key, fallback) {
    // if original is in options, return that value
    if (typeof options[key] != 'undefined') return options[key];

    // otherwise, return value from alias or fallback/undefined
    return typeof options[aliased.inverted[key]] != 'undefined'
                ? options[aliased.inverted[key]] : fallback;
  }

  function check_value(expected, key) {
    var value = get_option(key),
        type  = typeof value;

    if (type != 'undefined' && type != expected)
      throw new TypeError(type + ' received for ' + key + ', but expected a ' + expected);

    return (type == expected) ? value : defaults[key];
  }

  //////////////////////////////////////////////////
  // the basics

  var config = {
    http_opts : {
      agent: get_option('agent', defaults.agent),
      localAddress: get_option('localAddress', undefined),
      lookup: get_option('lookup', undefined),
      signal: get_option('signal', defaults.signal)
    }, // passed later to http.request() directly
    headers   : {},
    output    : options.output,
    proxy     : get_option('proxy', defaults.proxy),
    follow_if : get_option('follow_if', defaults.follow_if),
    parser    : get_option('parse_response', defaults.parse_response),
    encoding  : options.encoding || (options.multipart ? 'binary' : defaults.encoding)
  }

  keys_by_type(Boolean).forEach(function(key) {
    config[key] = check_value('boolean', key);
  })

  keys_by_type(Number).forEach(function(key) {
    config[key] = check_value('number', key);
  })

  if (config.http_opts.signal && !(config.http_opts.signal instanceof AbortSignal))
    throw new TypeError(typeof config.http_opts.signal + ' received for signal, but expected an AbortSignal');

  if (config.follow_if !== null && typeof config.follow_if != 'function')
    throw new TypeError(typeof config.follow_if + ' received for follow_if, but expected a function');

  // populate http_opts with given TLS options
  var agent = config.http_opts.agent, conflict = false;
  tls_options.split(' ').forEach(function(key) {
    if (typeof options[key] != 'undefined') {
      config.http_opts[key] = options[key];
      if (agent && agent.options && key in agent.options && agent.options[key] !== options[key])
        conflict = true;
    }
  });

  // the agent's options win over ours, so use a one-off copy. never modify the caller's.
  if (conflict && agent.constructor === https.Agent)
    config.http_opts.agent = new https.Agent(extend(extend(extend({}, agent.options), tls_settings(config.http_opts)), { keepAlive: false }));

  //////////////////////////////////////////////////
  // headers, cookies

  for (var key in defaults.headers)
    config.headers[key] = defaults.headers[key];

  config.headers['accept'] = options.accept || defaults.accept;
  config.headers['user-agent'] = options.user_agent || defaults.user_agent;

  if (options.content_type)
    config.headers['content-type'] = options.content_type;

  // set connection header if opts.connection was passed, or if node < 0.11.4 (close)
  if (options.connection || close_by_default)
    config.headers['connection'] = options.connection || 'close';

  if ((options.compressed || defaults.compressed) && typeof zlib != 'undefined')
    config.headers['accept-encoding'] = decompressors['br'] ? 'gzip, deflate, br' : 'gzip, deflate';

  if (options.cookies)
    config.headers['cookie'] = cookies.write(options.cookies);

  //////////////////////////////////////////////////
  // basic/digest auth

  // kept in locals, so the caller's options aren't modified.
  var username = options.username,
      password = options.password;

  var url_auth = utils.get_url_auth(uri);
  if (url_auth) { // url contains user:pass@host, so use that.
    username = url_auth[0];
    password = url_auth[1];
  }

  if (username) {
    if (options.auth && (options.auth == 'auto' || options.auth == 'digest')) {
      config.credentials = [username, password];
      config.digest_only = options.auth == 'digest';
    } else {
      config.headers['authorization'] = auth.basic(username, password);
    }
  }

  if (config.use_proxy_from_env_var) {
    var env_proxy = utils.get_env_var(['HTTP_PROXY', 'HTTPS_PROXY'], true);
    if (!config.proxy && env_proxy) config.proxy = env_proxy;
  }

  // if proxy is present, set auth header from either url or proxy_user option.
  if (config.proxy) {
    if (!config.use_proxy_from_env_var || utils.should_proxy_to(uri)) {
      config.proxy = utils.ensure_protocol(config.proxy);

      var proxy_user = options.proxy_user,
          proxy_pass = options.proxy_pass;

      var proxy_auth = utils.get_url_auth(config.proxy);
      if (proxy_auth) {
        proxy_user = proxy_auth[0];
        proxy_pass = proxy_auth[1];
      }

      if (proxy_user)
        config.headers['proxy-authorization'] = auth.basic(proxy_user, proxy_pass);
    } else {
      delete config.proxy;
    }
  }

  // now that all our headers are set, overwrite them if instructed.
  for (var h in options.headers)
    config.headers[h.toLowerCase()] = options.headers[h];

  config.uri_modifier = get_option('uri_modifier', null);

  return config;
}

Needle.prototype.start = function() {

  var out      = new stream.PassThrough({ objectMode: false }),
      uri      = this.uri,
      data     = this.data,
      method   = this.method,
      callback = (typeof this.options == 'function') ? this.options : this.callback,
      options  = this.options || {};

  // if no protocol is found on URL, prepend it.
  uri = utils.ensure_protocol(uri);

  var self = this, body, waiting = false, config = this.setup(uri, options);

  // unless options.json was set to false, assume boss also wants JSON if content-type matches.
  // for GETs only the exact type does, as JSON goes in the body and other data in the querystring.
  var mime = utils.parse_content_type(config.headers['content-type']).type,
      json = options.json || (options.json !== false && (method == 'get'
             ? config.headers['content-type'] == 'application/json'
             : /^application\/(.+\+)?json$/.test(mime)));

  if (data) {

    if (options.multipart) { // boss says we do multipart. so we do it.
      var boundary = options.boundary || defaults.boundary ||
                     'NeedleBoundary' + randomBytes(16).toString('hex');

      waiting = true;
      var building = true;
      multipart.build(data, boundary, function(err, parts) {
        if (err) {
          if (building) throw(err); // invalid data, so let the caller know right away.

          // a file couldn't be read. we're not in the caller's stack anymore, so don't throw.
          out.done = true;
          out.emit('err', err);
          return callback ? callback(err) : out.emit('done', err);
        }

        config.headers['content-type'] = 'multipart/form-data; boundary=' + boundary;
        next(parts);
      });
      building = false;

    } else if (utils.is_stream(data)) {

      if (method == 'get')
        throw new Error('Refusing to pipe() a stream via GET. Did you mean .post?');

      if (config.stream_length > 0 || (config.stream_length === 0 && data.path)) {
        // ok, let's get the stream's length and set it as the content-length header.
        // this prevents some servers from cutting us off before all the data is sent.
        waiting = true;
        utils.get_stream_length(data, config.stream_length, function(length) {
          data.length = length;
          next(data);
        })

      } else {
        // if the boss doesn't want us to get the stream's length, or if it doesn't
        // have a file descriptor for that purpose, then just head on.
        body = data;
      }

    } else if (Buffer.isBuffer(data)) {

      body = data; // use the raw buffer as request body.

    } else if (method == 'get' && !json) {

      // append the data to the URI as a querystring.
      uri = uri.replace(/\?.*|$/, '?' + stringify(data));

    } else { // string or object data, no multipart.

      // if string, leave it as it is, otherwise, stringify.
      body = (typeof(data) === 'string') ? data
             : json ? JSON.stringify(data) : stringify(data);

      // ensure we have a buffer so bytecount is correct.
      body = Buffer.from(body, config.encoding);
    }

  }

  function next(body) {
    if (body) {
      if (body.length) config.headers['content-length'] = body.length;

      // if no content-type was passed, determine if json or not.
      if (!config.headers['content-type']) {
        config.headers['content-type'] = json
        ? 'application/json; charset=utf-8'
        : 'application/x-www-form-urlencoded'; // no charset says W3 spec.
      }
    }

    // unless a specific accept header was set, assume json: true wants JSON back.
    if (options.json && (!options.accept && !(options.headers || {}).accept))
      config.headers['accept'] = 'application/json';

    self.send_request(1, method, uri, config, body, out, callback);
  }

  if (!waiting) next(body);
  return out;
}

Needle.prototype.get_request_opts = function(method, uri, config, tunneled) {
  var opts      = config.http_opts,
      proxy     = tunneled ? null : config.proxy,
      remote    = proxy ? url.parse(proxy) : url.parse(uri);

  opts.protocol = remote.protocol;
  opts.host     = remote.hostname;
  opts.port     = remote.port || (remote.protocol == 'https:' ? 443 : 80);
  opts.path     = proxy ? uri : remote.pathname + (remote.search || '');
  opts.method   = method;
  opts.headers  = config.headers;

  if (!opts.headers['host']) {
    // if using proxy, make sure the host header shows the final destination
    var target = proxy ? url.parse(uri) : remote;

    // IPv6 addresses need their brackets back, as url.parse() removes them
    opts.headers['host'] = net.isIPv6(target.hostname) ? '[' + target.hostname + ']' : target.hostname;

    // and if a non standard port was passed, append it to the port header
    if (target.port && [80, 443].indexOf(target.port) === -1) {
      opts.headers['host'] += ':' + target.port;
    }
  }

  return opts;
}

Needle.prototype.should_follow = function(location, config, original, resp) {
  if (!location) return false;

  // original is the request URL string, and location can be relative
  var target;
  try { // same parser as the redirect itself, so checks can't be fooled
    target = utils.resolve_url(location, original).toString();
    original = utils.resolve_url(original).toString();
  } catch (err) {
    return true; // invalid URL. send_request() reports it, but only if redirects are enabled
  }

  // first, check whether the requested location is actually different from the original
  // unless there's a custom function, as it decides on those too
  if (!config.follow_if && !config.follow_if_same_location && target === original)
    return false;

  if (config.follow_if_same_host && !utils.host_and_ports_match(original, target))
    return false; // host does not match, so not following

  if (config.follow_if_same_protocol && !utils.protocols_match(original, target))
    return false; // procotol does not match, so not following

  // no need to ask if redirects are disabled
  var follow_if = config.follow_if; // called on its own, so it doesn't get our config as 'this'
  if (follow_if)
    return config.follow_max > 0 && follow_if(target, original, resp);

  return true;
}

// TLS settings for the target, including any set on the agent.
function tls_settings(http_opts) {
  var agent_opts = (http_opts.agent && http_opts.agent.options) || {},
      settings   = {};

  tls_options.split(' ').forEach(function(key) {
    var value = typeof http_opts[key] != 'undefined' ? http_opts[key] : agent_opts[key];
    if (typeof value != 'undefined') settings[key] = value;
  });

  return settings;
}

// request options to send over an open tunnel
function tunneled_opts(opts, socket) {
  var copy = extend({}, opts);
  copy.headers = extend({}, opts.headers);
  delete copy.headers['proxy-authorization']; // only meant for the proxy
  copy.headers['connection'] = 'close'; // one tunnel per request
  delete copy.agent;
  copy.createConnection = function() { return socket };
  return copy;
}

// tunnel_socket is only passed once CONNECT has succeeded
Needle.prototype.send_request = function(count, method, uri, config, post_data, out, callback, tunnel_socket) {

  // the uri was already modified if we're coming back with a tunnel
  if (!tunnel_socket && typeof config.uri_modifier === 'function') {
    var modified_uri = config.uri_modifier(uri);
    debug('Modifying request URI', uri + ' => ' + modified_uri);
    uri = modified_uri;
  }

  var request,
      timer,
      returned     = 0,
      body_sent    = false,
      self         = this,
      tunneled     = !!config.proxy && config.proxy_tunnel && url.parse(uri).protocol == 'https:',
      request_opts = this.get_request_opts(method, uri, config, tunneled),
      protocol     = request_opts.protocol == 'https:' ? https : http,
      signal       = request_opts.signal;

  if (tunnel_socket) request_opts = tunneled_opts(request_opts, tunnel_socket);

  function unlisten_errors() {
    request.removeListener('error', had_error);

    // An error can still be fired after closing.  In particular, on macOS.
    // See also:
    //  - https://github.com/tomas/needle/issues/391
    //  - https://github.com/less/less.js/issues/3693
    //  - https://github.com/nodejs/node/issues/27916
    request.once('error', function() {});
  }

  function unlisten_signal() {
    if (signal) signal.removeEventListener('abort', abort_handler);
  }

  function done(err, resp) {
    if (returned++ > 0)
      return debug('Already finished, stopping here.');

    if (timer) clearTimeout(timer);
    out.done = true;

    unlisten_errors();
    unlisten_signal();

    // drop the connection if the server is still sending past the end of the body
    if (resp && resp.complete === false) resp.destroy();

    if (callback)
      return callback(err, resp, resp ? resp.body : undefined);

    // NOTE: this event used to be called 'end', but the behaviour was confusing
    // when errors ocurred, because the stream would still emit an 'end' event.
    out.emit('done', err);

    // trigger the 'done' event on streams we're being piped to, if any
    var pipes = out._readableState.pipes || [];
    if (!pipes.forEach) pipes = [pipes];
    pipes.forEach(function(st) { st.emit('done', err); })
  }

  function had_error(err) {
    debug('Request error', err);
    out.emit('err', err);
    done(err || new Error('Unknown error when making request.'));
  }

  function abort_handler() {
    out.emit('err', new Error('Aborted by signal.'));
    request.destroy();
  }

  function set_timeout(type, milisecs) {
    if (timer) clearTimeout(timer);
    if (milisecs <= 0) return;

    timer = setTimeout(function() {
      out.emit('timeout', type);
      request.destroy();
      // also invoke done() to terminate job on read_timeout
      if (type == 'read') done(new Error(type + ' timeout'));

      unlisten_signal();
    }, milisecs);
  }

  function listen_signal() {
    if (!signal) return;

    if (signal.aborted === true) {
      abort_handler();
    } else {
      signal.addEventListener('abort', abort_handler, { once: true });
    }
  }

  function expose_request() {
    out.abort = function() { request.destroy() }; // easier access
    out.request = request;
    return out;
  }

  if (tunneled && !tunnel_socket) {
    var tunnel_opts = {
      proxy_authorization : config.headers['proxy-authorization'],
      localAddress        : request_opts.localAddress,
      lookup              : request_opts.lookup,
      host                : config.headers['host'],
      signal              : signal,
      tls                 : tls_settings(request_opts)
    }

    debug('Opening tunnel through ' + config.proxy);
    request = tunnel.open(config.proxy, uri, tunnel_opts, function(socket) {
      if (returned) return socket.destroy(); // timed out or aborted

      clearTimeout(timer);
      unlisten_errors();
      unlisten_signal();

      try {
        self.send_request(count, method, uri, config, post_data, out, callback, socket);
      } catch (err) { // we're no longer in the caller's stack
        socket.destroy();
        had_error(err);
      }
    });

    set_timeout('open', config.open_timeout);
    request.on('error', had_error);
    listen_signal();
    return expose_request();
  }

  // errors thrown while handling a response can't reach the caller, so report them
  function safely(handler) {
    return function(resp) {
      try {
        handler(resp);
      } catch (err) {
        if (returned) throw err; // thrown by the caller's own callback
        request.destroy();
        had_error(err);
      }
    }
  }

  debug('Making request #' + count, request_opts);
  request = protocol.request(request_opts, safely(function(resp) {

    var headers = resp.headers;
    if (headers.location) headers.location = utils.decode_location(headers.location);

    debug('Got response', resp.statusCode, headers);
    out.emit('response', resp);

    set_timeout('read', config.read_timeout);

    // if we got cookies, parse them unless we were instructed not to. make sure to include any
    // cookies that might have been set on previous redirects.
    if (config.parse_cookies && (headers['set-cookie'] || config.previous_resp_cookies)) {
      resp.cookies = extend(config.previous_resp_cookies || {}, cookies.read(headers['set-cookie']));
      debug('Got cookies', resp.cookies);
    }

    // if redirect code is found, determine if we should follow it according to the given options.
    if (redirect_codes.indexOf(resp.statusCode) !== -1 && self.should_follow(headers.location, config, uri, resp)) {
      // clear timer before following redirects to prevent unexpected setTimeout consequence
      clearTimeout(timer);

      if (count <= config.follow_max) {
        var redirect_url;
        try {
          redirect_url = utils.resolve_url(headers.location, uri).toString();
        } catch (err) {
          resp.resume();
          return done(err);
        }

        var redirect_protocol = url.parse(redirect_url).protocol;

        if (redirect_protocol !== 'http:' && redirect_protocol !== 'https:') {
          var err = new TypeError('Unsupported redirect protocol: ' + redirect_protocol);
          err.code = 'ERR_INVALID_PROTOCOL';
          resp.resume();
          return done(err);
        }

        out.emit('redirect', headers.location);

        // unless 'follow_keep_method' is true, rewrite the request to GET before continuing.
        if (!config.follow_keep_method) {
          method    = 'GET';
          post_data = null;
          delete config.headers['content-length']; // in case the original was a multipart POST request.
        }

        // compare the resolved target: a relative Location has no host of its own.
        if (utils.host_and_ports_match(redirect_url, uri)) {

          // if follow_set_cookies is true, insert cookies in the next request's headers.
          // we set both the original request cookies plus any response cookies we might have received.
          if (config.follow_set_cookies) {
            var request_cookies = cookies.read(config.headers['cookie']);
            config.previous_resp_cookies = resp.cookies;
            if (Object.keys(request_cookies).length || Object.keys(resp.cookies || {}).length) {
              config.headers['cookie'] = cookies.write(extend(request_cookies, resp.cookies));
            }

          } else {
            // set response cookies if present, otherwise remove header
            // if (resp.cookies && Object.keys(resp.cookies).length)
            //   config.headers['cookie'] = cookies.write(resp.cookies);
            // else
              delete config.headers['cookie'];
          }

          // the host and port match, but a scheme change (e.g. https -> http) is
          // still cross-origin, so authentication headers must not be carried over.
          if (!utils.protocols_match(redirect_url, uri)) {
            delete config.headers['authorization'];
            delete config.credentials;
          }
        } else {
          delete config.headers['cookie'];
          delete config.headers['authorization'];
          delete config.credentials;
        }

        // proxy credentials belong to the proxy. if there is one, the next request goes through it too.
        if (!config.proxy && !(utils.host_and_ports_match(headers.location, uri) && utils.protocols_match(headers.location, uri)))
          delete config.headers['proxy-authorization'];

        if (config.follow_set_referer)
          config.headers['referer'] = encodeURI(uri); // the original, not the destination URL.

        config.headers['host'] = null; // clear previous Host header to avoid conflicts.

        debug('Redirecting to ' + redirect_url);
        resp.resume(); // discard the body so the socket is released
        unlisten_errors();
        unlisten_signal();
        return self.send_request(++count, method, redirect_url, config, post_data, out, callback);
      } else if (config.follow_max > 0) {
        resp.resume();
        return done(new Error('Max redirects reached. Possible loop in: ' + headers.location));
      }
    }

    // if auth is requested and credentials were not passed, resend request, provided we have user/pass.
    if (resp.statusCode == 401 && headers['www-authenticate'] && config.credentials) {
      if (!config.headers['authorization']) { // only if authentication hasn't been sent
        var challenge = headers['www-authenticate'],
            // with auth: 'digest', never send the password in a Basic header
            auth_header = (!config.digest_only || /^digest /i.test(challenge))
              && auth.header(challenge, config.credentials, request_opts);

        // this request has already consumed the stream, so the next one needs a new copy. if there's
        // no way to get one, pass on the 401 instead of sending an empty body.
        var streaming = post_data && utils.is_stream(post_data),
            next_data = auth_header && streaming ? utils.reopen_stream(post_data) : post_data;

        if (auth_header && (next_data || !streaming)) {
          config.headers['authorization'] = auth_header;
          clearTimeout(timer); // the next request sets its own
          unlisten_signal();
          resp.resume(); // discard the 401 body so the socket is released
          if (streaming && !body_sent) {
            clearTimeout(timer); // or it fires later, while the file is being sent again
            request.destroy(); // stop the upload that was refused
            if (!stream.pipeline) post_data.destroy(); // node < 10 doesn't close the file for us
          }
          return self.send_request(count, method, uri, config, next_data, out, callback);
        }
      }
    }

    // ok, so we got a valid (non-redirect & authorized) response. let's notify the stream guys.
    out.emit('header', resp.statusCode, headers);
    out.emit('headers', headers);

    var pipeline      = [],
        mime          = utils.parse_content_type(headers['content-type']),
        text_response = mime.type && (mime.type.indexOf('text/') != -1 || !!mime.type.match(/(\/|\+)(xml|json)$/));

    // Responses to HEAD requests and 204/304 responses never have a body, even if they describe one.
    var bodyless = method.toLowerCase() == 'head' || resp.statusCode == 204 || resp.statusCode == 304;

    // To start, if our body is compressed and we're able to inflate it, do it.
    var inflate = !bodyless && lookup(decompressors, headers['content-encoding']);
    if (inflate) {

      var decompressor = inflate();

      // make sure we catch errors triggered by the decompressor.
      decompressor.on('error', had_error);
      pipeline.push(decompressor);
    }

    // output files get the body as is, since parsed objects can't be written.
    var to_file = config.output && resp.statusCode == 200,
        parser  = !to_file && config.parser && lookup(parsers, mime.type);

    // If parse is enabled and we have a parser for it, then go for it.
    if (parser && parser.fn) { // parsers.use is not a parser

      // If a specific parser was requested, make sure we don't parse other types.
      var parser_name = config.parser.toString().toLowerCase();
      if (['xml', 'json'].indexOf(parser_name) == -1 || parser.name == parser_name) {

        // OK, so either we're parsing all content types or the one requested matches.
        out.parser = parser.name;
        pipeline.push(parser.fn());

        // Set objectMode on out stream to improve performance.
        out._writableState.objectMode = true;
        out._readableState.objectMode = true;
      }

    // If we're not parsing, and unless decoding was disabled, we'll try
    // decoding non UTF-8 bodies to UTF-8, using the iconv-lite library.
    } else if (text_response && config.decode_response && mime.charset) {
      pipeline.push(decoder(mime.charset));
    }

    // And `out` is the stream we finally push the decoded/parsed output to.
    pipeline.push(out);

    // Now, release the kraken!
    utils.pump_streams([resp].concat(pipeline), function(err) {
      if (err) debug(err)

      // on node v8.x, if an error ocurrs on the receiving end,
      // then we want to abort the request to avoid having dangling sockets
      if (err && err.message == 'write after end') request.destroy();

      // if the response was cut short 'end' never fires, so finish the job here.
      if (err && !returned) {
        if (out.file) out.file.end();
        had_error(err);
      }
    });

    // If the user has requested and output file, pipe the output stream to it.
    // In stream mode, we will still get the response stream to play with.
    if (to_file) {

      // for some reason, simply piping resp to the writable stream doesn't
      // work all the time (stream gets cut in the middle with no warning).
      // so we'll manually need to do the readable/write(chunk) trick.
      var file = fs.createWriteStream(config.output);
      file.on('error', had_error);

      out.on('end', function() {
        if (file.writable) file.end();
      });

      file.on('close', function() {
        delete out.file;
      })

      out.on('readable', function() {
        var chunk;
        while ((chunk = this.read()) !== null) {
          if (file.writable) file.write(chunk);

          // if callback was requested, also push it to resp.body
          if (resp.body) resp.body.push(chunk);
        }
      })

      out.file = file;
    }

    // Only aggregate the full body if a callback was requested.
    if (callback) {
      resp.raw   = [];
      resp.body  = [];
      resp.bytes = 0;

      // Gather and count the amount of (raw) bytes using a PassThrough stream.
      var clean_pipe = new stream.PassThrough();

      clean_pipe.on('readable', function() {
        var chunk;
        while ((chunk = this.read()) != null) {
          if (!Array.isArray(resp.raw)) continue; // body already ended, ignore the rest
          resp.bytes += chunk.length;
          resp.raw.push(chunk);
        }
      })

      utils.pump_streams([resp, clean_pipe], function(err) {
        if (err) debug(err);
      });

      // Listen on the 'readable' event to aggregate the chunks, but only if
      // file output wasn't requested. Otherwise we'd have two stream readers.
      if (!config.output || resp.statusCode != 200) {
        out.on('readable', function() {
          var chunk;
          while ((chunk = this.read()) !== null) {
            // We're either pushing buffers or objects, never strings.
            if (typeof chunk == 'string') chunk = Buffer.from(chunk);

            // Push all chunks to resp.body. We'll bind them in resp.end().
            resp.body.push(chunk);
          }
        })
      }
    }

    // And set the .body property once all data is in.
    out.on('end', function() {
      if (resp.body) { // callback mode

        // we want to be able to access to the raw data later, so keep a reference.
        resp.raw = Buffer.concat(resp.raw);

        // if parse was successful, we should have an array with one object
        if (resp.body[0] !== undefined && !Buffer.isBuffer(resp.body[0])) {

          // that's our body right there.
          resp.body = resp.body[0];

          // set the parser property on our response. we may want to check.
          if (out.parser) resp.parser = out.parser;

        } else { // we got one or several buffers. string or binary.
          resp.body = Buffer.concat(resp.body);

          // if we're here and parsed is true, it means we tried to but it didn't work.
          // so given that we got a text response, let's stringify it.
          if (text_response || out.parser) {
            try {
              resp.body = resp.body.toString();
            } catch (err) { // too long for a string
              return had_error(err);
            }
          }
        }
      }

      // if an output file is being written to, make sure the callback
      // is triggered after all data has been written to it.
      if (out.file) {
        out.file.on('close', function() {
          done(null, resp);
        })
      } else { // elvis has left the building.
        done(null, resp);
      }

    });

    // out.on('error', function(err) {
    //   had_error(err);
    //   if (err.code == 'ERR_STREAM_DESTROYED' || err.code == 'ERR_STREAM_PREMATURE_CLOSE') {
    //     request.abort();
    //   }
    // })

  })); // end request call

  // unless open_timeout was disabled, set a timeout to abort the request.
  set_timeout('open', config.open_timeout);

  // handle errors on the request object. things might get bumpy.
  request.on('error', had_error);

  // make sure timer is cleared if request is aborted (issue #257)
  request.once('abort', function() {
    if (timer) clearTimeout(timer);
  })

  // set response timeout once we get a valid socket
  request.once('socket', function(socket) {
    if (socket.connecting) {
      socket.once('connect', function() {
        set_timeout('response', config.response_timeout);
      })
    } else {
      set_timeout('response', config.response_timeout);
    }
  })

  if (post_data) {
    if (utils.is_stream(post_data)) {
      // request.finished is already true when the last bytes are still waiting to be written.
      request.once('finish', function() { body_sent = true; });

      // node < 10 has no pipeline(). a file that needle opened again has to be closed, and its
      // errors reported, here: the caller never sees that stream.
      if (!stream.pipeline && post_data.reopened) {
        request.once('close', function() { if (!body_sent && post_data.destroy) post_data.destroy(); });
        post_data.once('error', function() { request.destroy(); });
      }

      utils.pump_streams([post_data, request], function(err) {
        if (err) debug(err);
      });
    } else {
      request.write(post_data, config.encoding);
      request.end();
    }
  } else {
    request.end();
  }

  listen_signal(); // abort signal given, so handle it

  return expose_request();
}

//////////////////////////////////////////
// exports

function get_query(options) {
  return options ? (options.query || options.params) : null;
}

if (typeof Promise !== 'undefined') {
  module.exports = function() {
    var verb, args = [].slice.call(arguments);

    if (args[0].match(/\.|\//)) // first argument looks like a URL
      verb = (args.length > 2) ? 'post' : 'get';
    else
      verb = args.shift();

    return new Promise(function(resolve, reject) {
      // if head/get with two args (url, options) assume no data, except for a query passed in the options, as in needle.get()
      if (verb.match(/get|head/i) && args.length == 2)
        args.splice(1, 0, verb.match(/get/i) ? get_query(args[1]) : null);

      module.exports.request(verb, args[0], args[1], args[2], function(err, resp) {
        return err ? reject(err) : resolve(resp);
      });
    })
  }
}

module.exports.version = version;

module.exports.defaults = function(obj) {
  for (var key in obj) {
    var target_key = aliased.options[key] || key;

    if (defaults.hasOwnProperty(target_key) && typeof obj[key] != 'undefined') {
      if (target_key === 'follow_if') {
        if (obj[key] !== null && typeof obj[key] != 'function') // null removes it
          throw new TypeError('Invalid type for ' + key + ', should be Function');
      } else if (target_key != 'parse_response' && target_key != 'proxy' && target_key != 'agent' && target_key != 'signal') {
        // ensure type matches the original, except for proxy/parse_response that can be null/bool or string, and signal that can be null/AbortSignal
        var valid_type = defaults[target_key].constructor.name;

        if (obj[key].constructor.name != valid_type)
          throw new TypeError('Invalid type for ' + key + ', should be ' + valid_type);
      } else if (target_key === 'signal' && obj[key] !== null && !(obj[key] instanceof AbortSignal)) {
        throw new TypeError('Invalid type for ' + key + ', should be AbortSignal');
      }
      defaults[target_key] = obj[key];
    } else {
      throw new Error('Invalid property for defaults:' + target_key);
    }
  }

  return defaults;
}

'head get'.split(' ').forEach(function(method) {
  module.exports[method] = function(uri, options, callback) {
    return new Needle(method, uri, get_query(options), options, callback).start();
  }
})

'post put patch delete'.split(' ').forEach(function(method) {
  module.exports[method] = function(uri, data, options, callback) {
    return new Needle(method, uri, data, options, callback).start();
  }
})

module.exports.request = function(method, uri, data, opts, callback) {
  return new Needle(method, uri, data, opts, callback).start();
};
