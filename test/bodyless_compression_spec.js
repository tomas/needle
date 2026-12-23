var should = require('should'),
    needle = require('./../'),
    http   = require('http');

var port = 11318;

describe('compressed responses without a body', function() {

  var server;

  before(function(done) {
    server = http.createServer(function(req, res) {
      var code = parseInt(req.url.split('/')[1]);
      res.writeHead(code, { 'Content-Encoding': req.url.split('/')[2], 'Content-Type': 'text/plain' });
      res.end();
    }).listen(port, done);
  })

  after(function(done) {
    server.close(done);
  })

  ;['gzip', 'deflate', 'br'].forEach(function(encoding) {

    it('handles a HEAD request (' + encoding + ')', function(done) {
      needle.head('localhost:' + port + '/200/' + encoding, { compressed: true }, function(err, resp) {
        should.not.exist(err);
        resp.statusCode.should.eql(200);
        resp.headers['content-encoding'].should.eql(encoding);
        done();
      })
    })

    ;[204, 304].forEach(function(code) {
      it('handles a ' + code + ' response (' + encoding + ')', function(done) {
        needle.get('localhost:' + port + '/' + code + '/' + encoding, { compressed: true }, function(err, resp) {
          should.not.exist(err);
          resp.statusCode.should.eql(code);
          done();
        })
      })
    })

  })

})
