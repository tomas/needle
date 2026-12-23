var should = require('should'),
    needle = require('./../'),
    http   = require('http'),
    fs     = require('fs');

var port = 11311,
    file = '/tmp/needle-truncated.out';

describe('when the server closes the connection before the response is complete', function() {

  var server;

  before(function(done) {
    server = http.createServer(function(req, res) {
      var type = req.url == '/json' ? 'application/json' : 'text/plain';
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': 100 });
      res.write('{"partial":');
      setTimeout(function() { req.socket.destroy() }, 20);
    }).listen(port, done);
  })

  after(function(done) {
    try { fs.unlinkSync(file) } catch(e) { }
    server.close(done);
  })

  ;['/text', '/json'].forEach(function(path) {
    it('calls back once with an error (' + path + ')', function(done) {
      var calls = 0;

      needle.get('localhost:' + port + path, function(err, resp) {
        calls++;
        err.should.be.an.Error();
        should.not.exist(resp);
        setTimeout(function() {
          calls.should.eql(1);
          done();
        }, 50);
      })
    })
  })

  it('emits done once with an error if no callback was passed', function(done) {
    var calls = 0,
        out   = needle.get('localhost:' + port + '/text');

    out.on('done', function(err) {
      calls++;
      err.should.be.an.Error();
      setTimeout(function() {
        calls.should.eql(1);
        done();
      }, 50);
    })
    out.resume();
  })

  it('closes the output file', function(done) {
    var out = needle.get('localhost:' + port + '/text', { output: file }, function(err) {
      err.should.be.an.Error();
    })

    out.on('response', function() {
      setImmediate(function() { out.file.on('close', done) });
    })
  })

})
