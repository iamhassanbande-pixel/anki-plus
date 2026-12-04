import type { NextConfig } from "next";

// Identifiant de cette version du site : le commit sur Vercel, sinon l'heure du build.
// Il est intégré au code (NEXT_PUBLIC_BUILD_ID) et publié dans /version.json : l'app compare les deux pour
// savoir qu'une version plus récente est en ligne.
// (VERCEL_GIT_COMMIT_SHA sur Vercel, CF_PAGES_COMMIT_SHA sur Cloudflare Pages.)
const COMMIT = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.CF_PAGES_COMMIT_SHA;
const BUILD_ID = COMMIT?.slice(0, 12) ?? `local-${Date.now().toString(36)}`;

const nextConfig: NextConfig = {
  // Hébergement statique (Cloudflare Pages…) : STATIC_EXPORT=1 produit le dossier « out ». Sans cette variable, build normal.
  ...(process.env.STATIC_EXPORT ? { output: "export" as const } : {}),
  generateBuildId: async () => BUILD_ID,
  env: { NEXT_PUBLIC_BUILD_ID: BUILD_ID },
};

export default nextConfig;
