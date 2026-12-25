/** `npm run build:clothes` makes these: each sample product on a hanger, 640 by 960, with nothing behind it. */
export const PRODUCT_PHOTO = { width: 640, height: 960 } as const;
export const productPhotoUrl = (productId: string): string => `/products/${productId}.webp`;
/** The flat picture a try-on engine is sent. `npm run build:pictures` makes these from assets/garments. */
export const flatUrl = (garmentId: string): string => `/products/flat/${garmentId}.webp`;

/** Real try-ons show the whole person. In small pictures only the garment matters. */
export const NECK_DOWN = "origin-[50%_61%] scale-[1.55] object-cover object-top";
