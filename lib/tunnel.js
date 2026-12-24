// HTTPS through a proxy: CONNECT first, then TLS end to end.

var http  = require('http'),
    https = require('https'),
    net   = require('net'),
    tls   = require('tls'),
    url   = require('url');

// IP addresses are not valid SNI names
function sni(host) {
  return net.isIP(host) ? '' : host;
}

// like Node, take the TLS server name from the Host header
function server_name(header) {
  return net.isIP(header) ? header : header.replace(/:\d*$/, '').replace(/^\[|\]$/g, '');
}

// Calls back with a TLS socket to the target. Errors are emitted on the returned request.
exports.open = function(proxy_url, uri, opts, callback) {

  var proxy     = url.parse(proxy_url),
      target    = url.parse(uri),
      host      = target.hostname,
      authority = (net.isIPv6(host) ? '[' + host + ']' : host) + ':' + (target.port || 443),
      secure    = proxy.protocol == 'https:';

  var connect_opts = {
    method  : 'CONNECT',
    host    : proxy.hostname,
    port    : proxy.port || (secure ? 443 : 80),
    path    : authority,
    headers : { host: authority },
    agent   : false,
    family  : opts.tls.family
  }

  if (opts.signal) connect_opts.signal = opts.signal;

  if (opts.proxy_authorization)
    connect_opts.headers['proxy-authorization'] = opts.proxy_authorization;

  if (opts.localAddress) connect_opts.localAddress = opts.localAddress;
  if (opts.lookup) connect_opts.lookup = opts.lookup;

  if (secure) { // these verify the proxy itself
    connect_opts.servername = sni(proxy.hostname);
    if (opts.tls.ca) connect_opts.ca = opts.tls.ca;
    if (opts.tls.rejectUnauthorized === false) connect_opts.rejectUnauthorized = false;
  }

  var request = (secure ? https : http).request(connect_opts);

  request.once('connect', function(res, socket) {
    if (res.statusCode < 200 || res.statusCode > 299) {
      socket.destroy();
      var err = new Error('Proxy refused the tunnel: ' + res.statusCode + ' ' + res.statusMessage);
      err.statusCode = res.statusCode;
      return request.emit('error', err);
    }

    var name     = server_name(String(opts.host || host)),
        tls_opts = { socket: socket, host: name, servername: sni(name) };

    for (var key in opts.tls) tls_opts[key] = opts.tls[key];

    try {
      var secure_socket = tls.connect(tls_opts);
    } catch (e) { // bad key, cert, etc.
      socket.destroy();
      return request.emit('error', e);
    }

    callback(secure_socket);
  });

  request.end();
  return request;
}
