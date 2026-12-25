import type { CSSProperties } from "react";
import { letters } from "./words";

/** A title that arrives with a fib in it. The wrong letter turns over a moment later. Screen readers only get the truth. */
export function FlipTitle({ as: Tag, id, title, fib }: { as: "h1" | "h2"; id: string; title: string; fib: string }) {
  let n = 0;
  return (
    <Tag id={id} className="flip">
      <span className="sr-only">{title}</span>
      <span aria-hidden="true">
        {letters(title, fib).map((word, w) => (
          <span key={w}>
            {w > 0 && " "}
            <span className="flip-word">
              {word.map((l, k) => {
                const style = { "--n": n++ } as CSSProperties;
                return l.fib
                  ? <span key={k} style={style} className="flip-letter flip-fib"><span>{l.says}</span><span>{l.fib}</span></span>
                  : <span key={k} style={style} className="flip-letter">{l.says}</span>;
              })}
            </span>
          </span>
        ))}
      </span>
    </Tag>
  );
}
