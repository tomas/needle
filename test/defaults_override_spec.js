var should = require('should'),
    needle = require('./../'),
    http   = require('http'),
    port   = 11988,
    url    = 'http://127.0.0.1:' + port;

describe('per-request options override defaults', function() {

  var server;

  before(function(done) {
    server = http.createServer(function(req, res) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ accept: req.headers['accept-encoding'] || null }));
    }).listen(port, '127.0.0.1', done);
  });

  after(function(done) { server.close(done) });

  var original = { parse_response: 'all', compressed: false, proxy: null };

  afterEach(function() { needle.defaults(original) });

  it('takes a parser name when parsing was disabled by default', function(done) {
    needle.defaults({ parse_response: false });
    needle.get(url, { parse_response: 'json', connection: 'close' }, function(err, resp) {
      should.not.exist(err);
      resp.body.should.have.property('accept');
      done();
    });
  });

  it('takes a null proxy when the default proxy is false', function(done) {
    needle.defaults({ proxy: false });
    needle.get(url, { proxy: null, connection: 'close' }, done);
  });

  it('can turn off compression that was enabled by default', function(done) {
    needle.defaults({ compressed: true });
    needle.get(url, { compressed: false, connection: 'close' }, function(err, resp) {
      should.not.exist(err);
      should.not.exist(resp.body.accept);
      done();
    });
  });
});
