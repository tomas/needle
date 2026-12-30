var needle = require('../'),
  auth = require('../lib/auth'),
  sinon = require('sinon'),
  should = require('should'),
  fs = require('fs'),
  http = require('http'),
  os = require('os'),
  path = require('path'),
  stream = require('stream'),
  helpers = require('./helpers');

var createHash = require('crypto').createHash,
  randomBytes = require('crypto').randomBytes;

function md5(string) {
  return createHash('md5').update(string).digest('hex');
}

function parse_header(header) {
  var challenge = {},
      matches   = header.match(/([a-z0-9_-]+)="?([a-z0-9=\/\.@\s-\+]+)"?/gi);

  for (var i = 0, l = matches.length; i < l; i++) {
    var parts = matches[i].split('='),
        key = parts.shift(),
        val = parts.join('=').replace(/^"/, '').replace(/"$/, '');

    challenge[key] = val;
  }

  return challenge;
}

describe('auth_digest', function() {
  describe('With qop (RFC 2617)', function() {
    it('should generate a proper header', function() {
      // from https://tools.ietf.org/html/rfc2617
      var performDigest = function() {
        var header = 'Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"';
        var user = 'Mufasa';
        var pass = 'Circle Of Life';
        var method = 'get';
        var path = '/dir/index.html';

        var updatedHeader = auth.digest(header, user, pass, method, path);
        var parsedUpdatedHeader = parse_header(updatedHeader);

        var ha1 = md5(user + ':' + parsedUpdatedHeader.realm + ':' + pass);
        var ha2 = md5(method.toUpperCase() + ':' + path);
        var expectedResponse = md5([
          ha1,
          parsedUpdatedHeader.nonce,
          parsedUpdatedHeader.nc,
          parsedUpdatedHeader.cnonce,
          parsedUpdatedHeader.qop,
          ha2
        ].join(':'));

        return {
          header: updatedHeader,
          parsed: parsedUpdatedHeader,
          expectedResponse: expectedResponse,
        }
      }

      const result = performDigest();

      (result.header).should
        .match(/qop="auth"/)
        .match(/uri="\/dir\/index.html"/)
        .match(/opaque="5ccc069c403ebaf9f0171e9517f40e41"/)
        .match(/realm="testrealm@host\.com"/)
        .match(/response=/)
        .match(/nc=/)
        .match(/nonce=/)
        .match(/cnonce=/);

      (result.parsed.response).should.be.eql(result.expectedResponse);
    });
  });

  describe('With plus character in nonce header', function() {
    it('should generate a proper header', function() {
      // from https://tools.ietf.org/html/rfc2617
      var performDigest = function() {
        var header = 'Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f6+00bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"';
        var user = 'Mufasa';
        var pass = 'Circle Of Life';
        var method = 'get';
        var path = '/dir/index.html';

        var updatedHeader = auth.digest(header, user, pass, method, path);
        var parsedUpdatedHeader = parse_header(updatedHeader);

        var ha1 = md5(user + ':' + parsedUpdatedHeader.realm + ':' + pass);
        var ha2 = md5(method.toUpperCase() + ':' + path);
        var expectedResponse = md5([
          ha1,
          parsedUpdatedHeader.nonce,
          parsedUpdatedHeader.nc,
          parsedUpdatedHeader.cnonce,
          parsedUpdatedHeader.qop,
          ha2
        ].join(':'));

        return {
          header: updatedHeader,
          parsed: parsedUpdatedHeader,
          expectedResponse: expectedResponse,
        }
      }

      const result = performDigest();

      (result.header).should
        .match(/nonce="dcd98b7102dd2f0e8b11d0f6\+00bfb0c093"/)
    });
  });

  describe('With colon character in nonce header', function() {
    it('should generate a proper header', function() {
      // from https://tools.ietf.org/html/rfc2617
      var performDigest = function() {
        var header = 'Digest realm="IP Camera", charset="UTF-8", algorithm="MD5", nonce="636144c2:2970b5fdd41b5ac6b669848f43d2d22b", qop="auth"';
        var user = 'Mufasa';
        var pass = 'Circle Of Life';
        var method = 'get';
        var path = '/dir/index.html';

        var updatedHeader = auth.digest(header, user, pass, method, path);
        var parsedUpdatedHeader = parse_header(updatedHeader);

        var ha1 = md5(user + ':' + parsedUpdatedHeader.realm + ':' + pass);
        var ha2 = md5(method.toUpperCase() + ':' + path);
        var expectedResponse = md5([
          ha1,
          parsedUpdatedHeader.nonce,
          parsedUpdatedHeader.nc,
          parsedUpdatedHeader.cnonce,
          parsedUpdatedHeader.qop,
          ha2
        ].join(':'));

        return {
          header: updatedHeader,
          parsed: parsedUpdatedHeader,
          expectedResponse: expectedResponse,
        }
      }

      const result = performDigest();

      (result.header).should
        .match(/nonce="636144c2:2970b5fdd41b5ac6b669848f43d2d22b"/)
    });
  });


  describe('With brackets in realm header', function() {
    it('should generate a proper header', function() {
      // from https://tools.ietf.org/html/rfc2617
      var performDigest = function() {
        var header = 'Digest qop="auth", realm="IP Camera(76475)", nonce="4e4449794d575269597a706b5a575935595441324d673d3d", stale="FALSE", Basic realm="IP Camera(76475)"';
        var user = 'Mufasa';
        var pass = 'Circle Of Life';
        var method = 'get';
        var path = '/dir/index.html';

        var updatedHeader = auth.digest(header, user, pass, method, path);
        var parsedUpdatedHeader = parse_header(updatedHeader);

        var ha1 = md5(user + ':' + parsedUpdatedHeader.realm + ':' + pass);
        var ha2 = md5(method.toUpperCase() + ':' + path);
        var expectedResponse = md5([
          ha1,
          parsedUpdatedHeader.nonce,
          parsedUpdatedHeader.nc,
          parsedUpdatedHeader.cnonce,
          parsedUpdatedHeader.qop,
          ha2
        ].join(':'));

        return {
          header: updatedHeader,
          parsed: parsedUpdatedHeader,
          expectedResponse: expectedResponse,
        }
      }

      const result = performDigest();

      (result.header).should
        .match(/realm="IP Camera\(76475\)"/)
    });
  });

  describe('Without qop (RFC 2617)', function() {
    it('should generate a proper header', function() {
      // from https://tools.ietf.org/html/rfc2069
      var performDigest = function() {
        var header = 'Digest realm="testrealm@host.com", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"';
        var user = 'Mufasa';
        var pass = 'Circle Of Life';
        var method = 'get';
        var path = '/dir/index.html';

        var updatedHeader = auth.digest(header, user, pass, method, path);
        var parsedUpdatedHeader = parse_header(updatedHeader);

        var ha1 = md5(user + ':' + parsedUpdatedHeader.realm + ':' + pass);
        var ha2 = md5(method.toUpperCase() + ':' + path);
        var expectedResponse = md5([ha1, parsedUpdatedHeader.nonce, ha2].join(':'));

        return {
          header: updatedHeader,
          parsed: parsedUpdatedHeader,
          expectedResponse: expectedResponse,
        }
      }

      const result = performDigest();

      (result.header).should
        .not.match(/qop=/)
        .match(/uri="\/dir\/index.html"/)
        .match(/opaque="5ccc069c403ebaf9f0171e9517f40e41"/)
        .match(/realm="testrealm@host\.com"/)
        .match(/response=/)
        .not.match(/nc=/)
        .match(/nonce=/)
        .not.match(/cnonce=/);

      (result.parsed.response).should.be.eql(result.expectedResponse);
    });
  });

  describe('Challenge parsing', function() {
    it('picks auth from the qop list regardless of order', function() {
      // HA2 is computed for qop=auth, so answering with auth-int (which
      // hashes the entity body into HA2) can never validate.
      var header = 'Digest realm="testrealm@host.com", qop="auth-int,auth", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093"';
      var updatedHeader = auth.digest(header, 'Mufasa', 'Circle Of Life', 'get', '/dir/index.html');
      var parsed = parse_header(updatedHeader);

      (updatedHeader).should.match(/qop="auth"/);

      var ha1 = md5('Mufasa:testrealm@host.com:Circle Of Life');
      var ha2 = md5('GET:/dir/index.html');
      var expectedResponse = md5([ha1, parsed.nonce, parsed.nc, parsed.cnonce, 'auth', ha2].join(':'));
      (parsed.response).should.be.eql(expectedResponse);
    });

    it('treats the scheme and parameter names case-insensitively', function() {
      // auth-scheme and auth-param names are case-insensitive tokens (RFC 9110)
      var basic = auth.header('basic realm="test"', ['user', 'pass'], { method: 'GET', path: '/' });
      (basic).should.be.eql('Basic ' + Buffer.from('user:pass').toString('base64'));

      var digest = auth.header(
        'digest Realm="testrealm@host.com", Nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", QOP="auth"',
        ['Mufasa', 'Circle Of Life'],
        { method: 'GET', path: '/dir/index.html' }
      );
      (digest).should
        .match(/^Digest /)
        .match(/realm="testrealm@host\.com"/)
        .match(/nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093"/)
        .match(/qop="auth"/);
    });
  });
})

describe('digest auth with an agent limited to one socket', function() {
  var server, agent;

  before(function(done) {
    server = http.createServer(function(req, res) {
      if (!/^Digest /.test(req.headers['authorization'] || '')) {
        res.writeHead(401, { 'WWW-Authenticate': 'Digest realm="r", nonce="abc", qop="auth"' });
        return res.end('Unauthorized');
      }
      res.end('OK');
    }).listen(8891, done);
    agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  })

  after(function(done) {
    agent.destroy();
    server.close(done);
  })

  it('releases the socket of the 401 response', function(done) {
    var opts = { username: 'u', password: 'p', auth: 'digest', agent: agent };
    needle.get('http://localhost:8891/', opts, function(err, resp) {
      if (err) return done(err);
      resp.body.toString().should.eql('OK');
      done();
    })
  })
})

describe('digest auth when read_timeout is set', function() {
  var server, clock;

  before(function(done) {
    server = http.createServer(function(req, res) {
      if (!/^Digest /.test(req.headers['authorization'] || '')) {
        res.writeHead(401, { 'WWW-Authenticate': 'Digest realm="r", nonce="abc", qop="auth"' });
        return res.end('Unauthorized');
      }
      res.end('OK');
    }).listen(8892, done);
  })

  beforeEach(function() {
    clock = sinon.useFakeTimers('setTimeout', 'clearTimeout');
  })

  afterEach(function() {
    clock.restore();
  })

  after(function(done) {
    server.close(done);
  })

  it('clears the timeout of the 401 response', function(done) {
    var opts = { username: 'u', password: 'p', auth: 'digest', read_timeout: 1000 },
        errors = [];

    needle.get('http://localhost:8892/', opts, function(err, resp) {
      errors.push(err);
      if (errors.length > 1) return; // called again by the tick below

      clock.tick(opts.read_timeout);
      errors.should.eql([null]);
      resp.body.toString().should.eql('OK');
      done();
    })
  })
})

describe('digest auth when sending a stream', function() {
  var server, bodies, early, stall,
      sockets = [],
      port = 8893,
      file = __filename,
      big  = path.join(os.tmpdir(), 'needle-digest-' + process.pid),
      opts = { username: 'u', password: 'p', auth: 'digest' };

  before(function(done) {
    fs.writeFileSync(big, randomBytes(8 * 1024 * 1024));

    server = http.createServer(function(req, res) {
      var authorized = /^Digest /.test(req.headers['authorization'] || ''),
          chunks = [];

      function refuse() {
        res.writeHead(401, {
          'WWW-Authenticate': 'Digest realm="r", nonce="abc", qop="auth"',
          'Connection': 'keep-alive' // a server that hangs up could reset the upload before the 401 is read
        });
        res.end('Unauthorized');
      }

      if (!authorized && early) return setTimeout(refuse, early); // without reading the body

      if (authorized && stall) return stall(); // leave the client waiting

      req.on('data', function(chunk) { chunks.push(chunk) });
      req.on('end', function() {
        if (!authorized) return refuse();
        bodies.push(Buffer.concat(chunks));
        res.end('OK');
      })
    }).listen(port, done);

    server.on('connection', function(socket) { sockets.push(socket) });
  })

  beforeEach(function() {
    bodies = [];
    early  = 0;
    stall  = null;
  })

  after(function(done) {
    fs.unlinkSync(big);
    sockets.forEach(function(socket) { socket.destroy() }); // some requests were left unfinished
    server.close(done);
  })

  function post(data, extra, cb) {
    return needle.post('http://localhost:' + port, data, Object.assign({}, opts, extra), cb);
  }

  it('sends the file again with the credentials', function(done) {
    post(fs.createReadStream(file), {}, function(err, resp) {
      should.not.exist(err);
      resp.statusCode.should.eql(200);
      bodies.length.should.eql(1);
      bodies[0].equals(fs.readFileSync(file)).should.eql(true);
      done();
    })
  })

  it('sends the same part of the file, with its length', function(done) {
    post(fs.createReadStream(file, { start: 10, end: 29 }), { stream_length: 0 }, function(err, resp) {
      should.not.exist(err);
      resp.statusCode.should.eql(200);
      bodies.length.should.eql(1);
      bodies[0].equals(fs.readFileSync(file).slice(10, 30)).should.eql(true);
      done();
    })
  })

  it('works if the server refuses the first request before reading it', function(done) {
    early = 1;
    var data = fs.createReadStream(big);

    post(data, {}, function(err, resp) {
      should.not.exist(err);
      data.destroyed.should.eql(true);
      resp.statusCode.should.eql(200);
      bodies.length.should.eql(1);
      bodies[0].equals(fs.readFileSync(big)).should.eql(true);
      done();
    })
  })

  it('does not time out with the timer of the refused request', function(done) {
    var calls = [];
    early = 1;

    post(fs.createReadStream(big), { read_timeout: 200 }, function(err, resp) {
      calls.push(err ? err.message : resp.statusCode);
      if (calls.length > 1) return;

      setTimeout(function() {
        calls.should.eql([200]);
        done();
      }, 400);
    })
  })

  it('closes the first connection if the end of the upload was not written to it yet', function(done) {
    early = 100; // the client is done with the stream by then
    var data = fs.createReadStream(__dirname + '/../package.json'), // must fit in the write buffer
        first, socket;

    data.once('data', function() {
      socket = first.socket;
      socket._write = socket._writev = function() {}; // only the headers get out
    })

    first = post(data, {}, function(err, resp) {
      should.not.exist(err);
      resp.statusCode.should.eql(200);
      first.finished.should.eql(true);
      socket.destroyed.should.eql(true);
      done();
    }).request;

    first.flushHeaders();
  })

  it('closes the reopened file if the second request is aborted', function(done) {
    var data = fs.createReadStream(big),
        spy  = sinon.spy(fs, 'createReadStream'),
        out;

    stall = function() {
      spy.callCount.should.eql(1);
      out.abort();
    }

    early = 1;
    out = post(data, {}, function(err) {
      spy.restore();
      should.exist(err);
      setTimeout(function() {
        spy.returnValues[0].destroyed.should.eql(true);
        done();
      }, 50);
    })
  })

  it('returns an error if the file is gone by then', function(done) {
    var gone = path.join(os.tmpdir(), 'needle-digest-gone-' + process.pid);
    fs.writeFileSync(gone, 'hello');

    var data = fs.createReadStream(gone);
    data.on('end', function() { fs.unlinkSync(gone) });

    post(data, {}, function(err) {
      should.exist(err);
      bodies.should.eql([]);
      done();
    })
  })

  it('returns the 401 if the stream cannot be read again', function(done) {
    var data = new stream.PassThrough();
    data.end('hello');

    post(data, {}, function(err, resp) {
      should.not.exist(err);
      resp.statusCode.should.eql(401);
      bodies.should.eql([]);
      done();
    })
  })
})

describe('auth_digest algorithm (RFC 7616)', function() {
  function hash(name, string) {
    return createHash(name).update(string).digest('hex');
  }

  ;[
    ['SHA-256', 'sha256', false],
    ['SHA-256-sess', 'sha256', true],
    ['MD5-sess', 'md5', true]
  ].forEach(function(pair) {
    it('answers a ' + pair[0] + ' challenge with ' + pair[0], function() {
      var header = 'Digest realm="http-auth@example.org", qop="auth", ' +
        'nonce="7ypf/xlj9XXwfDPEoM4URrv/xwf94BcCAzFZH4GiTo0v", algorithm=' + pair[0];
      var updated = auth.digest(header, 'Mufasa', 'Circle of Life', 'GET', '/dir/index.html');
      var parsed = parse_header(updated);

      parsed.algorithm.should.eql(pair[0]);
      var ha1 = hash(pair[1], 'Mufasa:http-auth@example.org:Circle of Life');
      if (pair[2])
        ha1 = hash(pair[1], [ha1, parsed.nonce, parsed.cnonce].join(':'));
      var ha2 = hash(pair[1], 'GET:/dir/index.html');
      var expected = hash(pair[1], [
        ha1, parsed.nonce, parsed.nc, parsed.cnonce, parsed.qop, ha2
      ].join(':'));
      parsed.response.should.eql(expected);
    })
  })

  it('does not answer an unsupported algorithm with MD5', function() {
    var header = 'Digest realm="r", nonce="abc", algorithm=SHA-1, qop="auth"';
    should.not.exist(auth.digest(header, 'u', 'p', 'GET', '/x'));
  })
})
