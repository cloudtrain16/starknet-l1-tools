import { test } from "node:test";
import assert from "node:assert/strict";
import { clientKey, Buckets } from "./ratelimit.ts";

test("clientKey keys IPv4 by address and IPv6 by /64", () => {
  assert.equal(clientKey("203.0.113.7"), "203.0.113.7");
  assert.equal(clientKey("::ffff:203.0.113.7"), "203.0.113.7");
  assert.equal(clientKey("2001:db8:1:2::1"), "2001:db8:1:2::/64");
  assert.equal(clientKey("2001:DB8:1:2:ffff:ffff:ffff:ffff"), "2001:db8:1:2::/64");
  assert.equal(clientKey("2001:0db8:0001:0002:aaaa::"), "2001:db8:1:2::/64");
  assert.equal(clientKey("2001:db8::"), "2001:db8:0:0::/64");
  assert.notEqual(clientKey("2001:db8:1:2::1"), clientKey("2001:db8:1:3::1"));
});

test("buckets refill over time", () => {
  let t = 0;
  const b = new Buckets(2, 1 / 1000, () => t);
  assert.ok(b.take("k") && b.take("k"));
  assert.equal(b.take("k"), false);
  t += 1000;
  assert.ok(b.take("k"));
});
