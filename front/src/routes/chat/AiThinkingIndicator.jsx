import { Text } from 'preact-i18n';
import { useEffect, useState } from 'preact/hooks';
import style from './style.css';

// Keys of chat.aiThinking.phrases: the first one always opens, the others
// follow in a random order picked when the indicator appears.
const PHRASES = [
  'thinking',
  'pondering',
  'gatheringThoughts',
  'warmingUpNeurons',
  'mullingItOver',
  'connectingDots',
  'weighingOptions',
  'gearsTurning',
  'bestAnswer',
  'crunching',
  'tidyingIdeas',
  'touringHouse'
];
const PHRASE_DURATION_MS = 2800;
// a quick answer does not need a counter: it only shows up once the wait is noticeable
const SHOW_ELAPSED_AFTER_SECONDS = 3;

// the CSS stops the aura and the glint: the phrase does not change either
const prefersReducedMotion = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const shufflePhrases = () => {
  const others = PHRASES.slice(1);
  for (let i = others.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }
  return [PHRASES[0], ...others];
};

const Elapsed = ({ seconds }) => {
  if (seconds < 60) {
    return <Text id="chat.aiThinking.elapsedSeconds" fields={{ seconds }} />;
  }
  return (
    <Text
      id="chat.aiThinking.elapsedMinutes"
      fields={{ minutes: Math.floor(seconds / 60), seconds: String(seconds % 60).padStart(2, '0') }}
    />
  );
};

// Shown below the conversation while the AI works on an answer (between the
// message.ai-thinking events): Gladys' avatar wears a spinning aura and a
// playful phrase changes every few seconds, so a long answer (several tool
// calls, a scene to create) never looks like a frozen chat.
const AiThinkingIndicator = () => {
  const [phrases] = useState(shufflePhrases);
  const [reducedMotion] = useState(prefersReducedMotion);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const timer = setInterval(() => setElapsedMs(Date.now() - startedAt), 200);
    return () => clearInterval(timer);
  }, []);

  const phraseIndex = reducedMotion ? 0 : Math.floor(elapsedMs / PHRASE_DURATION_MS) % phrases.length;
  const elapsedSeconds = Math.floor(elapsedMs / 1000);

  return (
    <div class={style.aiThinking} role="status" data-cy="chat-ai-thinking">
      <div class={style.aiThinkingAvatar} aria-hidden="true">
        <span class={style.aiThinkingHalo} />
        <span class={style.aiThinkingRing} />
        <img src="/assets/icons/android-icon-192x192.png" alt="" />
      </div>
      <span class="sr-only">
        <Text id="chat.aiThinking.label" />
      </span>
      <div class={style.aiThinkingText} aria-hidden="true">
        {/* keyed: each new phrase mounts again and plays its entrance */}
        <span key={phraseIndex} class={style.aiThinkingPhrase} data-cy="chat-ai-thinking-phrase">
          <Text id={`chat.aiThinking.phrases.${phrases[phraseIndex]}`} />
        </span>
        {elapsedSeconds >= SHOW_ELAPSED_AFTER_SECONDS && (
          <span class={style.aiThinkingElapsed} data-cy="chat-ai-thinking-elapsed">
            <Elapsed seconds={elapsedSeconds} />
          </span>
        )}
      </div>
    </div>
  );
};

export default AiThinkingIndicator;
