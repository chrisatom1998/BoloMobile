import Constants from 'expo-constants';

import { isAiProcessingSuspended, onAiProcessingSuspended } from '@/lib/ai-consent-runtime';
import { BrowserDataUnavailableError, canClearBrowserData, canUseBrowserData, runWithBrowserData, subscribeToBrowserDataDeletion } from '@/lib/browser-data-deletion';

import type { AshaResponseLanguage, ChatMessage, SavedPhrase, StructuredReply } from '@/state/app-state-types';
import { displayHindiTranscript, learnerPhraseLatin } from '@/lib/learner-phrase-display';
import { sanitizeStructuredReply, STRUCTURED_REPLY_FORMAT } from '@/lib/structured-reply';
import { buildContextualWordDefinitionPrompt, hindiSourcePhrase, hindiWordTokens, MAX_WORD_DEFINITION_SOURCE_CHARACTERS } from '@/lib/contextual-word-definition';
import { HINDI_SPEECH_LANGUAGE, HINDI_SPEECH_LOCALE } from '@/lib/hindi-pronunciation';
import { knownSavedPhrase } from '@/lib/known-hindi-phrases';
import { signalNetworkAvailable } from '@/lib/network-signal';
import { observe } from '@/lib/observability';

const FALLBACK_API_URL = 'https://api-v2.appdeploy.ai/app/74e39779183cf78fed';
const REQUEST_TIMEOUT_MS = 30_000;
// A typed Asha reply normally lands in about 4 s. A first try that stalls far past
// that is usually a dropped connection or a stuck upstream call, so it gets one
// quick retry instead of leaving the learner on a 30 s spinner and an error.
const MOBILE_CHAT_FIRST_TRY_TIMEOUT_MS = 20_000;
const OFFLINE_MESSAGE = 'Bolo is unavailable right now. Check your connection and try again.';
const TIMEOUT_MESSAGE = 'The request timed out. Check your connection and try again.';
const CANCELED_MESSAGE = 'The request was canceled.';
const DELETE_MOBILE_DATA_PATH = '/api/delete-mobile-data';
const MAX_RETRY_AFTER_MS = 24 * 60 * 60 * 1000;
const MAX_AI_AUDIO_BASE64_CHARACTERS = 8_000_000;
const MAX_TRANSCRIPT_CHARACTERS = 1_200;
const MAX_GENERATED_TEXT_CHARACTERS = 2_400;
const MAX_MOBILE_CHAT_TEXT_CHARACTERS = 500;

export const MOBILE_LANGUAGE_MODE = 'english-unless-hindi-requested' as const;
export const OPENAI_LIVE_MODEL = 'gpt-live-1' as const;
export const AI_VOICE_TEXT_LIMIT = 240;
export type ReportReason = 'unsafe_or_inappropriate' | 'incorrect_or_misleading';

function configuredApiUrl() {
  const configured = Constants.expoConfig?.extra?.boloApiUrl;
  if (typeof configured !== 'string') return FALLBACK_API_URL;
  const trimmed = configured.trim().replace(/\/$/u, '');
  return trimmed.startsWith('https://') ? trimmed : FALLBACK_API_URL;
}

export function getBoloApiUrl() {
  return configuredApiUrl();
}

/** Shown on the Asha screen, in every build, when this copy has no trusted live server. */
export const LIVE_VOICE_CONFIG_MESSAGE = 'Live voice isn’t available right now. You can still type to Asha.';

function configuredLiveApiUrl(): string | null {
  const value = Constants.expoConfig?.extra?.boloLiveApiUrl;
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash) {
      return value.trim().replace(/\/+$/u, '');
    }
  } catch { /* Invalid URLs use the same configuration message. */ }
  return null;
}

/** Null when live voice can start. A string is the user-facing setup error for every build. */
export function liveVoiceConfigError(): string | null {
  return configuredLiveApiUrl() ? null : LIVE_VOICE_CONFIG_MESSAGE;
}

