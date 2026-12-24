"use client";
/**
 * The gate a shop puts around its try-on. It asks our API before it shows anything, and shows the normal product
 * photo when the answer is no, when the answer is late, and when there is no answer.
 */
import { useEffect, useState, type ReactNode } from "react";
import { GateReplySchema, type GateReply } from "@/shared/api";

export interface TryOnGateProps {
  audit: string;
  product: string;
  person: string;
  /** Describes the picture for people who cannot see it, such as "Harbor Stripe Tee on Mannequin 2". */
  describe: string;
  /** Your normal product photo. It shows first and stays whenever we cannot vouch for the preview. */
  children: ReactNode;
  onAnswer?: (reply: GateReply | null) => void;
  /** After this many milliseconds the product photo simply stays. */
  patience?: number;
}

export function TryOnGate({ audit, product, person, describe, children, onAnswer, patience = 5000 }: TryOnGateProps) {
  const asked = `${audit}~${product}~${person}`;
  const [answer, setAnswer] = useState<{ asked: string; reply: GateReply | null } | null>(null);
  const [broken, setBroken] = useState<string | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    const query = new URLSearchParams({ audit, product, person });
    const settle = (reply: GateReply | null): void => {
      setAnswer({ asked: `${audit}~${product}~${person}`, reply });
      onAnswer?.(reply);
    };
    const late = setTimeout(() => stop.abort("late"), patience);
    fetch(`/api/gate?${query}`, { signal: stop.signal })
      .then(async (r) => settle(r.ok ? (GateReplySchema.safeParse(await r.json()).data ?? null) : null))
      .catch(() => { if (stop.signal.reason !== "gone") settle(null); })
      .finally(() => clearTimeout(late));
    return () => { clearTimeout(late); stop.abort("gone"); };
  }, [audit, product, person, patience, onAnswer]);

  const reply = answer?.asked === asked ? answer.reply : null;
  const image = reply && reply.show !== "photo" && broken !== reply.image ? reply.image : null;
  return (
    <div className="relative h-full" data-gate={image ? reply!.show : "photo"}>
      {image ? (
        <>
          {/* A plain img: this component is meant to be copied into shops that do not run Next.js. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image} alt={`${reply!.label}: ${describe}`} onError={() => setBroken(image)} className="h-full w-full object-cover object-[50%_38%]" />
          <span className="stamp absolute left-3 top-3">{reply!.label}</span>
          {reply!.caption ? <p className="absolute inset-x-3 bottom-3 bg-warn-wash px-3 py-2 font-medium text-warn-ink">{reply!.caption}</p> : null}
        </>
      ) : children}
    </div>
  );
}
