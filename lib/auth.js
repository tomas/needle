var createHash = require('crypto').createHash;

function get_header(header, credentials, opts) {
  // the auth-scheme is a case-insensitive token (RFC 9110, Section 11.1)
  var type = header.split(' ')[0].toLowerCase(),
      user = credentials[0],
      pass = credentials[1];

  if (type == 'digest') {
    return digest.generate(header, user, pass, opts.method, opts.path);
  } else if (type == 'basic') {
    return basic(user, pass);
  }
}

////////////////////
// basic

function md5(string) {
  return createHash('md5').update(string).digest('hex');
}

function basic(user, pass) {
  var str  = typeof pass == 'undefined' ? user : [user, pass].join(':');
  return 'Basic ' + Buffer.from(str).toString('base64');
}

////////////////////
// digest
// logic inspired from https://github.com/simme/node-http-digest-client

var digest = {};

digest.parse_header = function(header) {
  var challenge = {},
      // quoted values may contain commas and spaces (e.g. qop="auth-int,auth",
      // realm="IP Camera"), so capture them whole instead of stopping at the
      // first comma.
      regex = /(?:^|[\s,])([a-z0-9_-]+)\s*=\s*(?:"([^"]*)"|([^\s,]+))/gi,
      match;

  while ((match = regex.exec(header)) !== null) {
    // auth-param names are case-insensitive tokens too
    challenge[match[1].toLowerCase()] = match[2] !== undefined ? match[2] : match[3];
  }

  return challenge;
}

digest.update_nc = function(nc) {
  var max = 99999999;
  nc++;

  if (nc > max)
    nc = 1;

  var padding = new Array(8).join('0') + '';
  nc = nc + '';
  return padding.substr(0, 8 - nc.length) + nc;
}

digest.generate = function(header, user, pass, method, path) {

  var nc        = 1,
      cnonce    = null,
      challenge = digest.parse_header(header);

  if (!challenge.nonce) return; // unusable challenge

  if (typeof challenge.qop === 'string') {
    // qop is a list of options the client picks from (RFC 7616, Section
    // 3.4.1). HA2 below is the qop=auth form; answering with auth-int
    // would need the entity body hashed into HA2, so prefer auth whenever
    // the server offers it, regardless of the order in the list.
    var offered = challenge.qop.split(',').map(function(qop) {
      return qop.trim().toLowerCase();
    });
    challenge.qop = offered.indexOf('auth') !== -1 ? 'auth' : offered[0];
  }

  var ha1  = md5(user + ':' + challenge.realm + ':' + pass),
      ha2  = md5(method.toUpperCase() + ':' + path),
      resp = [ha1, challenge.nonce];

  if (typeof challenge.qop === 'string') {
    cnonce = md5(Math.random().toString(36)).substr(0, 8);
    nc     = digest.update_nc(nc);
    resp   = resp.concat(nc, cnonce);
    resp   = resp.concat(challenge.qop, ha2);
  } else {
    resp   = resp.concat(ha2);
  }

  var params = {
    uri      : path,
    realm    : challenge.realm,
    nonce    : challenge.nonce,
    username : user,
    response : md5(resp.join(':'))
  }

  if (challenge.qop) {
    params.qop = challenge.qop;
  }

  if (challenge.opaque) {
    params.opaque = challenge.opaque;
  }

  if (cnonce) {
    params.nc = nc;
    params.cnonce = cnonce;
  }

  header = []
  for (var k in params)
    header.push(k + '="' + params[k] + '"')

  return 'Digest ' + header.join(', ');
}

module.exports = {
  header : get_header,
  basic  : basic,
  digest : digest.generate
}
