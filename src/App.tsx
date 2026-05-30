import { useState, useEffect, useRef } from "react";
import "./App.css";

function App() {
  const [isContinuous, setIsContinuousState] = useState(false);
  const [transcript, setTranscript] = useState("Waiting for connection...");
  const [pendingCommand, setPendingCommand] = useState<string | null>(null);
  
  const ws = useRef<WebSocket | null>(null);
  const audioQueue = useRef<string[]>([]);
  const isPlaying = useRef(false);
  const isContinuousRef = useRef(false);

  const setIsContinuous = (val: boolean) => {
    setIsContinuousState(val);
    isContinuousRef.current = val;
  };

  const playNextAudio = () => {
    if (audioQueue.current.length === 0) {
      isPlaying.current = false;
      return;
    }
    
    isPlaying.current = true;
    const base64 = audioQueue.current.shift();
    if (!base64) {
        playNextAudio();
        return;
    }
    
    const audio = new Audio("data:audio/mp3;base64," + base64);
    audio.onended = playNextAudio;
    audio.onerror = () => {
        console.error("Audio playback error");
        playNextAudio();
    };
    audio.play().catch(e => {
      console.error("Audio play failed:", e);
      playNextAudio();
    });
  };

  useEffect(() => {
    ws.current = new WebSocket("ws://localhost:8080");

    ws.current.onopen = () => {
      setTranscript("Connected. Click Mic to enable Always-On.");
    };

    ws.current.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'SPEECH_RESPONSE') {
          setTranscript(data.text);
        } else if (data.type === 'STATUS') {
          setTranscript(data.text);
        } else if (data.type === 'AUDIO_RESPONSE_ARRAY') {
          audioQueue.current.push(...data.data);
          if (!isPlaying.current) {
            playNextAudio();
          }
        } else if (data.type === 'DONE_SPEAKING') {
          // Nothing to do — mic is already restarted on the backend
        } else if (data.type === 'REQUIRE_CONFIRMATION') {
          setPendingCommand(data.command);
          setTranscript(`Confirmation required for: ${data.command}`);
        } else if (data.type === 'EXIT_APP') {
          window.close();
        }
      } catch (e) {
        setTranscript(event.data);
      }
    };

    ws.current.onclose = () => {
      setTranscript("Disconnected. Reconnecting...");
      setIsContinuous(false);
    };

    return () => {
      ws.current?.close();
    };
  }, []);

  const toggleListen = () => {
    if (isContinuousRef.current) {
      setIsContinuous(false);
      setTranscript("Continuous listening stopped.");
      if (ws.current?.readyState === WebSocket.OPEN) {
        ws.current.send(JSON.stringify({ type: 'STOP_CONTINUOUS' }));
      }
    } else {
      setIsContinuous(true);
      setTranscript("Listening for 'Jarvis'...");
      if (ws.current?.readyState === WebSocket.OPEN) {
        ws.current.send(JSON.stringify({ type: 'START_CONTINUOUS' }));
      }
    }
  };

  const handleConfirm = () => {
    if (ws.current && pendingCommand) {
      ws.current.send(JSON.stringify({ type: 'CONFIRM_COMMAND', command: pendingCommand }));
      setPendingCommand(null);
    }
  };

  const handleReject = () => {
    if (ws.current && pendingCommand) {
      ws.current.send(JSON.stringify({ type: 'REJECT_COMMAND', command: pendingCommand }));
      setPendingCommand(null);
    }
  };

  return (
    <main className="jarvis-overlay" data-tauri-drag-region>
      <div className="jarvis-header" data-tauri-drag-region>
        <div className={`status-indicator ${isContinuous ? 'active' : ''}`}></div>
        <h2 data-tauri-drag-region>Jarvis OS</h2>
      </div>

      <div className="transcript-area" data-tauri-drag-region>
        {transcript}
      </div>

      {pendingCommand && (
        <div className="confirmation-dialog">
          <p>Execute dangerous command?</p>
          <div className="command-preview">{pendingCommand}</div>
          <div className="button-group">
            <button className="confirm-btn" onClick={handleConfirm}>Confirm</button>
            <button className="reject-btn" onClick={handleReject}>Reject</button>
          </div>
        </div>
      )}

      <button 
        className={`mic-button ${isContinuous ? 'listening' : ''}`} 
        onClick={toggleListen} 
        aria-label="Toggle Continuous Mode"
        disabled={!!pendingCommand}
      >
        <svg className="mic-icon" viewBox="0 0 24 24">
          <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z"/>
          <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/>
        </svg>
      </button>
    </main>
  );
}

export default App;
