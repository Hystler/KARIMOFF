import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { FavouriteButton } from "@/components/FavouriteButton";
import { formatRub } from "@/lib/format";
import { getGuestMenu } from "@/lib/guest-menu";
import { getProductImageUrl } from "@/lib/product-image-url";
import { getPortionGroup } from "@/lib/product-serving";
import { getActiveProductsByIds } from "@/lib/products";

export async function GuestFavourites() {
  const guest = await getGuestMenu();
  if (!guest) return null;
  const ids = guest.favouriteIds;
  const favourites = ids ? await getActiveProductsByIds(ids).catch(() => null) : null;
  const byId = new Map(favourites?.map(product => [product.id, product]));

  return (
    <section aria-labelledby="guest-favourites" className="profile-surface profile-border profile-card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 id="guest-favourites" className="text-xl font-black">Избранное</h2>
        <Link href="/menu" className="profile-text-link min-h-11">В меню <ArrowRight size={16} aria-hidden /></Link>
      </div>
      {!favourites ? (
        <p className="profile-muted mt-2 text-sm" role="alert">Не удалось загрузить избранное. Обновите страницу.</p>
      ) : !favourites.length ? (
        <p className="profile-muted mt-2 max-w-xl text-sm leading-6">Нажмите на сердечко у блюда в меню. Оно появится здесь, и его можно будет быстро заказать снова.</p>
      ) : (
        <ul className="mt-3 grid gap-x-7 gap-y-2.5 md:grid-cols-2">
          {ids?.map(id => {
            const product = byId.get(id);
            if (!product) return null;
            const image = getProductImageUrl(product.image_url) || "/assets/products/placeholder-snack.svg";
            return (
              <li key={id} className="flex min-w-0 items-center gap-3">
                <Link className="group flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-lg" href={`/menu/${encodeURIComponent(product.slug)}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={image} alt="" width={64} height={64} loading="lazy" className="size-14 shrink-0 rounded-xl object-cover sm:size-16" />
                  <span className="min-w-0">
                    <span className="block break-words text-sm font-bold leading-5 group-hover:underline">{product.name}</span>
                    <span className="profile-muted mt-1 block text-sm tabular-nums">{getPortionGroup(product) ? "от " : ""}{formatRub(product.price)}</span>
                  </span>
                </Link>
                <FavouriteButton id={id} name={product.name} />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
