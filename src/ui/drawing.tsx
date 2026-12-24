/** Flat garment drawings as inline SVG. Server only: the shapes never travel to the browser as code. */
import { getProduct, productShapes, PRODUCTS } from "@/catalog/products";
import { CANVAS, createDesign, type DesignId } from "@/core/shirt/design";
import { shirtShapes, type Shape } from "@/core/shirt/shapes";

const shapesOf = (id: string): readonly Shape[] => (PRODUCTS.some((p) => p.id === id) ? productShapes(id) : shirtShapes(createDesign(id as DesignId)));

export function Drawing({ garment, title, className = "" }: { garment: string; title?: string; className?: string }) {
  const name = title ?? (PRODUCTS.some((p) => p.id === garment) ? getProduct(garment).name : "Test shirt");
  return (
    <svg viewBox={`40 70 ${CANVAS.width - 80} ${CANVAS.height - 170}`} role="img" aria-label={name} className={`h-full w-full ${className}`}>
      {shapesOf(garment).map((s, i) => <ShapeNode key={i} shape={s} />)}
    </svg>
  );
}

const n = (v: number): number => Math.round(v * 10) / 10;
function ShapeNode({ shape: s }: { shape: Shape }) {
  if (s.kind === "rect") return <rect x={n(s.rect.x)} y={n(s.rect.y)} width={n(s.rect.w)} height={n(s.rect.h)} fill={s.fill} />;
  return <path d={`M${s.points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}Z`} fill={s.fill} />;
}
