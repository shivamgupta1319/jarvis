require('dotenv').config();
const WebSocket = require('ws');
const googleTTS = require('google-tts-api');
const { spawn } = require('child_process');
const fs = require('fs/promises');
const fsSync = require('fs');
const path = require('path');
const Groq = require('groq-sdk');
const { initializeAgent, streamAgentResponse, executeConfirmedCommand } = require('./agent');

// ─── Groq STT Client ────────────────────────────────────────────────────────
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

// ─── WebSocket Server ────────────────────────────────────────────────────────
const wss = new WebSocket.Server({ port: 8080 });
console.log("Jarvis Agent Backend starting on ws://localhost:8080");

// ─── TTS: Play text via Google TTS (chunked by sentence) ────────────────────
async function speakText(text, sendFn) {
    const clean = String(text || '').trim();
    if (!clean || clean === 'IGNORE' || clean === 'EXIT') return;
    try {
        sendFn(JSON.stringify({ type: 'SPEECH_RESPONSE', text: clean }));
        const results = await googleTTS.getAllAudioBase64(clean, {
            lang: 'en', slow: false,
            host: 'https://translate.google.com',
            splitPunct: ',.!?;:'
        });
        const base64Array = results.map(r => r.base64).filter(Boolean);
        if (base64Array.length > 0) {
            sendFn(JSON.stringify({ type: 'AUDIO_RESPONSE_ARRAY', data: base64Array }));
        }
    } catch (err) {
        console.error('TTS error:', err.message);
    }
}

// ─── Sentence Chunker: accumulates streamed text, fires TTS per sentence ─────
class SentenceChunker {
    constructor(sendFn) {
        this.buffer = '';
        this.sendFn = sendFn;
        this.promises = [];
    }

    feed(textChunk) {
        this.buffer += textChunk;
        const sentences = this.buffer.split(/(?<=[.!?])\s+/);
        if (sentences.length > 1) {
            const toSpeak = sentences.slice(0, -1).join(' ').trim();
            this.buffer = sentences[sentences.length - 1];
            if (toSpeak) {
                const p = speakText(toSpeak, this.sendFn);
                this.promises.push(p);
            }
        }
    }

    async flush() {
        if (this.buffer.trim()) {
            await speakText(this.buffer.trim(), this.sendFn);
            this.buffer = '';
        }
        await Promise.all(this.promises);
    }
}

