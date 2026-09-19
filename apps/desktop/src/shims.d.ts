// 类型 shims — 三个无内置 .d.ts 的依赖
// 详见 commit d7334c1: feat: 节点下方 AI 输入框 + web 端 IndexedDB 登录适配器

declare module 'bcryptjs' {
  export function hashSync(data: string, saltOrRounds?: string | number): string;
  export function compareSync(data: string, hash: string): boolean;
  export function hash(data: string, saltOrRounds?: string | number): Promise<string>;
  export function compare(data: string, hash: string): Promise<boolean>;
  export function genSaltSync(rounds?: number): string;
  const _default: {
    hashSync: typeof hashSync;
    compareSync: typeof compareSync;
    hash: typeof hash;
    compare: typeof compare;
  };
  export default _default;
}

declare module 'react-mentions' {
  import * as React from 'react';

  export interface MentionSuggestion {
    id: string;
    display: string;
    [key: string]: unknown;
  }

  export interface MentionProps {
    trigger?: string | RegExp;
    data: MentionSuggestion[] | ((query: string, callback: (data: MentionSuggestion[]) => void) => void);
    markup?: string;
    displayTransform?: (id: string, display: string) => string;
    regex?: RegExp;
    style?: React.CSSProperties;
    className?: string;
    appendSpaceOnAdd?: boolean;
    renderSuggestion?: (suggestion: MentionSuggestion, query: string, highlightDisplay: React.ReactNode) => React.ReactNode;
  }

  export interface MentionsInputProps {
    value: string;
    onChange?: (
      event: React.ChangeEvent<HTMLTextAreaElement>,
      plainTextValue: string,
      mentions: Array<{ id: string; display: string }>,
    ) => void;
    onKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
    placeholder?: string;
    style?: React.CSSProperties;
    className?: string;
    disabled?: boolean;
    children?: React.ReactNode;
    allowSpaceInQuery?: boolean;
    forceSuggestionsAboveCursor?: boolean;
    a11ySuggestionsListLabel?: string;
    [key: string]: unknown;
  }

  export const MentionsInput: React.FC<MentionsInputProps>;
  export const Mention: React.FC<MentionProps>;
}

declare module 'react-speech-recognition' {
  import * as React from 'react';

  export interface SpeechRecognitionOptions {
    continuous?: boolean;
    interimResults?: boolean;
    language?: string;
  }

  export interface SpeechRecognitionResult {
    transcript: string;
    finalTranscript: string;
    interimTranscript: string;
    listening: boolean;
    isMicrophoneAvailable: boolean;
    resetTranscript: () => void;
    startListening: (continuous?: boolean | SpeechRecognitionOptions, language?: string) => void;
    stopListening: () => void;
    abortListening: () => void;
    browserSupportsSpeechRecognition: boolean;
  }

  export const useSpeechRecognition: () => SpeechRecognitionResult;
  export interface SpeechRecognitionStatic {
    startListening: (continuous?: boolean | SpeechRecognitionOptions, language?: string) => void;
    stopListening: () => void;
    abortListening: () => void;
    applyPolyfill: (polyfill: unknown) => void;
    getRecognition: () => unknown;
  }
  const SpeechRecognition: SpeechRecognitionStatic;
  export default SpeechRecognition;
  export { SpeechRecognition };
  export const Dictaphone: React.FC<{ children?: (args: SpeechRecognitionResult) => React.ReactNode }>;
}
