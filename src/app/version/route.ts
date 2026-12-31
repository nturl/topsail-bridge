// The build id of the live deploy (see next.config.ts). ServiceWorkerRegister
// compares it with the one compiled into the page to spot a newer deploy.
export const dynamic = "force-static";

export function GET() {
  return new Response(process.env.NEXT_PUBLIC_BUILD_ID, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
