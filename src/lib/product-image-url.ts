const PRODUCT_IMAGE_REVISION = "20260926";

export function getProductImageUrl(imageUrl: string | null | undefined) {
  if (!imageUrl || !imageUrl.startsWith("/assets/products/")) {
    return imageUrl ?? null;
  }

  const url = new URL(imageUrl, "https://local.invalid");
  url.searchParams.set("v", PRODUCT_IMAGE_REVISION);
  return `${url.pathname}${url.search}`;
}

// These local demo photos are already 476×356 WebP thumbnails. Use the same
// cached file in the grid, dialog and detail view, even on a cold image server.
export function isBistroThumbnail(src: string) {
  return /^\/assets\/products\/bistro\/\d+\.webp(?:\?|$)/.test(src);
}
