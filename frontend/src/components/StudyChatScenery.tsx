import type { CSSProperties } from 'react';

const marks = Array.from({ length: 8 }, (_, i) => ({
  '--start-x': (62 + (0.21 + i * 0.618) % 1 * 35) + '%',
  '--start-y': (8 + (i * 0.371) % 1 * 58) + '%',
  '--duration': (11 + i * 1.35) + 's',
  '--delay': (-1.8 - i * 2.7) + 's',
  '--turn': (i * 29) + 'deg',
} as CSSProperties));

export function StudyChatScenery({ quiet }: { quiet: boolean }) {
  return <div className="study-chat-scenery" data-quiet={quiet} aria-hidden="true">
    {marks.map((style, i) => <i key={i} style={style} />)}
  </div>;
}
