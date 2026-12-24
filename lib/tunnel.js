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
    agent   : false
  }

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
    if (res.statusCode !== 200) {
      socket.destroy();
      var err = new Error('Proxy refused the tunnel with status ' + res.statusCode);
      err.statusCode = res.statusCode;
      return request.emit('error', err);
    }

    var tls_opts = { socket: socket, host: host, servername: sni(host) };
    for (var key in opts.tls) tls_opts[key] = opts.tls[key];

    callback(tls.connect(tls_opts));
  });

  request.end();
  return request;
}
