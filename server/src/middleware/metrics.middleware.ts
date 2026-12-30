import {
  Registry,
  Counter,
  Histogram,
  collectDefaultMetrics,
  type LabelValues,
} from "prom-client";
import type { Request, Response, NextFunction, RequestHandler } from "express";

// Registry — container that holds metrics
// counter - a avalue that generally only increases

export const metricsRegistry = new Registry();

collectDefaultMetrics({ register: metricsRegistry });

export const httpRequestsTotal = new Counter<string>({
  name: "http_requests_total",
  help: "Total number of HTTP requests completed",
  labelNames: ["method", "route", "status_code"],
  registers: [metricsRegistry],
});

export const httpRequestDurationSeconds = new Histogram<string>({
  name: "http_request_duration_seconds",
  help: "HTTP request duration in seconds",
  labelNames: ["method", "route", "status_code"],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [metricsRegistry],
});

function getBasePathFromOriginalUrl(
  originalUrl: string,
  routePath: string,
): string {
  const pathname = originalUrl.split(/[?#]/)[0] || "/";
  const pathSegments = pathname.split("/").filter(Boolean);
  const routeSegments = routePath.split("/").filter(Boolean);

  if (pathSegments.length < routeSegments.length) {
    return "";
  }

  const baseSegments = pathSegments.slice(
    0,
    pathSegments.length - routeSegments.length,
  );
  return baseSegments.length > 0 ? `/${baseSegments.join("/")}` : "";
}

function resolveRouteLabel(req: Request): string {
  const rawRoutePath: unknown = (req.route as { path?: unknown } | undefined)
    ?.path;
  const routePath = Array.isArray(rawRoutePath)
    ? rawRoutePath[0]
    : rawRoutePath;

  if (typeof routePath !== "string") {
    return "unknown";
  }

  // Express 5 resets req.baseUrl to "" when a route calls next(err) and exits
  // the router before res "finish" fires. Fall back to req.originalUrl so error
  // metrics keep their mount prefix (e.g. "/v1/profiles/:username").
  const base =
    req.baseUrl || getBasePathFromOriginalUrl(req.originalUrl, routePath);
  return base + routePath;
}


// metricsMiddleware — records http_requests_total and duration on res finish


export const metricsMiddleware: RequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  // Never record metrics for the /metrics endpoint itself.
  if (req.path === "/metrics") {
    next();
    return;
  }

  const startTime = process.hrtime.bigint();

  res.on("finish", () => {
    const route = resolveRouteLabel(req);
    const method = req.method;
    const statusCode = String(res.statusCode);

    const labels: LabelValues<string> = {
      method,
      route,
      status_code: statusCode,
    };

    httpRequestsTotal.inc(labels);

    const durationNs = process.hrtime.bigint() - startTime;
    const durationSeconds = Number(durationNs) / 1e9;
    httpRequestDurationSeconds.observe(labels, durationSeconds);
  });

  next();
};


// metricsHandler — serves the /metrics scrape endpoint


export const metricsHandler: RequestHandler = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  try {
    const metrics = await metricsRegistry.metrics();
    res.set("Content-Type", metricsRegistry.contentType);
    res.end(metrics);
  } catch (err) {
    res.status(500).end(String(err));
  }
};