export function getBoloLiveApiUrl() {
  const url = configuredLiveApiUrl();
  if (!url) throw new BoloApiError(LIVE_VOICE_CONFIG_MESSAGE, { kind: 'config' });
  return url;
}

export type AiVoiceAudio = {
  audioBase64: string;
  mimeType: 'audio/mpeg';
};

export type MobileChatResponse = {
  transcript: string;
  reply: string;
  language: 'en' | 'hi';
  /** Only present when the server honoured `replyFormat` and the block validated. */
  structured?: StructuredReply;
};

type VoiceCoachResponse = {
  transcript: string;
  feedback: string;
  understood?: boolean;
};

export const LIVE_MODES = ['hindi-immersion', 'hindi-english-help', 'beginner', 'conversation', 'lesson'] as const;
export type LiveMode = (typeof LIVE_MODES)[number];
/** Live Translate: the session listens to Hindi nearby and writes English. Not a tutoring mode. */
export const LIVE_TRANSLATE_MODE = 'live-translate' as const;
/** Every mode the live server accepts: Asha's tutoring modes plus Live Translate. */
export type LiveCallMode = LiveMode | typeof LIVE_TRANSLATE_MODE;
export type LiveVocabularyItem = { devanagari: string; romanization?: string; meaning?: string };
/** Mirrors the trusted live server's validated `context` body field and its limits. */
export type LiveCallContext = {
  learnerLevel?: string;
  lessonId?: string;
  lessonTitle?: string;
  learningObjective?: string;
  recentContext?: string[];
  relevantVocabulary?: LiveVocabularyItem[];
};

export type LiveCallInput = {
  clientId: string;
  offerSdp: string;
  responseLanguage: AshaResponseLanguage;
  history?: { role: 'you' | 'asha'; text: string }[];
  mode?: LiveCallMode;
  context?: LiveCallContext;
  /** Declares that this client executes Bolo function tools on the data channel. */
  clientTools?: boolean;
  /** Declares that this client displays `show_learner_correction` results. Defaults to true when `clientTools` is true. */
  inlineCorrections?: boolean;
};

export type LiveCallResponse = { answerSdp: string; sessionId: string };

type MobileChatInput = {
  text?: string;
  audioBase64?: string;
  mimeType?: string;
  messages: ChatMessage[];
  clientId: string;
  responseLanguage?: AshaResponseLanguage;
  /**
   * Ask `/api/mobile-chat` for a structured-v1 block. Older servers ignore the field.
   * Word explanations leave this false so they stay plain English prose.
   */
  structuredReply?: boolean;
};

type SavedPhrasePreparationInput = {
  clientId: string;
  /** Original transcript text, when the learner selected Romanized display text. */
  sourceText?: string;
  /** Keep an already-visible Hindi transliteration instead of respelling it. */
  preserveRomanizedText?: boolean;
  text: string;
};

/**
 * Why a Bolo request failed, decided from the failure itself and never from
 * message text. `network` and `timeout` are the only kinds that mean the
 * device could not reach Bolo; callers use them for offline copy and retries.
 */
export type BoloApiErrorKind = 'network' | 'timeout' | 'aborted' | 'config' | 'invalid_payload' | 'http';

export class BoloApiError extends Error {
  readonly kind: BoloApiErrorKind;
  readonly status?: number;
  /** From a `Retry-After` header on a 429, when the server sent one. */
  readonly retryAfterMs?: number;

  constructor(message: string, options: { kind: BoloApiErrorKind; status?: number; retryAfterMs?: number }) {
    super(message);
    this.name = 'BoloApiError';
    this.kind = options.kind;
    if (options.status !== undefined) this.status = options.status;
    if (options.retryAfterMs !== undefined) this.retryAfterMs = options.retryAfterMs;
  }
}

/** The typed kind of a Bolo failure, or null for errors that did not come from the API layer. */
export function boloApiErrorKind(error: unknown): BoloApiErrorKind | null {
  return error instanceof BoloApiError ? error.kind : null;
}

