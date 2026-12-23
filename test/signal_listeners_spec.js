var should = require('should'),
    needle = require('./../'),
    http   = require('http');

var port = 11317;

if (typeof AbortController !== 'undefined') {

  describe('listeners on a shared abort signal', function() {

    var server, signal, added, removed;

    before(function(done) {
      server = http.createServer(function(req, res) {
        if (req.url == '/redirect') {
          res.writeHead(302, { 'Location': 'http://localhost:' + port + '/' });
        } else if (req.url == '/digest' && !req.headers['authorization']) {
          res.writeHead(401, { 'WWW-Authenticate': 'Digest realm="foo", nonce="bar", qop="auth"' });
        }
        res.end('ok');
      }).listen(port, done);
    })

    after(function(done) {
      server.close(done);
    })

    beforeEach(function() {
      signal = new AbortController().signal;
      added  = [];
      removed = [];

      var add = signal.addEventListener, remove = signal.removeEventListener;

      signal.addEventListener = function(name, fn) {
        if (fn.name == 'abort_handler') added.push(fn); // node adds its own listeners too
        return add.apply(signal, arguments);
      }

      signal.removeEventListener = function(name, fn) {
        if (removed.indexOf(fn) === -1) removed.push(fn);
        return remove.apply(signal, arguments);
      }
    })

    function check(requests) {
      added.length.should.eql(requests);
      added.forEach(function(fn) {
        removed.should.containEql(fn);
      })
    }

    it('are removed when the request finishes', function(done) {
      needle.get('localhost:' + port, { signal: signal }, function(err) {
        should.not.exist(err);
        check(1);
        done();
      })
    })

    it('are removed when a streamed request finishes', function(done) {
      needle.get('localhost:' + port, { signal: signal }).on('done', function(err) {
        should.not.exist(err);
        check(1);
        done();
      }).resume();
    })

    it('are removed when following a redirect', function(done) {
      needle.get('localhost:' + port + '/redirect', { signal: signal, follow_max: 1 }, function(err, resp) {
        should.not.exist(err);
        resp.statusCode.should.eql(200);
        check(2);
        done();
      })
    })

    it('are removed when answering a digest challenge', function(done) {
      var opts = { signal: signal, username: 'user', password: 'pass', auth: 'digest' };

      needle.get('localhost:' + port + '/digest', opts, function(err, resp) {
        should.not.exist(err);
        resp.statusCode.should.eql(200);
        check(2);
        done();
      })
    })

    it('are removed when the request fails', function(done) {
      needle.get('localhost:1', { signal: signal }, function(err) {
        should.exist(err);
        check(1);
        done();
      })
    })

  })

}
