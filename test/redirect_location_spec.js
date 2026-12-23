var http   = require('http'),
    should = require('should'),
    needle = require('./../');

var port = 8898,
    base = 'http://127.0.0.1:' + port;

// returns a string with one character per UTF-8 byte
function utf8(string) {
  return Buffer.from(string, 'utf8').toString('binary');
}

// older Node versions have no URL class, so an invalid host fails when it is looked up
function should_be_url_error(err) {
  should.exist(err);
  err.code.should.eql(require('url').URL ? 'ERR_INVALID_URL' : 'ENOTFOUND');
}

describe('redirects with an unusual Location header', function() {

  var server, location, urls;

  before(function(done) {
    server = http.createServer(function(req, res) {
      urls.push(decodeURIComponent(req.url));
      if (req.url == '/redirect') {
        // written by hand, because Node versions differ in how they encode header values
        return req.socket.end(Buffer.from([
          'HTTP/1.1 302 Found', 'Location: ' + location, 'Content-Length: 0', 'Connection: close', '', ''
        ].join('\r\n'), 'binary'));
      }
      res.end('OK');
    }).listen(port, done);
  })

  beforeEach(function() {
    urls = [];
  })

  after(function(done) {
    server.close(done);
  })

  it('follows a path sent as UTF-8', function(done) {
    location = utf8('/привет');

    needle.get(base + '/redirect', { follow_max: 1 }, function(err, resp) {
      should.not.exist(err);
      resp.body.toString().should.eql('OK');
      urls.should.eql(['/redirect', '/привет']);
      done();
    })
  })

  it('returns a UTF-8 Location as readable text', function(done) {
    location = utf8('https://гибдд.рф/r/59/');

    needle.get(base + '/redirect', { follow_max: 0 }, function(err, resp) {
      should.not.exist(err);
      resp.statusCode.should.eql(302);
      resp.headers.location.should.eql('https://гибдд.рф/r/59/');
      done();
    })
  })

  it('does not change a Location that is not valid UTF-8', function(done) {
    location = '/caf\xe9';

    needle.get(base + '/redirect', { follow_max: 0 }, function(err, resp) {
      should.not.exist(err);
      resp.headers.location.should.eql('/caf\xe9');
      done();
    })
  })

  it('follows a relative path that is not a valid host', function(done) {
    location = 'x[1]:2/';

    needle.get(base + '/redirect', { follow_max: 1 }, function(err, resp) {
      should.not.exist(err);
      resp.body.toString().should.eql('OK');
      urls.should.eql(['/redirect', '/x[1]:2/']);
      done();
    })
  })

  describe('when it is not a valid URL', function() {

    before(function() {
      // not valid UTF-8, and not a valid host as latin1 either
      location = 'http://\xb8/';
    })

    it('reports an error through the callback', function(done) {
      needle.get(base + '/redirect', { follow_max: 1 }, function(err, resp) {
        should_be_url_error(err);
        should.not.exist(resp);
        urls.should.eql(['/redirect']);
        done();
      })
    })

    it('rejects the promise', function() {
      return needle('get', base + '/redirect', { follow_max: 1 }).then(function() {
        throw new Error('Should have been rejected.');
      }, function(err) {
        should_be_url_error(err);
      })
    })

    it('emits done with the error', function(done) {
      needle.get(base + '/redirect', { follow_max: 1 }).on('done', function(err) {
        should_be_url_error(err);
        done();
      })
    })

    it('returns the original response if redirects are disabled', function(done) {
      needle.get(base + '/redirect', { follow_max: 0 }, function(err, resp) {
        should.not.exist(err);
        resp.statusCode.should.eql(302);
        resp.headers.location.should.eql('http://\xb8/');
        done();
      })
    })

  })

})