/** Only these failures mean the device could not reach Bolo at all. */
export function isOfflineBoloApiError(error: unknown): boolean {
  const kind = boloApiErrorKind(error);
  return kind === 'network' || kind === 'timeout';
}

/** Parses a `Retry-After` header (seconds or an HTTP date) into a bounded delay. */
export function parseRetryAfterMs(value: string | null | undefined, now = Date.now()): number | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const trimmed = value.trim();
  const seconds = /^\d+$/u.test(trimmed) ? Number(trimmed) : NaN;
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(trimmed) - now;
  if (!Number.isFinite(ms) || ms <= 0) return undefined;
  return Math.min(MAX_RETRY_AFTER_MS, Math.round(ms));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function isBoundedText(value: unknown, maximum: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maximum;
}

function isBoundedTextAllowingEmpty(value: unknown, maximum: number): value is string {
  return typeof value === 'string' && value.length <= maximum;
}

function isMobileChatResponse(value: unknown): value is MobileChatResponse {
  return isRecord(value)
    && isBoundedTextAllowingEmpty(value.transcript, MAX_TRANSCRIPT_CHARACTERS)
    && isBoundedText(value.reply, MAX_GENERATED_TEXT_CHARACTERS)
    && (value.language === 'en' || value.language === 'hi');
}

/**
 * The plain `reply` stays required so old builds keep working. A `structured`
 * block is optional: when present it is validated strictly and dropped (not
 * rejected) if it is malformed or oversized, so the reply still renders.
 */
function normalizeMobileChatResponse(value: MobileChatResponse & { structured?: unknown }): MobileChatResponse {
  const structured = sanitizeStructuredReply(value.structured);
  return {
    transcript: value.transcript,
    reply: value.reply,
    language: value.language,
    ...(structured ? { structured } : {}),
  };
}

function isVoiceCoachResponse(value: unknown): value is VoiceCoachResponse {
  return isRecord(value)
    && isBoundedTextAllowingEmpty(value.transcript, MAX_TRANSCRIPT_CHARACTERS)
    && (value.understood === undefined || typeof value.understood === 'boolean')
    // Silence is a normal retry only when the service explicitly says it did not understand.
    && (value.transcript.trim().length > 0 || value.understood === false)
    && isBoundedText(value.feedback, MAX_GENERATED_TEXT_CHARACTERS);
}

function isLiveCallResponse(value: unknown): value is LiveCallResponse {
  return isRecord(value)
    && isBoundedText(value.answerSdp, 64_000)
    && value.answerSdp.startsWith('v=0')
    && /(?:^|\r?\n)m=audio /u.test(value.answerSdp)
    && isBoundedText(value.sessionId, 256);
}

function isAiVoiceAudio(value: unknown): value is AiVoiceAudio {
  if (!isRecord(value) || value.mimeType !== 'audio/mpeg' || typeof value.audioBase64 !== 'string') return false;
  const base64 = value.audioBase64;
  return base64.length > 0
    && base64.length <= MAX_AI_AUDIO_BASE64_CHARACTERS
    && base64.length % 4 === 0
    && /^[A-Za-z0-9+/]+={0,2}$/u.test(base64.slice(0, 64));
}

function isReportResponse(value: unknown): value is { reported: true } {
  return isRecord(value) && value.reported === true;
}

function isDeleteMobileDataResponse(value: unknown): value is { deleted: true } {
  return isRecord(value) && value.deleted === true;
}

