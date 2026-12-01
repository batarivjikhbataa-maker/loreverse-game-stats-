import openid from "openid";

const { RelyingParty } = openid;
const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const allowedReturnPaths = new Set(["/", "/marketplace.html"]);

function createRelyingParty(returnPath = "/") {
  const safePath = allowedReturnPaths.has(returnPath) ? returnPath : "/";
  const returnUrl = new URL("/auth/steam/return", baseUrl);
  returnUrl.searchParams.set("returnTo", safePath);
  return new RelyingParty(returnUrl.toString(), `${baseUrl}/`, true, true, []);
}

export function getSteamLoginUrl(returnPath = "/"): Promise<string> {
  const relyingParty = createRelyingParty(returnPath);
  return new Promise((resolve, reject) => {
    relyingParty.authenticate(
      "https://steamcommunity.com/openid",
      false,
      (err: Error | null, url?: string) => err || !url ? reject(err || new Error("Steam login URL unavailable")) : resolve(url)
    );
  });
}

export function verifySteamAssertion(request: Record<string, unknown>, returnPath = "/"): Promise<string> {
  const relyingParty = createRelyingParty(returnPath);
  return new Promise((resolve, reject) => {
    relyingParty.verifyAssertion(request, (err: Error | null, result: any) => {
      if (err || !result?.authenticated || typeof result.claimedIdentifier !== "string") {
        return reject(err || new Error("Steam identity verification failed"));
      }
      const match = result.claimedIdentifier.match(/^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/);
      if (!match) return reject(new Error("Unexpected Steam ID format"));
      resolve(match[1]);
    });
  });
}

export async function steamGet<T>(method: string, params: Record<string, string> = {}): Promise<T> {
  const key = process.env.STEAM_API_KEY;
  if (!key) throw new Error("STEAM_API_KEY is not configured");
  const version = method === "ISteamUser/GetPlayerSummaries" ? "v2" : "v1";
  const url = new URL(`https://api.steampowered.com/${method}/${version}/`);
  url.searchParams.set("key", key);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error(`Steam API returned HTTP ${response.status}`);
  return response.json() as Promise<T>;
}
