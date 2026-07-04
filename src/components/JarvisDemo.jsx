"use client";
import React, { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  CheckCircle2, Mic, Play, Square, Sparkles,
  BookOpen, ArrowLeft, ArrowRight, Circle, KeyRound, Zap
} from "lucide-react";

/* ====== DATI DI BASE ====== */
const STEPS = [
  { key: "prep",      label: "Preparazione",          icon: "📝" },
  { key: "precall",   label: "Telefonata pre",        icon: "📞" },
  { key: "evento",    label: "Evento",                icon: "🎤" },
  { key: "finanza",   label: "Finanza Agevolata",     icon: "💶" },
  { key: "proposta",  label: "Proposta",              icon: "📊" },
  { key: "chiusura",  label: "Chiusura & Follow-up",  icon: "🤝" },
];

const SCRIPT = {
  prep: [
    "Studia sito, social e bilanci.",
    "Prepara schede personalizzate e presentazione aziendale.",
  ],
  precall: [
    "Conferma appuntamento con il decisore.",
    "Allinea aspettative e durata.",
  ],
  evento: [
    "Convenevoli e aggancio.",
    "Presenta società e metodo.",
    "Analizza bilanci/sito/notizie.",
  ],
  finanza: [
    "Spiega strategia di finanza agevolata.",
    "Confronto A vs B e leva ROI (6 mesi).",
  ],
  proposta: [
    "Riepilogo benefici.",
    "Prefattibilità con team tecnico.",
    "Proposta economica.",
  ],
  chiusura: [
    "Gestione obiezioni finali.",
    "Fissa follow-up e referenze.",
    "Accordo performance fee.",
  ],
};

const SUGGESTIONS = [
  { tag: "Obiezione prezzo",    text: "Evidenzia ROI a 6 mesi + case study simile",   color: "from-rose-400 to-rose-600" },
  { tag: "Obiezione consulente",text: "Chiedi risultati concreti ottenuti finora",    color: "from-violet-400 to-violet-600" },
  { tag: "Discovery",           text: "Chiedi priorità e KPI di successo",            color: "from-emerald-400 to-emerald-600" },
  { tag: "Chiusura",            text: "Concorda demo + referenze come prossimo step", color: "from-amber-300 to-amber-500" },
];

