var should = require('should'),
    needle = require('./../'),
    http   = require('http');

var port = 11316;

describe('multipart request with a file that cannot be read', function() {

  var server, requests = 0;

  var data = {
    title : 'hello',
    one   : { file: __dirname + '/missing-one.png', content_type: 'image/png' },
    two   : { file: __dirname + '/missing-two.png', content_type: 'image/png' }
  }

  before(function(done) {
    server = http.createServer(function(req, res) {
      requests++;
      res.end();
    }).listen(port, done);
  })

  after(function(done) {
    server.close(done);
  })

  it('calls back once with the error, and does not send the request', function(done) {
    var calls = 0;

    needle.post('localhost:' + port, data, { multipart: true }, function(err, resp) {
      calls++;
      err.code.should.eql('ENOENT');
      should.not.exist(resp);

      setTimeout(function() {
        calls.should.eql(1);
        requests.should.eql(0);
        done();
      }, 50);
    })
  })

  it('emits done with the error if no callback was passed', function(done) {
    needle.post('localhost:' + port, data, { multipart: true }).on('done', function(err) {
      err.code.should.eql('ENOENT');
      requests.should.eql(0);
      done();
    })
  })

  it('rejects the promise', function() {
    if (typeof Promise === 'undefined') return;

    return needle('post', 'localhost:' + port, data, { multipart: true }).then(function() {
      throw new Error('should have been rejected');
    }, function(err) {
      err.code.should.eql('ENOENT');
    })
  })

})
