var http    = require('http'),
    should  = require('should'),
    needle  = require('./../');

var port = 8895;

describe('digest auth when the authenticated request is redirected', function() {

  var server, requests;

  before(function(done) {
    server = http.createServer(function(req, res) {
      var header = req.headers['authorization'] || '',
          uri    = (header.match(/uri="([^"]*)"/) || [])[1];

      requests.push(req.url + ' ' + uri);

      if (!/^Digest /.test(header)) {
        res.writeHead(401, { 'WWW-Authenticate': 'Digest realm="r", nonce="abc", qop="auth"' });
        return res.end('Unauthorized');
      }

      // like Apache, refuse a digest response that was made for another URI
      if (uri != req.url) {
        res.writeHead(400);
        return res.end('Bad Request');
      }

      if (req.url == '/private') {
        res.writeHead(301, { 'Location': '/private/' });
        return res.end('Moved');
      }

      res.end('OK');
    }).listen(port, done);
  })

  after(function(done) {
    server.close(done);
  })

  beforeEach(function() {
    requests = [];
  })

  it('answers the challenge of the new location, instead of sending the old response again', function(done) {
    var opts = { username: 'u', password: 'p', auth: 'digest', follow_max: 1 };

    needle.get('http://127.0.0.1:' + port + '/private', opts, function(err, resp) {
      should.not.exist(err);
      resp.statusCode.should.eql(200);
      resp.body.toString().should.eql('OK');
      requests.should.eql([
        '/private undefined',
        '/private /private',
        '/private/ undefined',
        '/private/ /private/'
      ]);
      done();
    })
  })

})
