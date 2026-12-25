/** A page title that arrives letter by letter. With `fib`, one letter is wrong at first and gets caught. Screen readers only get the truth. */
import type { CSSProperties } from "react";
import { letters } from "./film/words";

const LONG = 14;
/** A line may break after a hyphen or a slash, like in normal text. */
const pieces = <T extends { says: string }>(word: readonly T[]): T[][] =>
  word.reduce<T[][]>((all, l, i) => { if (i > 0 && !/[-/]/.test(word[i - 1]!.says)) all.at(-1)!.push(l); else all.push([l]); return all; }, []);

export function Title({ children: text, fib = text, long = false, className = "" }: { children: string; fib?: string; long?: boolean; className?: string }) {
  let n = 0;
  return (
    <h1 className={`${long ? "title-long" : "title"} ${className}`}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {letters(text, fib).map((word, w) => (
          <span key={w}>
            {w > 0 && " "}
            {pieces(word).map((piece, p) => <span key={p} className="flip-word" data-long={piece.length > LONG}>
              {piece.map((l, k) => {
                const style = { "--n": n++ } as CSSProperties;
                return l.fib
                  ? <span key={k} style={style} className="flip-letter flip-fib"><span>{l.says}</span><span>{l.fib}</span></span>
                  : <span key={k} style={style} className="flip-letter">{l.says}</span>;
              })}
            </span>)}
          </span>
        ))}
      </span>
    </h1>
  );
}
