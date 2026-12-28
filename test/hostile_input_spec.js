var needle  = require('./../'),
    cookies = require('./../lib/cookies'),
    http    = require('http'),
    fs      = require('fs'),
    path    = require('path'),
    should  = require('should');

var port = 11320,
    base = 'http://127.0.0.1:' + port,
    file = path.join(require('os').tmpdir(), 'needle-hostile.out');

describe('hostile or unusual input', function() {

  var server, reply, seen;

  before(function(done) {
    server = http.createServer(function(req, res) {
      var body = '';
      seen.push(req);
      req.on('data', function(d) { body += d });
      req.on('end', function() {
        req.body = body;
        reply(req, res);
      });
    }).listen(port, done);
  })

  after(function(done) {
    try { fs.unlinkSync(file) } catch(e) { }
    server.close(done);
  })

  beforeEach(function() {
    seen = [];
    respond(200, {});
  })

  function respond(status, headers, body) {
    reply = function(req, res) {
      res.writeHead(status, headers);
      res.end(body);
    }
  }

  ;[
    { 'Content-Encoding': 'constructor' },
    { 'Content-Encoding': 'toString' },
    { 'Content-Type': 'constructor' },
    { 'Content-Type': 'text/plain; charset=constructor' },
    { 'Content-Type': 'text/plain; charset=to_string' }
  ].forEach(function(headers) {
    it('handles ' + JSON.stringify(headers), function(done) {
      respond(200, headers, 'hello');
      needle.get(base, function(err, resp) {
        should.not.exist(err);
        resp.body.toString().should.eql('hello');
        done();
      })
    })
  })

  it('parses a long quoted cookie quickly', function() {
    var started = Date.now();
    cookies.read(['a="' + new Array(16000).join(' ') + 'x']);
    (Date.now() - started).should.be.below(500);
  })

  it('parses quoted and unquoted cookies as before', function() {
    cookies.read(['a="b"', 'c=" d "', 'e="f', 'g=""', 'h = i; Path=/']).should.eql({ a: 'b', c: 'd ', e: '"f', h: 'i' });
  })

  it('follows a redirect with a non latin-1 cookie', function(done) {
    reply = function(req, res) {
      if (req.url == '/next') return res.end(req.headers['cookie']);
      res.writeHead(302, { 'Set-Cookie': 'a=%E2%98%83', 'Location': base + '/next' });
      res.end();
    }
    needle.get(base, { follow_max: 1, follow_set_cookies: true }, function(err, resp) {
      should.not.exist(err);
      resp.body.toString().should.eql('a=%E2%98%83');
      done();
    })
  })

  ;['Digest', 'Digest '].forEach(function(challenge) {
    it('returns the 401 for an empty "' + challenge + '" challenge', function(done) {
      respond(401, { 'WWW-Authenticate': challenge });
      needle.get(base, { username: 'u', password: 'p', auth: 'digest' }, function(err, resp) {
        should.not.exist(err);
        resp.statusCode.should.eql(401);
        seen.length.should.eql(1);
        done();
      })
    })
  })

  it('does not answer a Basic challenge with auth: digest', function(done) {
    respond(401, { 'WWW-Authenticate': 'Basic realm="x"' });
    needle.get(base, { username: 'u', password: 'p', auth: 'digest' }, function(err) {
      should.not.exist(err);
      seen.length.should.eql(1);
      should.not.exist(seen[0].headers['authorization']);
      done();
    })
  })

  it('does not write URL or proxy credentials into options', function(done) {
    var opts = { proxy: 'http://a:b@127.0.0.1:' + port };

    needle.get('http://u:p@example.test/', opts, function(err) {
      should.not.exist(err);
      Object.keys(opts).should.eql(['proxy']);
      done();
    })
  })

  ;[
    ['application/json', '{"a":1}'],
    ['application/xml', '<a>1</a>']
  ].forEach(function(pair) {
    it('writes ' + pair[0] + ' responses to the output file', function(done) {
      respond(200, { 'Content-Type': pair[0] }, pair[1]);
      needle.get(base, { output: file }, function(err) {
        should.not.exist(err);
        setTimeout(function() {
          fs.readFileSync(file).toString().should.eql(pair[1]);
          done();
        }, 50);
      })
    })
  })

  it('uses a different multipart boundary on each request', function(done) {
    needle.post(base, { a: 'b' }, { multipart: true }, function() {
      needle.post(base, { a: 'b' }, { multipart: true }, function() {
        seen[0].headers['content-type'].should.not.eql(seen[1].headers['content-type']);
        done();
      })
    })
  })

  it('escapes quotes and newlines in multipart field names', function(done) {
    var data = {};
    data['a"\r\nX: y'] = 'b';
    needle.post(base, data, { multipart: true }, function() {
      seen[0].body.should.containEql('name="a%22%0D%0AX: y"\r\n');
      done();
    })
  })

  it('keeps non latin-1 field names from turning into quotes or newlines', function(done) {
    var data = {};
    data['x\u0122\u010d\u010aY: z'] = 'b';
    needle.post(base, data, { multipart: true }, function() {
      seen[0].body.should.not.containEql('"\r\nY: z');
      done();
    })
  })

  ;[
    ['localhost', false],
    ['127.0.0.1', true]
  ].forEach(function(pair) {
    it((pair[1] ? 'keeps' : 'drops') + ' credentials when redirected to ' + pair[0], function(done) {
      reply = function(req, res) {
        if (req.url == '/next') return res.end();
        res.writeHead(302, { 'Location': 'http://' + pair[0] + ':' + port + '/next' });
        res.end();
      }
      var opts = { follow_max: 1, username: 'u', password: 'p', cookies: { a: 'b' }, follow_set_cookies: true };
      needle.get(base, opts, function(err) {
        should.not.exist(err);
        Boolean(seen[1].headers['authorization']).should.eql(pair[1]);
        Boolean(seen[1].headers['cookie']).should.eql(pair[1]);
        done();
      })
    })
  })

  it('handles Content-Type: use',function(done) {
    respond(200, { 'Content-Type': 'use' }, 'hello');
    needle.get(base, function(err, resp) {
      should.not.exist(err);
      resp.body.toString().should.eql('hello');
      done();
    })
  })

  ;[
    ['http://%ff@127.0.0.1/', { follow_max: 1 }],
    ['foo:[', { follow_max: 1 }],
  ].forEach(function(pair) {
    it('reports an error for a redirect to ' + pair[0], function(done) {
      respond(302, { 'Location': pair[0] });
      needle.get(base, pair[1], function(err) {
        should.exist(err);
        done();
      })
    })
  })

  it('reports an error for a digest username that does not fit a header', function(done) {
    respond(401, { 'WWW-Authenticate': 'Digest realm="r", nonce="n"' });
    needle.get(base, { username: '\u0141', password: 'p', auth: 'digest' }, function(err) {
      should.exist(err);
      done();
    })
  })

  it('survives bytes after a compressed body',function(done) {
    var body = require('zlib').gzipSync('hello');
    respond(200, { 'Content-Encoding': 'gzip' }, Buffer.concat([body, Buffer.from(new Array(500000).join('\0'))]));
    needle.get(base, function(err, resp) {
      if (!err) resp.body.toString().should.eql('hello'); // old node may report an error
      setTimeout(done, 100);
    })
  })

})

describe('problems already fixed in 3.x', function() {
  it('reads a padded charset quickly', function(done) {
    var server = http.createServer(function(req, res) {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('charset=' + new Array(65000).join(' ') + '!');
    }).listen(11321, function() {
      var started = Date.now();
      needle.get('http://127.0.0.1:11321', function(err) {
        should.not.exist(err);
        (Date.now() - started).should.be.below(500);
        server.close(done);
      })
    })
  })

  it('ignores a socket error fired after the request finished', function(done) {
    var request, original = http.request;
    var server = http.createServer(function(req, res) { res.end('ok') }).listen(11322, function() {
      http.request = function() { return request = original.apply(this, arguments) };
      needle.get('http://127.0.0.1:11322', function(err) {
        http.request = original;
        should.not.exist(err);
        (function() { request.emit('error', new Error('ECONNRESET')) }).should.not.throw();
        server.close(done);
      })
    })
  })
})
