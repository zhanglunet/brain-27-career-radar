/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { monitorSources } from "../lib/source-monitor";
import { syncAcademicPapers } from "../lib/academic-monitor";
import { translatePendingPapers } from "../lib/paper-translator";
import { refreshIntelligenceReports } from "../lib/intelligence-reports";
import { discoverOrganizations } from "../lib/organization-discovery";
import { syncResearchPolicies } from "../lib/policy-monitor";
import { syncAcademicConferences } from "../lib/conference-monitor";
import { cronWorkload } from "../lib/cron-schedule";

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({
            format: normalizeImageFormat(format),
            quality,
          });
          return result.response();
        },
      }, allowedWidths);
    }

    const response = await handler.fetch(request, env, ctx);
    if ((request.method === "GET" || request.method === "HEAD") && request.headers.get("accept")?.includes("text/html")) {
      const headers = new Headers(response.headers);
      headers.set("Cache-Control", "no-store, must-revalidate");
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
    return response;
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    console.log(JSON.stringify({
      event: "radar.sync.scheduled",
      receivedAt: new Date().toISOString(),
      cron:controller.cron,
    }));
    const workload = cronWorkload(controller.cron, controller.scheduledTime);
    if (workload === "sources") {
      ctx.waitUntil(monitorSources(env.DB, { trigger: "cron" }).then(() => undefined));
      return;
    }
    if (workload === "policy") {
      ctx.waitUntil(Promise.allSettled([
        syncResearchPolicies(env.DB,{trigger:"cron"}),
        syncAcademicConferences(env.DB,{trigger:"cron"}),
      ]).then((results)=>{
        const rejected=results.filter((item)=>item.status==="rejected");
        if(rejected.length)console.error(JSON.stringify({event:"radar.policy_conference.pipeline_rejected",count:rejected.length}));
        return refreshIntelligenceReports(env.DB);
      }).then(()=>undefined));
      return;
    }
    ctx.waitUntil(Promise.allSettled([
      syncAcademicPapers(env.DB, { trigger: "cron" }).then(() => translatePendingPapers(env.DB, env.AI)),
      discoverOrganizations(env.DB, { trigger: "cron" }),
    ]).then((results) => {
      const rejected=results.filter((item)=>item.status==="rejected");
      if(rejected.length)console.error(JSON.stringify({event:"radar.sync.pipeline_rejected",count:rejected.length}));
      return refreshIntelligenceReports(env.DB);
    }).then(() => undefined));
  },
} satisfies ExportedHandler<Env>;

export default worker;

function normalizeImageFormat(format: string): ImageOutputOptions["format"] {
  switch (format) {
    case "image/jpeg":
    case "image/png":
    case "image/gif":
    case "image/webp":
    case "image/avif":
    case "rgb":
    case "rgba":
      return format;
    case "jpeg":
    case "jpg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "gif":
      return "image/gif";
    case "avif":
      return "image/avif";
    default:
      return "image/webp";
  }
}
