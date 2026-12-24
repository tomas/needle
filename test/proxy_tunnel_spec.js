var needle = require('./../'),
    http   = require('http'),
    https  = require('https'),
    net    = require('net'),
    fs     = require('fs'),
    should = require('should');

var proxy_port  = 11330,
    target_port = 11331,
    proxy_url   = 'http://127.0.0.1:' + proxy_port,
    target      = 'https://127.0.0.1:' + target_port;

describe('https through a proxy', function() {

  var proxy, server, connects, plain, seen, mode;

  before(function(done) {
    server = https.createServer({
      key  : fs.readFileSync(__dirname + '/keys/ssl.key'),
      cert : fs.readFileSync(__dirname + '/keys/ssl.cert')
    }, function(req, res) {
      var body = '';
      req.on('data', function(d) { body += d });
      req.on('end', function() {
        seen.push({ sni: req.socket.servername, url: req.url, headers: req.headers, body: body });
        if (req.url == '/redirect') {
          res.writeHead(302, { 'Location': '/target' });
          return res.end();
        }
        if (req.url == '/digest' && !req.headers['authorization']) {
          res.writeHead(401, { 'WWW-Authenticate': 'Digest realm="r", nonce="n", qop="auth"' });
          return res.end();
        }
        res.end('secret');
      });
    });

    proxy = http.createServer(function(req, res) {
      plain.push(req);
      res.end('plain');
    });

    proxy.on('connect', function(req, client) {
      connects.push(req);
      client.on('error', function() { });
      if (mode == 'hang') return;
      if (mode == 'refuse') return client.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n');

      var upstream = net.connect(target_port, '127.0.0.1', function() {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        upstream.pipe(client);
        client.pipe(upstream);
      });
      upstream.on('error', function() { client.destroy() });
    });

    server.listen(target_port, function() {
      proxy.listen(proxy_port, done);
    });
  })

  after(function() {
    proxy.close();
    server.close();
  })

  beforeEach(function() {
    connects = [];
    plain = [];
    seen = [];
    mode = null;
  })

  function opts(extra) {
    var result = { proxy: proxy_url, rejectUnauthorized: false };
    for (var key in extra) result[key] = extra[key];
    return result;
  }

  it('sends only CONNECT to the proxy', function(done) {
    var options = opts({ username: 'u', password: 'p', cookies: { c: '1' }, proxy_user: 'a', proxy_pass: 'b' });

    needle.get(target + '/path?token=x', options, function(err, resp) {
      should.not.exist(err);
      resp.body.toString().should.eql('secret');
      plain.length.should.eql(0);
      connects[0].url.should.eql('127.0.0.1:' + target_port);
      should.exist(connects[0].headers['proxy-authorization']);
      should.not.exist(connects[0].headers['authorization']);
      should.not.exist(connects[0].headers['cookie']);
      seen[0].url.should.eql('/path?token=x');
      should.exist(seen[0].headers['authorization']);
      should.not.exist(seen[0].headers['proxy-authorization']);
      done();
    })
  })

  it('sends a request body', function(done) {
    needle.post(target, 'foo=bar', opts(), function(err) {
      should.not.exist(err);
      seen[0].body.should.eql('foo=bar');
      done();
    })
  })

  it('sends a stream body', function(done) {
    needle.post(target, fs.createReadStream(__filename), opts(), function(err) {
      should.not.exist(err);
      seen[0].body.should.eql(fs.readFileSync(__filename).toString());
      done();
    })
  })

  it('opens a new tunnel when following a redirect', function(done) {
    needle.get(target + '/redirect', opts({ follow_max: 1 }), function(err, resp) {
      should.not.exist(err);
      resp.body.toString().should.eql('secret');
      connects.length.should.eql(2);
      done();
    })
  })

  it('works with digest auth', function(done) {
    needle.get(target + '/digest', opts({ username: 'u', password: 'p', auth: 'digest' }), function(err, resp) {
      should.not.exist(err);
      resp.statusCode.should.eql(200);
      seen[1].headers['authorization'].should.containEql('uri="/digest"');
      done();
    })
  })

  it('takes TLS options from a custom agent', function(done) {
    var agent = new https.Agent({ rejectUnauthorized: false });
    needle.get(target, { proxy: proxy_url, agent: agent }, function(err, resp) {
      should.not.exist(err);
      resp.body.toString().should.eql('secret');
      done();
    })
  })

  it('verifies the certificate of the target', function(done) {
    needle.get(target, { proxy: proxy_url }, function(err) {
      should.exist(err);
      seen.length.should.eql(0);
      done();
    })
  })

  it('returns an error for a bad key or cert', function(done) {
    needle.get(target, opts({ key: 'nope', cert: 'nope' }), function(err) {
      should.exist(err);
      seen.length.should.eql(0);
      done();
    })
  })

  it('takes the server name from the Host header', function(done) {
    needle.get(target, opts({ headers: { host: 'other.test:8443' } }), function(err) {
      should.not.exist(err);
      seen[0].sni.should.eql('other.test');
      done();
    })
  })

  if (typeof AbortController != 'undefined') {
    it('skips the proxy if the signal was already aborted', function(done) {
      var controller = new AbortController();
      controller.abort();
      needle.get(target, opts({ signal: controller.signal }), function(err) {
        err.code.should.eql('ABORT_ERR');
        setTimeout(function() { connects.length.should.eql(0); done() }, 50);
      })
    })
  }

  it('reports the status if the proxy refuses',function(done) {
    mode = 'refuse';
    needle.get(target, opts(), function(err) {
      err.statusCode.should.eql(407);
      plain.length.should.eql(0);
      done();
    })
  })

  it('honours open_timeout while connecting', function(done) {
    mode = 'hang';
    needle.get(target, opts({ open_timeout: 100 }), function(err) {
      should.exist(err);
      done();
    })
  })

  it('can be aborted while connecting', function(done) {
    mode = 'hang';
    var stream = needle.get(target, opts(), function(err) {
      should.exist(err);
      done();
    })
    setTimeout(function() { stream.abort() }, 50);
  })

  it('can be turned off with proxy_tunnel: false', function(done) {
    needle.get(target, opts({ proxy_tunnel: false }), function(err, resp) {
      should.not.exist(err);
      resp.body.toString().should.eql('plain');
      plain[0].url.should.eql(target);
      connects.length.should.eql(0);
      done();
    })
  })

  it('does not tunnel http targets', function(done) {
    needle.get('http://example.test/', { proxy: proxy_url }, function(err, resp) {
      should.not.exist(err);
      resp.body.toString().should.eql('plain');
      connects.length.should.eql(0);
      done();
    })
  })

})
