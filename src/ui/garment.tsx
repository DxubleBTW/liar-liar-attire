/** A sample product as the shop shows it, and the flat picture that goes to the try-on engine. */
import Image from "next/image";
import { flatUrl, PRODUCT_PHOTO, productPhotoUrl } from "./pictures";

/** On a hanger, with nothing behind it. Sized by its box. */
export const Hanging = ({ product, alt = "", sizes, className = "", early = false }: { product: string; alt?: string; sizes: string; className?: string; early?: boolean }) => (
  <Image src={productPhotoUrl(product)} alt={alt} width={PRODUCT_PHOTO.width} height={PRODUCT_PHOTO.height} sizes={sizes} preload={early} className={`h-full w-full object-contain ${className}`} />
);

export const Flat = ({ garment, alt, sizes }: { garment: string; alt: string; sizes: string }) => (
  <Image src={flatUrl(garment)} alt={alt} width={640} height={640} sizes={sizes} className="h-auto w-full rounded-[10px]" />
);
