import type { MetadataRoute } from "next";
import { store } from "@/lib/commerce/store";
import { pageSettingsStore, categoryStore, redirectStore, normalizePath } from "@/lib/commerce/store-extensions";

const origin = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticBase = ["", "/shop", "/about", "/manufacturing", "/research-development", "/quality-assurance", "/contact", "/faq", "/b2b", "/doctors", "/blog", "/careers", "/privacy", "/terms", "/track-order"];

  let products: Awaited<ReturnType<typeof store.products.list>> = [];
  let posts: Awaited<ReturnType<typeof store.posts.list>> = [];
  let categories: Awaited<ReturnType<typeof categoryStore.list>> = [];
  let cmsPages: Awaited<ReturnType<typeof pageSettingsStore.active>> = [];
  let activeRedirects: Awaited<ReturnType<typeof redirectStore.list>> = [];

  try {
    const results = await Promise.allSettled([
      store.products.list(),
      store.posts.list(),
      categoryStore.list(),
      pageSettingsStore.active(),
      redirectStore.list({ active: true }),
    ]);
    if (results[0].status === "fulfilled") products = results[0].value;
    if (results[1].status === "fulfilled") posts = results[1].value;
    if (results[2].status === "fulfilled") categories = results[2].value;
    if (results[3].status === "fulfilled") cmsPages = results[3].value;
    if (results[4].status === "fulfilled") activeRedirects = results[4].value;
  } catch (err) {
    console.warn("Non-fatal sitemap generation error:", err);
  }

  const redirectedSources = new Set(activeRedirects.map((r) => normalizePath(r.source)));

  const isNotRedirected = (path: string) => !redirectedSources.has(normalizePath(path));

  const urls: MetadataRoute.Sitemap = [];

  // Base pages
  for (const path of staticBase) {
    if (isNotRedirected(path)) {
      urls.push({
        url: `${origin}${path}`,
        lastModified: new Date(),
        changeFrequency: path === "" ? "daily" : "weekly",
        priority: path === "" ? 1.0 : 0.7,
      });
    }
  }

  // CMS Pages
  for (const p of cmsPages) {
    const slug = String(p.slug || "").trim();
    if (slug && !slug.startsWith("#") && !slug.startsWith("http")) {
      const path = slug.startsWith("/") ? slug : `/${slug}`;
      if (!staticBase.includes(path) && isNotRedirected(path)) {
        urls.push({
          url: `${origin}${path}`,
          lastModified: new Date(),
          changeFrequency: "monthly",
          priority: 0.6,
        });
      }
    }
  }

  // Active Products
  for (const p of products) {
    const path = `/products/${p.slug}`;
    if (isNotRedirected(path)) {
      urls.push({
        url: `${origin}${path}`,
        lastModified: new Date(p.updatedAt || p.createdAt || new Date()),
        changeFrequency: "weekly",
        priority: 0.8,
      });
    }
  }

  // Active Blog Posts
  for (const p of posts) {
    const path = `/blog/${p.slug}`;
    if (isNotRedirected(path)) {
      urls.push({
        url: `${origin}${path}`,
        lastModified: new Date(p.updatedAt || p.createdAt || new Date()),
        changeFrequency: "monthly",
        priority: 0.6,
      });
    }
  }

  // Active Categories
  for (const c of categories) {
    if (c.active !== false && c.visible !== false) {
      const path = `/categories/${c.slug}`;
      if (isNotRedirected(path)) {
        urls.push({
          url: `${origin}${path}`,
          lastModified: new Date(),
          changeFrequency: "weekly",
          priority: 0.7,
        });
      }
    }
  }

  return urls;
}

