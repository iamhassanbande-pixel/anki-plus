import type { NextConfig } from "next";

// Identifiant de cette version du site : le commit sur Vercel, sinon l'heure du build.
// Il est intégré au code (NEXT_PUBLIC_BUILD_ID) et publié dans /version.json : l'app compare les deux pour
// savoir qu'une version plus récente est en ligne.
const BUILD_ID = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ?? `local-${Date.now().toString(36)}`;

const nextConfig: NextConfig = {
  generateBuildId: async () => BUILD_ID,
  env: { NEXT_PUBLIC_BUILD_ID: BUILD_ID },
};

export default nextConfig;