async function post<T>(
  path: string,
  body: unknown,
  validate: (value: unknown) => value is T,
  signal?: AbortSignal,
  baseUrl = getBoloApiUrl(),
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<T> {
  const startedAt = Date.now();
  const controller = new AbortController();
  let interrupt!: (error: BoloApiError) => void;
  const interrupted = new Promise<BoloApiError>((resolve) => { interrupt = resolve; });
  const waitFor = async <Value>(pending: Promise<Value>): Promise<Value> => {
    const result = await Promise.race([
      pending.then((value) => ({ value })),
      interrupted.then((error) => ({ error })),
    ]);
    if ('error' in result) throw result.error;
    return result.value;
  };
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
    interrupt(new BoloApiError(TIMEOUT_MESSAGE, { kind: 'timeout' }));
  }, timeoutMs);
  let abandoned = false;
  const abort = () => {
    abandoned = true;
    controller.abort();
    interrupt(new BoloApiError(CANCELED_MESSAGE, { kind: 'aborted' }));
  };
  const deleting = path === DELETE_MOBILE_DATA_PATH;
  const allowed = () => deleting ? canClearBrowserData() : canUseBrowserData() && !isAiProcessingSuspended();
  const canceled = () => abandoned || Boolean(signal?.aborted) || !allowed();
  const stopOnDeletion = deleting ? () => undefined : subscribeToBrowserDataDeletion(abort);
  const stopOnWithdrawal = deleting ? () => undefined : onAiProcessingSuspended(abort);
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  try {
    // Protect only the start of the request. Deletion must be free to acquire
    // the lock and cancel a request that is still waiting for its response.
    const { request } = await runWithBrowserData(() => {
      if (canceled()) throw new BoloApiError(CANCELED_MESSAGE, { kind: 'aborted' });
      if (timedOut) throw new BoloApiError(TIMEOUT_MESSAGE, { kind: 'timeout' });
      return { request: fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      }) };
    }, deleting);
    const response = await waitFor(request);
    if (canceled()) throw new BoloApiError(CANCELED_MESSAGE, { kind: 'aborted' });
    let payload: unknown = null;
    let bodyError: unknown = null;
    try {
      payload = await waitFor(response.json());
    } catch (error) {
      bodyError = error;
    }
    if (canceled()) throw new BoloApiError(CANCELED_MESSAGE, { kind: 'aborted' });
    if (timedOut) throw new BoloApiError(TIMEOUT_MESSAGE, { kind: 'timeout' });
    const message = isRecord(payload) && typeof payload.error === 'string' ? payload.error : undefined;
    if (!response.ok) {
      // A non-2xx stays an HTTP failure even when its body is unreadable.
      const retryAfterMs = response.status === 429 ? parseRetryAfterMs(readHeader(response, 'Retry-After')) : undefined;
      throw new BoloApiError(message || 'Bolo could not complete that request.', { kind: 'http', status: response.status, ...(retryAfterMs ? { retryAfterMs } : {}) });
    }
    // Reading a successful body can still be cut short by our timer, the caller, or the
    // transport; those keep their transient classification below. Only malformed JSON,
    // which the runtime reports as a SyntaxError, is an invalid payload.
    if (bodyError !== null && !(bodyError instanceof SyntaxError)) throw bodyError;
    if (!validate(payload)) throw new BoloApiError('Bolo returned an invalid response. Please try again.', { kind: 'invalid_payload', status: response.status });
    observe('ai_request_succeeded', Date.now() - startedAt);
    // Any completed request proves the API is reachable, so queued work can retry now.
    signalNetworkAvailable();
    return payload;
  } catch (error) {
    // A caller-initiated cancel (screen unmount, replaying another phrase) is not
    // a failure; only timeouts, network errors, and bad responses count.
    if (canceled() || error instanceof BrowserDataUnavailableError) throw new BoloApiError(CANCELED_MESSAGE, { kind: 'aborted' });
    observe('ai_request_failed', Date.now() - startedAt);
    if (error instanceof BoloApiError) throw error;
    // Classify by what happened, never by the error's text: the caller's signal
    // means cancellation, our own timer means a timeout, anything else is transport.
    if (timedOut) throw new BoloApiError(TIMEOUT_MESSAGE, { kind: 'timeout' });
    throw new BoloApiError(OFFLINE_MESSAGE, { kind: 'network' });
  } finally {
    clearTimeout(timeout);
    stopOnDeletion();
    stopOnWithdrawal();
    signal?.removeEventListener('abort', abort);
  }
}

