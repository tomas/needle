var helpers = require('./helpers'),
    should  = require('should'),
    sinon   = require('sinon'),
    utils  = require('./../lib/utils');

describe('utils.should_proxy_to()', function() {

  var should_proxy_to  = utils.should_proxy_to;

  var noProxy          = ".ic1.mycorp,localhost,127.0.0.1,*.mycorp.org";
  var noProxyWithPorts = " ,.mycorp.org:1234,.ic1.mycorp,localhost,127.0.0.1";

  var uris = {
    hostname:          "http://registry.random.opr.mycorp.org",
    with_port:         "http://registry.random.opr.mycorp.org:9874",
    with_another_port: "http://registry.random.opr.mycorp.org:1234",
    localhost:         "http://localhost",
    ip:                "http://127.0.0.1"
  }

  it("returns true if NO_PROXY is undefined", function(done) {
    process.env.NO_PROXY = undefined;
    should_proxy_to(uris.hostname).should.true()
    delete process.env.NO_PROXY;
    done();
  });

  it("returns true if NO_PROXY is empty", function(done) {
    process.env.NO_PROXY = "";
    should_proxy_to(uris.hostname).should.true()
    delete process.env.NO_PROXY;
    done();
  });

  it("returns false if NO_PROXY is a wildcard", function(done) {
    process.env.NO_PROXY = "*";
    should_proxy_to(uris.hostname).should.false()
    delete process.env.NO_PROXY;
    done();
  });

  it("returns true if the host matches and the ports don't (URI doesn't have port specified)", function(done) {
    process.env.NO_PROXY = noProxyWithPorts;
    should_proxy_to(uris.hostname).should.true()
    delete process.env.NO_PROXY;
    done();
  });

  it("returns true if the host matches and the ports don't (both have a port specified but just different values)", function(done) {
    process.env.NO_PROXY = noProxyWithPorts;
    should_proxy_to(uris.with_port).should.true()
    delete process.env.NO_PROXY;
    done();
  });

  it("returns false if the host matches and the ports don't (no_proxy pattern doesn't have a port)", function(done) {
    process.env.NO_PROXY = noProxy;
    should_proxy_to(uris.with_port).should.false()
    delete process.env.NO_PROXY;
    done();
  });

  it("returns false if host matches", function(done) {
    process.env.NO_PROXY = noProxy;
    should_proxy_to(uris.hostname).should.false()
    delete process.env.NO_PROXY;
    done();
  });

  it("returns false if the host and port matches", function(done) {
    process.env.NO_PROXY = noProxyWithPorts;
    should_proxy_to(uris.with_another_port).should.false()
    delete process.env.NO_PROXY;
    done();
  });

  it("returns false if the host matches (localhost)", function(done) {
    process.env.NO_PROXY = noProxy;
    should_proxy_to(uris.localhost).should.false()
    delete process.env.NO_PROXY;
    done();
  });

  it("returns false if the host matches (ip)", function(done) {
    process.env.NO_PROXY = noProxy;
    should_proxy_to(uris.ip).should.false()
    delete process.env.NO_PROXY;
    done();
  });

  it("returns false if the host matches (ip)", function(done) {
    process.env.NO_PROXY = noProxy.replace(/,g/, " ");
    should_proxy_to(uris.ip).should.false()
    delete process.env.NO_PROXY;
    done();
  });

  it("returns false if the host matches (ip)", function(done) {
    process.env.NO_PROXY = noProxy.replace(/,g/, " ");
    should_proxy_to(uris.ip).should.false()
    delete process.env.NO_PROXY;
    done();
  });

  it("returns true if an entry only appears in the path or query string", function(done) {
    process.env.NO_PROXY = "example.com";
    should_proxy_to("http://evil.test/example.com").should.true()
    should_proxy_to("http://evil.test/?next=example.com").should.true()
    should_proxy_to("http://user:example.com@evil.test/").should.true()
    delete process.env.NO_PROXY;
    done();
  });

  it("returns true if an entry is only a suffix substring of the host", function(done) {
    process.env.NO_PROXY = "ample.com";
    should_proxy_to("http://example.com/").should.true()
    delete process.env.NO_PROXY;
    done();
  });

  it("returns true if a leading-dot entry matches only as a suffix substring", function(done) {
    process.env.NO_PROXY = ".example.com";
    should_proxy_to("http://evil-example.com/").should.true()
    should_proxy_to("http://example.com/").should.true()
    should_proxy_to("http://sub.example.com/").should.false()
    delete process.env.NO_PROXY;
    done();
  });

  it("returns false if a bare entry matches a subdomain", function(done) {
    process.env.NO_PROXY = "example.com";
    should_proxy_to("http://sub.example.com/").should.false()
    should_proxy_to("http://EXAMPLE.com/").should.false()
    delete process.env.NO_PROXY;
    done();
  });

  it("treats regexp metacharacters in an entry literally", function(done) {
    process.env.NO_PROXY = "exam+ple.com";
    should_proxy_to("http://example.com/").should.true()
    delete process.env.NO_PROXY;
    done();
  });

})

describe('utils.host_and_ports_match()', function() {

  it('treats a default port the same as no port', function() {
    utils.host_and_ports_match('https://example.com:443/a', 'https://example.com/b').should.be.true();
    utils.host_and_ports_match('http://example.com/a', 'http://example.com:80/b').should.be.true();
    utils.host_and_ports_match('http://example.com:8080/a', 'http://example.com/b').should.be.false();
    utils.host_and_ports_match('http://example.com/a', 'http://other.com/a').should.be.false();
  });
});
