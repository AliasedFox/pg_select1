import { describe, expect, test } from "bun:test";

import { addressList, clientAddress } from "./ip";

const proxies = addressList(["10.0.0.0/8", "::1/128", "127.0.0.1"]);

describe("clientAddress", () => {
  test("is the connection's address when it isn't a trusted proxy, whatever X-Forwarded-For says", () => {
    expect(clientAddress("203.0.113.9", undefined, proxies)).toBe("203.0.113.9");
    expect(clientAddress("203.0.113.9", "198.51.100.1", proxies)).toBe("203.0.113.9");
  });

  test("is who a trusted proxy forwarded for, believing nothing written before it", () => {
    expect(clientAddress("10.1.2.3", "198.51.100.1", proxies)).toBe("198.51.100.1");
    // The client wrote the first; the proxy added the second, the address it saw.
    expect(clientAddress("10.1.2.3", "192.0.2.66, 198.51.100.1", proxies)).toBe("198.51.100.1");
    // Two proxies, one behind the other.
    expect(clientAddress("::1", "198.51.100.1, 10.9.9.9", proxies)).toBe("198.51.100.1");
  });

  test("stops at a hop that isn't an address", () => {
    expect(clientAddress("10.1.2.3", "not-an-ip, 10.4.4.4", proxies)).toBe("10.4.4.4");
  });

  test("is the first hop when every one is a trusted proxy, as on a laptop", () => {
    expect(clientAddress("127.0.0.1", undefined, proxies)).toBe("127.0.0.1");
    expect(clientAddress("10.1.2.3", "10.0.0.7", proxies)).toBe("10.0.0.7");
  });

  test("reads an IPv4 address shown as IPv6 as IPv4", () => {
    expect(clientAddress("::ffff:10.1.2.3", "198.51.100.1", proxies)).toBe("198.51.100.1");
    expect(clientAddress("::ffff:203.0.113.9", undefined, proxies)).toBe("203.0.113.9");
  });

  test("reads a hop with a port as its address", () => {
    expect(clientAddress("10.1.2.3", "198.51.100.1:51234", proxies)).toBe("198.51.100.1");
    expect(clientAddress("10.1.2.3", "[2001:db8::1]:443", proxies)).toBe("2001:db8::1");
    expect(clientAddress("10.1.2.3", "[2001:db8::1]", proxies)).toBe("2001:db8::1");
  });

  test("trusts nobody's X-Forwarded-For with no proxies", () => {
    expect(clientAddress("127.0.0.1", "198.51.100.1", addressList([]))).toBe("127.0.0.1");
  });

  test("is unknown without a connection", () => {
    expect(clientAddress(undefined, "198.51.100.1", proxies)).toBeUndefined();
  });
});