function readHeader(response: { headers?: unknown }, name: string): string | null {
  const headers = response.headers;
  if (!headers || typeof headers !== 'object' || typeof (headers as { get?: unknown }).get !== 'function') return null;
  try {
    return (headers as { get(name: string): string | null }).get(name);
  } catch {
    return null;
  }
}

export function buildMobileChatPayload(input: MobileChatInput) {
  const responseInstruction = input.responseLanguage === 'hi'
    ? 'You are Asha, a calm Hindi conversation coach. Respond in natural Hindi written in Devanagari. Use standard Indian Hindi vocabulary and phrasing. Check factual claims and calculations before answering; compute prices and change carefully. '
    : input.responseLanguage === 'en'
      ? 'You are Asha, a calm Hindi conversation coach. Respond in English. Write every Hindi word or phrase in Devanagari so speech synthesis follows Hindi phonetics, and include a short Latin transliteration in parentheses only when it helps the learner. Check factual claims and calculations before answering; compute prices and change carefully. '
      : '';
  const text = input.text?.trim().slice(0, MAX_MOBILE_CHAT_TEXT_CHARACTERS);
  // The server rejects any text over 500 characters, instruction included. A long
  // message goes without the instruction; responseLanguage still sets the language.
  const instructed = `${responseInstruction}${text ?? ''}`;
  return {
    text: text ? (instructed.length <= MAX_MOBILE_CHAT_TEXT_CHARACTERS ? instructed : text) : undefined,
    audioBase64: input.audioBase64,
    mimeType: input.mimeType,
    // The deployed API still expects its legacy assistant discriminator.
    messages: input.messages.slice(-10).map(({ role, text }) => ({
      role: role === 'asha' ? 'mira' : role,
      text: text.slice(0, 600),
    })),
    clientId: input.clientId,
    languageMode: MOBILE_LANGUAGE_MODE,
    responseLanguage: input.responseLanguage,
    // Servers that predate the structured contract ignore this field.
    // Omitted for plain-prose callers (word explanations) so a structured server
    // does not turn those requests into phrase JSON.
    ...(input.structuredReply === false ? {} : { replyFormat: STRUCTURED_REPLY_FORMAT }),
  };
}

export async function sendMobileChat(input: MobileChatInput, signal?: AbortSignal): Promise<MobileChatResponse> {
  const payload = buildMobileChatPayload(input);
  let result: MobileChatResponse;
  try {
    result = await post('/api/mobile-chat', payload, isMobileChatResponse, signal, getBoloApiUrl(), MOBILE_CHAT_FIRST_TRY_TIMEOUT_MS);
  } catch (error) {
    // Chat keeps no server state, so a stalled or dropped first try is safe to send once more.
    if (signal?.aborted || !isOfflineBoloApiError(error)) throw error;
    result = await post('/api/mobile-chat', payload, isMobileChatResponse, signal);
  }
  return normalizeMobileChatResponse(result);
}

export async function getContextualWordDefinition(input: {
  clientId: string;
  phrase: string;
  word: string;
}, signal?: AbortSignal) {
  const phrase = hindiSourcePhrase(input.phrase);
  const word = input.word.trim();
  if (!phrase || !hindiWordTokens(phrase).includes(word)) {
    throw new BoloApiError('Choose a Hindi word from this phrase.', { kind: 'invalid_payload' });
  }
  if (phrase.length > MAX_WORD_DEFINITION_SOURCE_CHARACTERS) throw new BoloApiError('Choose a shorter Hindi excerpt for word meanings.', { kind: 'invalid_payload' });
  const sourceMessages: ChatMessage[] = [];
  for (let start = 0; start < phrase.length; start += 600) {
    sourceMessages.push({ id: `word-source-${start}`, role: 'you', text: phrase.slice(start, start + 600) });
  }
  const result = await sendMobileChat({
    clientId: input.clientId,
    messages: sourceMessages,
    structuredReply: false,
    text: buildContextualWordDefinitionPrompt({ phrase, word }),
  }, signal);
  const explanation = result.reply.trim();
  if (!isBoundedText(explanation, 600) || /[\u0900-\u097f]/u.test(explanation)) {
    throw new BoloApiError('Bolo could not explain that word. Please try again.', { kind: 'invalid_payload' });
  }
  return explanation;
}