// ─── WebSocket Connection Handler ────────────────────────────────────────────
wss.on('connection', async (ws) => {
    console.log("Frontend connected.");

    let isContinuous = false;
    let recordProcess = null;
    let pendingCommand = null;

    const send = (msg) => {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
        }
    };

    // ── Initialize Agent ────────────────────────────────────────────────────
    initializeAgent({
        onConfirmRequired: (command) => {
            pendingCommand = command;
            send(JSON.stringify({ type: 'REQUIRE_CONFIRMATION', command }));
        },
        onBackgroundResult: async (notif) => {
            console.log("Background task done, notifying user...");
            const chunker = new SentenceChunker(send);
            await streamAgentResponse(
                notif,
                (chunk) => chunker.feed(chunk),
                async () => {
                    await chunker.flush();
                    send(JSON.stringify({ type: 'DONE_SPEAKING' }));
                }
            );
        }
    });

    send(JSON.stringify({ type: 'SPEECH_RESPONSE', text: 'Jarvis online. Ready.' }));

    // ── Transcribe Audio with Groq Whisper ──────────────────────────────────
    async function transcribeAudio(filePath) {
        console.log(`[STT] Sending audio to Groq Whisper...`);
        const stat = await fs.stat(filePath);
        console.log(`[STT] File size: ${stat.size} bytes`);
        if (stat.size < 4000) {
            console.log('[STT] Audio file too small, skipping.');
            return null;
        }
        const transcription = await groq.audio.transcriptions.create({
            file: fsSync.createReadStream(filePath),
            model: 'whisper-large-v3-turbo',
            language: 'en',
        });
        console.log(`[STT] Groq result: "${transcription.text}"`);
        return transcription.text.trim();
    }

    // ── Process a transcription through the LLM with streaming TTS ──────────
    async function processTranscription(text) {
        if (!text || text.length < 2) return;

        console.log(`[LLM] Processing: "${text}"`);
        send(JSON.stringify({ type: 'STATUS', text: `You said: "${text}"` }));

        const chunker = new SentenceChunker(send);

        await streamAgentResponse(
            text,
            (chunk) => chunker.feed(chunk),
            async (full) => {
                await chunker.flush();
                if (String(full).trim() === 'EXIT') {
                    send(JSON.stringify({ type: 'EXIT_APP' }));
                    return;
                }
                send(JSON.stringify({ type: 'DONE_SPEAKING' }));
            }
        );
    }

    // ── VAD: Voice Activity Detection using arecord volume meter ────────────
    function startVAD() {
        if (!isContinuous || recordProcess) return;

        send(JSON.stringify({ type: 'STATUS', text: "Listening..." }));

        const outFile = path.join(__dirname, 'temp_capture.wav');
        recordProcess = spawn('arecord', [
            '-f', 'S16_LE', '-c', '1', '-r', '16000',
            '-t', 'wav', outFile,
            '-V', 'mono'
        ]);

        let isSpeaking = false;
        let silenceStart = Date.now();
        let speechStart = null;
        let hardTimeoutId = null;

        const SILENCE_THRESHOLD = 6;       // % volume below = silence
        const SILENCE_DURATION_MS = 1200;  // 1.2s of silence to auto-stop
        const MAX_RECORD_MS = 7000;        // Hard cap: 7s max after speech starts
        const MIN_SPEECH_MS = 300;         // Must speak 300ms before silence check counts

        const stopRecording = () => {
            if (hardTimeoutId) { clearTimeout(hardTimeoutId); hardTimeoutId = null; }
            if (recordProcess) {
                try { recordProcess.kill('SIGTERM'); } catch(e) {}
            }
        };

        recordProcess.stderr.on('data', (data) => {
            const text = data.toString();
            const matches = [...text.matchAll(/\|\s*(\d+)%/g)];
            if (matches.length === 0) return;

            const vol = parseInt(matches[matches.length - 1][1]);

            if (vol > SILENCE_THRESHOLD) {
                if (!isSpeaking) {
                    isSpeaking = true;
                    speechStart = Date.now();
                    silenceStart = Date.now();
                    console.log(`[VAD] Speech detected (vol=${vol}%)`);
                    send(JSON.stringify({ type: 'STATUS', text: "Hearing you..." }));
                    // Hard timeout: stop after MAX_RECORD_MS even if speech continues
                    hardTimeoutId = setTimeout(() => {
                        console.log(`[VAD] Hard timeout (${MAX_RECORD_MS}ms) — stopping.`);
                        stopRecording();
                    }, MAX_RECORD_MS);
                }
                silenceStart = Date.now(); // reset silence timer on every loud frame
            } else if (isSpeaking) {
                const silenceDuration = Date.now() - silenceStart;
                const speechDuration = Date.now() - speechStart;
                if (silenceDuration > SILENCE_DURATION_MS && speechDuration > MIN_SPEECH_MS) {
                    console.log(`[VAD] Silence ${silenceDuration}ms after ${speechDuration}ms speech — stopping.`);
                    stopRecording();
                }
            }
        });

        recordProcess.on('close', async (code, signal) => {
            console.log(`[VAD] arecord closed (code=${code}, signal=${signal}, wasSpeaking=${isSpeaking})`);
            if (hardTimeoutId) { clearTimeout(hardTimeoutId); hardTimeoutId = null; }
            recordProcess = null;

            if (!isSpeaking) {
                // No speech detected in this cycle — just restart silently
                console.log('[VAD] No speech in this cycle, restarting.');
                if (isContinuous) startVAD();
                return;
            }

            // Restart listening immediately (parallel with AI processing)
            if (isContinuous) startVAD();

            // Transcribe and process (non-blocking)
            try {
                const text = await transcribeAudio(outFile);
                if (text && text.length > 1) {
                    await processTranscription(text);
                } else {
                    console.log('[STT] Empty transcription, skipping.');
                }
            } catch (err) {
                console.error('[ERR] Pipeline error:', err.message);
            }
        });

        recordProcess.on('error', (err) => {
            console.error('arecord error:', err.message);
            if (hardTimeoutId) { clearTimeout(hardTimeoutId); hardTimeoutId = null; }
            recordProcess = null;
            if (isContinuous) setTimeout(startVAD, 1000);
        });
    }

    // ── Message Handler ─────────────────────────────────────────────────────
    ws.on('message', async (data) => {
        let parsed;
        try { parsed = JSON.parse(data.toString()); } catch { return; }

        switch (parsed.type) {
            case 'START_CONTINUOUS':
                isContinuous = true;
                startVAD();
                break;

            case 'STOP_CONTINUOUS':
                isContinuous = false;
                send(JSON.stringify({ type: 'STATUS', text: 'Listening stopped.' }));
                if (recordProcess) recordProcess.kill('SIGTERM');
                break;

            case 'CONFIRM_COMMAND':
                if (pendingCommand) {
                    const output = await executeConfirmedCommand(pendingCommand);
                    pendingCommand = null;
                    await processTranscription(`Command finished. Output: ${output}`);
                }
                break;

            case 'REJECT_COMMAND':
                pendingCommand = null;
                await speakText('Command cancelled.', send);
                break;
        }
    });

    ws.on('close', () => {
        isContinuous = false;
        if (recordProcess) recordProcess.kill('SIGTERM');
        console.log("Frontend disconnected.");
    });
});
