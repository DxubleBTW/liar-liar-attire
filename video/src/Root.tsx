import { Composition, staticFile } from "remotion";
import { Film, type FilmProps } from "./Film";
import { Times, type Spoken } from "./lib/time";

const FPS = 60;
export const RemotionRoot: React.FC = () => (
  <Composition
    id="Film" component={Film} fps={FPS} width={1920} height={1080} durationInFrames={60}
    defaultProps={{ spoken: {}, samples: 48, captions: true } as FilmProps}
    calculateMetadata={async ({ props }) => {
      const spoken = (await fetch(staticFile("voice/words.json")).then((r) => r.json())) as Spoken;
      return { props: { ...props, spoken }, durationInFrames: Math.round(new Times(spoken).length * FPS) };
    }}
  />
);
