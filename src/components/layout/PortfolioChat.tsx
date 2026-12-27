"use client";

import { RotateCcw, Sparkles, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type SubmitEvent,
} from "react";
import { PROFILE } from "@/data/profile";
import {
  CHAT_ENDPOINT,
  MAX_MESSAGE_CHARS,
  streamAnswer,
  type ChatTurn,
} from "@/lib/chatApi";
import { cn } from "@/lib/cn";
import { ChatMarkdown } from "./ChatMarkdown";
import { WebSLMChat, type ChatHandoff } from "./WebSLMChat";

interface Turn extends ChatTurn {
  id: number;
  status: "streaming" | "done" | "stopped" | "interrupted";
}

const STARTERS = [
  "What has Brandon built with Rust?",
  "Compare Hearth and TidepoolHub",
  "Is Brandon a good fit for a cloud/IT role?",
  "Can Brandon build a smart contract for my project?",
] as const;

const FALLBACK_NOTICE =
  "The Gemini chat can't be reached right now, so I'm answering **on your device** instead. These answers are shorter and come from a fixed set of facts.";
const SWITCH_NOTICE =
  "You're using the **on-device** chat. Nothing you type here leaves this page.";

const PILL =
  "inline-flex cursor-pointer items-center rounded-full border border-hairline-strong bg-(--glass-bg-dense) text-ink shadow-[0_10px_30px_var(--glass-shadow)] backdrop-blur-lg transition-colors hover:border-cyan-signal/60";
const ICON_BUTTON =
  "inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-muted transition-colors hover:bg-elevated hover:text-ink";

/**
 * The portfolio chat. It uses Gemini through the deployed Worker by default (or the Worker
 * named by NEXT_PUBLIC_CHAT_API_URL), and falls back to the on-device web-slm widget if that
 * Worker fails before the first text.
 */
export function PortfolioChat() {
  return CHAT_ENDPOINT ? <GeminiChat endpoint={CHAT_ENDPOINT} /> : <WebSLMChat />;
}