function isHindiText(text: string) {
  return /[\u0904-\u0939\u0958-\u0961\u0972-\u097f]/u.test(text)
    && /^[\p{Script=Devanagari}\p{N}\p{P}\p{Z}\s]+$/u.test(text);
}

function isLatinText(text: string) {
  return /[A-Za-z]/u.test(text)
    && /^[\p{Script=Latin}\p{M}\p{N}\p{P}\p{S}\p{Z}\s]+$/u.test(text)
    && !/[\u0900-\u097f]/u.test(text);
}

function isSavedPhrase(value: unknown): value is SavedPhrase {
  return isRecord(value)
    && isBoundedText(value.hi, 500)
    && isBoundedText(value.latin, 500)
    && isBoundedText(value.en, 500)
    && isHindiText(value.hi)
    && isLatinText(value.latin)
    && isLatinText(value.en);
}

export async function prepareSavedPhraseFromText(input: SavedPhrasePreparationInput, signal?: AbortSignal): Promise<SavedPhrase> {
  const selectedText = input.text.trim();
  if (signal?.aborted) throw new BoloApiError(CANCELED_MESSAGE, { kind: 'aborted' });
  if (!selectedText) throw new BoloApiError('Select some transcript text first.', { kind: 'invalid_payload' });
  if (selectedText.length > 500) throw new BoloApiError('Select a shorter excerpt (up to 500 characters).', { kind: 'invalid_payload' });

  // Keep the entire retained Hindi selection, including punctuation and all
  // sentences. Extracting just the longest Hindi fragment loses selected words.
  const originalSource = input.sourceText?.trim() || '';
  const sourceHindi = isHindiText(originalSource) ? originalSource : isHindiText(selectedText) ? selectedText : '';
  if (sourceHindi.length > 500) throw new BoloApiError('Select a shorter excerpt (up to 500 characters).', { kind: 'invalid_payload' });
  const lessonPhrase = knownSavedPhrase(sourceHindi || selectedText);
  if (lessonPhrase) return sourceHindi
    ? { ...lessonPhrase, hi: sourceHindi, latin: displayHindiTranscript(sourceHindi) }
    : { ...lessonPhrase, latin: learnerPhraseLatin(lessonPhrase.hi, lessonPhrase.latin) };

  // Send the full selection in one request so the service can preserve its
  // context and every sentence without chat's Romanization filter.
  const result = await post(
    '/api/prepare-saved-phrase',
    { clientId: input.clientId, text: sourceHindi || selectedText },
    isSavedPhrase,
    signal,
  );
  if (signal?.aborted) throw new BoloApiError(CANCELED_MESSAGE, { kind: 'aborted' });
  const phrase = {
    hi: sourceHindi || result.hi.trim(),
    latin: input.preserveRomanizedText && isLatinText(selectedText)
      ? selectedText
      : sourceHindi ? displayHindiTranscript(sourceHindi) : learnerPhraseLatin(result.hi.trim(), result.latin.trim()),
    en: result.en.trim(),
  };
  if (!isSavedPhrase(phrase)) {
    throw new BoloApiError('Bolo could not fit all phrase details. Select a shorter excerpt or fill the details manually.', { kind: 'invalid_payload' });
  }
  return phrase;
}

const LIVE_CONTEXT_MAX_BYTES = 24_000;

