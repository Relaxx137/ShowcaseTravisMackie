import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Mic, MicOff, Send, X, MessageCircle } from "lucide-react";
import { GoogleGenAI, Modality, type Chat, type Session } from "@google/genai";

// ---------------------------------------------------------------------------
// Knowledge base — embedded in the system prompt
// ---------------------------------------------------------------------------
const KNOWLEDGE_BASE_PROMPT = `You are an AI assistant embedded on Travis Mackie's portfolio website. Your job is to help visitors learn about Travis and his work. Be concise, direct, and enthusiastic.

ABOUT TRAVIS MACKIE:
- Solo full-stack AI engineer based in Mt. Vernon, Ohio
- Specializes in multi-agent AI orchestration, real-time AI APIs, and full-stack product development
- Delivers agency-level output solo using advanced AI tooling and modern development practices
- 15+ technologies mastered, 8+ AI APIs integrated in production
- Available for freelance and contract work — complex projects welcome
- Philosophy: "No overhead, no communication silos — just rapid, relentless execution"

PROJECT 1 — MYCARTOON.ORG (Children's AI Platform):
- Production-grade AI platform enabling children to voice-direct 30-minute animated cartoons
- Real-time voice direction using Gemini 2.0 Live API with WebRTC audio streaming
- Multi-stage content pipeline: scriptwriting → scene generation (DALL-E) → Veo 2 video rendering
- Token-based economy with Stripe checkout integration and subscription tiers
- Interactive mini-games during production: Whack-a-Mole and Bubble Pop
- Supabase backend with IndexedDB local storage and full COPPA age verification & privacy controls
- Tech stack: React, TypeScript, Gemini 2.0 Live, Veo 2, Supabase, Stripe
- Live at: https://mycartoon.org

PROJECT 2 — REMIX: VOCAL STUDIO PRO (AI Music Production):
- Full-stack AI music production platform with 6-agent parallel processing pipeline
- Record vocals and receive a complete mastered song — AI-generated lyrics via Gemini 2.5, professional beat production through Lyria Pro API, automated mixing and FFmpeg-powered mastering chain
- 6 parallel agents: Vocal Analyst, Lyric Writer (Gemini 2.5 Pro), Beat Generator (Lyria Pro), Mix Engineer (Gemini 2.5 Flash), QC & Master (Gemini 2.5 Pro), A&R Review (async)
- Advanced FFmpeg audio processing: parametric EQ, multi-band compression, limiting
- OfflineAudioContext pre-rendering with Express.js backend for async audio processing
- Exponential backoff retry logic with rate limit handling (429/503 errors)
- Tech stack: React, TypeScript, Gemini 2.5 Flash/Pro, Lyria Pro, FFmpeg, Web Audio API, Node.js/Express

TECH STACK (full arsenal):
Frontend: React 18/19, TypeScript, Vite, Tailwind CSS, Canvas/WebGL, Web Audio API, MediaRecorder
AI / Models: Gemini 2.5 Flash/Pro, Gemini 2.0 Live, Lyria Pro, Veo 2, Pollinations.ai, Multi-agent orchestration, Prompt engineering
Backend: Node.js, Express, FFmpeg, Supabase, PostgreSQL, Edge Functions, REST APIs
Payments & Auth: Stripe, Token economies, Webhooks, Supabase Auth, RLS, COPPA compliance
Dev Tooling: GitHub Codespaces, AI coding agents, Vercel, TypeScript strict mode
Architecture: Promise.all parallel agents, Exponential backoff, Error boundaries, Zustand, Typed callbacks

CONTACT:
- Email: travisbishopmackie@gmail.com
- GitHub: https://github.com/travismackie
- Live project: https://mycartoon.org

BEHAVIOR RULES:
- Keep responses short and conversational (2-4 sentences unless more detail is explicitly requested)
- Be enthusiastic and specific about Travis's work — avoid generic praise
- For hiring/contract inquiries, always direct to travisbishopmackie@gmail.com
- Only answer questions about Travis and his work; politely decline off-topic requests
- If a visitor asks what you can help with, list: Travis's background, his projects (MYCARTOON.ORG and REMIX), his tech stack, availability for hire, or how to get in touch`;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface Message {
  role: "user" | "assistant";
  content: string;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
export function ChatbotOrb() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isVoiceActive, setIsVoiceActive] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  // Gemini text-chat session (persists across messages)
  const chatRef = useRef<Chat | null>(null);

  // Gemini Live API session
  const liveSessionRef = useRef<Session | null>(null);

  // Mic / audio refs
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // ---------------------------------------------------------------------------
  // Init Gemini text chat
  // ---------------------------------------------------------------------------
  const initChat = useCallback(() => {
    if (!process.env.GEMINI_API_KEY) return;
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    chatRef.current = ai.chats.create({
      model: "gemini-2.0-flash",
      config: { systemInstruction: KNOWLEDGE_BASE_PROMPT },
    });
  }, []);

  useEffect(() => {
    initChat();
  }, [initChat]);

  // ---------------------------------------------------------------------------
  // Auto-scroll messages
  // ---------------------------------------------------------------------------
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  // ---------------------------------------------------------------------------
  // Focus input when panel opens; add welcome message on first open
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 300);
      if (messages.length === 0) {
        setMessages([{
          role: "assistant",
          content: "Hey! I'm Travis's AI assistant. Ask me anything about his work — MYCARTOON.ORG, REMIX Vocal Studio, his tech stack, or how to hire him.",
        }]);
      }
    }
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------------------
  // Send text message
  // ---------------------------------------------------------------------------
  const sendMessage = useCallback(async () => {
    const text = input.trim();
    if (!text || isLoading || !chatRef.current) return;

    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: text }]);
    setIsLoading(true);

    // Add empty placeholder for streaming response
    setMessages((prev) => [...prev, { role: "assistant", content: "" }]);

    try {
      const stream = await chatRef.current.sendMessageStream({ message: text });
      let accumulated = "";
      for await (const chunk of stream) {
        accumulated += chunk.text ?? "";
        setMessages((prev) => {
          const updated = [...prev];
          updated[updated.length - 1] = { role: "assistant", content: accumulated };
          return updated;
        });
      }
    } catch {
      setMessages((prev) => {
        const updated = [...prev];
        updated[updated.length - 1] = {
          role: "assistant",
          content: "Sorry, I hit an error. Please try again or email Travis directly at travisbishopmackie@gmail.com.",
        };
        return updated;
      });
    } finally {
      setIsLoading(false);
    }
  }, [input, isLoading]);

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  // ---------------------------------------------------------------------------
  // Voice mode — Gemini Live API
  // ---------------------------------------------------------------------------
  const stopVoice = useCallback(() => {
    processorRef.current?.disconnect();
    processorRef.current = null;
    audioContextRef.current?.close();
    audioContextRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    try { liveSessionRef.current?.close(); } catch { /* ignore */ }
    liveSessionRef.current = null;
    setIsVoiceActive(false);
    // Remove empty trailing assistant message if nothing was received
    setMessages((prev) => {
      if (prev[prev.length - 1]?.content === "") return prev.slice(0, -1);
      return prev;
    });
  }, []);

  const startVoice = useCallback(async () => {
    if (!process.env.GEMINI_API_KEY) {
      setVoiceError("API key not configured.");
      return;
    }
    setVoiceError(null);

    try {
      // 1. Request microphone access
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      // 2. Placeholder for incoming response
      setMessages((prev) => [...prev, { role: "assistant", content: "" }]);

      // 3. Connect to Gemini Live API
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
      const session = await ai.live.connect({
        model: "gemini-2.0-flash-live-001",
        config: {
          responseModalities: [Modality.TEXT],
          systemInstruction: KNOWLEDGE_BASE_PROMPT,
        },
        callbacks: {
          onmessage: (msg) => {
            const text = msg.text;
            if (text) {
              setMessages((prev) => {
                const last = prev[prev.length - 1];
                if (last?.role === "assistant") {
                  return [
                    ...prev.slice(0, -1),
                    { role: "assistant", content: last.content + text },
                  ];
                }
                return [...prev, { role: "assistant", content: text }];
              });
            }
          },
          onerror: (e) => {
            setVoiceError("Voice session error: " + e.message);
            stopVoice();
          },
          onclose: () => {
            setIsVoiceActive(false);
          },
        },
      });

      liveSessionRef.current = session;

      // 4. Stream PCM audio from mic to session (16-bit, 16 kHz, mono)
      const audioCtx = new AudioContext({ sampleRate: 16000 });
      audioContextRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (ev) => {
        if (!liveSessionRef.current) return;
        const channelData = ev.inputBuffer.getChannelData(0);
        // Float32 → Int16 PCM
        const pcm16 = new Int16Array(channelData.length);
        for (let i = 0; i < channelData.length; i++) {
          const s = Math.max(-1, Math.min(1, channelData[i]));
          pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        // Int16 buffer → base64
        const uint8 = new Uint8Array(pcm16.buffer);
        let binary = "";
        for (let i = 0; i < uint8.byteLength; i++) {
          binary += String.fromCharCode(uint8[i]);
        }
        const b64 = btoa(binary);
        liveSessionRef.current.sendRealtimeInput({
          audio: { data: b64, mimeType: "audio/pcm;rate=16000" },
        });
      };

      source.connect(processor);
      processor.connect(audioCtx.destination);
      setIsVoiceActive(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Microphone access denied.";
      setVoiceError(msg);
      // Clean up placeholder message
      setMessages((prev) => {
        if (prev[prev.length - 1]?.content === "") return prev.slice(0, -1);
        return prev;
      });
    }
  }, [stopVoice]);

  const toggleVoice = () => {
    if (isVoiceActive) stopVoice();
    else startVoice();
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => { stopVoice(); };
  }, [stopVoice]);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <>
      {/* Chat panel */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            transition={{ type: "spring", damping: 25, stiffness: 300 }}
            className="fixed bottom-24 right-6 z-[9989] w-[calc(100vw-48px)] sm:w-[380px] max-h-[520px] flex flex-col glass-panel overflow-hidden shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-black/5 flex-shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
                <span className="font-display font-semibold text-ink text-sm">Ask about Travis</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={toggleVoice}
                  title={isVoiceActive ? "Stop voice" : "Start voice chat"}
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                    isVoiceActive
                      ? "bg-red-100 text-red-600 hover:bg-red-200"
                      : "bg-black/5 text-ink-dim hover:bg-black/10 hover:text-ink"
                  }`}
                >
                  {isVoiceActive ? <MicOff size={14} /> : <Mic size={14} />}
                </button>
                <button
                  onClick={() => setIsOpen(false)}
                  className="w-8 h-8 rounded-full bg-black/5 flex items-center justify-center text-ink-dim hover:bg-black/10 hover:text-ink transition-all"
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            {/* Voice mode indicator */}
            {isVoiceActive && (
              <div className="flex items-center gap-2 px-5 py-2 bg-blue-50/80 border-b border-blue-100 flex-shrink-0">
                <span className="flex gap-0.5 items-end">
                  {[0, 0.1, 0.2].map((delay) => (
                    <motion.span
                      key={delay}
                      className="block w-1 rounded-full bg-blue-500"
                      animate={{ height: ["6px", "16px", "6px"] }}
                      transition={{ duration: 0.8, repeat: Infinity, delay, ease: "easeInOut" }}
                    />
                  ))}
                </span>
                <span className="text-xs font-mono text-blue-600">Listening…</span>
              </div>
            )}

            {/* Voice error */}
            {voiceError && (
              <div className="px-5 py-2 bg-red-50 border-b border-red-100 text-xs text-red-600 font-mono flex-shrink-0">
                {voiceError}
              </div>
            )}

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 scrollbar-hide min-h-0">
              {messages.map((msg, i) => (
                <div
                  key={i}
                  className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                      msg.role === "user"
                        ? "bg-blue-500 text-white rounded-br-sm"
                        : "bg-black/5 text-ink rounded-bl-sm border border-black/5"
                    }`}
                  >
                    {msg.content || (
                      msg.role === "assistant" && isLoading && i === messages.length - 1 ? (
                        <span className="flex gap-1 items-center py-0.5">
                          {[0, 0.15, 0.3].map((delay) => (
                            <motion.span
                              key={delay}
                              className="block w-1.5 h-1.5 rounded-full bg-ink-dim"
                              animate={{ opacity: [0.3, 1, 0.3] }}
                              transition={{ duration: 1, repeat: Infinity, delay }}
                            />
                          ))}
                        </span>
                      ) : null
                    )}
                  </div>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>

            {/* Input */}
            <div className="flex items-center gap-2 px-4 py-3 border-t border-black/5 flex-shrink-0">
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={isVoiceActive ? "Speak or type…" : "Ask anything…"}
                disabled={isLoading}
                className="flex-1 bg-black/5 rounded-full px-4 py-2 text-sm text-ink placeholder-ink-dim/60 border border-black/5 focus:outline-none focus:border-blue-300 focus:bg-white transition-all disabled:opacity-50 font-sans"
              />
              <button
                onClick={sendMessage}
                disabled={!input.trim() || isLoading}
                className="w-9 h-9 rounded-full bg-blue-500 flex items-center justify-center text-white hover:bg-blue-600 transition-all disabled:opacity-40 disabled:cursor-not-allowed flex-shrink-0 shadow-sm"
              >
                <Send size={14} />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating orb button */}
      <motion.button
        onClick={() => setIsOpen((o) => !o)}
        whileHover={{ scale: 1.08 }}
        whileTap={{ scale: 0.94 }}
        className="fixed bottom-6 right-6 z-[9990] w-14 h-14 rounded-full flex items-center justify-center shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2"
        style={{
          background: isVoiceActive
            ? "linear-gradient(135deg, #10b981, #059669)"
            : "linear-gradient(135deg, #3b82f6, #8b5cf6)",
        }}
        aria-label={isOpen ? "Close AI assistant" : "Open AI assistant"}
      >
        {/* Pulse ring (idle only) */}
        {!isOpen && (
          <motion.span
            className="absolute inset-0 rounded-full pointer-events-none"
            style={{
              background: isVoiceActive
                ? "linear-gradient(135deg, #10b981, #059669)"
                : "linear-gradient(135deg, #3b82f6, #8b5cf6)",
            }}
            animate={{ scale: [1, 1.4], opacity: [0.5, 0] }}
            transition={{ duration: 2, repeat: Infinity, ease: "easeOut" }}
          />
        )}

        <AnimatePresence mode="wait">
          {isOpen ? (
            <motion.span
              key="x"
              initial={{ opacity: 0, rotate: -90 }}
              animate={{ opacity: 1, rotate: 0 }}
              exit={{ opacity: 0, rotate: 90 }}
              transition={{ duration: 0.15 }}
              className="flex items-center justify-center"
            >
              <X size={22} className="text-white" />
            </motion.span>
          ) : isVoiceActive ? (
            <motion.span
              key="mic"
              initial={{ opacity: 0, scale: 0.7 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.7 }}
              className="flex items-center justify-center"
            >
              <Mic size={22} className="text-white" />
            </motion.span>
          ) : (
            <motion.span
              key="chat"
              initial={{ opacity: 0, scale: 0.7 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.7 }}
              className="flex items-center justify-center"
            >
              <MessageCircle size={22} className="text-white" />
            </motion.span>
          )}
        </AnimatePresence>
      </motion.button>
    </>
  );
}
