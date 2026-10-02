// Version actuellement en ligne ; lue par l'app pour proposer « Nouvelle version disponible ».
export const dynamic = "force-static";

export function GET() {
  return Response.json({ id: process.env.NEXT_PUBLIC_BUILD_ID ?? null }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
