var http   = require('http'),
    should = require('should'),
    needle = require('./../');

var host = '127.0.0.1',
    port = 32951,
    other_port = 32952,
    base = 'http://' + host + ':' + port,
    other = 'http://' + host + ':' + other_port;

describe('redirects with follow_if', function() {

  var server, other_server, sent, received;

  before(function(done) {
    var locations = {
      '/start': 'next',
      '/next': '/target',
      '/cookie': '/cookie',
      '/other': other + '/target',
      '/https': 'https://' + host + ':' + port + '/target',
      '/email': 'mailto:someone@example.com',
      '/invalid': 'http://\xb8/'
    };

    server = http.createServer(function(req, res) {
      var location = locations[req.url];
      if (req.url == '/cookie' && req.headers.cookie == 'sid=abc')
        return res.end('OK');

      if (req.url == '/cookie') res.setHeader('Set-Cookie', 'sid=abc');
      if (req.url == '/other') sent = req.headers;
      if (location || req.url == '/no-location') {
        res.statusCode = 302;
        if (location) res.setHeader('Location', location);
        return res.end('Moved');
      }
      res.end('OK');
    }).once('error', done).listen(port, host, function() {
      other_server = http.createServer(function(req, res) {
        received = req.headers;
        res.end('OK');
      }).once('error', done).listen(other_port, host, done);
    });
  })

  after(function(done) {
    function close_other() {
      if (other_server && other_server.address()) return other_server.close(done);
      done();
    }

    if (server.address()) return server.close(close_other);
    close_other();
  })

  afterEach(function() {
    needle.defaults({ follow_if: null });
  })

  function allow() { return true; }
  function refuse() { return false; }
  function unexpected() { throw new Error('Unexpected follow_if call'); }

  it('passes resolved URLs and the response for each redirect and follows truthy results', function(done) {
    var calls = [],
        opts = {
          follow_max: 2,
          follow_if: function(location, original, resp) {
            resp.should.be.instanceof(http.IncomingMessage);
            should(this).not.have.property('http_opts'); // our internal config
            calls.push([location, original, resp.statusCode, resp.headers.location]);
            return 'yes';
          }
        };

    needle.get(base + '/start', opts, function(err, resp) {
      should.not.exist(err);
      resp.body.toString().should.eql('OK');
      calls.should.eql([
        [base + '/next', base + '/start', 302, 'next'],
        [base + '/target', base + '/next', 302, '/target']
      ]);
      done();
    })
  })

  it('returns the redirect response for a falsy result', function(done) {
    needle.get(base + '/start', { follow_max: 1, follow_if: refuse }, function(err, resp) {
      should.not.exist(err);
      resp.statusCode.should.eql(302);
      resp.body.toString().should.eql('Moved');
      done();
    })
  })

  it('follows a same-URL redirect that sets a cookie', function(done) {
    var opts = {
      follow_max: 1,
      follow_set_cookies: true,
      follow_if: function(location, original, resp) {
        location.should.eql(original);
        return resp.cookies.sid == 'abc';
      }
    };

    needle.get(base + '/cookie', opts, function(err, resp) {
      should.not.exist(err);
      resp.statusCode.should.eql(200);
      done();
    })
  })

  it('can allow a different port and still strips credentials', function(done) {
    var opts = {
      follow_max: 1,
      follow_if: function(location) { return location == other + '/target'; },
      follow_set_cookies: true,
      headers: { cookie: 'sid=abc', authorization: 'Bearer secret' }
    };

    needle.get(base + '/other', opts, function(err, resp) {
      should.not.exist(err);
      resp.statusCode.should.eql(200);
      sent.cookie.should.eql('sid=abc');
      sent.authorization.should.eql('Bearer secret');
      should.not.exist(received.cookie);
      should.not.exist(received.authorization);
      done();
    })
  })

  it('does not override follow_if_same_host or follow_if_same_protocol', function() {
    needle.defaults({ follow_if: allow });

    return needle('get', base + '/other', { follow_max: 1, follow_if_same_host: true }).then(function(resp) {
      resp.statusCode.should.eql(302);
      return needle('get', base + '/https', { follow_max: 1, follow_if_same_protocol: true });
    }).then(function(resp) {
      resp.statusCode.should.eql(302);
    })
  })

  it('does not call follow_if when follow_max is 0', function(done) {
    needle.get(base + '/start', { follow_max: 0, follow_if: unexpected }, function(err, resp) {
      should.not.exist(err);
      resp.statusCode.should.eql(302);
      done();
    })
  })

  it('does not call follow_if without a Location header', function(done) {
    needle.get(base + '/no-location', { follow_max: 1, follow_if: unexpected }, function(err, resp) {
      should.not.exist(err);
      resp.statusCode.should.eql(302);
      done();
    })
  })

  // url.resolve(), used by older Node versions, accepts almost anything
  var it_with_url = require('url').URL ? it : it.skip;

  it_with_url('reports an invalid redirect URL without calling follow_if', function(done) {
    needle.get(base + '/invalid', { follow_max: 1, follow_if: unexpected }, function(err, resp) {
      should.exist(err);
      err.message.should.not.match(/Unexpected follow_if call/);
      should.not.exist(resp);
      done();
    })
  })

  it('still limits the number of redirects', function(done) {
    needle.get(base + '/start', { follow_max: 1, follow_if: allow }, function(err) {
      should.exist(err);
      err.message.should.match(/^Max redirects reached/);
      done();
    })
  })

  it('can refuse a mailto redirect', function(done) {
    var opts = {
      follow_max: 1,
      follow_if: function(location) { return !/^mailto:/i.test(location); }
    };

    needle.get(base + '/email', opts, function(err, resp) {
      should.not.exist(err);
      resp.statusCode.should.eql(302);
      resp.headers.location.should.eql('mailto:someone@example.com');
      done();
    })
  })

  var error = new Error('follow_if failed'),
      throwing = { follow_max: 1, follow_if: function() { throw error; } };

  it('passes a thrown error to the callback', function(done) {
    needle.get(base + '/start', throwing, function(err) {
      should(err).equal(error);
      done();
    })
  })

  it('rejects the promise with a thrown error', function() {
    return needle('get', base + '/start', throwing).then(function() {
      throw new Error('Should have been rejected.');
    }, function(err) {
      should(err).equal(error);
    })
  })

  it('emits done with a thrown error', function(done) {
    needle.get(base + '/start', throwing).on('done', function(err) {
      should(err).equal(error);
      done();
    })
  })

  it('rejects a non-function request option', function() {
    (function() {
      needle.get(base + '/start', { follow_if: false });
    }).should.throw(TypeError, { message: /received for follow_if/ });
  })

  it('uses the default predicate and allows null to override or reset it', function() {
    needle.defaults({ follow_if: refuse });

    return needle('get', base + '/next', { follow_max: 1 }).then(function(resp) {
      resp.statusCode.should.eql(302);
      return needle('get', base + '/next', { follow_max: 1, follow_if: null });
    }).then(function(resp) {
      resp.statusCode.should.eql(200);
      needle.defaults().follow_if.should.equal(refuse);
      needle.defaults({ follow_if: null });
      return needle('get', base + '/next', { follow_max: 1 });
    }).then(function(resp) {
      resp.statusCode.should.eql(200);
    })
  })

  it('rejects a non-function default', function() {
    (function() {
      needle.defaults({ follow_if: 'yes' });
    }).should.throw(TypeError, { message: /Invalid type for follow_if/ });
  })

})
