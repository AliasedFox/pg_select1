import { BlockList, isIP } from "node:net";

/**
 * The header the API hands Better Auth a request's client address in, for its rate limit and
 * the sessions it saves, once {@link clientAddress} has worked it out. Whatever a client sends in
 * it is dropped.
 */
export const CLIENT_ADDRESS_HEADER = "x-pg-select1-client-address";

/**
 * Makes a list to check addresses against from IP addresses and CIDR ranges, as
 * `PG_SELECT1_TRUSTED_PROXIES` has them, already validated.
 */
export function addressList(entries: readonly string[]): BlockList {
  const list = new BlockList();
  for (const entry of entries) {
    const [address = "", prefix] = entry.split("/");
    const family = isIP(address) === 6 ? "ipv6" : "ipv4";
    if (prefix === undefined) list.addAddress(address, family);
    else list.addSubnet(address, Number(prefix), family);
  }
  return list;
}

// A hop as an address alone: without the port some proxies add (`192.0.2.1:51234`,
// `[2001:db8::1]:443`), and an IPv4 address as IPv6 shows it (`::ffff:192.0.2.1`) as IPv4.
function addressOf(hop: string): string {
  const address =
    /^\[([^\]]+)\](?::\d+)?$/.exec(hop)?.[1] ?? /^(\d+\.\d+\.\d+\.\d+):\d+$/.exec(hop)?.[1] ?? hop;
  return /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1] ?? address;
}

function isTrusted(address: string, proxies: BlockList): boolean {
  return proxies.check(address, isIP(address) === 6 ? "ipv6" : "ipv4");
}

/**
 * Answers who sent a request: the address its connection comes from, unless that's one of the
 * trusted `proxies`, in which case the address that proxy says it forwarded for, and so on back
 * along `X-Forwarded-For`, from its end, to the first hop that isn't a trusted proxy. Every hop
 * before that one could have been written by the client, so none of them is believed. When
 * every hop is a trusted proxy, it's the first.
 *
 * @param connection the connection's own address, or `undefined` when there's no connection,
 *   as for a request handed to the app in a test.
 */
export function clientAddress(
  connection: string | undefined,
  forwardedFor: string | undefined,
  proxies: BlockList,
): string | undefined {
  if (connection === undefined) return undefined;
  const hops = [
    ...(forwardedFor ?? "")
      .split(",")
      .map((hop) => hop.trim())
      .filter(Boolean),
    connection,
  ].map(addressOf);
  for (let i = hops.length - 1; i >= 0; i--) {
    const hop = hops[i] ?? "";
    // A hop that isn't an address is something a proxy wouldn't write: the hop after it is the
    // last one to believe.
    if (isIP(hop) === 0) return hops[i + 1];
    if (!isTrusted(hop, proxies)) return hop;
  }
  return hops[0];
}
