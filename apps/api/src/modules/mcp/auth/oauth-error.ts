/** An OAuth error answer (RFC 6749 §5.2): `{ error, error_description }`, not our envelope. */
export class OAuthProblem extends Error {
  constructor(
    readonly code:
      | "invalid_request"
      | "invalid_client"
      | "invalid_grant"
      | "invalid_scope"
      | "invalid_target"
      | "invalid_redirect_uri"
      | "invalid_client_metadata"
      | "unsupported_grant_type",
    message: string,
  ) {
    super(message);
  }

  get status(): number {
    return this.code === "invalid_client" ? 401 : 400;
  }
}