function boundedLiveText(value: unknown, maximum: number) {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/\s+/gu, ' ').trim();
  let bounded = '';
  // Count UTF-16 units like the server, without splitting a surrogate pair.
  for (const character of text) {
    if (bounded.length + character.length > maximum) break;
    bounded += character;
  }
  return bounded.trim() || undefined;
}

/**
 * Bounds lesson context to the live server's limits so an oversized field is
 * trimmed or dropped instead of rejecting the whole voice session.
 */
export function sanitizeLiveCallContext(value: LiveCallContext | undefined): LiveCallContext | undefined {
  if (!isRecord(value)) return undefined;
  const context: LiveCallContext = {};
  const learnerLevel = boundedLiveText(value.learnerLevel, 100);
  const lessonId = boundedLiveText(value.lessonId, 120);
  const lessonTitle = boundedLiveText(value.lessonTitle, 200);
  const learningObjective = boundedLiveText(value.learningObjective, 400);
  if (learnerLevel) context.learnerLevel = learnerLevel;
  if (lessonId) context.lessonId = lessonId;
  if (lessonTitle) context.lessonTitle = lessonTitle;
  if (learningObjective) context.learningObjective = learningObjective;
  if (Array.isArray(value.recentContext)) {
    const recentContext = value.recentContext.map((item) => boundedLiveText(item, 500)).filter((item): item is string => Boolean(item)).slice(-8);
    if (recentContext.length) context.recentContext = recentContext;
  }
  if (Array.isArray(value.relevantVocabulary)) {
    const relevantVocabulary = value.relevantVocabulary.flatMap((item): LiveVocabularyItem[] => {
      if (!isRecord(item)) return [];
      const devanagari = boundedLiveText(item.devanagari, 100);
      if (!devanagari) return [];
      const romanization = boundedLiveText(item.romanization, 100);
      const meaning = boundedLiveText(item.meaning, 160);
      return [{ devanagari, ...(romanization ? { romanization } : {}), ...(meaning ? { meaning } : {}) }];
    }).slice(0, 30);
    if (relevantVocabulary.length) context.relevantVocabulary = relevantVocabulary;
  }
  const bytes = (candidate: LiveCallContext) => new TextEncoder().encode(JSON.stringify(candidate)).byteLength;
  if (bytes(context) > LIVE_CONTEXT_MAX_BYTES) delete context.recentContext;
  if (bytes(context) > LIVE_CONTEXT_MAX_BYTES) delete context.relevantVocabulary;
  return Object.keys(context).length ? context : undefined;
}

export async function createLiveCall(input: LiveCallInput, signal?: AbortSignal) {
  if (!/^[A-Za-z0-9-]{8,64}$/u.test(input.clientId)
    || !isBoundedText(input.offerSdp, 64_000)
    || !input.offerSdp.startsWith('v=0')
    || !/(?:^|\r?\n)m=audio /u.test(input.offerSdp)
    || !['en', 'hi'].includes(input.responseLanguage)
    || (input.history !== undefined && (!Array.isArray(input.history)
      || input.history.some((row) => !isRecord(row) || !['you', 'asha'].includes(row.role) || typeof row.text !== 'string')))
    || (input.mode !== undefined && input.mode !== LIVE_TRANSLATE_MODE && !(LIVE_MODES as readonly string[]).includes(input.mode))
    || (input.clientTools !== undefined && typeof input.clientTools !== 'boolean')
    || (input.inlineCorrections !== undefined && typeof input.inlineCorrections !== 'boolean')) {
    return Promise.reject(new BoloApiError('Bolo could not start this live voice session.', { kind: 'invalid_payload' }));
  }
  const context = sanitizeLiveCallContext(input.context);
  const body = {
    clientId: input.clientId,
    offerSdp: input.offerSdp,
    responseLanguage: input.responseLanguage,
    history: input.history?.filter((row) => row.text.trim()).slice(-10).map(({ role, text }) => ({ role, text: text.trim().slice(0, 600) })),
    ...(input.mode ? { mode: input.mode } : {}),
    ...(context ? { context } : {}),
    // A build that runs tools also runs `show_learner_correction` unless the caller opts out. Servers without it ignore the field.
    ...(input.clientTools === true
      ? { clientTools: true, ...(input.inlineCorrections === false ? {} : { inlineCorrections: true }) }
      : {}),
  };
  // Starting a call is not repeated automatically: a dropped answer may already have
  // opened a session and spent the learner's hourly allowance upstream.
  return post('/api/live-call', body, isLiveCallResponse, signal, getBoloLiveApiUrl());
}

