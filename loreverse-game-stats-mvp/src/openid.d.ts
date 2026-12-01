declare module "openid" {
  class RelyingParty {
    constructor(
      returnUrl: string,
      realm: string,
      stateless: boolean,
      strict: boolean,
      extensions: unknown[]
    );
    authenticate(
      provider: string,
      immediate: boolean,
      callback: (err: Error | null, url?: string) => void
    ): void;
    verifyAssertion(
      query: Record<string, unknown>,
      callback: (
        err: Error | null,
        result?: {
          authenticated?: boolean;
          claimedIdentifier?: string;
        }
      ) => void
    ): void;
  }

  const openid: { RelyingParty: typeof RelyingParty };
  export default openid;
}
