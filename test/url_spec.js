var needle  = require('../'),
    sinon   = require('sinon'),
    should  = require('should'),
    http    = require('http'),
    helpers = require('./helpers');

var port = 3456;

describe('urls', function() {

  var server, url;

  function send_request(cb) {
    return needle.get(url, cb);
  }

  before(function(done){
    server = helpers.server({ port: port }, done);
  })

  after(function(done) {
    server.close(done);
  })

  describe('null URL', function(){

    it('throws', function(){
      (function() {
      send_request()
      }).should.throw();
    })

  })

  describe('invalid protocol', function(){

    before(function() {
      url = 'foo://google.com/what'
    })

    it('does not throw', function(done) {
      (function() {
        send_request(function(err) { 
          done();
        })
      }).should.not.throw()
    })

    it('returns an error', function(done) {
      send_request(function(err) {
        err.should.be.an.Error;
        err.code.should.match(/ENOTFOUND|EADDRINFO|EAI_AGAIN/)
        done();
      })
    })

  })

  describe('invalid host', function(){

    before(function() {
      url = 'http://s1\\\u0002.com/'
    })

    it('fails', function(done) {
      (function() {
        send_request(function(){ })
      }.should.throw(TypeError))
      done()
    })

  })

/*
  describe('invalid path', function(){

    before(function() {
      url = 'http://www.google.com\\\/x\\\   %^&*() /x2.com/'
    })

    it('fails', function(done) {
      send_request(function(err) {
        err.should.be.an.Error;
        done();
      })
    })

  })
*/

  describe('valid protocol and path', function() {

    before(function() {
      url = 'http://localhost:' + port + '/foo';
    })

    it('works', function(done) {
      send_request(function(err){
        should.not.exist(err);
        done();
      })
    })

  })

  describe('no protocol but with slashes and valid path', function() {

    before(function() {
      url = '//localhost:' + port + '/foo';
    })

    it('works', function(done) {
      send_request(function(err){
        should.not.exist(err);
        done();
      })
    })

  })

  describe('no protocol nor slashes and valid path', function() {

    before(function() {
      url = 'localhost:' + port + '/foo';
    })

    it('works', function(done) {
      send_request(function(err){
        should.not.exist(err);
        done();
      })
    })

  })

  describe('no protocol, but http later in the URL', function() {

    ['/http-docs', '/foo?next=http://example.com/'].forEach(function(path) {
      it('works with ' + path, function(done) {
        url = 'localhost:' + port + path;

        send_request(function(err, res) {
          should.not.exist(err);
          should(res.req.path).be.exactly(path);
          done();
        })
      })
    })

  })

  describe('uppercase protocol', function() {

    before(function() {
      url = 'HTTP://localhost:' + port + '/foo';
    })

    it('works', function(done) {
      send_request(function(err) {
        should.not.exist(err);
        done();
      })
    })

  })

  describe('IPv6 host', function() {

    // sent through a plain proxy, so it also works on machines without IPv6
    function check_host(uri, host, done) {
      needle.get(uri, { proxy: 'localhost:' + port }, function(err, res) {
        should.not.exist(err);
        res.body.headers.host.should.eql(host);
        done();
      })
    }

    it('keeps the brackets in the Host header', function(done) {
      check_host('http://[::1]/foo', '[::1]', done);
    })

    it('puts the port after the brackets', function(done) {
      check_host('http://[::1]:8080/foo', '[::1]:8080', done);
    })

  })

  describe('GET with data', function() {

    function check_path(path, data, expected, done) {
      needle.request('get', 'localhost:' + port + path, data, {}, function(err, res) {
        should.not.exist(err);
        res.req.path.should.eql(expected);
        done();
      })
    }

    it('sends the data if the URL has a fragment', function(done) {
      check_path('/foo#bar', { a: 1 }, '/foo?a=1', done);
    })

    it('sends the data if the fragment has a question mark', function(done) {
      check_path('/foo#bar?baz', { a: 1 }, '/foo?a=1', done);
    })

    it('replaces the querystring of the URL', function(done) {
      check_path('/foo?b=2#bar', { a: 1 }, '/foo?a=1', done);
    })

    it('does not change a string that contains $&', function(done) {
      check_path('/foo', 'a=$&b', '/foo?a=$&b', done);
    })

  })

  describe('double encoding', function() {

    var path = '/foo?email=' + encodeURIComponent('what-ever@Example.Com');

    before(function() {
      url = 'localhost:' + port + path
    });

    it('should not occur', function(done) {
      send_request(function(err, res) {
        should.not.exist(err);
        should(res.req.path).be.exactly(path);
        done();
      });

    });

  })

})