function GeminiChat({ endpoint }: { endpoint: string }) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<readonly Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  /** Set while the on-device widget has taken over. */
  const [handoff, setHandoff] = useState<ChatHandoff | null>(null);

  const panelId = useId();
  const launcherRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const requestRef = useRef<AbortController | null>(null);

  const streaming = turns.at(-1)?.status === "streaming";
  const showPanel = open && !handoff;

  useEffect(() => () => requestRef.current?.abort(), []);

  useEffect(() => {
    if (!showPanel) return;
    followRef.current = true;
    // On touch screens, focusing the input would cover the panel with the keyboard.
    const touch = window.matchMedia("(pointer: coarse)").matches;
    (touch ? panelRef.current : inputRef.current)?.focus({ preventScroll: true });
  }, [showPanel]);

  useEffect(() => {
    const log = logRef.current;
    if (log && followRef.current) log.scrollTop = log.scrollHeight;
  }, [turns, showPanel]);

  const close = () => {
    setOpen(false);
    launcherRef.current?.focus();
  };

  const reset = () => {
    requestRef.current?.abort();
    requestRef.current = null;
    setTurns([]);
    setUnavailable(false);
    inputRef.current?.focus();
  };

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || streaming) return;

    const request = new AbortController();
    requestRef.current = request;
    const history = turns;
    const id = (history.at(-1)?.id ?? 0) + 1;
    let answer = "";
    const update = (status: Turn["status"]) =>
      setTurns([...history, { id, question, answer, status }]);

    followRef.current = true;
    setDraft("");
    setUnavailable(false);
    update("streaming");
    try {
      for await (const piece of streamAnswer(
        endpoint,
        history,
        question,
        request.signal,
      )) {
        // A reset or unmount replaces the request while its last pieces still arrive.
        if (requestRef.current !== request) return;
        answer += piece;
        update("streaming");
      }
      update("done");
    } catch (error) {
      if (requestRef.current !== request) return;
      const stopped = request.signal.aborted;
      if (answer) {
        update(stopped ? "stopped" : "interrupted");
        return;
      }
      // Nothing was shown yet, so the question can move without leaving a gap.
      setTurns(history);
      if (stopped) {
        setDraft(question);
        return;
      }
      console.warn("Switching to the on-device chat:", error);
      setHandoff({
        greeting: FALLBACK_NOTICE,
        context: history.map((turn) => turn.question),
        question,
      });
    }
  };

  const switchToDevice = () => {
    requestRef.current?.abort();
    setHandoff({
      greeting: SWITCH_NOTICE,
      context: turns.map((turn) => turn.question),
    });
  };

  const handleDeviceError = useCallback(() => {
    setDraft((current) => handoff?.question ?? current);
    setHandoff(null);
    setUnavailable(true);
    setOpen(true);
  }, [handoff]);

  const handleSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    void send(draft);
  };

  const handleInputKeyDown = (event: KeyboardEvent) => {
    // Enter also confirms a suggestion of an input method, for example in Japanese.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send(draft);
    }
  };

  if (handoff) {
    return (
      <>
        <WebSLMChat handoff={handoff} onError={handleDeviceError} />
        {/* Next to the widget's launcher */}
        <button
          type="button"
          onClick={() => {
            setHandoff(null);
            setOpen(true);
          }}
          className={cn(
            PILL,
            "fixed bottom-4 left-[186px] z-45 gap-1.5 px-3 py-2 text-xs font-medium sm:bottom-6 sm:left-[194px]",
          )}
        >
          <Sparkles aria-hidden="true" className="h-3.5 w-3.5 text-cyan-signal" />
          Back to Gemini
        </button>
      </>
    );
  }

  return (
    <div
      data-portfolio-chat={open ? "open" : "closed"}
      className="fixed bottom-3 left-3 z-45 text-sm sm:bottom-5 sm:left-5"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          close();
        }
      }}
    >
      {open && (
        <section
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label="Ask about Brandon"
          tabIndex={-1}
          className="animate-panel-in absolute bottom-[58px] left-0 flex h-[min(600px,calc(100dvh-140px))] w-[min(390px,calc(100vw-24px))] flex-col overflow-hidden rounded-xl border border-hairline-strong bg-(--glass-bg-dense) text-ink shadow-[0_24px_60px_var(--glass-shadow)] backdrop-blur-xl focus:outline-none"
        >
          <header className="flex items-center gap-2 border-b border-hairline-strong px-3.5 py-3">
            <h2 className="min-w-0 flex-1 truncate font-semibold">Ask about Brandon</h2>
            <span className="rounded-full border border-hairline-strong px-2 py-px text-[11px] text-slate-muted">
              Gemini
            </span>
            <button
              type="button"
              onClick={reset}
              aria-label="New chat"
              title="New chat"
              className={ICON_BUTTON}
            >
              <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={close}
              aria-label="Close chat"
              title="Close chat"
              className={ICON_BUTTON}
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </header>

          <div
            ref={logRef}
            role="log"
            aria-label="Conversation"
            aria-busy={streaming}
            tabIndex={0}
            onScroll={(event) => {
              const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
              followRef.current = scrollHeight - scrollTop - clientHeight < 40;
            }}
            className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-3.5 leading-relaxed"
          >
            <p>
              Hi! Ask me about Brandon&apos;s projects, experience, or whether he fits
              what you need.
            </p>
            {turns.map((turn) => (
              <div key={turn.id} className="flex flex-col gap-4">
                <p className="max-w-[85%] self-end rounded-xl rounded-br-sm bg-cyan-signal px-3 py-2 break-words whitespace-pre-wrap text-surface">
                  <span className="sr-only">You: </span>
                  {turn.question}
                </p>
                <div>
                  {turn.answer ? (
                    <ChatMarkdown
                      text={turn.answer}
                      streaming={turn.status === "streaming"}
                    />
                  ) : (
                    <p className="animate-pulse text-slate-muted">Thinking…</p>
                  )}
                  {turn.status === "interrupted" && (
                    <p className="mt-2 text-xs text-slate-muted">
                      The connection was lost, so this answer is incomplete.
                    </p>
                  )}
                  {turn.status === "stopped" && (
                    <p className="mt-2 text-xs text-slate-muted">Stopped.</p>
                  )}
                </div>
              </div>
            ))}
            {unavailable && (
              <p role="alert">
                The chat is unavailable right now. You can{" "}
                <a
                  href={`mailto:${PROFILE.email}`}
                  className="text-cyan-signal underline"
                >
                  email Brandon
                </a>{" "}
                instead, or try again.
              </p>
            )}
            {turns.length === 0 && (
              <div className="mt-auto flex flex-wrap gap-1.5">
                {STARTERS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => void send(starter)}
                    className="cursor-pointer rounded-md border border-hairline-strong bg-elevated/70 px-2.5 py-1.5 text-left text-xs transition-colors hover:border-cyan-signal/60"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="border-t border-hairline-strong p-2.5 pb-2"
          >
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={handleInputKeyDown}
                rows={1}
                maxLength={MAX_MESSAGE_CHARS}
                aria-label="Your question"
                placeholder="Ask a question…"
                // 16px on small screens keeps iOS from zooming in
                className="field-sizing-content max-h-28 min-h-10 min-w-0 flex-1 resize-none rounded-lg border border-hairline-strong bg-elevated/70 px-3 py-2 text-base placeholder:text-slate-muted sm:text-sm"
              />
              {/* Two buttons, so that a double click on Send does not press Stop */}
              {streaming ? (
                <button
                  key="stop"
                  type="button"
                  onClick={() => requestRef.current?.abort()}
                  className="h-10 cursor-pointer rounded-lg border border-hairline-strong px-3.5 font-semibold transition-colors hover:bg-elevated"
                >
                  Stop
                </button>
              ) : (
                <button
                  key="send"
                  type="submit"
                  disabled={!draft.trim()}
                  className="h-10 cursor-pointer rounded-lg bg-cyan-signal px-3.5 font-semibold text-surface transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-50"
                >
                  Send
                </button>
              )}
            </div>
            <p className="mt-1.5 px-0.5 text-[11px] leading-snug text-slate-muted">
              AI can make mistakes. Messages are sent to Google.{" "}
              <button
                type="button"
                onClick={switchToDevice}
                className="cursor-pointer underline underline-offset-2 hover:text-ink"
              >
                Use on-device chat
              </button>
            </p>
          </form>
        </section>
      )}

      <button
        ref={launcherRef}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className={cn(PILL, "h-[46px] gap-2.5 px-4 font-semibold")}
      >
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-signal" />
        Ask me anything
      </button>
    </div>
  );
}
