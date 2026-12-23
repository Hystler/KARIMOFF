import "server-only";

// Metadata, product links, robots.txt and the sitemap must agree with the running site.
export const PUBLIC_ORIGIN = new URL(process.env.APP_ORIGIN?.trim() || "http://localhost:3000").origin;
