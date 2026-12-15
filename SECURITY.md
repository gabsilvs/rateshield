# Security policy

Please report vulnerabilities privately through [GitHub security advisories](https://github.com/gabsilvs/rateshield/security/advisories/new) instead of opening a public issue.

Only the latest major version gets fixes.

## Things to know when deploying

- Behind a proxy, set Express `trust proxy` to the exact number of hops. With `true`, clients can choose their own IP through `X-Forwarded-For`.
- The memory store is per process. With several instances, use a shared store or the real limit is multiplied by the instance count.
- Rate limiting slows brute force down; it does not replace account lockout, strong password hashing or CAPTCHA on sensitive flows.