/* ====== PICCOLO CONTATORE ANIMATO KPI ====== */
const useCounter = (target, duration = 1200) => {
  const [val, setVal] = useState(0);
  useEffect(() => {
    let raf; const t0 = performance.now();
    const loop = (t) => {
      const p = Math.min(1, (t - t0) / duration);
      setVal(Math.round(target * p));
      if (p < 1) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return val;
};
const Kpi = ({ title, value, suffix, accent }) => {
  const v = useCounter(value);
  return (
    <div className="rounded-2xl border border-slate-700 bg-slate-900/60 p-4 shadow-[0_0_40px_-20px_rgba(56,189,248,0.5)]">
      <div className="text-sm text-slate-300 mb-2">{title}</div>
      <div className={`text-2xl font-bold ${accent}`}>{v}{suffix}</div>
    </div>
  );
};

/* ====== COMPONENTE PRINCIPALE ====== */
export default function JarvisDemo() {
  /* UI base */
  const [activeStep, setActiveStep] = useState(0);
  const [running, setRunning]   = useState(false);
  const [suggQueue, setSuggQueue] = useState([]);

  /* Transcript */
  const [transcript, setTranscript] = useState([]);

  /* Audio & STT */
  const [apiKey, setApiKey] = useState(() =>
    (typeof window !== "undefined" ? localStorage.getItem("OPENAI_API_KEY") : "") || ""
  );
  const [recording, setRecording] = useState(false);
  const [audioUrl,  setAudioUrl]  = useState(null);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef    = useRef([]);

  /* STT live – stato extra */
  const [sttBusy, setSttBusy] = useState(false); // lock anti overlap
  const [sttErr,  setSttErr]  = useState("");   // messaggi debug
  const recMimeRef = useRef("audio/webm");      // formato effettivo (dipende dal device)

  /* Sceglie un mimeType supportato dal browser corrente.
     Safari/iOS NON supporta audio/webm → serve fallback a audio/mp4. */
  const pickAudioMime = () => {
    if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
      return ""; // lascia decidere al browser
    }
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",   // iOS Safari
      "audio/mpeg",
      "audio/ogg",
    ];
    return candidates.find((c) => MediaRecorder.isTypeSupported(c)) || "";
  };

  /* Estensione file coerente col mimeType (Whisper la usa per capire il formato). */
  const extForMime = (mime) => {
    if (mime.includes("mp4"))  return "mp4";
    if (mime.includes("mpeg")) return "mp3";
    if (mime.includes("ogg"))  return "ogg";
    return "webm";
  };

  /* Demo (timeline + suggerimenti) opzionale */
  useEffect(() => {
    if (!running) return;
    const stepInt = setInterval(() => setActiveStep(p => Math.min(p + 1, STEPS.length - 1)), 5000);
    const suggInt = setInterval(() =>
      setSuggQueue(prev => [SUGGESTIONS[Math.floor(Math.random()*SUGGESTIONS.length)], ...prev].slice(0, 4)),
    2800);
    return () => { clearInterval(stepInt); clearInterval(suggInt); };
  }, [running]);

  /* Scorciatoie tastiera */
  useEffect(() => {
    const h = (e) => {
      if (e.key === "ArrowRight") setActiveStep(p => Math.min(p + 1, STEPS.length - 1));
      if (e.key === "ArrowLeft")  setActiveStep(p => Math.max(p - 1, 0));
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  /* Dati step correnti */
  const currentKey    = STEPS[activeStep].key;
  const currentScript = SCRIPT[currentKey] || [];
  const progress      = Math.round(((activeStep + 1) / STEPS.length) * 100);

  const handleApiKey = (v) => {
    setApiKey(v);
    if (typeof window !== "undefined") localStorage.setItem("OPENAI_API_KEY", v);
  };

  /* ====== STT: invio chunk a OpenAI ====== */
  const sendChunkToWhisper = async (blob) => {
    if (!apiKey) { setSttErr("API Key mancante."); return; }
    if (sttBusy) return; // evita richieste sovrapposte
    setSttBusy(true);
    setSttErr("");

    try {
      const form = new FormData();
      const ext = extForMime(recMimeRef.current);
      form.append("file", blob, `chunk.${ext}`); // estensione coerente col device
      form.append("model", "whisper-1");
      form.append("language", "it");

      const resp = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
      });

      if (!resp.ok) {
        const txt = await resp.text();
        setSttErr(`HTTP ${resp.status}: ${txt.slice(0,200)}`);
        setSttBusy(false);
        return;
      }

      const data = await resp.json();
      if (data?.text && data.text.trim()) {
        setTranscript(prev => [...prev, { speaker: "cliente", text: data.text.trim() }]);
      } else {
        setSttErr("Nessun testo nel chunk (parla più vicino al microfono).");
      }
    } catch (e) {
      setSttErr(`Errore rete: ${String(e).slice(0,200)}`);
    } finally {
      setSttBusy(false);
    }
  };

  /* ====== Registrazione: start/stop con chunk ====== */
  const startRec = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setSttErr("Microfono non disponibile: apri la pagina in HTTPS (richiesto su mobile).");
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = pickAudioMime();
      recMimeRef.current = mime || "audio/webm";
      // Su alcuni device (iOS) passare un mimeType non supportato lancia un'eccezione:
      // se pickAudioMime() non trova nulla, lasciamo scegliere al browser.
      const mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      recMimeRef.current = mr.mimeType || recMimeRef.current;
      mediaRecorderRef.current = mr;
      audioChunksRef.current = [];
      setTranscript([]);   // reset sessione
      setSttErr("");

      mr.ondataavailable = async (e) => {
        if (e.data && e.data.size > 0) {
          audioChunksRef.current.push(e.data);   // conserva per download finale
          await sendChunkToWhisper(e.data);      // trascrizione live
        }
      };

      mr.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: recMimeRef.current });
        setAudioUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach((t) => t.stop()); // rilascia il microfono
      };

      // ogni 3.5s scatta dataavailable
      mr.start(3500);
      setRecording(true);
    } catch (err) {
      const name = err?.name || "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        setSttErr("Permesso microfono negato. Consenti l'accesso al microfono e riprova.");
      } else if (name === "NotFoundError") {
        setSttErr("Nessun microfono trovato sul dispositivo.");
      } else {
        setSttErr(`Impossibile avviare la registrazione: ${name || String(err).slice(0, 120)}`);
      }
      console.error("Errore microfono", err);
    }
  };

  const stopRec = () => {
    mediaRecorderRef.current?.stop();
    setRecording(false);
  };

  /* ====== RENDER ====== */
  return (
    <div className="min-h-screen bg-[#0d1117] text-white font-sans">
      {/* Header */}
      <header className="sticky top-0 z-10 border-b border-slate-800 bg-[#0d1117]/80 backdrop-blur">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="h-9 w-9 rounded-full bg-gradient-to-br from-sky-500 to-indigo-600 grid place-items-center shadow-lg shadow-sky-500/30 shrink-0">
            <Sparkles className="h-5 w-5" />
          </div>
          <h1 className="text-base sm:text-lg font-semibold tracking-wide">Jarvis – Assistente Vendite</h1>

          {/* API Key + stato */}
          <div className="w-full sm:w-auto sm:ml-auto flex flex-wrap items-center gap-2">
            <KeyRound className="h-4 w-4 text-sky-400 shrink-0" />
            <input
              type="password"
              value={apiKey}
              onChange={(e) => handleApiKey(e.target.value)}
              placeholder="Incolla la tua OpenAI API Key"
              className="flex-1 min-w-0 sm:w-[320px] sm:flex-none rounded-lg px-3 py-1.5 bg-slate-900 border border-slate-700 text-xs outline-none focus:border-sky-500"
            />
            {sttBusy && <span className="text-xs text-sky-300">Trascrivo…</span>}
            <div className="flex items-center gap-2 text-sm text-emerald-400">
              <Mic className="h-4 w-4" /> <span>In ascolto</span>
              {recording && <span className="flex items-center text-rose-500 text-sm ml-2"><Circle className="h-3 w-3 mr-1 fill-rose-500" /> REC</span>}
            </div>
          </div>
        </div>
      </header>

      {/* Timeline */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 py-5">
        <div className="flex items-start sm:items-center overflow-x-auto pb-2">
          {STEPS.map((s, idx) => (
            <div key={s.key} className="flex items-center shrink-0 sm:flex-1">
              <div className="relative flex flex-col items-center shrink-0">
                <motion.div
                  className="h-11 w-11 sm:h-14 sm:w-14 rounded-full grid place-items-center text-lg sm:text-xl font-bold bg-slate-800 border border-slate-700"
                  animate={idx <= activeStep ? { scale: 1.05, boxShadow: "0 0 24px rgba(56,189,248,0.6)" } : { scale: 1 }}
                  transition={{ type: "spring", stiffness: 200, damping: 16 }}
                  style={{ backgroundImage: idx === activeStep ? "linear-gradient(135deg, #1f6feb, #2ea043)" : undefined }}
                >
                  <span>{s.icon}</span>
                </motion.div>
                <div className="mt-2 text-[11px] sm:text-[12px] text-slate-300 text-center w-16 sm:w-auto sm:max-w-[110px]">{s.label}</div>
              </div>
              {idx < STEPS.length - 1 && (
                <motion.div className="h-px w-6 sm:flex-1 mx-1 sm:mx-2 mt-[-22px] sm:mt-0 bg-slate-700"
                  animate={idx < activeStep ? { background: "linear-gradient(90deg,#1f6feb,#2ea043)" } : { backgroundColor: "#334155" }}
                  transition={{ duration: 0.6 }}
                />
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Main */}
      <main className="mx-auto max-w-7xl px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-4 pb-6">
        {/* Teleprompter */}
        <section className="lg:col-span-6 rounded-2xl border border-slate-800 bg-[#161b22] p-4 flex flex-col">
          <div className="flex items-center gap-2 mb-3 text-slate-300">
            <BookOpen className="h-4 w-4" /> <span className="text-sm font-semibold">Copione</span>
            <span className="ml-auto text-xs text-slate-400">{progress}%</span>
          </div>
          <div className="space-y-3 flex-1">
            {currentScript.map((line, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, x: -18 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.07 }}
                className={`rounded-lg px-3 py-2 text-sm ${i===0 ? "bg-sky-500/20 border border-sky-500/30" : "bg-slate-800/40"}`}>
                {line}
              </motion.div>
            ))}
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={() => setActiveStep(p => Math.max(p - 1, 0))}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-700/30 px-3 py-1 text-slate-300 hover:bg-slate-600/40">
              <ArrowLeft className="h-4 w-4" /> Precedente
            </button>
            <button onClick={() => setActiveStep(p => Math.min(p + 1, STEPS.length - 1))}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-700/30 px-3 py-1 text-slate-300 hover:bg-slate-600/40">
              Successivo <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>

        {/* Trascrizione */}
        <section className="lg:col-span-3 rounded-2xl border border-slate-800 bg-[#161b22] p-4">
          <div className="flex items-center gap-2 mb-3 text-slate-300">
            <Zap className="h-4 w-4" /> <span className="text-sm font-semibold">Trascrizione</span>
          </div>
          <div className="space-y-2 max-h-[50vh] overflow-y-auto pr-2">
            {transcript.map((t, i) => (
              <div key={i} className={`rounded-md px-2 py-1 text-sm ${t.speaker === 'cliente' ? 'bg-sky-500/20' : 'bg-emerald-500/20'}`}>
                <span className="text-xs opacity-70 mr-1">{t.speaker}:</span>{t.text}
              </div>
            ))}
          </div>
          {sttErr && (
            <div className="mt-2 rounded-md border border-rose-700 bg-rose-600/10 p-2 text-xs text-rose-300">
              {sttErr}
            </div>
          )}
        </section>

        {/* Suggerimenti */}
        <aside className="lg:col-span-3 rounded-2xl border border-slate-800 bg-[#161b22] p-4">
          <div className="mb-3 text-slate-300 text-sm font-semibold">Suggerimenti</div>
          <div className="space-y-3">
            <AnimatePresence initial={false}>
              {suggQueue.map((s, i) => (
                <motion.div
                  key={`${s.tag}-${i}`}
                  initial={{ opacity: 0, y: 12, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -12, scale: 0.96 }}
                  transition={{ type: "spring", stiffness: 240, damping: 18 }}
                  className={`rounded-xl p-3 text-slate-900 bg-gradient-to-br ${s.color}`}>
                  <div className="text-[12px] font-bold uppercase">{s.tag}</div>
                  <div className="text-sm">{s.text}</div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </aside>
      </main>

      {/* Footer: KPI + controlli */}
      <footer className="mx-auto max-w-7xl px-4 sm:px-6 pb-8">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
          <Kpi title="⏱ Tempo (demo)" value={running ? 12 : 0} suffix=" min" accent="text-sky-400" />
          <Kpi title="📋 Step completati" value={activeStep + 1} suffix={`/ ${STEPS.length}`} accent="text-emerald-400" />
          <Kpi title="🎯 Suggerimenti attivi" value={suggQueue.length} suffix="" accent="text-amber-300" />
          <Kpi title="📈 Score (demo)" value={running ? 72 : 0} suffix="%" accent="text-violet-400" />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Puoi rimuovere i pulsanti demo se vuoi */}
          <button onClick={() => setRunning(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-sky-700 bg-sky-600/20 px-4 py-2 text-sky-300 hover:bg-sky-600/30">
            <Play className="h-4 w-4" /> Avvia demo
          </button>
          <button onClick={() => setRunning(false)}
            className="inline-flex items-center gap-2 rounded-xl border border-rose-700 bg-rose-600/20 px-4 py-2 text-rose-300 hover:bg-rose-600/30">
            <Square className="h-4 w-4" /> Stop
          </button>

          <button onClick={() => { setRunning(false); setActiveStep(0); setSuggQueue([]); setTranscript([]); setAudioUrl(null); setSttErr(""); }}
            className="sm:ml-auto inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-700/30 px-4 py-2 text-slate-300 hover:bg-slate-600/40">
            <CheckCircle2 className="h-4 w-4" /> Reset
          </button>

          {!recording ? (
            <button onClick={startRec}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-700 bg-emerald-600/20 px-4 py-2 text-emerald-300 hover:bg-emerald-600/30">
              Inizia REC
            </button>
          ) : (
            <button onClick={stopRec}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-700 bg-rose-600/30 px-4 py-2 text-rose-300 hover:bg-rose-600/40">
              Ferma REC
            </button>
          )}
          {audioUrl && (
            <a href={audioUrl} download={`jarvis_call.${extForMime(recMimeRef.current)}`}
              className="inline-flex items-center gap-2 rounded-xl border border-indigo-700 bg-indigo-600/20 px-4 py-2 text-indigo-300 hover:bg-indigo-600/30">
              Scarica Audio
            </a>
          )}
        </div>
      </footer>
    </div>
  );
}
