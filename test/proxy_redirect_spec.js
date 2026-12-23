var should = require('should'),
    needle = require('./../'),
    http   = require('http');

var port = 11314;

describe('redirects through a proxy with credentials', function() {

  var proxy, seen;

  before(function(done) {
    proxy = http.createServer(function(req, res) {
      seen.push(req);

      if (!req.headers['proxy-authorization']) {
        res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="proxy"' });
        return res.end();
      }

      if (req.url == 'http://one.test/') {
        res.writeHead(302, { 'Location': 'http://two.test/' });
        return res.end();
      }

      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('hello');
    }).listen(port, done);
  })

  beforeEach(function() { seen = [] });

  after(function(done) {
    proxy.close(done);
  })

  it('authenticates with the proxy when redirected to another host', function(done) {
    var opts = {
      proxy      : 'http://proxyuser:proxypass@localhost:' + port,
      username   : 'user',
      password   : 'pass',
      follow_max : 1
    };

    needle.get('http://one.test/', opts, function(err, resp) {
      should.not.exist(err);
      resp.statusCode.should.eql(200);
      seen.length.should.eql(2);
      seen[1].url.should.eql('http://two.test/');
      seen[1].headers['proxy-authorization'].should.eql(seen[0].headers['proxy-authorization']);

      // credentials for the first host must still be dropped
      seen[0].headers.should.have.property('authorization');
      seen[1].headers.should.not.have.property('authorization');
      done();
    })
  })

  it('drops a custom Proxy-Authorization header if needle is not using a proxy', function(done) {
    var headers = [];
    var other = http.createServer(function(req, res) {
      headers.push(req.headers);
      res.writeHead(302, { 'Location': 'http://127.0.0.1:' + (port + 1) + '/other' });
      res.end();
    }).listen(port + 1, function() {
      var opts = { headers: { 'Proxy-Authorization': 'Basic Zm9v' }, follow_max: 1 };

      needle.get('http://localhost:' + (port + 1), opts, function() {
        other.close();
        headers.length.should.eql(2);
        headers[0].should.have.property('proxy-authorization');
        headers[1].should.not.have.property('proxy-authorization');
        done();
      })
    })
  })

})
