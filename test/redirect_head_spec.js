var http    = require('http'),
    should  = require('should'),
    needle  = require('./../');

var port = 8894;

describe('redirects of a HEAD request', function() {

  var server, methods;

  before(function(done) {
    server = http.createServer(function(req, res) {
      methods.push(req.method);
      if (req.url == '/redirect') {
        res.writeHead(302, { 'Location': '/target' });
        return res.end();
      }
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('a body that HEAD did not ask for');
    }).listen(port, done);
  })

  after(function(done) {
    server.close(done);
  })

  beforeEach(function() {
    methods = [];
  })

  it('keeps the HEAD method instead of downloading the body with GET', function(done) {
    needle.head('http://127.0.0.1:' + port + '/redirect', { follow_max: 1 }, function(err, resp) {
      should.not.exist(err);
      methods.should.eql(['HEAD', 'HEAD']);
      resp.statusCode.should.eql(200);
      resp.bytes.should.eql(0);
      done();
    })
  })

  it('still rewrites other methods to GET', function(done) {
    needle.post('http://127.0.0.1:' + port + '/redirect', { foo: 'bar' }, { follow_max: 1 }, function(err, resp) {
      should.not.exist(err);
      methods.should.eql(['POST', 'GET']);
      resp.body.toString().should.eql('a body that HEAD did not ask for');
      done();
    })
  })

})
