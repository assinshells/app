import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { ipBucket, ipConnectionLimit } from "../src/sockets/ipLimit.js";

test("адреса клієнта за проксі; підроблений X-Forwarded-For не допомагає", async () => {
  const app = express();
  app.set("trust proxy", 2); // caddy -> nginx
  const keys = [];
  const guard = ipConnectionLimit({
    trust: app.get("trust proxy fn"),
    burst: 5,
    limiter: { allow: async (key) => (keys.push(key), false) },
  });
  const request = { headers: { "x-forwarded-for": "6.6.6.6, 203.0.113.7, 10.0.0.2" }, socket: { remoteAddress: "10.0.0.3" } };
  request.connection = request.socket;
  let error;
  await guard({ request }, (e) => (error = e));
  assert.equal(error.message, "RATE_LIMITED");
  assert.deepEqual(keys, ["ip:203.0.113.7:connect"]);
});

test("IPv4-mapped і IPv6 /64", () => {
  assert.equal(ipBucket("::ffff:192.0.2.1"), "192.0.2.1");
  assert.equal(ipBucket("2001:db8:1:2:aaaa::1"), ipBucket("2001:db8:1:2:bbbb::2"));
  assert.notEqual(ipBucket("2001:db8:1:2::1"), ipBucket("2001:db8:1:3::1"));
  assert.equal(ipBucket("junk"), "unknown");
});
