import React, { useState, useEffect, useRef } from 'react';
import { Mic, MicOff, AlertCircle, Copy, HelpCircle, ArrowRight } from 'lucide-react';

interface AudioRecorderProps {
  onTranscriptComplete: (transcript: string, extractor: 'local' | 'gemini') => void;
  initialTranscript?: string;
}

const PANIC_PRESETS = [
  {
    label: "🚨 Midnight Slideshow Panic",
    text: "Oh my god, I have a major product proposal slide deck due at 9 AM tomorrow. I haven't even started because my designer hasn't sent the assets, and I'm totally overwhelmed and paralyzed looking at a blank presentation."
  },
  {
    label: "💸 Tax Deadline Inertia",
    text: "My quarterly tax reports must be submitted by 5:00 PM today. I am absolutely terrified of auditing the receipts, I don't know where my login details are, and I'm just sitting here staring out the window playing games to escape the stress."
  },
  {
    label: "💻 Code Release Meltdown",
    text: "The server migration is scheduled for tonight in three hours. There is a weird database migration bug, the QA lead is pinging me, and I feel so panicked that I can't even type. I'm completely stuck."
  }
];

export default function AudioRecorder({ onTranscriptComplete, initialTranscript = "" }: AudioRecorderProps) {
  const [transcript, setTranscript] = useState(initialTranscript);
  const [isRecording, setIsRecording] = useState(false);
  const [recognition, setRecognition] = useState<any>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [waveHeights, setWaveHeights] = useState<number[]>([10, 15, 10, 20, 10, 15, 10]);
  const [extractor, setExtractor] = useState<'local' | 'gemini'>('local');
  const animationRef = useRef<number | null>(null);

  // Initialize SpeechRecognition
  useEffect(() => {
    const SpeechRecognitionAPI = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognitionAPI) {
      const rec = new SpeechRecognitionAPI();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-US';

      rec.onresult = (event: any) => {
        let currentTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          currentTranscript += event.results[i][0].transcript;
        }
        if (currentTranscript.trim()) {
          setTranscript(currentTranscript);
        }
      };

      rec.onerror = (event: any) => {
        console.error('Speech recognition error', event);
        if (event.error === 'not-allowed') {
          setErrorMessage("Microphone permission denied. Please allow microphone access or type your dump manually.");
        } else {
          setErrorMessage(`Audio capture error: ${event.error}`);
        }
        setIsRecording(false);
      };

      rec.onend = () => {
        setIsRecording(false);
      };

      setRecognition(rec);
    } else {
      console.warn("SpeechRecognition not supported in this browser.");
    }
  }, []);

  // Soundwave animation simulation
  useEffect(() => {
    if (isRecording) {
      const updateWave = () => {
        setWaveHeights(prev =>
          prev.map(() => Math.floor(Math.random() * 45) + 5)
        );
        animationRef.current = requestAnimationFrame(updateWave);
      };
      animationRef.current = requestAnimationFrame(updateWave);
    } else {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
      setWaveHeights([8, 8, 8, 8, 8, 8, 8]);
    }

    return () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
    };
  }, [isRecording]);

  const toggleRecording = () => {
    if (!recognition) {
      setErrorMessage("Speech recognition is not natively supported in your browser. Feel free to type in the panic dump box directly!");
      return;
    }

    setErrorMessage(null);
    if (isRecording) {
      recognition.stop();
      setIsRecording(false);
    } else {
      try {
        setTranscript("");
        recognition.start();
        setIsRecording(true);
      } catch (err: any) {
        console.error(err);
        setErrorMessage("Could not start microphone. Please check permission.");
        setIsRecording(false);
      }
    }
  };

  const selectPreset = (text: string) => {
    setTranscript(text);
    setErrorMessage(null);
  };

  return (
    <div id="audio-recorder-container" className="space-y-6">
      {/* Voice input console */}
      <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-red-500 via-amber-500 to-emerald-500"></div>
        
        <div className="flex flex-col items-center justify-center py-6 text-center">
          <button
            id="mic-trigger-btn"
            type="button"
            onClick={toggleRecording}
            className={`w-20 h-20 rounded-full flex items-center justify-center transition-all duration-300 shadow-xl ${
              isRecording
                ? 'bg-red-600 hover:bg-red-700 animate-pulse scale-105'
                : 'bg-neutral-800 hover:bg-neutral-700 hover:scale-105 border border-neutral-700'
            }`}
          >
            {isRecording ? (
              <MicOff className="w-8 h-8 text-white animate-bounce" />
            ) : (
              <Mic className="w-8 h-8 text-red-500" />
            )}
          </button>

          <p className="mt-4 font-medium text-sm tracking-wide uppercase text-neutral-400">
            {isRecording ? "RECORDING PANIC DUMP... SPEAK FREELY" : "TAP MIC TO SPEAK YOUR PANIC DUMP"}
          </p>

          {/* Simulated wave representation */}
          <div className="flex items-center justify-center gap-1.5 h-12 mt-4">
            {waveHeights.map((h, i) => (
              <div
                key={i}
                className={`w-1 rounded-full transition-all duration-150 ${
                  isRecording ? 'bg-red-500' : 'bg-neutral-700'
                }`}
                style={{ height: `${h}px` }}
              ></div>
            ))}
          </div>
        </div>

        {errorMessage && (
          <div className="mb-4 p-3.5 bg-amber-950/40 border border-amber-900/50 rounded-xl flex items-start gap-2.5 text-amber-200 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="space-y-2">
          <label className="block text-xs font-semibold tracking-wider uppercase text-neutral-400">
            Panic Transcript / Typed Input
          </label>
          <textarea
            id="transcript-textarea"
            className="w-full h-36 bg-neutral-950 border border-neutral-800 rounded-xl p-4 text-white text-sm focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent transition placeholder-neutral-600 font-sans leading-relaxed"
            placeholder="Type or speak anything here. Let out all your stress, what needs to be done, when it's due, why you are stuck, and what is blocking you..."
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
          ></textarea>
        </div>

        {transcript.trim() && (
          <div className="mt-4 p-4 bg-neutral-950/60 border border-neutral-800 rounded-xl space-y-3">
            <span className="block text-xs font-semibold tracking-wider uppercase text-neutral-400">
              Select Extraction Intelligence
            </span>
            <div className="flex flex-col sm:flex-row gap-4 sm:gap-8">
              <label className="flex items-center gap-3 text-xs text-neutral-300 cursor-pointer hover:text-white transition">
                <input
                  type="radio"
                  name="extractor-type"
                  value="local"
                  checked={extractor === 'local'}
                  onChange={() => setExtractor('local')}
                  className="w-4 h-4 text-red-600 bg-neutral-900 border-neutral-700 focus:ring-red-500 focus:ring-offset-neutral-900 cursor-pointer"
                />
                <div>
                  <span className="font-bold block">Local Extractor (Default)</span>
                  <span className="text-neutral-500 block text-[10px]">Fast, offline-safe, zero Gemini API usage</span>
                </div>
              </label>

              <label className="flex items-center gap-3 text-xs text-neutral-300 cursor-pointer hover:text-white transition">
                <input
                  type="radio"
                  name="extractor-type"
                  value="gemini"
                  checked={extractor === 'gemini'}
                  onChange={() => setExtractor('gemini')}
                  className="w-4 h-4 text-red-600 bg-neutral-900 border-neutral-700 focus:ring-red-500 focus:ring-offset-neutral-900 cursor-pointer"
                />
                <div>
                  <span className="font-bold text-red-400 block">Gemini Extractor</span>
                  <span className="text-neutral-500 block text-[10px]">Advanced AI synthesis, automated reminders</span>
                </div>
              </label>
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2">
          <p className="text-[10px] text-neutral-500">
            {extractor === 'local' 
              ? "Using privacy-focused smart local parsing." 
              : "Using cloud-based Gemini language intelligence."}
          </p>
          <div className="flex justify-end">
            <button
              id="analyze-dump-btn"
              type="button"
              onClick={() => onTranscriptComplete(transcript, extractor)}
              disabled={!transcript.trim()}
              className="px-6 py-3 bg-red-600 hover:bg-red-500 disabled:bg-neutral-800 disabled:text-neutral-600 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-xl flex items-center gap-2 transition shadow-lg hover:shadow-red-900/20 cursor-pointer"
            >
              {extractor === 'local' ? 'Extract Task Plan (Local)' : 'Extract Task Plan (Gemini)'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Preset Panic Scenarios */}
      <div className="space-y-3">
        <div className="flex items-center gap-1.5 text-neutral-400">
          <HelpCircle className="w-4 h-4 text-amber-500" />
          <h3 className="text-xs font-bold uppercase tracking-wider">Or Select a Tester Preset</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {PANIC_PRESETS.map((preset, index) => (
            <button
              key={index}
              onClick={() => selectPreset(preset.text)}
              className="bg-neutral-900/60 hover:bg-neutral-900 border border-neutral-800 hover:border-neutral-700 text-left p-3.5 rounded-xl transition group text-xs duration-200 flex flex-col justify-between h-full"
            >
              <span className="font-bold text-neutral-200 mb-1 group-hover:text-red-400 transition">
                {preset.label}
              </span>
              <p className="text-neutral-400 line-clamp-3 leading-relaxed">
                "{preset.text}"
              </p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
