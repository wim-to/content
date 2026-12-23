import { expect, it } from "vitest";
import { clientOf } from "../src/limits";

const of = (ip?: string) => clientOf(new Request("https://content.test/", { headers: ip ? { "CF-Connecting-IP": ip } : {} }));

it("counts one connection's IPv6 addresses as one, and other connections apart", () => {
  expect(of("203.0.113.7")).toBe("203.0.113.7");
  expect(of()).toBe("unknown");
  const home = of("2001:db8:12:34:aaaa:bbbb:cccc:dddd");
  expect(of("2001:0DB8:0012:0034::1")).toBe(home);
  expect(of("2001:db8:12:35::1")).not.toBe(home);
  expect(of("2001:db8::1")).toBe(of("2001:db8:0:0:9:9:9:9"));
  expect(of("2001:db8::1:2:3:4:5")).toBe(of("2001:db8:0:1:9:9:9:9"));
});
