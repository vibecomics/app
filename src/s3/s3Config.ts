/**
 * S3 target configuration and credentials, carried in one connection string so
 * storage.connect() takes a single parameter, the same shape "connect to a server" had
 * before. In the browser, the whole thing (credentials included) is remembered in localStorage —
 * see storage/connections.ts — so a bucket reconnects automatically next load; the CLI instead
 * reads credentials fresh from the environment each run (src/cli/nodeSession.ts).
 *
 *   s3://<accessKeyId>[:<secretAccessKey>]@<host>[:<port>]/<bucket>[?region=...&tls=1&pathStyle=0]
 *
 * The secret may be blank (`s3://mykey@host/bucket` or `s3://mykey:@host/bucket`) for a key
 * configured with an empty secret on the server — this still signs every request normally (SigV4
 * signing with an empty-string secret is well-defined, so it still "looks like" an ordinary signed
 * S3 request); it just means the server was set up with nothing secret to check it against.
 *
 * Defaults: region "us-east-1", tls off (plain http, the common case for a self-hosted server on
 * a home network), pathStyle on (required by most self-hosted S3-compatible servers; also works
 * against real S3/R2/B2).
 */

export interface S3TargetConfig {
  endpoint: string;
  region: string;
  bucket: string;
  forcePathStyle: boolean;
}

export interface S3Credentials {
  accessKeyId: string;
  secretAccessKey: string;
}

/**
 * Thrown by s3Backend.ts's checkS3Health. Defined here, not there, so a component that only
 * needs to recognize this error (e.g. a connect dialog) does not have to statically import
 * s3Backend.ts and pull the AWS SDK into its chunk — connections.ts loads that module with a
 * dynamic import for the same reason.
 *
 * `maybeTlsIssue` is set whenever the cause could plausibly be a certificate the browser or
 * runtime doesn't trust (common for a self-hosted server's self-signed cert) — the one case with
 * an actual workaround short of fixing the certificate itself: opening `endpoint` directly and
 * accepting the browser's warning there, once, lets it trust that origin for the fetches this
 * app makes too.
 */
export class S3HealthError extends Error {
  endpoint: string;
  maybeTlsIssue: boolean;
  /** Set when a follow-up probe found the server reachable, so the real cause is a missing
   * CORS rule on the bucket rather than a certificate or network problem. */
  maybeCorsIssue: boolean;

  constructor(message: string, endpoint: string, maybeTlsIssue: boolean, maybeCorsIssue: boolean) {
    super(message);
    this.name = 'S3HealthError';
    this.endpoint = endpoint;
    this.maybeTlsIssue = maybeTlsIssue;
    this.maybeCorsIssue = maybeCorsIssue;
  }
}

export function parseS3ConnectionString(input: string): {
  config: S3TargetConfig;
  credentials: S3Credentials;
} {
  const trimmed = input.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`"${trimmed}" is not a valid S3 connection string.`);
  }
  if (url.protocol !== 's3:') {
    throw new Error(
      'An S3 connection string must start with s3://accessKeyId[:secretAccessKey]@host/bucket.'
    );
  }
  if (!url.username) {
    throw new Error('An S3 connection string must include an accessKeyId before the host.');
  }
  const bucket = decodeURIComponent(url.pathname.replace(/^\/+/, '').replace(/\/+$/, ''));
  if (!bucket) {
    throw new Error(
      'An S3 connection string must name a bucket after the host, e.g. s3://key@host:9000/my-bucket.'
    );
  }
  const tls = url.searchParams.get('tls') === '1';
  const region = url.searchParams.get('region') || 'us-east-1';
  const forcePathStyle = url.searchParams.get('pathStyle') !== '0';
  return {
    config: { endpoint: `${tls ? 'https' : 'http'}://${url.host}`, region, bucket, forcePathStyle },
    credentials: {
      accessKeyId: decodeURIComponent(url.username),
      secretAccessKey: decodeURIComponent(url.password),
    },
  };
}

/** A connection id stable for a given endpoint+bucket, with no secret in it. */
export const s3ConnectionId = (config: S3TargetConfig): string =>
  `s3:${config.endpoint}/${config.bucket}`;

/** A display label, safe to show in the UI and status messages: never the credentials (this
 * config carries none — see S3Credentials, kept separate), and not a bare URL, which reads as an
 * ordinary web link and doesn't say this is S3. */
export const s3Label = (config: S3TargetConfig): string =>
  `S3: ${config.bucket} @ ${config.endpoint.replace(/^https?:\/\//, '')}`;
