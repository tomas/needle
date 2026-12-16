var http    = require('http'),
    should  = require('should'),
    needle  = require('./../');

var port = 8897;

describe('follow_set_cookies with a relative redirect', function() {

  var server;

  before(function(done) {
    server = http.createServer(function(req, res) {
      if (req.url == '/login') {
        res.writeHead(302, { 'Set-Cookie': 'session=abc; Path=/', 'Location': '/dashboard' });
        return res.end();
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ cookie: req.headers['cookie'] || null }));
    }).listen(port, done);
  })

  after(function(done) {
    server.close(done);
  })

  it('sends the cookies set by the redirect response', function(done) {
    var opts = { follow_max: 1, follow_set_cookies: true, cookies: { lang: 'en' } };

    needle.get('http://127.0.0.1:' + port + '/login', opts, function(err, resp) {
      should.not.exist(err);
      resp.body.cookie.should.eql('lang=en; session=abc');
      done();
    })
  })

})
