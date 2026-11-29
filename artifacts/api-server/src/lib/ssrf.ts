import dns from 'dns/promises';
import ipaddr from 'ipaddr.js';

const BLOCKED_SCHEMES = new Set(['file', 'ftp', 'gopher', 'data', 'dict', 'smtp', 'ldap']);
const ALLOWED_PORTS = new Set(['80', '443', '8080', '8443']);

/**
 * Only ordinary public unicast addresses may be fetched. This is an allowlist on purpose: every special range that
 * ipaddr.js knows (private, loopback, link-local and cloud metadata at 169.254.169.254, carrier-grade NAT, multicast,
 * documentation and benchmarking blocks, IPv6 unique-local, NAT64 64:ff9b::/96, 6to4, Teredo, discard, deprecated
 * site-local...) is refused, including ranges added to the library later. An IPv4 address carried inside IPv6
 * (::ffff:a.b.c.d) is judged as the IPv4 address it really is.
 *
 * Residual risk: the address is checked here and resolved again by the HTTP client a moment later, so a hostile DNS
 * server could answer differently the second time (DNS rebinding). The production firewall rule in DEPLOY.md
 * (outbound traffic from the app user to private ranges is dropped) closes that gap at the network level.
 */
export function isPublicAddress(ip: string): boolean {
  try {
    let addr = ipaddr.parse(ip);
    if (addr.kind() === 'ipv6' && (addr as ipaddr.IPv6).isIPv4MappedAddress()) {
      addr = (addr as ipaddr.IPv6).toIPv4Address();
    }
    return addr.range() === 'unicast';
  } catch {
    // Fail closed. An address we cannot classify must never be treated as public merely because a resolver returned it.
    return false;
  }
}

export class SsrfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsrfError';
  }
}

function isPrivateIP(ip: string): boolean {
  return !isPublicAddress(ip);
}

export async function validateUrl(rawUrl: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SsrfError('Invalid URL format.');
  }

  const scheme = parsed.protocol.replace(':', '');
  if (BLOCKED_SCHEMES.has(scheme)) {
    throw new SsrfError(`Scheme "${parsed.protocol}" is not allowed.`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new SsrfError('Only http and https URLs are allowed.');
  }
  // Web pages live on the web ports. Refusing the rest keeps the page reader from being used to probe other services.
  if (parsed.port && !ALLOWED_PORTS.has(parsed.port)) {
    throw new SsrfError('Only standard web addresses are allowed.');
  }

  // URL keeps IPv6 hosts in brackets ("[::1]"); the address itself is what must be checked.
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');

  // If the host is already a raw IP, check it directly
  if (ipaddr.isValid(hostname)) {
    if (isPrivateIP(hostname)) {
      throw new SsrfError('Access to private IP addresses is not allowed.');
    }
    return parsed.toString();
  }

  // Resolve hostname and check all returned IPs
  let addresses: { address: string }[];
  try {
    addresses = await dns.lookup(hostname, { all: true });
  } catch {
    throw new SsrfError(`Cannot resolve host "${hostname}".`);
  }

  if (!addresses || addresses.length === 0) {
    throw new SsrfError(`Cannot resolve host "${hostname}".`);
  }

  for (const { address } of addresses) {
    if (isPrivateIP(address)) {
      throw new SsrfError(`Host "${hostname}" resolves to a private IP address.`);
    }
  }

  return parsed.toString();
}