export function requestAiVoiceAudio(text: string, signal?: AbortSignal, language?: AshaResponseLanguage) {
  const boundedText = text.trim().slice(0, AI_VOICE_TEXT_LIMIT);
  if (!boundedText) return Promise.reject(new BoloApiError('There is no text to read aloud.', { kind: 'invalid_payload' }));
  return post('/api/phrase-audio', {
    text: boundedText,
    ...(language === HINDI_SPEECH_LANGUAGE ? { language: HINDI_SPEECH_LANGUAGE, locale: HINDI_SPEECH_LOCALE } : {}),
  }, isAiVoiceAudio, signal);
}

export async function checkPronunciation(input: {
  audioBase64: string;
  clientId: string;
  mimeType: string;
  target: SavedPhrase;
  lessonTitle: string;
}, signal?: AbortSignal) {
  const result = await post('/api/voice-coach', { ...input, includeAudio: false }, isVoiceCoachResponse, signal);
  return { ...result, outcome: result.transcript.trim() ? 'speech' as const : 'no-speech' as const };
}

/**
 * Sends exactly the existing report payload. Local outbox ids are never included:
 * `/api/report-message` has not confirmed it tolerates a `reportId` field.
 */
export function reportGeneratedMessage(input: { clientId: string; message: string; reason: ReportReason }, signal?: AbortSignal) {
  return post('/api/report-message', {
    clientId: input.clientId,
    message: input.message.trim().slice(0, 1200),
    reason: input.reason.trim().slice(0, 200),
  }, isReportResponse, signal);
}

/** The flat correction fields `/api/line-correction` returns, the same ones Asha's `show_learner_correction` tool sends. */
export type LineCorrectionFields = {
  youSaid: string;
  sayDevanagari: string;
  sayRomanized: string;
  sayEnglish?: string;
  note?: string;
};

function isLineCorrectionResponse(value: unknown): value is { correction: LineCorrectionFields | null } {
  if (!isRecord(value)) return false;
  const correction = value.correction;
  if (correction === null) return true;
  return isRecord(correction)
    && typeof correction.youSaid === 'string' && typeof correction.sayDevanagari === 'string' && typeof correction.sayRomanized === 'string'
    && (correction.sayEnglish === undefined || typeof correction.sayEnglish === 'string')
    && (correction.note === undefined || typeof correction.note === 'string');
}

export const MAX_LINE_CORRECTION_LINE_CHARACTERS = 400;
export const MAX_LINE_CORRECTION_REPLY_CHARACTERS = 1_200;

/**
 * Asks the live server whether Asha corrected the learner in one spoken turn:
 * what the learner said, then what Asha replied. The server reports only a
 * correction Asha gave; `correction` is null when she gave none.
 */
export function requestLineCorrection(input: { clientId: string; line: string; reply: string }, signal?: AbortSignal) {
  return post('/api/line-correction', {
    clientId: input.clientId,
    line: input.line.slice(0, MAX_LINE_CORRECTION_LINE_CHARACTERS),
    reply: input.reply.slice(0, MAX_LINE_CORRECTION_REPLY_CHARACTERS),
  }, isLineCorrectionResponse, signal, getBoloLiveApiUrl());
}

export function deleteMobileData(clientId: string, signal?: AbortSignal) {
  return post(DELETE_MOBILE_DATA_PATH, { clientId }, isDeleteMobileDataResponse, signal);
}
